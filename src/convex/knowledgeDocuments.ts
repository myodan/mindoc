import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import type { SystemDataModel } from "convex/server";
import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { MAX_FILE_BYTES } from "./attachmentConfig";
import { readableCollection, requireAdmin, writeKnowledgeAudit } from "./knowledgeAccess";
import { KNOWLEDGE_EMBEDDING_DIMENSIONS, MAX_KNOWLEDGE_CHUNKS } from "./knowledgeConfig";
import { addKnowledgeRagEntry, deleteKnowledgeRagEntry } from "./knowledgeRag";
import schema, { knowledgeChunkContent, knowledgeFormat } from "./schema";

// Match the parser's output limits without importing its Node-only dependencies.
const MAX_CHUNK_CODE_UNITS = 2400;
const MAX_SECTION_CODE_UNITS = 401;
const MAX_PDF_PAGES = 160;
const MAX_PAGE_SIZE = 100;
const METRICS_SAMPLE_SIZE = 100;
const AUDIT_SAMPLE_SIZE = 25;
const unsafeNameCharacters = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;

const INDEX_FAILED = "Indexing failed. Try again.";
const SUPERSEDED = "Indexing was canceled when a replacement was uploaded.";
const WITHDRAWN = "Indexing was canceled when the document was withdrawn.";

const versionSummary = schema
  .doc("knowledgeVersions")
  .pick("_id", "number", "filename", "format", "effectiveDate", "status", "error");
const managedRow = v.object({
  _id: v.id("knowledgeDocuments"),
  title: v.string(),
  publishedVersion: v.optional(versionSummary),
  latestVersion: v.optional(versionSummary),
});
const auditRow = schema.doc("knowledgeAudit").omit("_creationTime");
const indexChunk = knowledgeChunkContent.extend({ embedding: v.array(v.float64()) });

type Reader = QueryCtx | MutationCtx;
type Version = Doc<"knowledgeVersions">;
type KnowledgeDocument = Doc<"knowledgeDocuments">;
type JobState = SystemDataModel["_scheduled_functions"]["document"]["state"]["kind"];

function checkedTitle(value: string) {
  const title = value.trim().normalize("NFC");
  if (!title || title.length > 180 || unsafeNameCharacters.test(value)) {
    throw new ConvexError("Enter a valid document title of at most 180 characters.");
  }
  return title;
}

function checkedFile(value: string) {
  const filename = value.trim().normalize("NFC");
  if (
    !filename ||
    filename.length > 180 ||
    unsafeNameCharacters.test(value) ||
    /[<>:"/\\|?*]/u.test(filename)
  ) {
    throw new ConvexError("Invalid filename.");
  }
  const extension = /^.+\.(pdf|docx|hwp|md|markdown)$/iu.exec(filename)?.[1]?.toLowerCase();
  switch (extension) {
    case "pdf":
      return { filename, format: "pdf", mediaType: "application/pdf" } as const;
    case "docx":
      return {
        filename,
        format: "docx",
        mediaType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      } as const;
    case "hwp":
      return { filename, format: "hwp", mediaType: "application/x-hwp" } as const;
    case "md":
    case "markdown":
      return { filename, format: "markdown", mediaType: "text/markdown" } as const;
    default:
      throw new ConvexError("Upload a PDF, DOCX, HWP, or Markdown file.");
  }
}

function checkEffectiveDate(value: string | undefined) {
  if (value === undefined) return;
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u.test(value) || value.startsWith("0000-")) {
    throw new ConvexError("Enter a valid effective date (YYYY-MM-DD).");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ConvexError("Enter a valid effective date (YYYY-MM-DD).");
  }
  if (value > new Date().toISOString().slice(0, 10)) {
    throw new ConvexError("Effective dates cannot be in the future.");
  }
}

function isPending(version: Version) {
  return version.status === "queued" || version.status === "processing";
}

async function jobState(ctx: Reader, version: Version) {
  if (!version.jobId) return undefined;
  return (await ctx.db.system.get("_scheduled_functions", version.jobId))?.state.kind;
}

