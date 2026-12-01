/// <reference lib="es2024.promise" />
/// <reference types="node" />

"use node";

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { Inflate } from "fflate";
import { SaxesParser } from "saxes";
import type { SaxesTagNS } from "saxes";
import { VerbosityLevel, getDocument } from "unpdf/pdfjs";

import { MAX_KNOWLEDGE_CHUNKS } from "./knowledgeConfig";

export const MAX_KNOWLEDGE_FILE_BYTES = 5 * 1024 * 1024;

const CHUNK_CHARACTERS = 1200;
const SECTION_CHARACTERS = 200;
const MAX_PDF_PAGES = 160;
const MAX_PDF_TEXT_UNITS = 1024 * 1024;
const PDF_DEADLINE_MS = 20_000;
const HWP_DEADLINE_MS = 20_000;
const MAX_HWP_PAGES = 160;
const MAX_HWP_MARKDOWN_BYTES = 1024 * 1024;
const HWP_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const runRhwp = promisify(execFile);
const MAX_ZIP_ENTRIES = 2048;
const MAX_DOCUMENT_XML_BYTES = 2 * 1024 * 1024;
const MAX_STYLES_XML_BYTES = 512 * 1024;
const MAX_XML_DEPTH = 64;
const MAX_XML_ATTRIBUTES = 128;

const errorMessages = {
  file_too_large: "Knowledge files cannot exceed 5 MiB.",
  too_many_chunks: "This document is too long to index. Split it into smaller files.",
  no_text: "This document does not contain any indexable text.",
  pdf_has_no_text: "This PDF has no extractable text. Run OCR before uploading it.",
  pdf_too_many_pages: "PDFs cannot exceed 160 pages.",
  pdf_too_complex: "This PDF is too complex to index. Try a smaller PDF.",
  invalid_pdf: "This PDF could not be read. Check that it is valid and not password-protected.",
  invalid_docx: "This file is not a readable DOCX document.",
  docx_too_complex: "This DOCX document is too complex to index. Try a smaller DOCX file.",
  invalid_markdown: "This Markdown file must be valid UTF-8 text.",
  invalid_hwp: "This HWP could not be read. Upload a valid, unencrypted HWP 5.0 document.",
  hwp_too_complex: "This HWP is too large to convert. Split it into smaller files.",
  hwp_converter_unavailable: "HWP conversion is not installed on the indexing server.",
} as const;

export class KnowledgeParseError extends Error {
  constructor(readonly code: keyof typeof errorMessages) {
    super(errorMessages[code]);
    this.name = "KnowledgeParseError";
  }
}

export type KnowledgeFileFormat = "pdf" | "docx" | "hwp" | "markdown";
export type KnowledgeChunk = {
  ordinal: number;
  text: string;
  page?: number;
  section?: string;
};

export function knowledgeFileFormat(filename: string): KnowledgeFileFormat | null {
  const name = filename.toLowerCase();
  if (name.endsWith(".pdf")) return "pdf";
  if (name.endsWith(".docx")) return "docx";
  if (name.endsWith(".hwp")) return "hwp";
  if (name.endsWith(".md") || name.endsWith(".markdown")) return "markdown";
  return null;
}

function characterWidth(text: string, offset: number): number {
  return text.codePointAt(offset)! > 0xffff ? 2 : 1;
}

function sectionLabel(text: string): string {
  let end = 0;
  for (let i = 0; i < SECTION_CHARACTERS && end < text.length; i++) {
    end += characterWidth(text, end);
  }
  return end < text.length ? `${text.slice(0, end).trimEnd()}…` : text;
}

function appendChunks(
  chunks: Array<KnowledgeChunk>,
  text: string,
  location: Pick<KnowledgeChunk, "page" | "section">,
) {
  text = text.trim();
  for (let start = 0; start < text.length;) {
    let end = start;
    let lineBreak = start;
    let whitespace = start;
    for (let i = 0; i < CHUNK_CHARACTERS && end < text.length; i++) {
      const char = text[end];
      end += characterWidth(text, end);
      if (i < CHUNK_CHARACTERS / 2) continue;
      if (char === "\n") lineBreak = end;
      if (/\s/u.test(char)) whitespace = end;
    }
    if (end < text.length) {
      end = lineBreak > start ? lineBreak : whitespace > start ? whitespace : end;
    }
    const piece = text.slice(start, end).trim();
    if (piece) {
      if (chunks.length === MAX_KNOWLEDGE_CHUNKS) {
        throw new KnowledgeParseError("too_many_chunks");
      }
      chunks.push({ ordinal: chunks.length, text: piece, ...location });
    }
    start = end;
  }
}

