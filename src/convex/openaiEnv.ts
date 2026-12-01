"use node";

import type { env } from "./_generated/server";

type OpenAIEnvKey = keyof Pick<typeof env, "OPENAI_API_KEY" | "OPENAI_BASE_URL">;

export function readOpenAIEnv(key: OpenAIEnvKey): string | undefined {
  // Convex replaces process.env between Node action invocations; the generated alias can go stale.
  // eslint-disable-next-line @convex-dev/no-process-env -- https://github.com/convex/convex-backend/issues/639
  return process.env[key]?.trim();
}