function isLiveJob(state: JobState | undefined) {
  return state === "pending" || state === "inProgress";
}

function isCurrentPending(document: KnowledgeDocument, version: Version) {
  return (
    document.pendingVersionId === version._id &&
    document.latestVersionId === version._id &&
    document.publicationEpoch === version.publicationEpoch &&
    document._id === version.documentId
  );
}

async function currentPending(ctx: Reader, versionId: Id<"knowledgeVersions">) {
  const version = await ctx.db.get("knowledgeVersions", versionId);
  if (!version || !isPending(version)) return null;
  const document = await ctx.db.get("knowledgeDocuments", version.documentId);
  return document && isCurrentPending(document, version) ? { version, document } : null;
}

async function queueVersion(ctx: MutationCtx, versionId: Id<"knowledgeVersions">): Promise<void> {
  const jobId = await ctx.scheduler.runAfter(0, internal.knowledgeIndex.indexVersion, {
    versionId,
  });
  await ctx.db.patch("knowledgeVersions", versionId, { status: "queued", jobId, error: undefined });
}

async function recordFailure(ctx: MutationCtx, document: KnowledgeDocument) {
  await writeKnowledgeAudit(ctx, {
    kind: "index_failed",
    collectionId: document.collectionId,
    documentId: document._id,
  });
}

async function cancelPending(ctx: MutationCtx, document: KnowledgeDocument, cancellation: string) {
  if (!document.pendingVersionId) return;
  const version = await ctx.db.get("knowledgeVersions", document.pendingVersionId);
  if (!version || !isCurrentPending(document, version) || !isPending(version)) return;
  const state = await jobState(ctx, version);
  if (version.jobId && state === "pending") await ctx.scheduler.cancel(version.jobId);
  const live = isLiveJob(state);
  await ctx.db.patch("knowledgeVersions", version._id, {
    status: "failed",
    error: live ? cancellation : INDEX_FAILED,
    jobId: undefined,
  });
  if (!live) await recordFailure(ctx, document);
}

async function retirePublishedChunks(ctx: MutationCtx, document: KnowledgeDocument) {
  const versionId = document.publishedVersionId;
  if (!versionId) return;
  const version = await ctx.db.get("knowledgeVersions", versionId);
  if (version?.ragEntryId) {
    await deleteKnowledgeRagEntry(ctx, version.ragEntryId);
    await ctx.db.patch("knowledgeVersions", versionId, { ragEntryId: undefined });
  }
  // There is only one active version. Historical versions are already inactive,
  // so retirement never scans or writes across the document's history.
  const chunks = await ctx.db
    .query("knowledgeChunks")
    .withIndex("by_versionId_and_ordinal", (q) => q.eq("versionId", versionId))
    .take(MAX_KNOWLEDGE_CHUNKS + 1);
  if (
    chunks.length > MAX_KNOWLEDGE_CHUNKS ||
    chunks.some(
      (chunk) => chunk.documentId !== document._id || chunk.collectionId !== document.collectionId,
    )
  )
    throw new ConvexError(INDEX_FAILED);
  await Promise.all(
    chunks.map((chunk) => ctx.db.patch("knowledgeChunks", chunk._id, { active: false })),
  );
}

async function summarize(
  ctx: QueryCtx,
  document: KnowledgeDocument,
  versionId?: Id<"knowledgeVersions">,
) {
  if (!versionId) return undefined;
  const version = await ctx.db.get("knowledgeVersions", versionId);
  if (
    !version ||
    version.documentId !== document._id ||
    version.publicationEpoch !== document.publicationEpoch
  ) {
    return undefined;
  }
  const { _id, number, filename, format, effectiveDate, status, error } = version;
  const dead =
    isPending(version) &&
    (!isCurrentPending(document, version) || !isLiveJob(await jobState(ctx, version)));
  return {
    _id,
    number,
    filename,
    format,
    effectiveDate,
    status: dead ? ("failed" as const) : status,
    error: dead ? INDEX_FAILED : error,
  };
}