async function parsePdf(bytes: Uint8Array, chunks: Array<KnowledgeChunk>) {
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-")) {
    throw new KnowledgeParseError("invalid_pdf");
  }
  // The unpdf build embeds PDF.js's worker and needs no native canvas for text.
  const task = getDocument({
    data: new Uint8Array(bytes), // PDF.js can take ownership of its input.
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    useWasm: false,
    stopAtErrors: true,
    maxImageSize: 4 * 1024 * 1024,
    verbosity: VerbosityLevel.ERRORS,
  });
  const expiresAt = performance.now() + PDF_DEADLINE_MS;
  const deadline = Promise.withResolvers<never>();
  const timer = setTimeout(
    () => deadline.reject(new KnowledgeParseError("pdf_too_complex")),
    PDF_DEADLINE_MS,
  );
  try {
    const extract = async () => {
      const pdf = await task.promise;
      if (performance.now() >= expiresAt) throw new KnowledgeParseError("pdf_too_complex");
      if (pdf.numPages > MAX_PDF_PAGES) throw new KnowledgeParseError("pdf_too_many_pages");
      let remainingUnits = MAX_PDF_TEXT_UNITS;
      for (let page = 1; page <= pdf.numPages; page++) {
        const proxy = await pdf.getPage(page);
        const stream: ReadableStream<{ items: Array<{ str: string; hasEOL: boolean }> }> =
          proxy.streamTextContent();
        const reader = stream.getReader();
        let text = "";
        try {
          for (;;) {
            const result = await reader.read();
            if (performance.now() >= expiresAt) throw new KnowledgeParseError("pdf_too_complex");
            if (result.done) break;
            for (const { str, hasEOL } of result.value.items) {
              remainingUnits -= str.length + Number(hasEOL);
              if (remainingUnits < 0) throw new KnowledgeParseError("pdf_too_complex");
              text += hasEOL ? `${str}\n` : str;
            }
          }
        } finally {
          reader.releaseLock();
          proxy.cleanup();
        }
        appendChunks(chunks, text, { page });
      }
    };
    await Promise.race([extract(), deadline.promise]);
  } finally {
    clearTimeout(timer);
    await task.destroy();
  }
  if (chunks.length === 0) throw new KnowledgeParseError("pdf_has_no_text");
}

const documentXml = "word/document.xml";
const stylesXml = "word/styles.xml";
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value >>> 0;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function invalidDocx(): never {
  throw new KnowledgeParseError("invalid_docx");
}

