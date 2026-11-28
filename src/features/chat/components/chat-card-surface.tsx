import { A2uiSurface, createBinderlessComponentImplementation } from "@a2ui/react";
import type { ReactCatalogComponent } from "@a2ui/react";
import { Catalog, MessageProcessor } from "@a2ui/web_core";
import { useMemo } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "../../../components/ui/card.js";
import { chatCardCatalogId, chatCardSchema, readChatCardSurface } from "../../../../convex/chatA2ui.js";

const chatCard = createBinderlessComponentImplementation(
  { name: "ChatCard", schema: chatCardSchema, allowedParents: ["Surface"] },
  ({ context }) => {
    const result = chatCardSchema.safeParse(context.componentModel.properties);
    if (!result.success) return null;
    const { title, layout, items } = result.data;
    const List = layout === "steps" ? "ol" : "ul";
    return (
      <Card className="w-full min-w-0 [overflow-wrap:anywhere]">
        <CardHeader><CardTitle role="heading" aria-level={3}>{title}</CardTitle></CardHeader>
        <CardContent>
          <List className={layout === "steps" ? "grid list-decimal gap-3 ps-5" : "grid list-disc gap-3 ps-5"}>
            {items.map(({ label, detail }, index) => (
              <li key={index}>
                <strong>{label}</strong>
                <p className="text-muted-foreground whitespace-pre-line">{detail}</p>
              </li>
            ))}
          </List>
        </CardContent>
      </Card>
    );
  },
);

const catalog = new Catalog<ReactCatalogComponent>(chatCardCatalogId, "1.0", [chatCard]);

export default function ChatCardSurface({ message }: {
  message: NonNullable<ReturnType<typeof readChatCardSurface>>;
}) {
  const surface = useMemo(() => {
    const processor = new MessageProcessor([catalog]);
    if (processor.processMessagesWithErrors(message).length) return undefined;
    return processor.getSurface(message.createSurface.surfaceId);
  }, [message]);
  return surface ? <A2uiSurface surface={surface} /> : null;
}
