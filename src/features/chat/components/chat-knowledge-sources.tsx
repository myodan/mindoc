import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { Button, buttonVariants } from "~/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { useIsMobile } from "~/hooks/use-mobile";

import { api } from "../../../../convex/_generated/api.js";
import * as m from "../../../paraglide/messages.js";

type SourceResult = NonNullable<FunctionReturnType<typeof api.chat.knowledgeSources>>;
type KnowledgeSource = SourceResult["sources"][number];

export type KnowledgeSourceSelection = {
  messageId: string;
  order: number;
  chunkId: KnowledgeSource["_id"];
  trigger: HTMLButtonElement;
};

export function ChatKnowledgeSourceButtons({
  result,
  messageId,
  order,
  activeChunkId,
  panelId,
  onOpen,
}: {
  result: SourceResult;
  messageId: string;
  order: number;
  activeChunkId?: KnowledgeSourceSelection["chunkId"];
  panelId: string;
  onOpen: (selection: KnowledgeSourceSelection) => void;
}) {
  if (!result.sources.length) {
    return result.outcome === "no_evidence" ? <span>{m.opaque_flint_canyon()}</span> : null;
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <span>{m.breezy_waffle_grove()}</span>
      <ol aria-label={m.amber_crow_fjord()} className="flex min-w-0 flex-wrap gap-1">
        {result.sources.map(({ _id, title }, index) => {
          const active = activeChunkId === _id;
          const number = index + 1;
          return (
            <li key={_id}>
              <Button
                type="button"
                size="xs"
                variant={active ? "secondary" : "outline"}
                aria-expanded={active}
                aria-controls={active ? panelId : undefined}
                aria-label={m.lilac_sparrow_basin({ number, title })}
                onClick={(event) =>
                  onOpen({ messageId, order, chunkId: _id, trigger: event.currentTarget })
                }
              >
                [{number}]
              </Button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function SourceExcerpt({ source, number }: { source: KnowledgeSource; number: number }) {
  return (
    <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">
      <div className="flex flex-col items-start gap-3 text-sm">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="font-medium wrap-anywhere">
            [{number}] {source.title}
          </h3>
          <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{m.rusty_anchor_melon({ number: source.number })}</span>
            {source.effectiveDate && (
              <time dateTime={source.effectiveDate}>
                {m.solar_panda_valley({ date: source.effectiveDate })}
              </time>
            )}
            {source.page !== undefined && (
              <span>{m.velvet_urchin_cabin({ page: source.page })}</span>
            )}
            {source.section && <span className="min-w-0 wrap-anywhere">{source.section}</span>}
          </div>
        </div>
        <Link
          to="/knowledge"
          search={{ document: source.documentId, version: source.versionId, chunk: source._id }}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          {m.wild_birch_coral()} <ArrowRight data-icon="inline-end" />
        </Link>
        <blockquote className="border-s-2 ps-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
          {source.text}
        </blockquote>
      </div>
    </div>
  );
}

export function ChatKnowledgeSourceInspector({
  threadId,
  selection,
  panelId,
  onClose,
}: {
  threadId: string;
  selection: KnowledgeSourceSelection;
  panelId: string;
  onClose: (selection: KnowledgeSourceSelection) => void;
}) {
  const result = useQuery(api.chat.knowledgeSources, { threadId, order: selection.order });
  const index = result?.sources.findIndex(({ _id }) => _id === selection.chunkId) ?? -1;
  const source = index < 0 ? undefined : result?.sources[index];
  const sourceId = source?._id;

  useEffect(() => {
    if (!sourceId && result !== undefined) onClose(selection);
  }, [onClose, result, selection, sourceId]);

  if (!source) return null;

  return (
    <ChatSourcePanel
      key={`${selection.messageId}:${sourceId}`}
      panelId={panelId}
      title={m.breezy_waffle_grove()}
      description={m.hollow_mango_slope()}
      trigger={selection.trigger}
      onClose={() => onClose(selection)}
    >
      <SourceExcerpt source={source} number={index + 1} />
    </ChatSourcePanel>
  );
}

export function ChatSourcePanel({
  panelId,
  title,
  description,
  trigger,
  onClose,
  children,
}: {
  panelId: string;
  title: string;
  description?: string;
  trigger: HTMLButtonElement;
  onClose: () => void;
  children: ReactNode;
}) {
  const isMobile = useIsMobile();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!isMobile) heading.current?.focus({ preventScroll: true });
  }, [isMobile]);

  function close() {
    onClose();
    // A modal Sheet must unmount before its opener can receive focus again.
    requestAnimationFrame(() => {
      if (trigger.isConnected && document.activeElement === document.body) {
        trigger.focus({ preventScroll: true });
      }
    });
  }

  return isMobile ? (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <SheetContent id={panelId} side="bottom" className="max-h-[80dvh]" finalFocus={false}>
        <SheetHeader className="shrink-0 pe-12">
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  ) : (
    <aside
      id={panelId}
      aria-labelledby={`${panelId}-heading`}
      className="hidden min-h-0 w-64 shrink-0 flex-col border-s bg-card md:flex xl:w-80"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-4">
        <h2 ref={heading} id={`${panelId}-heading`} tabIndex={-1} className="text-sm font-medium outline-none">
          {title}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={m.bright_marmot_cliff()}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {children}
    </aside>
  );
}
