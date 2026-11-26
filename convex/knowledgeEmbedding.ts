"use node";

import { env } from "./_generated/server";
import { knowledgeEmbeddingDimensions } from "./schema";

const MODEL = "text-embedding-3-small";
const MAX_INPUT_BYTES = 8192;
// In the worst case each UTF-8 byte is a token. At 32 inputs the request
// stays below OpenAI's 300,000-token aggregate embedding limit.
const BATCH_SIZE = 32;
const MAX_INPUTS = 160;
const EMBEDDING_TIMEOUT_MS = 60_000;
const EMBEDDING_FAILURE = "Could not generate knowledge embeddings.";

const utf8Encoder = new TextEncoder();
const inputByteBuffer = new Uint8Array(MAX_INPUT_BYTES);

export function knowledgeModelConfigured(): boolean {
  return env.KNOWLEDGE_MODEL_ENABLED === "true" && Boolean(env.OPENAI_API_KEY?.trim());
}

export async function embedKnowledgeTexts(
  texts: Array<string>,
  abortSignal?: AbortSignal,
): Promise<Array<Array<number>>> {
  if (texts.length === 0) return [];
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (env.KNOWLEDGE_MODEL_ENABLED !== "true" || !apiKey) {
    throw new Error("Knowledge model access is disabled or not configured.");
  }
  if (
    texts.length > MAX_INPUTS ||
    // A partial read means the UTF-8 encoding did not fit the byte budget.
    texts.some(
      (text) => utf8Encoder.encodeInto(text, inputByteBuffer).read !== text.length || !text.trim(),
    )
  )
    throw new Error(EMBEDDING_FAILURE);

  try {
    const baseUrl = (env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(
      /\/+$/,
      "",
    );
    const url = new URL(`${baseUrl}/embeddings`);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error(EMBEDDING_FAILURE);
    }
    const deadline = AbortSignal.timeout(EMBEDDING_TIMEOUT_MS);
    const signal = abortSignal ? AbortSignal.any([deadline, abortSignal]) : deadline;
    const embeddings: Array<Array<number>> = new Array(texts.length);
    for (let offset = 0; offset < texts.length; offset += BATCH_SIZE) {
      const input = texts.slice(offset, offset + BATCH_SIZE);
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          input,
          dimensions: knowledgeEmbeddingDimensions,
          encoding_format: "float",
        }),
        // Document text must not be forwarded to a different destination.
        redirect: "error",
        signal,
      });
      if (!response.ok) throw new Error(EMBEDDING_FAILURE);
      const body: unknown = await response.json();
      if (
        !body ||
        typeof body !== "object" ||
        !("data" in body) ||
        !Array.isArray(body.data) ||
        body.data.length !== input.length
      ) {
        throw new Error(EMBEDDING_FAILURE);
      }
      for (const item of body.data as Array<unknown>) {
        if (!item || typeof item !== "object" || !("index" in item) || !("embedding" in item)) {
          throw new Error(EMBEDDING_FAILURE);
        }
        const { index, embedding } = item;
        if (
          typeof index !== "number" ||
          !Number.isSafeInteger(index) ||
          index < 0 ||
          index >= input.length ||
          embeddings[offset + index] ||
          !Array.isArray(embedding) ||
          embedding.length !== knowledgeEmbeddingDimensions ||
          !embedding.every(
            (component: unknown) => typeof component === "number" && Number.isFinite(component),
          )
        ) {
          throw new Error(EMBEDDING_FAILURE);
        }
        // Match the provider's explicit input index, not the response order.
        embeddings[offset + index] = embedding;
      }
    }
    return embeddings;
  } catch {
    // Never propagate provider errors, response bodies, URLs, or request text.
    throw new Error(EMBEDDING_FAILURE);
  }
}
