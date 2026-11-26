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
