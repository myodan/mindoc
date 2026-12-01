"use node";

import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { MAX_KNOWLEDGE_CHUNKS } from "./knowledgeConfig";
import { embedKnowledgeTexts, knowledgeModelConfigured } from "./knowledgeEmbedding";
import {
  KnowledgeParseError,
  MAX_KNOWLEDGE_FILE_BYTES,
  parseKnowledgeDocument,
} from "./knowledgeParser";
import type { KnowledgeFileFormat } from "./knowledgeParser";

const INDEX_FAILED = "Indexing failed. Try again.";
const MODEL_UNCONFIGURED = "OpenAI is not configured for knowledge indexing.";

type IndexTarget = { storageId: Id<"_storage">; format: KnowledgeFileFormat };

export const indexVersion = internalAction({
  args: { versionId: v.id("knowledgeVersions") },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    try {
      const target: IndexTarget | null = await ctx.runMutation(
        internal.knowledgeDocuments.claimVersion,
        args,
      );
      if (!target) return null;
      const source = await ctx.storage.get(target.storageId);
      if (!source) throw new Error(INDEX_FAILED);
      if (source.size > MAX_KNOWLEDGE_FILE_BYTES) throw new KnowledgeParseError("file_too_large");
      const chunks = await parseKnowledgeDocument(
        target.format,
        new Uint8Array(await source.arrayBuffer()),
      );
      if (chunks.length === 0 || chunks.length > MAX_KNOWLEDGE_CHUNKS)
        throw new Error(INDEX_FAILED);

      // Do not send source text after a replacement or withdrawal has already
      // invalidated this job. Publication independently checks again atomically.
      if (!(await ctx.runQuery(internal.knowledgeDocuments.versionStillIndexing, args)))
        return null;
      if (!knowledgeModelConfigured()) {
        await ctx.runMutation(internal.knowledgeDocuments.failVersion, {
          ...args,
          error: MODEL_UNCONFIGURED,
        });
        return null;
      }
      const embeddings = await embedKnowledgeTexts(chunks.map((chunk) => chunk.text));
      await ctx.runMutation(internal.knowledgeDocuments.publishVersion, {
        ...args,
        chunks: chunks.map((chunk, index) => ({ ...chunk, embedding: embeddings[index] })),
      });
    } catch (error) {
      // Recreate the message from the parser's fixed catalog; never forward an
      // error body from storage, the provider, or a database call.
      const message =
        error instanceof KnowledgeParseError
          ? new KnowledgeParseError(error.code).message
          : INDEX_FAILED;
      await ctx.runMutation(internal.knowledgeDocuments.failVersion, { ...args, error: message });
    }
    return null;
  },
});
