export const DEFAULT_CHAT_MODEL = "gpt-6-luna";

export function isAllowedChatModel(id: string) {
  return id === DEFAULT_CHAT_MODEL || id === "gpt-6.1-terra" || id === "gpt-6.2-sol";
}
export const MAX_PROMPT_LENGTH = 8_000;

export const REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
