import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalQuery, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { MAX_PROMPT_LENGTH } from "./chatConfig";
import {
  readableCollection,
  readableCollections,
  readableVersion,
  viewer,
} from "./knowledgeAccess";
import { MAX_KNOWLEDGE_CHUNKS } from "./knowledgeConfig";
import schema, { knowledgeChunkContent, knowledgeFormat } from "./schema";

const MAX_PAGE_SIZE = 100;
const MAX_PAGE_ROWS = 2 * MAX_PAGE_SIZE;
const MAX_FIND_LENGTH = 256;
const MAX_FIND_RESULTS = 20;
const MAX_LEXICAL_CANDIDATES = 32;
const MAX_LEXICAL_TITLE_CANDIDATES = 8;
const MAX_HYDRATE_CANDIDATES = 64;
const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024;
const MAX_SEARCH_TERMS = 16;
const MAX_TERM_BYTES_EXCLUSIVE = 32;
const textEncoder = new TextEncoder();
const questionWords: Record<string, true> = {
  a: true,
  an: true,
  am: true,
  are: true,
  be: true,
  can: true,
  could: true,
  do: true,
  does: true,
  for: true,
  how: true,
  i: true,
  in: true,
  is: true,
  me: true,
  my: true,
  of: true,
  on: true,
  or: true,
  please: true,
  should: true,
  the: true,
  to: true,
  was: true,
  we: true,
  what: true,
  when: true,
  where: true,
  which: true,
  who: true,
  with: true,
  would: true,
  you: true,
};

const documentSummary = v.object({
  _id: v.id("knowledgeDocuments"),
  title: v.string(),
  number: v.number(),
  effectiveDate: v.optional(v.string()),
});
const versionSummary = schema
  .doc("knowledgeVersions")
  .pick("_id", "number", "filename", "format", "effectiveDate");
const preview = v.object({
  _id: v.id("knowledgeDocuments"),
  title: v.string(),
  collection: v.object({ _id: v.id("knowledgeCollections"), name: v.string() }),
  version: versionSummary,
  currentVersion: versionSummary.pick("_id", "number"),
  chunks: v.array(knowledgeChunkContent.extend({ _id: v.id("knowledgeChunks") })),
});
const downloadTargetResult = versionSummary.pick("filename", "format").extend({
  storageId: v.id("_storage"),
});
const downloadResult = v.object({
  filename: v.string(),
  format: knowledgeFormat,
  bytes: v.bytes(),
});
const scope = { userId: v.id("users"), collectionId: v.id("knowledgeCollections") };
const evidence = v.object({
  chunkId: v.id("knowledgeChunks"),
  documentId: v.id("knowledgeDocuments"),
  versionId: v.id("knowledgeVersions"),
  text: v.string(),
  title: v.string(),
  number: v.number(),
  effectiveDate: v.optional(v.string()),
  page: v.optional(v.number()),
  section: v.optional(v.string()),
});

export type KnowledgeEvidence = Infer<typeof evidence>;

type Document = Doc<"knowledgeDocuments">;
type Version = Doc<"knowledgeVersions">;
type Chunk = Doc<"knowledgeChunks">;
type Publication = { document: Document; version: Version };

function searchTerms(text: string, isQuestion = false) {
  // Convex analyzes Unicode alphanumeric runs, drops long UTF-8 terms, and
  // treats only the last query term as a prefix. Preserve term order.
  const terms = new Map<string, string>();
  for (const [term] of text.normalize("NFC").matchAll(/[\p{L}\p{N}]+/gu)) {
    const key = term.toLowerCase();
    if (terms.has(key) || (isQuestion && Object.hasOwn(questionWords, key))) continue;
    if (
      term.length >= MAX_TERM_BYTES_EXCLUSIVE ||
      textEncoder.encode(term).length >= MAX_TERM_BYTES_EXCLUSIVE
    )
      continue;
    terms.set(key, term);
    if (terms.size === MAX_SEARCH_TERMS) break;
  }
  return [...terms.values()].join(" ");
}

async function publishedVersion(ctx: QueryCtx, document: Document) {
  if (!document.searchable || !document.publishedVersionId) return null;
  const version = await ctx.db.get("knowledgeVersions", document.publishedVersionId);
  return version?.status === "ready" &&
    version.documentId === document._id &&
    version.publicationEpoch === document.publicationEpoch
    ? version
    : null;
}

