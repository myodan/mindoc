import { Link, createFileRoute } from "@tanstack/react-router";
import { usePaginatedQuery, useQuery } from "convex/react";
import { BookOpen, ChevronRight, CircleAlert, Clipboard, FileText, Settings } from "lucide-react";
import { useDeferredValue, useState } from "react";

import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { NativeSelect, NativeSelectOption } from "~/components/ui/native-select";
import { Spinner } from "~/components/ui/spinner";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { KnowledgeAdmin } from "../knowledge-admin";
import { KnowledgeDocument } from "../knowledge-document";
import * as m from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";

type KnowledgeSearch = {
  document?: string;
  version?: string;
  chunk?: string;
  tab?: "manage";
};

function routeId(value: unknown) {
  return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : undefined;
}

export const Route = createFileRoute("/knowledge")({
  validateSearch: (search: Record<string, unknown>): KnowledgeSearch => ({
    document: routeId(search.document),
    version: routeId(search.version),
    chunk: routeId(search.chunk),
    tab: search.tab === "manage" ? "manage" : undefined,
  }),
  component: KnowledgePage,
  errorComponent: ({ reset }) => (
    <main className="mx-auto flex w-full max-w-5xl flex-col items-start gap-4 px-4 py-6 sm:px-6">
      <h1 className="text-xl font-semibold">{m.amber_heron_grove()}</h1>
      <Alert variant="destructive">
        <CircleAlert />
        <AlertDescription>{m.velvet_otter_lake()}</AlertDescription>
      </Alert>
      <Button variant="outline" onClick={reset}>
        {m.crimson_mango_kite()}
      </Button>
    </main>
  ),
});

function KnowledgePage() {
  const { document, version, chunk, tab } = Route.useSearch();
  const access = useQuery(api.knowledgeAccess.access, {});
  const [selectedId, setSelectedId] = useState("");
  const [query, setQuery] = useState("");
  const manage = tab === "manage";

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <BookOpen size={20} aria-hidden="true" /> {m.amber_heron_grove()}
          </h1>
          <p className="text-muted-foreground text-sm">{m.maple_dolphin_candle()}</p>
        </div>
        {access?.role === "admin" && !manage && (
          <Link
            to="/knowledge"
            search={{ tab: "manage" }}
            className={buttonVariants({ variant: "outline" })}
          >
            <Settings data-icon="inline-start" /> {m.silver_walnut_sparrow()}
          </Link>
        )}
      </header>
      {access === undefined ? (
        <Loading>{m.cloudy_meadow_coin()}</Loading>
      ) : !access ? (
        <Alert>
          <CircleAlert />
          <AlertDescription>{m.copper_violin_mist()}</AlertDescription>
        </Alert>
      ) : access.role === null ? (
        <PendingApproval key={access.userId} accountId={access.userId} />
      ) : manage ? (
        <>
          <Link
            to="/knowledge"
            search={{}}
            className={buttonVariants({ variant: "ghost", className: "self-start" })}
          >
            {m.peach_raven_fern()}
          </Link>
          {access.role === "admin" ? (
            <KnowledgeAdmin />
          ) : (
            <Alert>
              <CircleAlert />
              <AlertDescription>{m.olive_comet_pillow()}</AlertDescription>
            </Alert>
          )}
        </>
      ) : document || version || chunk ? (
        <KnowledgeDocument documentId={document} versionId={version} chunkId={chunk} />
      ) : (
        <KnowledgeLibrary
          selectedId={selectedId}
          onSelect={setSelectedId}
          query={query}
          onQueryChange={setQuery}
        />
      )}
    </main>
  );
}

function Loading({ children }: { children: string }) {
  return (
    <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
      <Spinner aria-hidden="true" /> {children}
    </p>
  );
}

function PendingApproval({ accountId }: { accountId: Id<"users"> }) {
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed">();

  async function copyAccountId() {
    try {
      await navigator.clipboard.writeText(accountId);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.quiet_plum_falcon()}</CardTitle>
        <CardDescription>{m.frosted_lemur_ink()}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-2">
        <Field>
          <FieldLabel htmlFor="knowledge-account-id">{m.marble_fern_owl()}</FieldLabel>
          <Input
            id="knowledge-account-id"
            value={accountId}
            readOnly
            className="max-w-sm"
            onFocus={(event) => event.currentTarget.select()}
          />
        </Field>
        <Button type="button" variant="outline" onClick={() => void copyAccountId()}>
          <Clipboard data-icon="inline-start" /> {m.ruby_crane_island()}
        </Button>
        <p role="status" className="text-muted-foreground text-xs">
          {copyStatus === "copied"
            ? m.mint_castle_whale()
            : copyStatus === "failed"
              ? m.jasper_tulip_moon()
              : null}
        </p>
      </CardContent>
    </Card>
  );
}