export const register = mutation({
  args: {
    collectionId: v.id("knowledgeCollections"),
    documentId: v.optional(v.id("knowledgeDocuments")),
    title: v.string(),
    filename: v.string(),
    effectiveDate: v.optional(v.string()),
    bytes: v.bytes(),
  },
  returns: v.id("knowledgeDocuments"),
  handler: async (ctx, args): Promise<Id<"knowledgeDocuments">> => {
    const admin = await requireAdmin(ctx);
    const collection = await readableCollection(ctx, admin, args.collectionId);
    if (!collection) throw new ConvexError("Collection not found.");
    const existing = args.documentId
      ? await ctx.db.get("knowledgeDocuments", args.documentId)
      : null;
    if (args.documentId && existing?.collectionId !== collection._id)
      throw new ConvexError("Document not found.");

    const title = checkedTitle(args.title);
    const { filename, format, mediaType } = checkedFile(args.filename);
    checkEffectiveDate(args.effectiveDate);
    if (args.bytes.byteLength === 0 || args.bytes.byteLength > MAX_FILE_BYTES) {
      throw new ConvexError("Knowledge files must be nonempty and at most 5 MiB.");
    }

    // This mutation accepts bytes, not a caller-supplied storage id or /files
    // record. Its blob, manifest and scheduled job commit together.
    const storageId = await ctx.storage.store(new Blob([args.bytes], { type: mediaType }));
    const now = Date.now();
    const publicationEpoch = existing?.publicationEpoch ?? 0;
    const documentId =
      existing?._id ??
      (await ctx.db.insert("knowledgeDocuments", {
        collectionId: collection._id,
        title,
        searchable: false,
        versionCount: 0,
        publicationEpoch,
        updatedAt: now,
      }));
    const number = (existing?.versionCount ?? 0) + 1;
    if (existing) await cancelPending(ctx, existing, SUPERSEDED);
    const versionId = await ctx.db.insert("knowledgeVersions", {
      documentId,
      number,
      filename,
      format,
      storageId,
      effectiveDate: args.effectiveDate,
      publicationEpoch,
      status: "queued",
    });
    // A replacement leaves the title and previously published version intact
    // until indexing commits the new version in one transaction.
    await ctx.db.patch("knowledgeDocuments", documentId, {
      pendingVersionId: versionId,
      latestVersionId: versionId,
      versionCount: number,
      updatedAt: now,
    });
    await queueVersion(ctx, versionId);
    await writeKnowledgeAudit(ctx, {
      kind: existing ? "document_replaced" : "document_registered",
      actorId: admin._id,
      collectionId: collection._id,
      documentId,
    });
    return documentId;
  },
});

export const managedDocuments = query({
  args: { collectionId: v.id("knowledgeCollections"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(managedRow),
  handler: async (ctx, { collectionId, paginationOpts }) => {
    const admin = await requireAdmin(ctx);
    if (!(await readableCollection(ctx, admin, collectionId)))
      throw new ConvexError("Collection not found.");
    const { numItems, maximumRowsRead } = paginationOpts;
    if (!Number.isSafeInteger(numItems) || numItems < 1 || numItems > MAX_PAGE_SIZE) {
      throw new ConvexError(`Page size must be between 1 and ${MAX_PAGE_SIZE}.`);
    }
    if (
      maximumRowsRead !== undefined &&
      (!Number.isSafeInteger(maximumRowsRead) || maximumRowsRead < 1)
    ) {
      throw new ConvexError("Invalid page read limit.");
    }
    const limit = MAX_PAGE_SIZE * 2;
    const page = await ctx.db
      .query("knowledgeDocuments")
      .withIndex("by_collectionId_and_updatedAt", (q) => q.eq("collectionId", collectionId))
      .order("desc")
      .paginate({ ...paginationOpts, maximumRowsRead: Math.min(maximumRowsRead ?? limit, limit) });
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (document) => {
          const publishedVersion = await summarize(ctx, document, document.publishedVersionId);
          const latestVersion =
            document.publishedVersionId === document.latestVersionId
              ? publishedVersion
              : await summarize(ctx, document, document.latestVersionId);
          return { _id: document._id, title: document.title, publishedVersion, latestVersion };
        }),
      ),
    };
  },
});

