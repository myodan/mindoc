import { Link } from "@tanstack/react-router";
import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, CircleAlert, Download, ExternalLink, FileText, History } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Spinner } from "~/components/ui/spinner";

import { api } from "../../../../convex/_generated/api.js";
import * as m from "../../../paraglide/messages.js";
import { getLocale } from "../../../paraglide/runtime.js";

type Detail = NonNullable<FunctionReturnType<typeof api.knowledgeSearch.detail>>;
type Chunk = Detail["chunks"][number];
type Section = { page?: number; title?: string; chunks: [Chunk, ...Array<Chunk>] };

const formatLabels = { pdf: "PDF", docx: "DOCX", hwp: "HWP", markdown: "Markdown" };

function groupSections(chunks: Detail["chunks"]) {
  const sections: Array<Section> = [];
  for (const chunk of chunks) {
    const last = sections.at(-1);
    if (last && last.page === chunk.page && last.title === chunk.section) {
      last.chunks.push(chunk);
    } else {
      sections.push({ page: chunk.page, title: chunk.section, chunks: [chunk] });
    }
  }
  return sections;
}

function sectionHeading({ title, page }: Section) {
  if (page === undefined) return title ?? m.satin_moss_river();
  return title ? m.apricot_raven_sea({ page, title }) : m.hazel_dragonfly_reed({ page });
}

function focusPassage(target: HTMLDivElement | null) {
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
}

