import { A2uiSurface, MarkdownComponentContext } from "@a2ui/react";
import type { ReactCatalogComponent } from "@a2ui/react";
import type { MessageProcessor } from "@a2ui/web_core";
import { injectBasicCatalogStyles } from "@a2ui/web_core/catalogs/basic/v1";
import type { ActionMessage } from "@a2ui/web_core/v1_0";
import { useEffect, useEffectEvent, useState } from "react";
import { Streamdown } from "streamdown";
import type { Components } from "streamdown";

import type { ChatA2uiReply } from "../../../../convex/chatA2ui.js";
import { openChatSurfaces } from "../lib/chat-a2ui-catalog.js";
import { shadcnChatCatalog } from "./chat-a2ui-shadcn.js";

injectBasicCatalogStyles();

const surfaceMarkdownComponents = {
  a: ({ children }) => <>{children}</>,
  img: () => null,
} satisfies Components;

function SurfaceMarkdown({ markdown }: { markdown: string }) {
  return (
    <Streamdown
      mode="static"
      skipHtml
      controls={false}
      components={surfaceMarkdownComponents}
      urlTransform={() => undefined}
    >
      {markdown}
    </Streamdown>
  );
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
      shadcnChatCatalog,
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