export const retry = mutation({
  args: { documentId: v.id("knowledgeDocuments") },
  returns: v.null(),
  handler: async (ctx, { documentId }) => {
    const admin = await requireAdmin(ctx);
    const document = await ctx.db.get("knowledgeDocuments", documentId);
    if (!document || !(await readableCollection(ctx, admin, document.collectionId))) {
      throw new ConvexError("Document not found.");
    }
    const version = document.latestVersionId
      ? await ctx.db.get("knowledgeVersions", document.latestVersionId)
      : null;
    if (
      !version ||
      version.documentId !== documentId ||
      version.publicationEpoch !== document.publicationEpoch ||
      (document.pendingVersionId !== undefined && document.pendingVersionId !== version._id)
    ) {
      throw new ConvexError("There is no failed version to retry.");
    }
    if (version.status !== "failed") {
      if (
        !isPending(version) ||
        !isCurrentPending(document, version) ||
        isLiveJob(await jobState(ctx, version))
      ) {
        throw new ConvexError("There is no failed version to retry.");
      }
      // A platform failure can interrupt the action before it records failure.
      // The query already shows it as failed; record it when the admin retries.
      await recordFailure(ctx, document);
    }
    await ctx.db.patch("knowledgeDocuments", documentId, {
      pendingVersionId: version._id,
      updatedAt: Date.now(),
    });
    await queueVersion(ctx, version._id);
    await writeKnowledgeAudit(ctx, {
      kind: "index_retried",
      actorId: admin._id,
      collectionId: document.collectionId,
      documentId,
    });
    return null;
  },
});

export const withdraw = mutation({
  args: { documentId: v.id("knowledgeDocuments") },
  returns: v.null(),
  handler: async (ctx, { documentId }) => {
    const admin = await requireAdmin(ctx);
    const document = await ctx.db.get("knowledgeDocuments", documentId);
    if (!document || !(await readableCollection(ctx, admin, document.collectionId))) {
      throw new ConvexError("Document not found.");
    }
    await cancelPending(ctx, document, WITHDRAWN);
    await retirePublishedChunks(ctx, document);
    await ctx.db.patch("knowledgeDocuments", documentId, {
      publishedVersionId: undefined,
      pendingVersionId: undefined,
      searchable: false,
      publicationEpoch: document.publicationEpoch + 1,
      updatedAt: Date.now(),
    });
    await writeKnowledgeAudit(ctx, {
      kind: "document_withdrawn",
      actorId: admin._id,
      collectionId: document.collectionId,
      documentId,
    });
    return null;
  },
});

