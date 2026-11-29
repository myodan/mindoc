import { ExternalLink, Globe } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import { Button } from "~/components/ui/button";

import * as m from "../../../paraglide/messages.js";
import { ChatSourcePanel } from "./chat-knowledge-sources.js";

export type WebSourceSelection = {
  messageId: string;
  links: ReadonlyMap<string, string>;
  trigger: HTMLButtonElement;
};

export function ChatWebSourceButton({ count, panelId, expanded, onOpen }: {
  count: number;
  panelId: string;
  expanded: boolean;
  onOpen: (trigger: HTMLButtonElement) => void;
}) {
  return (
    <Button type="button" variant="ghost" size="sm" aria-expanded={expanded}
      aria-controls={expanded ? panelId : undefined} onClick={(event) => onOpen(event.currentTarget)}>
      <Globe data-icon="inline-start" />
      {m.slate_iris_kite()} ({count})
    </Button>
  );
}

export function ChatWebSourceInspector({ selection, panelId, onClose }: {
  selection: WebSourceSelection;
  panelId: string;
  onClose: (selection: WebSourceSelection) => void;
}) {
  return (
    <ChatSourcePanel panelId={panelId} title={`${m.slate_iris_kite()} (${selection.links.size})`}
      trigger={selection.trigger} onClose={() => onClose(selection)}>
      <ol className="min-h-0 flex-1 overflow-y-auto">
        {Array.from(selection.links, ([href, title]) => {
          const { hostname, pathname } = new URL(href);
          const favicon = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(hostname) &&
            !/\.(?:localhost|local|internal|test|invalid|example)$/i.test(hostname)
            ? `https://icons.duckduckgo.com/ip3/${encodeURIComponent(hostname)}.ico`
            : undefined;
          return (
            <li key={href} className="border-b">
              <a href={href} title={href} target="_blank" rel="noopener noreferrer"
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2">
                <Avatar size="sm">
                  {favicon && <AvatarImage src={favicon} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                  <AvatarFallback><Globe aria-hidden="true" className="size-3.5" /></AvatarFallback>
                </Avatar>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate font-medium" title={title}>{title}</span>
                  {(title !== hostname || pathname !== "/") && (
                    <span className="truncate text-xs text-muted-foreground">
                      {title === hostname ? pathname : hostname}
                    </span>
                  )}
                </span>
                <ExternalLink aria-hidden="true" className="size-3.5 text-muted-foreground" />
              </a>
            </li>
          );
        })}
      </ol>
    </ChatSourcePanel>
  );
}
