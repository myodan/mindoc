import { A2uiSurface, MarkdownComponentContext } from "@a2ui/react";
import type { ReactCatalogComponent } from "@a2ui/react";
import type { MessageProcessor } from "@a2ui/web_core";
import { injectBasicCatalogStyles } from "@a2ui/web_core/catalogs/basic/v1";
import type { ActionMessage } from "@a2ui/web_core/v1_0";
import { Markdown } from "@tanstack/markdown/react";
import { useEffect, useEffectEvent, useState } from "react";

import type { ChatA2uiReply } from "../../../../convex/chatA2ui.js";
import { openChatSurfaces } from "../lib/chat-a2ui-catalog.js";
import { shadcnBasicCatalog } from "./chat-a2ui-shadcn.js";

injectBasicCatalogStyles();

function SurfaceMarkdown({ markdown }: { markdown: string }) {
  return <Markdown urlTransform={() => null}>{markdown}</Markdown>;
}

export default function ChatA2uiSurfaces({
  reply,
  updates,
  onAction,
}: {
  reply: ChatA2uiReply;
  updates?: Array<string>;
  onAction?: (message: ActionMessage) => void;
}) {
  const { messagesJson, summary } = reply;
  const [processor, setProcessor] = useState<MessageProcessor<ReactCatalogComponent> | null>();
  const dispatch = useEffectEvent((message: ActionMessage) => onAction?.(message));
  useEffect(() => {
    const current = openChatSurfaces(
      messagesJson,
      ({ name, surfaceId, sourceComponentId, timestamp, context, userMessage }) => {
        dispatch({
          version: "1.0",
          action: { name, surfaceId, sourceComponentId, timestamp, context, userMessage },
        });
      },
      shadcnBasicCatalog,
    );
    setProcessor(current ?? null);
    return () => current?.dispose();
  }, [messagesJson]);
  useEffect(() => {
    if (processor && updates?.length)
      processor.processMessagesWithErrors(updates.map((update) => JSON.parse(update)));
  }, [processor, updates]);

  if (processor === undefined) return null;
  if (!processor) return <p className="whitespace-pre-wrap">{summary}</p>;
  return (
    <div className="grid w-full min-w-0 gap-2 wrap-anywhere [--a2ui-text-color-text:var(--foreground)]">
      <MarkdownComponentContext.Provider value={SurfaceMarkdown}>
        {Array.from(processor.model.surfacesMap.values(), (surface) => (
          <A2uiSurface key={surface.id} surface={surface} />
        ))}
      </MarkdownComponentContext.Provider>
    </div>
  );
}