function extractWordParts(bytes: Uint8Array): Map<string, Uint8Array> {
  const zip = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset: number) => zip.getUint16(offset, true);
  const u32 = (offset: number) => zip.getUint32(offset, true);
  // Read the central directory so entries using local-header data descriptors work.
  const last = bytes.length - 22;
  let end = last;
  while (end >= Math.max(0, last - 65535)) {
    if (u32(end) === 0x06054b50 && end + u16(end + 20) === last) break;
    end--;
  }
  if (end < Math.max(0, last - 65535) || u16(end + 4) || u16(end + 6)) invalidDocx();
  const count = u16(end + 10);
  if (count === 0 || count !== u16(end + 8)) invalidDocx();
  if (count > MAX_ZIP_ENTRIES) throw new KnowledgeParseError("docx_too_complex");
  const directory = u32(end + 16);
  if (directory + u32(end + 12) !== end) invalidDocx();

  const parts = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  let offset = directory;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || u32(offset) !== 0x02014b50) invalidDocx();
    const nameLength = u16(offset + 28);
    const nameStart = offset + 46;
    const next = nameStart + nameLength + u16(offset + 30) + u16(offset + 32);
    if (next > end || !nameLength || u16(offset + 34)) invalidDocx();
    // Only our two short, exact ASCII paths are ever read. Ignore every other entry.
    if (nameLength === documentXml.length || nameLength === stylesXml.length) {
      const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
      if (name === documentXml || name === stylesXml) {
        if (parts.has(name)) invalidDocx();
        const maxBytes = name === documentXml ? MAX_DOCUMENT_XML_BYTES : MAX_STYLES_XML_BYTES;
        const flags = u16(offset + 8);
        const method = u16(offset + 10);
        const checksum = u32(offset + 16);
        const packedSize = u32(offset + 20);
        const size = u32(offset + 24);
        const local = u32(offset + 42);
        if (size > maxBytes) throw new KnowledgeParseError("docx_too_complex");
        if ((flags & ~0x080e) !== 0 || (method !== 0 && method !== 8)) invalidDocx();
        if (local + 30 > directory || u32(local) !== 0x04034b50) invalidDocx();
        if (u16(local + 6) !== flags || u16(local + 8) !== method) invalidDocx();
        if (
          !(flags & 8) &&
          (u32(local + 14) !== checksum ||
            u32(local + 18) !== packedSize ||
            u32(local + 22) !== size)
        )
          invalidDocx();
        if (u16(local + 26) !== nameLength) invalidDocx();
        const start = local + 30 + nameLength + u16(local + 28);
        if (start + packedSize > directory) invalidDocx();
        for (let j = 0; j < nameLength; j++) {
          if (bytes[local + 30 + j] !== bytes[nameStart + j]) invalidDocx();
        }
        const packed = bytes.subarray(start, start + packedSize);
        const data = method === 0 ? packed : inflateWordPart(packed, size, maxBytes);
        if (data.length !== size || crc32(data) !== checksum) invalidDocx();
        parts.set(name, data);
      }
    }
    offset = next;
  }
  if (offset !== end || !parts.has(documentXml)) invalidDocx();
  return parts;
}

function inflateWordPart(packed: Uint8Array, size: number, maxBytes: number): Uint8Array {
  if (packed.length === 0) invalidDocx();
  const data = new Uint8Array(size);
  let written = 0;
  let emptyPushes = 0;
  const inflate = new Inflate((chunk) => {
    const next = written + chunk.length;
    if (next > maxBytes) throw new KnowledgeParseError("docx_too_complex");
    if (next > size) invalidDocx();
    data.set(chunk, written);
    written = next;
  });
  // The inflater allocates output before each callback. Never push a whole archive entry.
  for (let start = 0; start < packed.length; start += 1024) {
    const end = Math.min(start + 1024, packed.length);
    const before = written;
    inflate.push(packed.subarray(start, end), end === packed.length);
    if (written === before) {
      // A stored DEFLATE block may need 64 KiB of input before yielding any bytes.
      if (++emptyPushes > 128) invalidDocx();
    } else {
      emptyPushes = 0;
    }
  }
  if (written !== size) invalidDocx();
  return data;
}

function isWordNamespace(uri: string): boolean {
  return (
    uri === "http://schemas.openxmlformats.org/wordprocessingml/2006/main" ||
    uri === "http://purl.oclc.org/ooxml/wordprocessingml/main"
  );
}

function wordAttribute(tag: SaxesTagNS, name: string): string | undefined {
  for (const attr of Object.values(tag.attributes)) {
    if (attr.local === name && isWordNamespace(attr.uri)) return attr.value;
  }
  return undefined;
}

function readWordXml(
  bytes: Uint8Array,
  root: "document" | "styles",
  handlers: {
    open: (tag: SaxesTagNS, path: ReadonlyArray<string>) => void;
    close: (path: ReadonlyArray<string>) => void;
    text?: (text: string, path: ReadonlyArray<string>) => void;
  },
) {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf-16be"
        : "utf-8";
  const parser = new SaxesParser({ xmlns: true });
  const path: Array<string> = [];
  parser.on("doctype", invalidDocx);
  parser.on("error", invalidDocx);
  parser.on("xmldecl", (decl) => {
    const declared = decl.encoding?.toLowerCase();
    if (
      declared &&
      declared !== encoding &&
      !(declared === "utf-16" && encoding.startsWith("utf-16"))
    ) {
      invalidDocx();
    }
  });
  let attributes = 0;
  parser.on("opentagstart", () => {
    attributes = 0;
  });
  parser.on("attribute", () => {
    if (++attributes > MAX_XML_ATTRIBUTES) throw new KnowledgeParseError("docx_too_complex");
  });
  parser.on("opentag", (tag) => {
    const name = isWordNamespace(tag.uri) ? tag.local : "";
    if (path.length === 0 && name !== root) invalidDocx();
    if (path.length === MAX_XML_DEPTH) throw new KnowledgeParseError("docx_too_complex");
    path.push(name);
    handlers.open(tag, path);
  });
  parser.on("closetag", () => {
    handlers.close(path);
    path.pop();
  });
  if (handlers.text) {
    const handler = handlers.text;
    parser.on("text", (text) => handler(text, path));
    parser.on("cdata", (text) => handler(text, path));
  }
  parser.write(new TextDecoder(encoding, { fatal: true }).decode(bytes)).close();
}

