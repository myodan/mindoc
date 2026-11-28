import type { Id } from "./_generated/dataModel";

export type KnowledgeGeneration = {
  userId: Id<"users">;
  collectionId?: Id<"knowledgeCollections">;
  mode?: "auto" | "search";
  previousQuestion?: string;
  skipKnowledge?: boolean;
  question: string;
};

export const MAX_KNOWLEDGE_ANSWER_LENGTH = 6_000;
export const MAX_KNOWLEDGE_ANSWER_SOURCES = 6;

const citationPattern = /\[([0-9]+)\]/g;

export function noKnowledgeEvidence(question: string): string {
  return /\p{Script=Hangul}/u.test(question)
    ? "접근 가능한 자료에서 질문에 답할 만한 근거를 찾지 못했습니다. 문서 제목이나 관련 용어를 넣어 다시 질문해 주세요."
    : "I couldn't find enough evidence in the available sources. Try asking again with a document title or a relevant term.";
}

export function knowledgeCitationOrder(text: string, sourceCount: number): Array<number> | null {
  if (!text.trim() || text.length > MAX_KNOWLEDGE_ANSWER_LENGTH) return null;
  const numbers = new Set<number>();
  for (const [, raw] of text.matchAll(citationPattern)) {
    const number = Number(raw);
    if (number < 1 || number > sourceCount || String(number) !== raw) return null;
    numbers.add(number);
  }
  return [...numbers];
}

export function remapKnowledgeCitations(text: string, sourceNumbers: Array<number>): string {
  const numbered = new Map(sourceNumbers.map((number, index) => [number, index + 1]));
  return text.replace(citationPattern, (_, raw: string) => `[${numbered.get(Number(raw))}]`);
}
