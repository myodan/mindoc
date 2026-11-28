import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef } from "react";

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
          <h3 className="font-medium [overflow-wrap:anywhere]">
            [{number}] {source.title}
          </h3>
          <div className="text-muted-foreground flex flex-wrap gap-x-2 gap-y-1 text-xs">
            <span>{m.rusty_anchor_melon({ number: source.number })}</span>
            {source.effectiveDate && (
              <time dateTime={source.effectiveDate}>
                {m.solar_panda_valley({ date: source.effectiveDate })}
              </time>
            )}
            {source.page !== undefined && (
              <span>{m.velvet_urchin_cabin({ page: source.page })}</span>
            )}
            {source.section && (
              <span className="min-w-0 [overflow-wrap:anywhere]">{source.section}</span>
            )}
          </div>
        </div>
        <Link
          to="/knowledge"
          search={{ document: source.documentId, version: source.versionId, chunk: source._id }}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          {m.wild_birch_coral()} <ArrowRight data-icon="inline-end" />
        </Link>
        <blockquote className="border-s-2 ps-3 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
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
  const isMobile = useIsMobile();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!sourceId && result !== undefined) onClose(selection);
  }, [onClose, result, selection, sourceId]);

  useEffect(() => {
    if (sourceId && !isMobile) heading.current?.focus({ preventScroll: true });
  }, [isMobile, selection.messageId, sourceId]);

  if (!source) return null;

  function close() {
    onClose(selection);
    // A modal Sheet must unmount before its opener can receive focus again.
    requestAnimationFrame(() => {
      if (selection.trigger.isConnected && document.activeElement === document.body) {
        selection.trigger.focus({ preventScroll: true });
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
          <SheetTitle>{m.breezy_waffle_grove()}</SheetTitle>
          <SheetDescription>{m.hollow_mango_slope()}</SheetDescription>
        </SheetHeader>
        <SourceExcerpt key={sourceId} source={source} number={index + 1} />
      </SheetContent>
    </Sheet>
  ) : (
    <aside
      id={panelId}
      aria-labelledby={`${panelId}-heading`}
      className="bg-card hidden min-h-0 w-64 shrink-0 flex-col border-s md:flex xl:w-80"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-3">
        <h2 ref={heading} id={`${panelId}-heading`} tabIndex={-1} className="text-sm font-medium">
          {m.breezy_waffle_grove()}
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
      <SourceExcerpt key={sourceId} source={source} number={index + 1} />
    </aside>
  );
}
