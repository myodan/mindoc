// @vitest-environment node

import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { MAX_KNOWLEDGE_CHUNKS } from "./knowledgeConfig";
import {
  KnowledgeParseError,
  MAX_KNOWLEDGE_FILE_BYTES,
  knowledgeFileFormat,
  parseKnowledgeDocument,
} from "./knowledgeParser";

const wordNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

function docx(body: string, styles?: string) {
  return zipSync({
    "word/document.xml": strToU8(
      `<w:document xmlns:w="${wordNs}"><w:body>${body}</w:body></w:document>`,
    ),
    ...(styles
      ? { "word/styles.xml": strToU8(`<s:styles xmlns:s="${wordNs}">${styles}</s:styles>`) }
      : {}),
    // This part is never interpreted or opened by the parser.
    "word/_rels/document.xml.rels": strToU8(
      '<Relationships><Relationship TargetMode="External" Target="https://example.invalid"/></Relationships>',
    ),
  });
}

function pdf(...streams: Array<string>) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${streams.map((_, index) => `${4 + index * 2} 0 R`).join(" ")}] /Count ${streams.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const stream of streams) {
    const contents = objects.length + 2;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contents} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  return pdfObjects(objects);
}

// Fixture objects contain only ASCII, so string offsets are byte offsets.
function pdfObjects(objects: Array<string>) {
  let source = "%PDF-1.4\n";
  const positions = ["0000000000 65535 f \n"];
  for (const [index, object] of objects.entries()) {
    positions.push(`${String(source.length).padStart(10, "0")} 00000 n \n`);
    source += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = source.length;
  return strToU8(
    `${source}xref\n0 ${positions.length}\n${positions.join("")}trailer\n<< /Size ${positions.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
}

function koreanPdf() {
  const stream = (text: string) => `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  const toUnicode = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /FixtureHangul def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<00> <FF>",
    "endcodespacerange",
    "2 beginbfchar",
    "<41> <D55C>",
    "<42> <AE00>",
    "endbfchar",
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
  return pdfObjects([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    [
      "<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000]",
      "/FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /ga 7 0 R /gb 8 0 R >>",
      "/Encoding << /Type /Encoding /Differences [65 /ga /gb] >>",
      "/FirstChar 65 /LastChar 66 /Widths [1000 1000] /Resources << >> /ToUnicode 6 0 R >>",
    ].join("\n"),
    stream("BT /F1 24 Tf 20 150 Td <4142> Tj ET"),
    stream(toUnicode),
    // Stylized 한 and 글 glyphs. The content stream uses them as text, not paths.
    stream(
      "1000 0 0 0 1000 1000 d1 45 w 235 880 m 350 880 l 130 770 m 455 770 l " +
        "190 505 215 165 re 690 875 m 690 450 l 690 670 m 870 670 l 270 360 m 270 150 l 770 150 l S",
    ),
    stream(
      "1000 0 0 0 1000 1000 d1 45 w 210 860 m 755 860 l 755 640 l 120 550 m 880 550 l " +
        "245 420 m 755 420 l 755 305 l 245 305 l 245 180 l 755 180 l S",
    ),
  ]);
}

describe("knowledge document parsing", () => {
  it("recognizes supported filename extensions without relying on MIME type", () => {
    expect(
      ["A.PDF", "A.Docx", "guide.HWP", "guide.md", "guide.MARKDOWN", "guide.md.exe"].map(
        knowledgeFileFormat,
      ),
    ).toEqual(["pdf", "docx", "hwp", "markdown", "markdown", null]);
  });

  it("rejects renamed text files instead of indexing them as HWP", async () => {
    await expect(
      parseKnowledgeDocument("hwp", strToU8("Not an HWP document")),
    ).rejects.toMatchObject({
      code: "invalid_hwp",
    });
  });

  it("extracts PDF text with original page numbers across an empty page", async () => {
    const bytes = pdf(
      "BT /F1 12 Tf 20 150 Td (First line) Tj 0 -20 Td (Second line) Tj ET",
      "",
      "BT /F1 12 Tf 20 150 Td (Third page) Tj ET",
    );
    await expect(parseKnowledgeDocument("pdf", bytes)).resolves.toEqual([
      { ordinal: 0, page: 1, text: "First line\nSecond line" },
      { ordinal: 1, page: 3, text: "Third page" },
    ]);
  });

  it("extracts Korean PDF text through an embedded ToUnicode CMap", async () => {
    await expect(parseKnowledgeDocument("pdf", koreanPdf())).resolves.toEqual([
      { ordinal: 0, page: 1, text: "한글" },
    ]);
  });

  it("rejects an image-only PDF with a safe OCR message", async () => {
    const scanned = pdf(
      "q 100 0 0 100 10 10 cm\nBI /W 1 /H 1 /BPC 8 /CS /G /F /AHx ID\nff>\nEI\nQ",
    );
    await expect(parseKnowledgeDocument("pdf", scanned)).rejects.toMatchObject({
      name: "KnowledgeParseError",
      code: "pdf_has_no_text",
      message: "This PDF has no extractable text. Run OCR before uploading it.",
    });
  });

  it("rejects invalid PDFs and PDFs with too many pages", async () => {
    await expect(
      parseKnowledgeDocument("pdf", strToU8("%PDF-1.4\nUntrusted content")),
    ).rejects.toMatchObject({ code: "invalid_pdf" });
    await expect(
      parseKnowledgeDocument("pdf", pdf(...Array<string>(161).fill(""))),
    ).rejects.toMatchObject({ code: "pdf_too_many_pages" });
  });

  it("preserves Word styles and inline order across hyperlinks and tables", async () => {
    const bytes = docx(
      `<w:p><w:r><w:t>Preamble</w:t></w:r></w:p>
       <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Start here</w:t></w:r></w:p>
       <w:p><w:r><w:t xml:space="preserve">Read </w:t></w:r><w:hyperlink><w:r><w:t>A &amp; B</w:t></w:r></w:hyperlink><w:r><w:t> first.</w:t><w:br/><w:t>Then continue.</w:t></w:r></w:p>
       <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Table paragraph</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
       <w:p><w:pPr><w:pStyle w:val="Runbook"/></w:pPr><w:r><w:t>Procedures</w:t></w:r></w:p>
       <w:p><w:r><w:t>End.</w:t></w:r></w:p>`,
      `<s:style s:type="paragraph" s:styleId="Base"><s:pPr><s:outlineLvl s:val="1"/></s:pPr></s:style>
       <s:style s:type="paragraph" s:styleId="Runbook"><s:basedOn s:val="Base"/></s:style>`,
    );
    await expect(parseKnowledgeDocument("docx", bytes)).resolves.toEqual([
      { ordinal: 0, text: "Preamble" },
      {
        ordinal: 1,
        section: "Start here",
        text: "Start here\n\nRead A & B first.\nThen continue.\n\nTable paragraph",
      },
      { ordinal: 2, section: "Procedures", text: "Procedures\n\nEnd." },
    ]);
  });

  it("rejects malformed Word parts, DTDs and excessive expanded XML", async () => {
    await expect(
      parseKnowledgeDocument("docx", docx("<w:p>private mismatch")),
    ).rejects.toMatchObject({
      code: "invalid_docx",
      message: "This file is not a readable DOCX document.",
    });
    const dtd = zipSync({
      "word/document.xml": strToU8(
        `<!DOCTYPE w:document SYSTEM "https://example.invalid/dtd"><w:document xmlns:w="${wordNs}"><w:body/></w:document>`,
      ),
    });
    await expect(parseKnowledgeDocument("docx", dtd)).rejects.toMatchObject({
      code: "invalid_docx",
    });
    const expanded = docx(`<w:p><w:r><w:t>${"x".repeat(2 * 1024 * 1024)}</w:t></w:r></w:p>`);
    await expect(parseKnowledgeDocument("docx", expanded)).rejects.toMatchObject({
      code: "docx_too_complex",
    });
  });

  it("normalizes Markdown and ignores headings inside fenced code", async () => {
    const markdown =
      "\ufeffIntro\r\n\r\n# First ##\r\n```md\r\n# Not a heading\r\n```\r\n\r\nNext\r\n----\r\n~~~\r\n## Also fenced\r\n~~~\r\nEnd";
    await expect(parseKnowledgeDocument("markdown", strToU8(markdown))).resolves.toEqual([
      { ordinal: 0, text: "Intro" },
      { ordinal: 1, section: "First", text: "# First ##\n```md\n# Not a heading\n```" },
      { ordinal: 2, section: "Next", text: "Next\n----\n~~~\n## Also fenced\n~~~\nEnd" },
    ]);
  });

  it("prefers line breaks and never splits astral characters", async () => {
    const block = "α".repeat(950);
    const emoji = "😀".repeat(1201);
    const chunks = await parseKnowledgeDocument("markdown", strToU8(`${block}\n${emoji}`));
    expect(chunks.map(({ text }) => Array.from(text).length)).toEqual([950, 1200, 1]);
    expect(chunks.map(({ text }) => text).join("")).toBe(block + emoji);
  });

  it("rejects oversized inputs and chunk overflow instead of partially indexing", async () => {
    await expect(
      parseKnowledgeDocument("markdown", new Uint8Array(MAX_KNOWLEDGE_FILE_BYTES + 1)),
    ).rejects.toMatchObject({ code: "file_too_large" });
    const text = Array.from(
      { length: MAX_KNOWLEDGE_CHUNKS + 1 },
      (_, i) => `# Section ${i}\nBody`,
    ).join("\n");
    await expect(parseKnowledgeDocument("markdown", strToU8(text))).rejects.toMatchObject({
      code: "too_many_chunks",
    });
  });

  it("rejects invalid UTF-8 and blank Markdown", async () => {
    await expect(parseKnowledgeDocument("markdown", Uint8Array.of(0xff))).rejects.toBeInstanceOf(
      KnowledgeParseError,
    );
    await expect(parseKnowledgeDocument("markdown", strToU8("  \n\t\n"))).rejects.toMatchObject({
      code: "no_text",
    });
  });
});