function builtInHeading(style: string): boolean {
  return /^(?:heading\s*[1-9]|title)$/iu.test(style);
}

function outlineHeading(tag: SaxesTagNS): boolean | undefined {
  const level = wordAttribute(tag, "val");
  if (level === undefined || !/^\d+$/u.test(level)) return undefined;
  return Number(level) < 9;
}

type ParagraphStyle = { heading?: boolean; namedHeading?: boolean; base?: string };

function readWordHeadings(bytes: Uint8Array | undefined): (style: string) => boolean {
  const styles = new Map<string, ParagraphStyle>();
  if (bytes) {
    let style: ParagraphStyle | undefined;
    readWordXml(bytes, "styles", {
      open: (tag, path) => {
        if (
          path.length === 2 &&
          path[1] === "style" &&
          wordAttribute(tag, "type") === "paragraph"
        ) {
          const id = wordAttribute(tag, "styleId");
          if (!id || styles.has(id)) invalidDocx();
          if (styles.size === MAX_ZIP_ENTRIES) throw new KnowledgeParseError("docx_too_complex");
          style = {};
          styles.set(id, style);
        } else if (style && path.length === 3) {
          const value = wordAttribute(tag, "val");
          if (path[2] === "name" && value) style.namedHeading = builtInHeading(value);
          if (path[2] === "basedOn") style.base = value;
        } else if (style && path.length === 4 && path[2] === "pPr" && path[3] === "outlineLvl") {
          style.heading = outlineHeading(tag);
        }
      },
      close: (path) => {
        if (path.length === 2) style = undefined;
      },
    });
  }
  const resolved = new Map<string, boolean>();
  return (id) => {
    let current = id;
    let heading = false;
    const visited = new Set<string>();
    for (;;) {
      const cached = resolved.get(current);
      if (cached !== undefined) {
        heading = cached;
        break;
      }
      if (visited.has(current)) break;
      const style = styles.get(current);
      // Do not cache arbitrary unknown style IDs from document.xml.
      if (!style) {
        heading = builtInHeading(current);
        break;
      }
      visited.add(current);
      if (style.heading !== undefined) {
        heading = style.heading;
        break;
      }
      if (style.namedHeading || builtInHeading(current)) {
        heading = true;
        break;
      }
      if (!style.base) break;
      current = style.base;
    }
    for (const key of visited) resolved.set(key, heading);
    return heading;
  };
}