// Call only after authorizing the collection. Multiple hits from one document
// share its current pointer and version lookup in this query transaction.
function publicationLoader(ctx: QueryCtx, collectionId: Id<"knowledgeCollections">) {
  const cache = new Map<Id<"knowledgeDocuments">, Promise<Publication | null>>();
  return (id: Id<"knowledgeDocuments">, existing?: Document) => {
    let result = cache.get(id);
    if (!result) {
      result = (async () => {
        const document = existing ?? (await ctx.db.get("knowledgeDocuments", id));
        if (document?.collectionId !== collectionId) return null;
        const version = await publishedVersion(ctx, document);
        return version ? { document, version } : null;
      })();
      cache.set(id, result);
    }
    return result;
  };
}

function chunkIsActive(chunk: Chunk, collectionId: Id<"knowledgeCollections">) {
  return chunk.active && chunk.collectionId === collectionId;
}

function matchingTitles(
  ctx: QueryCtx,
  collectionId: Id<"knowledgeCollections">,
  text: string,
  limit: number,
) {
  return ctx.db
    .query("knowledgeDocuments")
    .withSearchIndex("search_title", (q) =>
      q.search("title", text).eq("collectionId", collectionId).eq("searchable", true),
    )
    .take(limit);
}

function matchingChunks(ctx: QueryCtx, collectionId: Id<"knowledgeCollections">, text: string) {
  return ctx.db
    .query("knowledgeChunks")
    .withSearchIndex("search_text", (q) =>
      q.search("searchText", text).eq("collectionId", collectionId).eq("active", true),
    )
    .take(MAX_LEXICAL_CANDIDATES);
}

function summary({ document, version }: Publication) {
  return {
    _id: document._id,
    title: document.title,
    number: version.number,
    effectiveDate: version.effectiveDate,
  };
}

