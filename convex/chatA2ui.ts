import { z } from "zod";

export const chatA2uiToolName = "show_a2ui";
const legacyCardToolName = "show_chat_card";
const legacyCardCatalogId = "urn:mindoc:a2ui:chat-card:1";

const line = (limit: number) => z.string().trim().min(1).max(limit);
const legacyCardSchema = z
  .object({
    title: line(120),
    layout: z.enum(["steps", "list"]),
    items: z
      .array(z.object({ label: line(120), detail: line(480) }).strict())
      .min(2)
      .max(8),
  })
  .strict();

// Keep the protocol batch as JSON: Convex object keys are stricter than A2UI data-model keys.
export const chatA2uiReplySchema = z
  .object({
    summary: line(4000).describe(
      "A plain-text equivalent of the UI for copying and text fallback.",
    ),
    messagesJson: z
      .string()
      .min(2)
      .max(24_000)
      .describe("A JSON-encoded array of A2UI v1.0 messages."),
  })
  .strict();

export type ChatA2uiReply = z.infer<typeof chatA2uiReplySchema>;

const legacySurfaceSchema = z
  .object({
    version: z.literal("1.0"),
    createSurface: z
      .object({
        catalogId: z.literal(legacyCardCatalogId),
        surfaceId: z.literal("reply-card"),
        components: z.tuple([
          legacyCardSchema.extend({
            id: z.literal("root"),
            component: z.literal("ChatCard"),
          }),
        ]),
      })
      .strict(),
  })
  .strict();

export function readChatA2uiReply(toolType: string, value: unknown): ChatA2uiReply | undefined {
  if (toolType === `tool-${chatA2uiToolName}`) {
    const result = chatA2uiReplySchema.safeParse(value);
    return result.success ? result.data : undefined;
  }
  if (toolType !== `tool-${legacyCardToolName}`) return undefined;
  const previous = legacySurfaceSchema.safeParse(value);
  if (!previous.success) return undefined;

  const { title, layout, items } = previous.data.createSurface.components[0];
  const lines = items.map(
    ({ label, detail }, index) =>
      `${layout === "steps" ? `${index + 1}.` : "-"} ${label}: ${detail}`,
  );
  const summary = [title, ...lines].join("\n");
  return {
    summary,
    messagesJson: JSON.stringify([
      {
        version: "1.0",
        createSurface: {
          surfaceId: "reply-card",
          components: [
            { id: "root", component: "Card", child: "content" },
            { id: "content", component: "Column", children: ["title", "items"] },
            { id: "title", component: "Text", text: title },
            { id: "items", component: "Text", text: lines.join("\n") },
          ],
        },
      },
    ]),
  };
}