export const metrics = query({
  args: {},
  returns: v.object({
    sampleSize: v.number(),
    grounded: v.number(),
    noEvidence: v.number(),
    failed: v.number(),
    meanDurationMs: v.union(v.number(), v.null()),
    events: v.array(auditRow),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const [answers, audit] = await Promise.all([
      ctx.db
        .query("knowledgeAnswers")
        .withIndex("by_createdAt")
        .order("desc")
        .take(METRICS_SAMPLE_SIZE),
      ctx.db.query("knowledgeAudit").withIndex("by_at").order("desc").take(AUDIT_SAMPLE_SIZE),
    ]);
    let grounded = 0;
    let noEvidence = 0;
    let failed = 0;
    let sampleSize = 0;
    let duration = 0;
    for (const answer of answers) {
      if (answer.outcome === "general") continue;
      sampleSize += 1;
      if (answer.outcome === "grounded") grounded += 1;
      else if (answer.outcome === "no_evidence") noEvidence += 1;
      else failed += 1;
      duration += answer.durationMs;
    }
    return {
      sampleSize,
      grounded,
      noEvidence,
      failed,
      meanDurationMs: sampleSize ? duration / sampleSize : null,
      events: audit.map(
        ({ _id, kind, at, actorId, subjectId, groupId, collectionId, documentId }) => ({
          _id,
          kind,
          at,
          actorId,
          subjectId,
          groupId,
          collectionId,
          documentId,
        }),
      ),
    };
  },
});

export const claimVersion = internalMutation({
  args: { versionId: v.id("knowledgeVersions") },
  returns: v.union(v.null(), v.object({ storageId: v.id("_storage"), format: knowledgeFormat })),
  handler: async (ctx, { versionId }) => {
    const pending = await currentPending(ctx, versionId);
    if (pending?.version.status !== "queued") return null;
    await ctx.db.patch("knowledgeVersions", versionId, { status: "processing" });
    return { storageId: pending.version.storageId, format: pending.version.format };
  },
});

export const versionStillIndexing = internalQuery({
  args: { versionId: v.id("knowledgeVersions") },
  returns: v.boolean(),
  handler: async (ctx, { versionId }) =>
    (await currentPending(ctx, versionId))?.version.status === "processing",
});

export const publishVersion = internalMutation({
  args: { versionId: v.id("knowledgeVersions"), chunks: v.array(indexChunk) },
  returns: v.boolean(),
  handler: async (ctx, { versionId, chunks }) => {
    const pending = await currentPending(ctx, versionId);
    if (pending?.version.status !== "processing") return false;
    if (
      chunks.length === 0 ||
      chunks.length > MAX_KNOWLEDGE_CHUNKS ||
      chunks.some(
        (chunk, ordinal) =>
          chunk.ordinal !== ordinal ||
          chunk.text.length > MAX_CHUNK_CODE_UNITS ||
          !chunk.text.trim() ||
          (chunk.section !== undefined && chunk.section.length > MAX_SECTION_CODE_UNITS) ||
          (chunk.page !== undefined &&
            (!Number.isSafeInteger(chunk.page) || chunk.page < 1 || chunk.page > MAX_PDF_PAGES)) ||
          chunk.embedding.length !== KNOWLEDGE_EMBEDDING_DIMENSIONS ||
          !chunk.embedding.every(Number.isFinite),
      )
    )
      throw new ConvexError(INDEX_FAILED);

    const { document } = pending;
    await retirePublishedChunks(ctx, document);
    const indexed = await Promise.all(
      chunks.map(async ({ embedding, ...chunk }) => {
        const chunkId = await ctx.db.insert("knowledgeChunks", {
          ...chunk,
          collectionId: document.collectionId,
          documentId: document._id,
          versionId,
          active: true,
          searchText: (chunk.section ? `${chunk.section}\n${chunk.text}` : chunk.text).normalize(
            "NFC",
          ),
        });
        return { chunkId, text: chunk.text, embedding };
      }),
    );
    const ragEntryId = await addKnowledgeRagEntry(ctx, document.collectionId, versionId, indexed);
    await ctx.db.patch("knowledgeVersions", versionId, {
      status: "ready",
      ragEntryId,
      error: undefined,
      jobId: undefined,
    });
    await ctx.db.patch("knowledgeDocuments", document._id, {
      publishedVersionId: versionId,
      pendingVersionId: undefined,
      searchable: true,
      updatedAt: Date.now(),
    });
    await writeKnowledgeAudit(ctx, {
      kind: "index_ready",
      collectionId: document.collectionId,
      documentId: document._id,
    });
    return true;
  },
});

export const failVersion = internalMutation({
  args: { versionId: v.id("knowledgeVersions"), error: v.string() },
  returns: v.null(),
  handler: async (ctx, { versionId, error }) => {
    const pending = await currentPending(ctx, versionId);
    if (!pending) return null;
    const { document, version } = pending;
    // If failure is recorded before the job starts, its version ID will be
    // reused on retry; retire the old scheduling slot before allowing that.
    if (version.jobId && (await jobState(ctx, version)) === "pending")
      await ctx.scheduler.cancel(version.jobId);
    // The internal action only supplies fixed parser or operational messages.
    await ctx.db.patch("knowledgeVersions", versionId, {
      status: "failed",
      error,
      jobId: undefined,
    });
    await ctx.db.patch("knowledgeDocuments", document._id, {
      pendingVersionId: undefined,
      updatedAt: Date.now(),
    });
    await recordFailure(ctx, document);
    return null;
  },
});