export const browse = query({
  args: { collectionId: v.id("knowledgeCollections"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(documentSummary),
  handler: async (ctx, { collectionId, paginationOpts }) => {
    if (!(await readableCollection(ctx, await viewer(ctx), collectionId))) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const { numItems, maximumRowsRead, maximumBytesRead } = paginationOpts;
    if (!Number.isSafeInteger(numItems) || numItems < 1 || numItems > MAX_PAGE_SIZE) {
      throw new ConvexError(`Page size must be between 1 and ${MAX_PAGE_SIZE}.`);
    }
    if (
      (maximumRowsRead !== undefined &&
        (!Number.isSafeInteger(maximumRowsRead) || maximumRowsRead < 1)) ||
      (maximumBytesRead !== undefined &&
        (!Number.isSafeInteger(maximumBytesRead) || maximumBytesRead < 1))
    ) {
      throw new ConvexError("Invalid page read limit.");
    }
    const page = await ctx.db
      .query("knowledgeDocuments")
      .withIndex("by_collectionId_and_searchable_and_updatedAt", (q) =>
        q.eq("collectionId", collectionId).eq("searchable", true),
      )
      .order("desc")
      .paginate({
        ...paginationOpts,
        maximumRowsRead: Math.min(maximumRowsRead ?? MAX_PAGE_ROWS, MAX_PAGE_ROWS),
      });
    const published = await Promise.all(
      page.page.map(async (document) => {
        const version = await publishedVersion(ctx, document);
        return version ? summary({ document, version }) : null;
      }),
    );
    return { ...page, page: published.filter((row) => row !== null) };
  },
});

export const find = query({
  args: { collectionId: v.id("knowledgeCollections"), text: v.string() },
  returns: v.array(documentSummary),
  handler: async (ctx, { collectionId, text }) => {
    if (text.length > MAX_FIND_LENGTH) return [];
    const terms = searchTerms(text);
    if (!terms || !(await readableCollection(ctx, await viewer(ctx), collectionId))) return [];

    const [titles, chunks] = await Promise.all([
      matchingTitles(ctx, collectionId, terms, MAX_LEXICAL_CANDIDATES),
      matchingChunks(ctx, collectionId, terms),
    ]);
    const load = publicationLoader(ctx, collectionId);
    const [titleHits, bodyHits] = await Promise.all([
      Promise.all(titles.map((document) => load(document._id, document))),
      Promise.all(
        chunks.map(async (chunk) => {
          const row = await load(chunk.documentId);
          return row?.version._id === chunk.versionId ? row : null;
        }),
      ),
    ]);

    // Alternate independent ranks, letting each index nominate documents even
    // when the other has enough candidates to fill the entire result set.
    const results = new Map<Id<"knowledgeDocuments">, Infer<typeof documentSummary>>();
    let bodyRank = 0;
    for (
      let titleRank = 0;
      results.size < MAX_FIND_RESULTS &&
      (titleRank < titleHits.length || bodyRank < bodyHits.length);
      titleRank++
    ) {
      const title = titleHits[titleRank];
      if (title && !results.has(title.document._id))
        results.set(title.document._id, summary(title));
      if (results.size === MAX_FIND_RESULTS) break;
      while (bodyRank < bodyHits.length) {
        const body = bodyHits[bodyRank++];
        if (!body || results.has(body.document._id)) continue;
        results.set(body.document._id, summary(body));
        break;
      }
    }
    return [...results.values()];
  },
});

async function readableDocumentVersion(ctx: QueryCtx, documentId: string, versionId?: string) {
  const user = await viewer(ctx);
  const id = ctx.db.normalizeId("knowledgeDocuments", documentId);
  if (!user?.knowledgeRole || !id) return null;
  const requested =
    versionId === undefined
      ? (await ctx.db.get("knowledgeDocuments", id))?.publishedVersionId
      : ctx.db.normalizeId("knowledgeVersions", versionId);
  if (!requested) return null;

  const source = await readableVersion(ctx, user, requested);
  if (!source || source.document._id !== id || !source.document.searchable) return null;
  const current =
    source.document.publishedVersionId === requested
      ? source.version
      : await publishedVersion(ctx, source.document);
  return current ? { ...source, current } : null;
}

export const detail = query({
  args: { documentId: v.string(), versionId: v.optional(v.string()) },
  returns: v.union(v.null(), preview),
  handler: async (ctx, { documentId, versionId }) => {
    const source = await readableDocumentVersion(ctx, documentId, versionId);
    if (!source) return null;
    const { document, collection, version, current } = source;
    const chunks = await ctx.db
      .query("knowledgeChunks")
      .withIndex("by_versionId_and_ordinal", (q) => q.eq("versionId", version._id))
      .take(MAX_KNOWLEDGE_CHUNKS + 1);
    if (chunks.length > MAX_KNOWLEDGE_CHUNKS) return null;
    return {
      _id: document._id,
      title: document.title,
      collection: { _id: collection._id, name: collection.name },
      version: {
        _id: version._id,
        number: version.number,
        filename: version.filename,
        format: version.format,
        effectiveDate: version.effectiveDate,
      },
      currentVersion: { _id: current._id, number: current.number },
      chunks: chunks
        .filter(
          (chunk) => chunk.documentId === document._id && chunk.collectionId === collection._id,
        )
        .map(({ _id, ordinal, text, page, section }) => ({ _id, ordinal, text, page, section })),
    };
  },
});

const downloadArgs = { documentId: v.string(), versionId: v.string() };

export const downloadTarget = internalQuery({
  args: downloadArgs,
  returns: v.union(v.null(), downloadTargetResult),
  handler: async (ctx, { documentId, versionId }) => {
    const source = await readableDocumentVersion(ctx, documentId, versionId);
    if (!source) return null;
    const { filename, format, storageId } = source.version;
    return { filename, format, storageId };
  },
});

export const download = action({
  args: downloadArgs,
  returns: downloadResult,
  handler: async (ctx, args): Promise<Infer<typeof downloadResult>> => {
    const target: Infer<typeof downloadTargetResult> | null = await ctx.runQuery(
      internal.knowledgeSearch.downloadTarget,
      args,
    );
    if (!target) throw new ConvexError("Knowledge document not available.");

    let bytes: ArrayBuffer;
    try {
      const blob = await ctx.storage.get(target.storageId);
      if (!blob || blob.size === 0 || blob.size > MAX_DOWNLOAD_BYTES) {
        throw new Error("Invalid stored file.");
      }
      bytes = await blob.arrayBuffer();
    } catch {
      throw new ConvexError("Knowledge document not available.");
    }

    const current: Infer<typeof downloadTargetResult> | null = await ctx.runQuery(
      internal.knowledgeSearch.downloadTarget,
      args,
    );
    if (!current || current.storageId !== target.storageId) {
      throw new ConvexError("Knowledge document not available.");
    }
    return { filename: current.filename, format: current.format, bytes };
  },
});

async function retrievalCollection(
  ctx: QueryCtx,
  userId: Id<"users">,
  collectionId: Id<"knowledgeCollections">,
) {
  // Retrieval is internal and can run from a scheduled job without a session.
  // Its caller passes the checked thread owner's ID, not a client argument.
  return readableCollection(ctx, await ctx.db.get("users", userId), collectionId);
}

export const canRetrieve = internalQuery({
  args: scope,
  returns: v.boolean(),
  handler: async (ctx, { userId, collectionId }) =>
    (await retrievalCollection(ctx, userId, collectionId)) !== null,
});

export const retrievalCollections = internalQuery({
  args: { userId: v.id("users") },
  returns: v.array(v.id("knowledgeCollections")),
  handler: async (ctx, { userId }) =>
    (await readableCollections(ctx, await ctx.db.get("users", userId))).map(({ _id }) => _id),
});

export const lexical = internalQuery({
  args: { ...scope, question: v.string() },
  returns: v.union(v.null(), v.array(v.id("knowledgeChunks"))),
  handler: async (ctx, { userId, collectionId, question }) => {
    if (!(await retrievalCollection(ctx, userId, collectionId))) return null;
    if (question.length > MAX_PROMPT_LENGTH) return [];
    const terms = searchTerms(question, true);
    if (!terms) return [];
    const [chunks, titles] = await Promise.all([
      matchingChunks(ctx, collectionId, terms),
      matchingTitles(ctx, collectionId, terms, MAX_LEXICAL_TITLE_CANDIDATES),
    ]);
    const bodyDocuments = new Set(chunks.map(({ documentId }) => documentId));
    // If only the title matched, use the opening passage as evidence. Prefer an
    // actual matching passage when the same document also appears in body search.
    const titleChunks = await Promise.all(
      titles.map(async (document) => {
        if (bodyDocuments.has(document._id)) return null;
        const version = await publishedVersion(ctx, document);
        if (!version) return null;
        return ctx.db
          .query("knowledgeChunks")
          .withIndex("by_versionId_and_ordinal", (q) => q.eq("versionId", version._id))
          .first();
      }),
    );
    const ids: Array<Id<"knowledgeChunks">> = [];
    for (let rank = 0; ids.length < MAX_LEXICAL_CANDIDATES; rank++) {
      if (rank >= chunks.length && rank >= titleChunks.length) break;
      const body = chunks.at(rank);
      if (body) ids.push(body._id);
      const title = titleChunks.at(rank);
      if (title && ids.length < MAX_LEXICAL_CANDIDATES) ids.push(title._id);
    }
    return ids;
  },
});

export const hydrate = internalQuery({
  args: { ...scope, chunkIds: v.array(v.id("knowledgeChunks")) },
  returns: v.array(evidence),
  handler: async (ctx, { userId, collectionId, chunkIds }) => {
    if (!(await retrievalCollection(ctx, userId, collectionId))) return [];
    const load = publicationLoader(ctx, collectionId);
    const rows = await Promise.all(
      [...new Set(chunkIds.slice(0, MAX_HYDRATE_CANDIDATES))].map(async (id) => {
        const chunk = await ctx.db.get("knowledgeChunks", id);
        if (!chunk || !chunkIsActive(chunk, collectionId)) return null;
        const row = await load(chunk.documentId);
        if (!row || row.version._id !== chunk.versionId) return null;
        return {
          chunkId: chunk._id,
          documentId: row.document._id,
          versionId: row.version._id,
          text: chunk.text,
          title: row.document.title,
          number: row.version.number,
          effectiveDate: row.version.effectiveDate,
          page: chunk.page,
          section: chunk.section,
        };
      }),
    );
    return rows.filter((row) => row !== null);
  },
});

export const hydrateAcrossCollections = internalQuery({
  args: { userId: v.id("users"), chunkIds: v.array(v.id("knowledgeChunks")) },
  returns: v.array(evidence),
  handler: async (ctx, { userId, chunkIds }): Promise<Array<KnowledgeEvidence>> => {
    const ids = [...new Set(chunkIds.slice(0, MAX_HYDRATE_CANDIDATES))];
    const chunks = await Promise.all(ids.map((id) => ctx.db.get("knowledgeChunks", id)));
    const byCollection = new Map<Id<"knowledgeCollections">, Array<Id<"knowledgeChunks">>>();
    for (const chunk of chunks) {
      if (!chunk?.active) continue;
      const bucket = byCollection.get(chunk.collectionId);
      if (bucket) bucket.push(chunk._id);
      else byCollection.set(chunk.collectionId, [chunk._id]);
    }
    const groups: Array<Array<KnowledgeEvidence>> = await Promise.all(
      [...byCollection].map(([collectionId, collectionChunkIds]) =>
        ctx.runQuery(internal.knowledgeSearch.hydrate, {
          userId,
          collectionId,
          chunkIds: collectionChunkIds,
        }),
      ),
    );
    const byId = new Map(groups.flat().map((hit) => [hit.chunkId, hit]));
    return ids.flatMap((id) => {
      const hit = byId.get(id);
      return hit ? [hit] : [];
    });
  },
});
