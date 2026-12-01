"use node";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { MAX_PROMPT_LENGTH } from "./chatConfig";
import { embedKnowledgeTexts, knowledgeModelConfigured } from "./knowledgeEmbedding";
import { searchKnowledgeRag } from "./knowledgeRag";
import type { KnowledgeRagHit } from "./knowledgeRag";
import type { KnowledgeEvidence } from "./knowledgeSearch";

const COLLECTION_BATCH_SIZE = 8;
const MAX_CANDIDATES_PER_RANK = 32;
const RECIPROCAL_RANK_OFFSET = 60;
const MAX_CONTEXT_CHUNKS = 6;
const MAX_CHUNKS_PER_DOCUMENT = 2;

type ChunkId = Id<"knowledgeChunks">;
type RetrievalInput = {
  userId: Id<"users">;
  collectionId?: Id<"knowledgeCollections">;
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
  signal: AbortSignal,
): Promise<Array<KnowledgeEvidence>> {
  if (question.length > MAX_PROMPT_LENGTH || !/[\p{L}\p{N}]/u.test(question)) return [];
  signal.throwIfAborted();
  const collections = collectionId
    ? [collectionId]
    : await ctx.runQuery(internal.knowledgeSearch.retrievalCollections, { userId });
  const lexical: Array<Array<ChunkId>> = [];
  const semantic: Array<KnowledgeRagHit> = [];
  const useSemantic = knowledgeModelConfigured();
  let vector: Array<number> | undefined;

  for (let offset = 0; offset < collections.length; offset += COLLECTION_BATCH_SIZE) {
    signal.throwIfAborted();
    const matches = await Promise.all(
      collections.slice(offset, offset + COLLECTION_BATCH_SIZE).map(async (id) => ({
        id,
        chunks: await ctx.runQuery(internal.knowledgeSearch.lexical, {
          userId,
          collectionId: id,
          question,
        }),
      })),
    );
    // null means access denied, not merely that there were no keyword hits.
    const allowed = matches.filter(({ chunks }) => chunks !== null);
    for (const { chunks } of allowed) if (chunks?.length) lexical.push(chunks);
    if (!useSemantic || !allowed.length) continue;

    signal.throwIfAborted();
    vector ??= (await embedKnowledgeTexts([question], signal))[0];
    signal.throwIfAborted();
    const queryVector = vector;
    const hits = await Promise.all(
      allowed.map(({ id }) => searchKnowledgeRag(ctx, id, queryVector, MAX_CANDIDATES_PER_RANK)),
    );
    for (const namespaceHits of hits) semantic.push(...namespaceHits);
    semantic.sort((a, b) => b.score - a.score);
    if (semantic.length > MAX_CANDIDATES_PER_RANK) semantic.length = MAX_CANDIDATES_PER_RANK;
  }

  const keywordIds: Array<ChunkId> = [];
  if (lexical.length === 1) {
    keywordIds.push(...lexical[0]);
  } else if (lexical.length > 1) {
    // A collection with many hits cannot take all the keyword slots.
    for (let rank = 0; rank < MAX_CANDIDATES_PER_RANK; rank++) {
      for (const ids of lexical) {
        if (ids[rank]) keywordIds.push(ids[rank]);
        if (keywordIds.length === MAX_CANDIDATES_PER_RANK) break;
      }
      if (keywordIds.length === MAX_CANDIDATES_PER_RANK) break;
    }
  }
  const chunkIds = fuseRanks(
    keywordIds,
    semantic.map(({ chunkId }) => chunkId),
  );
  signal.throwIfAborted();
  if (!chunkIds.length) return [];

  // Reauthorize and verify the publication pointer after search and before any
  // passage is used as evidence. This also excludes retired component hits.
  const candidates = collectionId
    ? await ctx.runQuery(internal.knowledgeSearch.hydrate, { userId, collectionId, chunkIds })
    : await ctx.runQuery(internal.knowledgeSearch.hydrateAcrossCollections, { userId, chunkIds });
  signal.throwIfAborted();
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