export function KnowledgeDocument({
  documentId,
  versionId,
  chunkId,
}: {
  documentId?: string;
  versionId?: string;
  chunkId?: string;
}) {
  const detail = useQuery(
    api.knowledgeSearch.detail,
    documentId ? { documentId, versionId } : "skip",
  );

  return (
    <>
      <Link
        to="/knowledge"
        search={{}}
        className={buttonVariants({ variant: "ghost", className: "self-start" })}
      >
        <ArrowLeft data-icon="inline-start" /> {m.peach_raven_fern()}
      </Link>
      {documentId && detail === undefined ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" /> {m.faded_coconut_shore()}
        </p>
      ) : detail ? (
        <DocumentSource
          key={detail.version._id}
          detail={detail}
          versionId={versionId}
          chunkId={chunkId}
        />
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyTitle>{m.lavender_eel_flute()}</EmptyTitle>
            <EmptyDescription>{m.misty_berry_torch()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </>
  );
}

function DocumentSource({
  detail,
  versionId,
  chunkId,
}: {
  detail: Detail;
  versionId?: string;
  chunkId?: string;
}) {
  const { currentVersion, version } = detail;
  const olderVersion = currentVersion._id !== version._id;
  const focusId =
    chunkId && detail.chunks.some((chunk) => chunk._id === chunkId) ? chunkId : undefined;
  const focused = useRef<HTMLDivElement>(null);
  const sections = groupSections(detail.chunks);

  useEffect(() => {
    if (focusId) focusPassage(focused.current);
  }, [focusId]);

  return (
    <article aria-labelledby="knowledge-document-title" className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-col gap-2">
        <p className="text-sm wrap-anywhere text-muted-foreground">{detail.collection.name}</p>
        <h2 id="knowledge-document-title" className="text-2xl font-semibold wrap-anywhere">
          {detail.title}
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant={olderVersion ? "outline" : "secondary"}>
            {olderVersion
              ? m.crisp_spider_cove({ number: version.number })
              : m.gold_alpaca_petal({ number: version.number })}
          </Badge>
          <span>{formatLabels[version.format]}</span>
          <span>
            {version.effectiveDate ? (
              <time dateTime={version.effectiveDate}>
                {m.bronze_cactus_glass({
                  date: new Date(version.effectiveDate).toLocaleDateString(getLocale(), {
                    dateStyle: "medium",
                    timeZone: "UTC",
                  }),
                })}
              </time>
            ) : (
              m.snowy_pine_lark()
            )}
          </span>
        </div>
        <p className="text-xs wrap-anywhere text-muted-foreground">{version.filename}</p>
      </header>

      {olderVersion && (
        <Alert role="note">
          <History />
          <AlertTitle>{m.glossy_puma_fan()}</AlertTitle>
          <AlertDescription>
            {m.acorn_hawk_breeze({ number: version.number })}{" "}
            <Link to="/knowledge" search={{ document: detail._id }}>
              {m.cobalt_ant_snow({ number: currentVersion.number })}
            </Link>
          </AlertDescription>
        </Alert>
      )}
      <OriginalActions documentId={detail._id} version={version} />
      {chunkId && !focusId && (
        <Alert role="note">
          <CircleAlert />
          <AlertDescription>{m.cinnamon_boat_grape()}</AlertDescription>
        </Alert>
      )}
      {sections.length > 0 ? (
        <div className="grid min-w-0 gap-4 border-t pt-4 xl:grid-cols-[minmax(12rem,1fr)_minmax(0,3fr)]">
          <nav
            aria-label={m.golden_vole_sail()}
            className="flex min-w-0 flex-col gap-2 self-start border bg-card p-3 xl:sticky xl:top-4"
          >
            <h3 className="text-sm font-semibold">{m.woolen_brook_pepper()}</h3>
            <ol className="flex max-h-56 flex-col gap-1 overflow-y-auto p-1 xl:max-h-[60dvh]">
              {sections.map((section) => (
                <li key={section.chunks[0]._id}>
                  <Link
                    to="/knowledge"
                    search={{
                      document: detail._id,
                      version: versionId,
                      chunk: section.chunks[0]._id,
                    }}
                    resetScroll={false}
                    aria-current={
                      section.chunks.some((chunk) => chunk._id === focusId) ? "location" : false
                    }
                    onClick={(event) => {
                      if (
                        focusId === section.chunks[0]._id &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.shiftKey &&
                        !event.altKey
                      ) {
                        event.preventDefault();
                        focusPassage(focused.current);
                      }
                    }}
                    className="block px-2 py-1.5 text-xs wrap-anywhere hover:bg-accent aria-[current=location]:bg-accent aria-[current=location]:font-semibold"
                  >
                    {sectionHeading(section)}
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
          <div className="flex min-w-0 flex-col gap-5">
            <h3 className="text-sm font-semibold">{m.auburn_kestrel_jade()}</h3>
            {sections.map((section) => (
              <section key={section.chunks[0]._id} className="flex min-w-0 flex-col gap-2">
                <h4 className="text-sm font-semibold wrap-anywhere text-muted-foreground">
                  {sectionHeading(section)}
                </h4>
                {section.chunks.map((chunk) => {
                  const active = chunk._id === focusId;
                  return (
                    <div
                      key={chunk._id}
                      ref={active ? focused : undefined}
                      tabIndex={active ? -1 : undefined}
                      className={
                        active
                          ? "scroll-mt-4 border-s-2 border-primary bg-accent px-3 py-2 text-accent-foreground"
                          : undefined
                      }
                    >
                      {active && (
                        <p className="mb-2 text-xs font-semibold">{m.purple_stork_drum()}</p>
                      )}
                      <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
                        {chunk.text}
                      </p>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{m.sleek_mineral_garden()}</p>
      )}
    </article>
  );
}

function OriginalActions({
  documentId,
  version,
}: {
  documentId: Detail["_id"];
  version: Detail["version"];
}) {
  const download = useAction(api.knowledgeSearch.download);
  const [working, setWorking] = useState<"download" | "preview">();
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [error, setError] = useState(false);
  const session = useRef<{ url?: string } | null>(null);
  const preparePreview = useRef<HTMLButtonElement>(null);
  const openPreview = useRef<HTMLAnchorElement>(null);
  const transferPreviewFocus = useRef(false);

  useLayoutEffect(() => {
    const current: { url?: string } = {};
    session.current = current;
    return () => {
      session.current = null;
      if (current.url) URL.revokeObjectURL(current.url);
    };
  }, []);

  useLayoutEffect(() => {
    if (!previewUrl || !transferPreviewFocus.current) return;
    transferPreviewFocus.current = false;
    openPreview.current?.focus();
  }, [previewUrl]);

  async function requestOriginal(intent: "download" | "preview") {
    const current = session.current;
    if (!current || working) return;
    setWorking(intent);
    setError(false);
    try {
      const original = await download({ documentId, versionId: version._id });
      if (session.current !== current) return;
      if (intent === "preview") {
        if (original.format !== "pdf") throw new Error("Not a PDF");
        transferPreviewFocus.current = document.activeElement === preparePreview.current;
        current.url = URL.createObjectURL(new Blob([original.bytes], { type: "application/pdf" }));
        setPreviewUrl(current.url);
      } else {
        const url = URL.createObjectURL(
          new Blob([original.bytes], { type: "application/octet-stream" }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = original.filename;
        document.body.appendChild(link);
        try {
          link.click();
        } finally {
          link.remove();
          // Avoid revoking before browsers finish starting the download.
          window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
        }
      }
    } catch {
      if (session.current === current) setError(true);
    } finally {
      if (session.current === current) setWorking(undefined);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={!!working}
          onClick={() => void requestOriginal("download")}
        >
          {working === "download" ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Download data-icon="inline-start" />
          )}
          {working === "download" ? m.cobalt_stone_moth() : m.blunt_walrus_cello()}
        </Button>
        {previewUrl ? (
          // A user-clicked link opens the native viewer without an async popup.
          <a
            ref={openPreview}
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline" })}
          >
            <ExternalLink data-icon="inline-start" /> {m.lemon_jay_basket()}
          </a>
        ) : version.format === "pdf" ? (
          <Button
            ref={preparePreview}
            type="button"
            variant="outline"
            focusableWhenDisabled
            disabled={!!working}
            onClick={() => void requestOriginal("preview")}
          >
            {working === "preview" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <FileText data-icon="inline-start" />
            )}
            {working === "preview" ? m.fresh_pelican_bell() : m.crystal_squid_vine()}
          </Button>
        ) : null}
      </div>
      {previewUrl && (
        <p role="status" className="text-xs text-muted-foreground">
          {m.blue_camel_feather()}
        </p>
      )}
      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{m.cotton_ash_marsh()}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
