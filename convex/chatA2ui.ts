import { z } from "zod3";

export const chatCardCatalogId = "urn:mindoc:a2ui:chat-card:1";
export const chatCardToolName = "show_chat_card";

const line = (limit: number) => z.string().trim().min(1).max(limit);
export const chatCardSchema = z.object({
  title: line(120),
  layout: z.enum(["steps", "list"]),
  items: z.array(z.object({ label: line(120), detail: line(480) }).strict()).min(2).max(8),
}).strict();

type ChatCard = z.infer<typeof chatCardSchema>;

export function createChatCardSurface(card: ChatCard) {
  return {
    version: "1.0" as const,
    createSurface: {
      catalogId: chatCardCatalogId,
      surfaceId: "reply-card",
      components: [{ ...card, id: "root", component: "ChatCard" }],
    },
  };
}

const surfaceSchema = z.object({
  version: z.literal("1.0"),
  createSurface: z.object({
    catalogId: z.literal(chatCardCatalogId),
    surfaceId: z.literal("reply-card"),
    components: z.tuple([chatCardSchema.extend({
      id: z.literal("root"),
      component: z.literal("ChatCard"),
    })]),
  }).strict(),
}).strict();

export function readChatCardSurface(value: unknown) {
  const result = surfaceSchema.safeParse(value);
  return result.success ? result.data : undefined;
}