function parseDocx(bytes: Uint8Array, chunks: Array<KnowledgeChunk>) {
  const parts = extractWordParts(bytes);
  const isHeadingStyle = readWordHeadings(parts.get(stylesXml));
  const paragraphs: Array<{ text: string; style?: string; heading?: boolean; started: boolean }> =
    [];
  const document = { hasBody: false };
  let ignoredDepth = 0;
  let section: string | undefined;
  const sectionText: Array<string> = [];
  const finishSection = () => {
    appendChunks(chunks, sectionText.join("\n\n"), section === undefined ? {} : { section });
    sectionText.length = 0;
  };
  const emitParagraph = () => {
    const paragraph = paragraphs.at(-1);
    if (!paragraph) return;
    const text = paragraph.text.trim();
    if (!text) return;
    if (!paragraph.started && (paragraph.heading ?? isHeadingStyle(paragraph.style ?? ""))) {
      finishSection();
      section = sectionLabel(text.replace(/\s+/gu, " "));
    }
    paragraph.started = true;
    sectionText.push(text);
    paragraph.text = "";
  };
  readWordXml(parts.get(documentXml)!, "document", {
    open: (tag, path) => {
      const name = path.at(-1);
      if (path.length === 2 && name === "body") {
        if (document.hasBody) invalidDocx();
        document.hasBody = true;
      }
      if (path[1] !== "body" || ignoredDepth) return;
      if (name === "del" || name === "moveFrom") {
        ignoredDepth = path.length;
      } else if (name === "p") {
        emitParagraph();
        paragraphs.push({ text: "", started: false });
      } else {
        const paragraph = paragraphs.at(-1);
        if (!paragraph) return;
        if (path.at(-2) === "pPr" && path.at(-3) === "p") {
          if (name === "pStyle") paragraph.style = wordAttribute(tag, "val");
          if (name === "outlineLvl") paragraph.heading = outlineHeading(tag);
        } else if (path.at(-2) === "r") {
          if (name === "tab") paragraph.text += "\t";
          if (name === "br" || name === "cr") paragraph.text += "\n";
          if (name === "noBreakHyphen") paragraph.text += "\u2011";
        }
      }
    },
    close: (path) => {
      if (ignoredDepth) {
        if (ignoredDepth === path.length) ignoredDepth = 0;
        return;
      }
      if (path[1] === "body" && path.at(-1) === "p") {
        emitParagraph();
        paragraphs.pop();
      }
    },
    text: (text, path) => {
      const paragraph = paragraphs.at(-1);
      if (!ignoredDepth && paragraph && path.at(-1) === "t" && path.at(-2) === "r") {
        paragraph.text += text;
      }
    },
  });
  if (!document.hasBody) invalidDocx();
  finishSection();
}

function atxHeading(line: string): string | undefined {
  const marker = /^ {0,3}#{1,6}(?:[ \t]|$)/u.exec(line);
  if (!marker) return undefined;
  const title = line.slice(marker[0].length).trim();
  let end = title.length;
  while (end > 0 && title[end - 1] === "#") end--;
  if (end < title.length && (end === 0 || /[ \t]/u.test(title[end - 1]))) {
    return title.slice(0, end).trimEnd();
  }
  return title;
}