function KnowledgeLibrary({
  selectedId,
  onSelect,
  query,
  onQueryChange,
}: {
  selectedId: string;
  onSelect: (id: string) => void;
  query: string;
  onQueryChange: (value: string) => void;
}) {
  const collections = useQuery(api.knowledgeAccess.collections, {});
  if (collections === undefined) return <Loading>{m.denim_pebble_wren()}</Loading>;
  const selected =
    collections.find((collection) => collection._id === selectedId) ?? collections.at(0);
  if (!selected) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BookOpen />
          </EmptyMedia>
          <EmptyTitle>{m.windy_pear_anchor()}</EmptyTitle>
          <EmptyDescription>{m.icy_orchid_tiger()}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <>
      <FieldGroup className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Field>
          <FieldLabel htmlFor="knowledge-collection">{m.linen_meadow_beetle()}</FieldLabel>
          <NativeSelect
            id="knowledge-collection"
            value={selected._id}
            onChange={(event) => onSelect(event.target.value)}
            className="w-full"
          >
            {collections.map((collection) => (
              <NativeSelectOption key={collection._id} value={collection._id}>
                {collection.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="knowledge-search">{m.saffron_eagle_stone()}</FieldLabel>
          <Input
            id="knowledge-search"
            type="search"
            placeholder={m.coral_elm_badger()}
            value={query}
            maxLength={256}
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </Field>
      </FieldGroup>
      <CollectionDocuments key={selected._id} collectionId={selected._id} query={query.trim()} />
    </>
  );
}

const pageSize = 20;

function CollectionDocuments({
  collectionId,
  query,
}: {
  collectionId: Id<"knowledgeCollections">;
  query: string;
}) {
  const deferredQuery = useDeferredValue(query);
  const browse = usePaginatedQuery(
    api.knowledgeSearch.browse,
    deferredQuery ? "skip" : { collectionId },
    { initialNumItems: pageSize },
  );
  const found = useQuery(
    api.knowledgeSearch.find,
    deferredQuery ? { collectionId, text: deferredQuery } : "skip",
  );
  const rows = deferredQuery
    ? found
    : browse.status === "LoadingFirstPage"
      ? undefined
      : browse.results;
  const canLoadMore =
    !query &&
    !deferredQuery &&
    (browse.status === "CanLoadMore" || browse.status === "LoadingMore");
  const dateFormat = rows?.some((row) => row.effectiveDate)
    ? new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeZone: "UTC" })
    : undefined;

  return (
    <section aria-labelledby="knowledge-results" className="flex flex-col gap-3">
      <h2 id="knowledge-results" className="text-sm font-semibold">
        {query ? m.teal_bison_cloud() : m.sandy_gecko_harbor()}
      </h2>
      {query !== deferredQuery || rows === undefined ? (
        <Loading>{query ? m.plum_turtle_cedar() : m.brisk_fox_petal()}</Loading>
      ) : rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyTitle>{query ? m.lunar_birch_swan() : m.rusty_oak_gull()}</EmptyTitle>
            <EmptyDescription>
              {query ? m.brass_tiger_raindrop() : m.pale_orbit_fig()}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <li key={row._id} className="min-w-0">
              <Link
                to="/knowledge"
                search={{ document: row._id }}
                className="group block h-full focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <Card size="sm" className="group-hover:bg-accent/50 h-full">
                  <CardHeader>
                    <CardTitle className="wrap-anywhere">{row.title}</CardTitle>
                    <CardDescription>
                      {m.indigo_pond_kite({ number: row.number })} ·{" "}
                      {row.effectiveDate && dateFormat ? (
                        <time dateTime={row.effectiveDate}>
                          {m.bronze_cactus_glass({
                            date: dateFormat.format(new Date(row.effectiveDate)),
                          })}
                        </time>
                      ) : (
                        m.snowy_pine_lark()
                      )}
                    </CardDescription>
                    <CardAction>
                      <ChevronRight className="text-muted-foreground size-4" aria-hidden="true" />
                    </CardAction>
                  </CardHeader>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {canLoadMore && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={browse.status === "LoadingMore"}
          onClick={() => browse.loadMore(pageSize)}
        >
          {browse.status === "LoadingMore" ? m.fuzzy_kiwi_shell() : m.warm_reef_willow()}
        </Button>
      )}
    </section>
  );
}
