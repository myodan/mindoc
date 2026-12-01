import { openai } from "@ai-sdk/openai";
import { RAG } from "@convex-dev/rag";
import type { EntryId } from "@convex-dev/rag";

import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx, MutationCtx } from "./_generated/server";
import { KNOWLEDGE_EMBEDDING_DIMENSIONS, KNOWLEDGE_EMBEDDING_MODEL } from "./knowledgeConfig";

const rag = new RAG(components.rag, {
  embeddingDimension: KNOWLEDGE_EMBEDDING_DIMENSIONS,
  // Embeddings are supplied by the existing provider path; the component uses the model ID.
  textEmbeddingModel: openai.embedding(KNOWLEDGE_EMBEDDING_MODEL),
});

type IndexedPassage = {
  chunkId: Id<"knowledgeChunks">;
  text: string;
  embedding: Array<number>;
};

export type KnowledgeRagHit = { chunkId: Id<"knowledgeChunks">; score: number };

export async function addKnowledgeRagEntry(
  ctx: MutationCtx,
  collectionId: Id<"knowledgeCollections">,
  versionId: Id<"knowledgeVersions">,
  passages: Array<IndexedPassage>,
) {
  const { entryId, status } = await rag.add(ctx, {
    namespace: collectionId,
    key: versionId,
    chunks: passages.map(({ chunkId, text, embedding }) => ({
      text,
      embedding,
      metadata: { chunkId },
    })),
  });
  if (status !== "ready") throw new Error("Knowledge RAG entry is not ready.");
  return entryId;
}

export async function deleteKnowledgeRagEntry(ctx: MutationCtx, entryId: string) {
  await rag.deleteAsync(ctx, { entryId: entryId as EntryId });
}

export async function searchKnowledgeRag(
  ctx: ActionCtx,
  collectionId: Id<"knowledgeCollections">,
  embedding: Array<number>,
  limit: number,
): Promise<Array<KnowledgeRagHit>> {
  // Use structured hits only. The app rechecks access and loads the canonical
  // citation text instead of sending the component's formatted text to the model.
  const { results } = await ctx.runAction(components.rag.search.search, {
    namespace: collectionId,
    modelId: KNOWLEDGE_EMBEDDING_MODEL,
    embedding,
    filters: [],
    limit,
    vectorScoreThreshold: 0.35,
  });
  return results.flatMap(({ content, score }) => {
    const chunkId = content[0]?.metadata?.chunkId;
    return typeof chunkId === "string"
      ? [{ chunkId: chunkId as Id<"knowledgeChunks">, score }]
      : [];
  });
}
