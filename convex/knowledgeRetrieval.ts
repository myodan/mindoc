"use node";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { MAX_PROMPT_LENGTH } from "./chatConfig";
import { embedKnowledgeTexts, knowledgeModelConfigured } from "./knowledgeEmbedding";
import type { KnowledgeEvidence } from "./knowledgeSearch";

const MAX_VECTOR_CANDIDATES = 32;
const MIN_VECTOR_SIMILARITY = 0.35;
const RECIPROCAL_RANK_OFFSET = 60;
const MAX_CONTEXT_CHUNKS = 6;
const MAX_CHUNKS_PER_DOCUMENT = 2;

type ChunkId = Id<"knowledgeChunks">;
type RetrievalInput = {
  userId: Id<"users">;
  collectionId: Id<"knowledgeCollections">;
  question: string;
};

function fuseRanks(lexical: Array<ChunkId>, semantic: Array<ChunkId>) {
  const scores = new Map<ChunkId, number>();
  for (const ranked of [lexical, semantic]) {
    for (const [index, id] of ranked.entries()) {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (RECIPROCAL_RANK_OFFSET + index + 1));
    }
  }
  return [...scores.entries()]
    .sort(([idA, scoreA], [idB, scoreB]) => scoreB - scoreA || (idA < idB ? -1 : idA > idB ? 1 : 0))
    .map(([id]) => id);
}

export async function retrieveKnowledge(
  ctx: ActionCtx,
  { userId, collectionId, question }: RetrievalInput,
  abortSignal?: AbortSignal,
): Promise<Array<KnowledgeEvidence>> {
  if (question.length > MAX_PROMPT_LENGTH || !/[\p{L}\p{N}]/u.test(question)) return [];
  abortSignal?.throwIfAborted();

  // The lexical query checks the thread owner's current collection access before
  // searching. Distinguish "no matches" from an ACL denial before using a provider.
  const scope = { userId, collectionId };
  const lexical = await ctx.runQuery(internal.knowledgeSearch.lexical, { ...scope, question });
  if (lexical === null) return [];
  abortSignal?.throwIfAborted();

  let chunkIds = lexical;
  if (knowledgeModelConfigured()) {
    let semantic: Array<ChunkId>;
    try {
      const [vector] = await embedKnowledgeTexts([question], abortSignal);
      abortSignal?.throwIfAborted();
      const matches = await ctx.vectorSearch("knowledgeChunks", "by_embedding", {
        vector,
        limit: MAX_VECTOR_CANDIDATES,
        filter: (q) => q.eq("activeScope", collectionId),
      });
      // The cosine floor only curbs weak vector-only hits; it is not a confidence
      // estimate. Rank fusion avoids comparing lexical scores to vector scores.
      semantic = matches
        .filter(({ _score }) => _score >= MIN_VECTOR_SIMILARITY)
        .map(({ _id }) => _id);
    } catch {
      abortSignal?.throwIfAborted();
      throw new Error("Knowledge retrieval failed.");
    }
    chunkIds = fuseRanks(lexical, semantic);
  }
  abortSignal?.throwIfAborted();
  if (chunkIds.length === 0) return [];

  // Reauthorize and re-check active state and current version in a single
  // transaction, after vector search and before any candidate text reaches the model.
  const candidates = await ctx.runQuery(internal.knowledgeSearch.hydrate, { ...scope, chunkIds });
  abortSignal?.throwIfAborted();
  const selected: Array<KnowledgeEvidence> = [];
  const perDocument = new Map<Id<"knowledgeDocuments">, number>();
  for (const hit of candidates) {
    const count = perDocument.get(hit.documentId) ?? 0;
    if (count >= MAX_CHUNKS_PER_DOCUMENT) continue;
    selected.push(hit);
    if (selected.length === MAX_CONTEXT_CHUNKS) break;
    perDocument.set(hit.documentId, count + 1);
  }
  return selected;
}

export async function retrieveAcrossCollections(
  ctx: ActionCtx,
  userId: Id<"users">,
  question: string,
  signal: AbortSignal,
): Promise<Array<KnowledgeEvidence>> {
  if (question.length > MAX_PROMPT_LENGTH || !/[\p{L}\p{N}]/u.test(question)) return [];
  const collections = await ctx.runQuery(internal.knowledgeSearch.retrievalCollections, { userId });
  if (!collections.length) return [];
  signal.throwIfAborted();
  const [vector] = await embedKnowledgeTexts([question], signal);
  const semantic: Array<{ _id: ChunkId; _score: number }> = [];
  const lexical: Array<Array<ChunkId>> = [];
  for (let index = 0; index < collections.length; index += 8) {
    signal.throwIfAborted();
    const batch = collections.slice(index, index + 8);
    const matches = await Promise.all(
      batch.map(async (collectionId) => ({
        collectionId,
        ids: await ctx.runQuery(internal.knowledgeSearch.lexical, {
          userId,
          collectionId,
          question,
        }),
      })),
    );
    const allowed = matches.flatMap(({ collectionId, ids }) =>
      ids === null ? [] : [collectionId],
    );
    for (const match of matches) {
      if (match.ids?.length) lexical.push(match.ids);
    }
    if (allowed.length)
      semantic.push(
        ...(await ctx.vectorSearch("knowledgeChunks", "by_embedding", {
          vector,
          limit: MAX_VECTOR_CANDIDATES,
          filter: (q) => q.or(...allowed.map((id) => q.eq("activeScope", id))),
        })),
      );
  }
  const keywordIds: Array<ChunkId> = [];
  for (let rank = 0; rank < MAX_VECTOR_CANDIDATES; rank++) {
    for (const ids of lexical) {
      if (ids[rank]) keywordIds.push(ids[rank]);
    }
  }
  const ranked = fuseRanks(
    keywordIds,
    semantic
      .filter(({ _score }) => _score >= MIN_VECTOR_SIMILARITY)
      .sort((a, b) => b._score - a._score)
      .slice(0, MAX_VECTOR_CANDIDATES)
      .map(({ _id }) => _id),
  );
  signal.throwIfAborted();
  const candidates = await ctx.runQuery(internal.knowledgeSearch.hydrateAcrossCollections, {
    userId,
    chunkIds: ranked.slice(0, MAX_VECTOR_CANDIDATES),
  });
  const selected: Array<KnowledgeEvidence> = [];
  const counts = new Map<Id<"knowledgeDocuments">, number>();
  for (const hit of candidates) {
    const count = counts.get(hit.documentId) ?? 0;
    if (count >= MAX_CHUNKS_PER_DOCUMENT) continue;
    selected.push(hit);
    if (selected.length === MAX_CONTEXT_CHUNKS) break;
    counts.set(hit.documentId, count + 1);
  }
  return selected;
}