function parseMarkdown(bytes: Uint8Array, chunks: Array<KnowledgeChunk>, page?: number) {
  let source = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n?/gu, "\n");
  const location = page === undefined ? {} : { page };
  if (page !== undefined) {
    // Ignore image links generated by rhwp; the temporary assets are not indexed or published.
    source = source.replace(/!\[image \d+\]\(source_assets\/source_p\d+_img\d+\.\w+\)/gu, "");
  }
  // oxlint-disable-next-line eslint/no-control-regex -- Markdown permits tabs and line feeds, but not other C0 controls.
  if (/[\u0000-\u0008\u000b-\u001f]/u.test(source)) {
    throw new KnowledgeParseError("invalid_markdown");
  }
  let section: string | undefined;
  let sectionStart = 0;
  let fence: string | undefined;
  let previousStart = 0;
  let previousTitle: string | undefined;
  const startSection = (start: number, title: string) => {
    appendChunks(
      chunks,
      source.slice(sectionStart, start),
      section === undefined ? location : { ...location, section },
    );
    sectionStart = start;
    section = title ? sectionLabel(title) : undefined;
  };
  for (let start = 0; start < source.length;) {
    const newline = source.indexOf("\n", start);
    const end = newline === -1 ? source.length : newline;
    const line = source.slice(start, end);
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line);
    if (fence) {
      if (
        marker &&
        marker[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !line.slice(marker[0].length).trim()
      ) {
        fence = undefined;
      }
    } else if (marker && (marker[1][0] === "~" || !line.slice(marker[0].length).includes("`"))) {
      fence = marker[1];
      previousTitle = undefined;
    } else {
      const heading = atxHeading(line);
      if (heading !== undefined) {
        startSection(start, heading);
        previousTitle = undefined;
      } else if (previousTitle && /^ {0,3}(?:=+|-+)[ \t]*$/u.test(line)) {
        startSection(previousStart, previousTitle);
        previousTitle = undefined;
      } else {
        // A standalone plain paragraph line can be a Setext heading, but
        // indentation, lists, quotes and thematic-break lines are not titles.
        previousTitle =
          /^ {0,3}(?![ \t#>~`]|[-+*](?:[ \t]|$)|\d{1,9}[.)][ \t]|[-=*]{3,}[ \t]*$)\S/u.test(line)
            ? line.trim()
            : undefined;
        previousStart = start;
      }
    }
    start = end + 1;
  }
  appendChunks(
    chunks,
    source.slice(sectionStart),
    section === undefined ? location : { ...location, section },
  );
}

async function parseHwp(bytes: Uint8Array, chunks: Array<KnowledgeChunk>) {
  if (!HWP_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw new KnowledgeParseError("invalid_hwp");
  }
  const dir = await mkdtemp(join(tmpdir(), "mindoc-hwp-"));
  try {
    await writeFile(join(dir, "source.hwp"), bytes);
    let stdout: string;
    try {
      ({ stdout } = await runRhwp(
        "rhwp",
        ["export-markdown", "source.hwp", "-o", "out", "--json"],
        {
          cwd: dir,
          // Do not give the document converter access to deployment secrets via its environment.
          // eslint-disable-next-line @convex-dev/no-process-env -- The child process needs the host executable search path.
          env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: dir },
          timeout: HWP_DEADLINE_MS,
          maxBuffer: 128 * 1024,
          killSignal: "SIGKILL",
        },
      ));
    } catch (error) {
      const failure = error as NodeJS.ErrnoException & { killed?: boolean };
      if (failure.code === "ENOENT") throw new KnowledgeParseError("hwp_converter_unavailable");
      if (failure.killed || failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
        throw new KnowledgeParseError("hwp_too_complex");
      }
      throw error;
    }

    const manifest = JSON.parse(stdout);
    const count = manifest.pageCount;
    if (Number.isSafeInteger(count) && count > MAX_HWP_PAGES) {
      throw new KnowledgeParseError("hwp_too_complex");
    }
    if (
      manifest.schemaVersion !== "1.0" ||
      manifest.format !== "markdown" ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      manifest.renderedCount !== count ||
      !Array.isArray(manifest.pages) ||
      manifest.pages.length !== count
    ) {
      throw new KnowledgeParseError("invalid_hwp");
    }
    let remaining = MAX_HWP_MARKDOWN_BYTES;
    for (let index = 0; index < count; index++) {
      const entry = manifest.pages[index];
      const filename =
        count === 1 ? "source.md" : `source_${String(index + 1).padStart(3, "0")}.md`;
      if (entry.page !== index || entry.path !== `out/${filename}`) {
        throw new KnowledgeParseError("invalid_hwp");
      }
      const output = join(dir, "out", filename);
      const file = await stat(output);
      if (!file.isFile() || file.size !== entry.bytes) throw new KnowledgeParseError("invalid_hwp");
      remaining -= file.size;
      if (remaining < 0) throw new KnowledgeParseError("hwp_too_complex");
      parseMarkdown(await readFile(output), chunks, index + 1);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const invalidFormat = {
  pdf: "invalid_pdf",
  docx: "invalid_docx",
  hwp: "invalid_hwp",
  markdown: "invalid_markdown",
} as const;

export async function parseKnowledgeDocument(
  format: KnowledgeFileFormat,
  bytes: Uint8Array,
): Promise<Array<KnowledgeChunk>> {
  if (bytes.byteLength > MAX_KNOWLEDGE_FILE_BYTES) throw new KnowledgeParseError("file_too_large");
  if (!bytes.byteLength) throw new KnowledgeParseError("no_text");
  const chunks: Array<KnowledgeChunk> = [];
  try {
    switch (format) {
      case "pdf":
        await parsePdf(bytes, chunks);
        break;
      case "docx":
        parseDocx(bytes, chunks);
        break;
      case "hwp":
        await parseHwp(bytes, chunks);
        break;
      case "markdown":
        parseMarkdown(bytes, chunks);
        break;
    }
  } catch (error) {
    if (error instanceof KnowledgeParseError) throw error;
    throw new KnowledgeParseError(invalidFormat[format]);
  }
  if (chunks.length === 0) throw new KnowledgeParseError("no_text");
  return chunks;
}
