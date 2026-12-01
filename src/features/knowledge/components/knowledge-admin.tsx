import { createColumnHelper } from "@tanstack/react-table";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useCallback, useId, useMemo, useState } from "react";
import type { SubmitEvent } from "react";

import { Alert, AlertDescription } from "~/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "~/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { fileErrorMessage, formatFileSize } from "~/features/files/components/user-files";

import { api } from "../../../convex/_generated/api.js";
import type { Doc, Id } from "../../../convex/_generated/dataModel.js";
import * as m from "../../../paraglide/messages.js";
import { getLocale } from "../../../paraglide/runtime.js";
import { CollectionSettings, GroupSettings, StaffSettings } from "./knowledge-admin-access.js";
import { ManagementTable } from "./knowledge-management-table.js";
import type { managementTableFeatures } from "./knowledge-management-table.js";

const pageSize = 20;
const maxFileBytes = 5 * 1024 * 1024;
const supportedExtension = /\.(?:pdf|docx|hwp|md|markdown)$/i;
const versionStatus = {
  queued: m.hushed_kale_cobra,
  processing: m.crisp_taro_mink,
  ready: m.snowy_tulip_lynx,
  failed: m.mild_lavender_mare,
};
const uploadStatus = {
  waiting: m.clear_radish_hawk,
  uploading: m.new_celery_beaver,
  registered: m.dear_lime_ferret,
  failed: m.woolly_hazel_bat,
};

type DocumentRef = { _id: Id<"knowledgeDocuments">; title: string };
type Upload = {
  file: File;
  effectiveDate: string;
  state: "waiting" | "uploading" | "registered" | "failed";
  error?: string;
};

export function KnowledgeAdmin() {
  const access = useQuery(api.knowledgeAccess.access);
  if (access === undefined) return <p role="status">{m.brisk_nectar_toucan()}</p>;
  if (access?.role !== "admin") {
    return (
      <Alert>
        <AlertDescription>{m.olive_comet_pillow()}</AlertDescription>
      </Alert>
    );
  }
  return <Management userId={access.userId} />;
}

function Management({ userId }: { userId: Id<"users"> }) {
  const collections = useQuery(api.knowledgeAccess.collectionPolicies);
  const groups = useQuery(api.knowledgeAccess.groups);
  const metrics = useQuery(api.knowledgeDocuments.metrics);
  const [selection, setSelection] = useState<Id<"knowledgeCollections">>();
  const collection = collections?.find(({ _id }) => _id === selection) ?? collections?.[0];
  const collectionLabel = useId();

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Tabs defaultValue="documents">
        <TabsList
          aria-label={m.calm_mulberry_deer()}
          className="flex-wrap justify-start gap-y-1 group-data-horizontal/tabs:h-auto *:[[role=tab]]:h-7"
        >
          <TabsTrigger value="documents">{m.slim_kiwi_tern()}</TabsTrigger>
          <TabsTrigger value="collections">{m.salty_ginger_yak()}</TabsTrigger>
          <TabsTrigger value="groups">{m.minty_thistle_puma()}</TabsTrigger>
          <TabsTrigger value="staff">{m.warm_buckwheat_shark()}</TabsTrigger>
          <TabsTrigger value="operations">{m.swift_parsnip_crow()}</TabsTrigger>
        </TabsList>
        <TabsContent value="documents" keepMounted>
          <div className="flex flex-col gap-4">
            {collections === undefined ? (
              <p role="status">{m.silky_bay_duck()}</p>
            ) : collection ? (
              <>
                <Field>
                  <FieldLabel htmlFor={collectionLabel}>{m.bright_bamboo_parrot()}</FieldLabel>
                  <Combobox
                    items={collections}
                    value={collection}
                    itemToStringLabel={(item) => item.name}
                    itemToStringValue={(item) => item._id}
                    isItemEqualToValue={(item, value) => item._id === value._id}
                    onValueChange={(item) => {
                      if (item) setSelection(item._id);
                    }}
                  >
                    <ComboboxInput id={collectionLabel} className="w-full" />
                    <ComboboxContent>
                      <ComboboxEmpty>{m.frosty_sienna_finch()}</ComboboxEmpty>
                      <ComboboxList>
                        {(item: (typeof collections)[number]) => (
                          <ComboboxItem key={item._id} value={item}>
                            {item.name}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                </Field>
                <Documents key={collection._id} collectionId={collection._id} />
              </>
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{m.odd_cinnamon_rat()}</EmptyTitle>
                  <EmptyDescription>{m.shiny_sorrel_bee()}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </div>
        </TabsContent>
        <TabsContent value="collections">
          <CollectionSettings collections={collections} groups={groups} onCreated={setSelection} />
        </TabsContent>
        <TabsContent value="groups">
          <GroupSettings groups={groups} />
        </TabsContent>
        <TabsContent value="staff">
          <StaffSettings userId={userId} groups={groups} />
        </TabsContent>
        <TabsContent value="operations">
          <Operations metrics={metrics} collections={collections} groups={groups} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function RegisterFiles({
  collectionId,
  document,
}: {
  collectionId: Id<"knowledgeCollections">;
  document?: DocumentRef;
}) {
  const register = useMutation(api.knowledgeDocuments.register);
  const id = useId();
  const [uploads, setUploads] = useState<Array<Upload>>([]);
  const [busy, setBusy] = useState(false);
  const available = uploads.some(({ state }) => state === "waiting" || state === "failed");

  function update(index: number, values: Partial<Upload>) {
    setUploads((rows) => rows.map((row, i) => (i === index ? { ...row, ...values } : row)));
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !available) return;
    setBusy(true);
    try {
      for (const [index, { file, effectiveDate, state }] of uploads.entries()) {
        if (state === "registered") continue;
        const title = document?.title ?? file.name.replace(supportedExtension, "").trim();
        const invalid = !supportedExtension.test(file.name)
          ? m.small_squash_crane()
          : !file.size || file.size > maxFileBytes
            ? m.sharp_anise_lamb()
            : !title
              ? m.crisp_meadow_calf()
              : undefined;
        if (invalid) {
          update(index, { state: "failed", error: invalid });
          continue;
        }
        update(index, { state: "uploading", error: undefined });
        try {
          await register({
            collectionId,
            documentId: document?._id,
            title,
            filename: file.name,
            effectiveDate: effectiveDate || undefined,
            bytes: await file.arrayBuffer(),
          });
          update(index, { state: "registered" });
        } catch (error) {
          update(index, {
            state: "failed",
            error: fileErrorMessage(error, m.dry_apricot_elk()),
          });
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={submit}>
      <FieldGroup>
        <Field data-disabled={busy}>
          <FieldLabel htmlFor={id}>
            {document ? m.wavy_birch_bass() : m.flat_coral_panda()}
          </FieldLabel>
          <Input
            id={id}
            aria-describedby={`${id}-help`}
            type="file"
            multiple={!document}
            disabled={busy}
            accept=".pdf,.docx,.hwp,.md,.markdown"
            onChange={(event) => {
              setUploads(
                Array.from(event.currentTarget.files ?? [], (file) => ({
                  file,
                  effectiveDate: "",
                  state: "waiting",
                })),
              );
            }}
          />
          <FieldDescription id={`${id}-help`}>
            {m.velvet_alder_cod()} {document ? m.quiet_palm_vole() : m.plain_yarrow_wolf()}
          </FieldDescription>
        </Field>
        {uploads.map(({ file, state, effectiveDate, error }, index) => (
          <Field key={index} data-disabled={busy || state === "registered"}>
            <FieldLabel htmlFor={`${id}-date-${index}`} className="break-all">
              {m.dusky_cedar_eagle({ filename: file.name })}
            </FieldLabel>
            <Input
              id={`${id}-date-${index}`}
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              value={effectiveDate}
              disabled={busy || state === "registered"}
              onChange={(event) => update(index, { effectiveDate: event.currentTarget.value })}
            />
            <FieldDescription>
              {formatFileSize(file.size)} · <span role="status">{uploadStatus[state]()}</span>
            </FieldDescription>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </Field>
        ))}
        <Button type="submit" className="self-start" disabled={!available || busy}>
          {busy && <Spinner data-icon="inline-start" />}
          {document ? m.rapid_olive_snail() : m.pale_thyme_bison()}
        </Button>
      </FieldGroup>
    </form>
  );
}

type ManagedDocument = FunctionReturnType<
  typeof api.knowledgeDocuments.managedDocuments
>["page"][number];
const documentColumn = createColumnHelper<typeof managementTableFeatures, ManagedDocument>();

function Documents({ collectionId }: { collectionId: Id<"knowledgeCollections"> }) {
  const documents = usePaginatedQuery(
    api.knowledgeDocuments.managedDocuments,
    { collectionId },
    { initialNumItems: pageSize },
  );
  const retry = useMutation(api.knowledgeDocuments.retry);
  const withdraw = useMutation(api.knowledgeDocuments.withdraw);
  const [replacement, setReplacement] = useState<DocumentRef>();
  const [withdrawal, setWithdrawal] = useState<DocumentRef>();
  const [busy, setBusy] = useState<Id<"knowledgeDocuments">>();
  const [retryError, setRetryError] = useState<{
    documentId: Id<"knowledgeDocuments">;
    message: string;
  }>();
  const [withdrawError, setWithdrawError] = useState<string>();

  const retryIndex = useCallback(
    async (documentId: Id<"knowledgeDocuments">) => {
      setRetryError(undefined);
      setBusy(documentId);
      try {
        await retry({ documentId });
      } catch (error) {
        setRetryError({ documentId, message: fileErrorMessage(error, m.wild_sage_bream()) });
      } finally {
        setBusy(undefined);
      }
    },
    [retry],
  );

  async function withdrawDocument(document: DocumentRef) {
    setWithdrawError(undefined);
    setBusy(document._id);
    try {
      await withdraw({ documentId: document._id });
      setWithdrawal(undefined);
    } catch (error) {
      setWithdrawError(fileErrorMessage(error, m.rare_cocoa_dove()));
    } finally {
      setBusy(undefined);
    }
  }

  const locale = getLocale();
  const columns = useMemo(
    () =>
      documentColumn.columns([
        documentColumn.accessor("title", {
          header: () => m.slender_ruby_otter(),
          cell: ({ getValue }) => (
            <span className="font-medium wrap-break-word whitespace-normal">{getValue()}</span>
          ),
        }),
        documentColumn.display({
          id: "file",
          header: () => m.silver_barley_puffin(),
          cell: ({
            row: {
              original: { latestVersion },
            },
          }) => (
            <div className="max-w-64 min-w-36 wrap-break-word whitespace-normal">
              {latestVersion?.filename ?? m.broad_oak_shrew()}
              {latestVersion?.effectiveDate && (
                <p className="text-xs text-muted-foreground">
                  {m.proud_oat_ibis({
                    date: new Date(latestVersion.effectiveDate).toLocaleDateString(locale, {
                      timeZone: "UTC",
                    }),
                  })}
                </p>
              )}
            </div>
          ),
        }),
        documentColumn.display({
          id: "status",
          header: () => m.calm_hazel_wren(),
          cell: ({
            row: {
              original: { _id, latestVersion, publishedVersion },
            },
          }) => (
            <div className="flex max-w-72 min-w-36 flex-col items-start gap-2 whitespace-normal">
              <Badge variant={publishedVersion ? "default" : "outline"}>
                {publishedVersion
                  ? m.spicy_bean_dingo({ version: publishedVersion.number })
                  : latestVersion
                    ? m.fresh_pepper_orca()
                    : m.lucid_peony_lion()}
              </Badge>
              {latestVersion && (
                <Badge variant={latestVersion.status === "failed" ? "destructive" : "secondary"}>
                  {m.merry_lemon_dodo({
                    version: latestVersion.number,
                    status: versionStatus[latestVersion.status](),
                  })}
                </Badge>
              )}
              {latestVersion?.error && (
                <p className="wrap-break-word text-destructive">{latestVersion.error}</p>
              )}
              {retryError?.documentId === _id && (
                <p role="alert" className="wrap-break-word text-destructive">
                  {retryError.message}
                </p>
              )}
            </div>
          ),
        }),
        documentColumn.display({
          id: "actions",
          header: () => m.soft_crimson_lark(),
          cell: ({ row: { original: document } }) => {
            const { _id, title, latestVersion, publishedVersion } = document;
            const indexing =
              latestVersion?.status === "queued" || latestVersion?.status === "processing";
            const failed = latestVersion?.status === "failed";
            return (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={indexing || !!busy}
                  aria-label={m.shy_fern_whale({ title })}
                  onClick={() => setReplacement(document)}
                >
                  {m.snug_rye_jay()}
                </Button>
                {failed && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!!busy}
                    aria-label={m.airy_wheat_robin({ title })}
                    onClick={() => void retryIndex(_id)}
                  >
                    {busy === _id && !withdrawal ? m.shady_lotus_ape() : m.sweet_clove_koala()}
                  </Button>
                )}
                {(publishedVersion || indexing || failed) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={!!busy}
                    aria-label={m.fair_saffron_bear({ title })}
                    onClick={() => {
                      setWithdrawError(undefined);
                      setWithdrawal(document);
                    }}
                  >
                    {m.calm_maple_wren()}
                  </Button>
                )}
              </div>
            );
          },
        }),
      ]),
    [busy, locale, retryError, retryIndex, withdrawal],
  );

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{m.blue_chive_crab()}</CardTitle>
          <CardDescription>{m.lush_reed_mule()}</CardDescription>
        </CardHeader>
        <CardContent>
          <RegisterFiles collectionId={collectionId} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{m.fine_myrtle_pike()}</CardTitle>
          <CardDescription>{m.light_guava_goat()}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {documents.status === "LoadingFirstPage" ? (
            <p role="status">{m.meek_spruce_vole()}</p>
          ) : (
            <ManagementTable
              rows={documents.results}
              columns={columns}
              label={m.fine_myrtle_pike()}
              empty={m.ripe_lily_carp()}
            />
          )}
          {(documents.status === "CanLoadMore" || documents.status === "LoadingMore") && (
            <Button
              type="button"
              variant="outline"
              className="self-start"
              disabled={documents.status === "LoadingMore"}
              onClick={() => documents.loadMore(pageSize)}
            >
              {documents.status === "LoadingMore" ? m.sweet_avocado_lark() : m.young_papaya_hound()}
            </Button>
          )}
        </CardContent>
      </Card>
      <Dialog
        open={!!replacement}
        onOpenChange={(open) => {
          if (!open) setReplacement(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m.shy_fern_whale({ title: replacement?.title ?? "" })}</DialogTitle>
            <DialogDescription>{m.fuzzy_iris_cat()}</DialogDescription>
          </DialogHeader>
          {replacement && <RegisterFiles collectionId={collectionId} document={replacement} />}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!withdrawal}
        onOpenChange={(open) => {
          if (!open && !busy) setWithdrawal(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {m.lucid_ivy_frog({ title: withdrawal?.title ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>{m.quiet_rice_pelican()}</AlertDialogDescription>
          </AlertDialogHeader>
          {withdrawError && (
            <Alert variant="destructive">
              <AlertDescription>{withdrawError}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!busy}>{m.lean_cacao_squid()}</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={!!busy}
              onClick={() => {
                if (withdrawal) void withdrawDocument(withdrawal);
              }}
            >
              {busy ? m.long_rose_skunk() : m.short_basil_goose()}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const eventNames: Record<Doc<"knowledgeAudit">["kind"], () => string> = {
  first_admin_granted: m.frosty_lime_falcon,
  staff_changed: m.golden_pepper_marten,
  staff_profile_changed: m.rusty_fig_seal,
  group_created: m.mild_hazel_salmon,
  membership_changed: m.clear_sage_bobcat,
  collection_created: m.kind_iris_wasp,
  collection_policy_changed: m.faint_pear_pigeon,
  collection_user_granted: m.olive_snowy_cat,
  collection_user_revoked: m.rose_fir_fox,
  document_registered: m.cool_plum_donkey,
  document_replaced: m.wry_fennel_hyena,
  document_withdrawn: m.red_thistle_sparrow,
  index_ready: m.sweet_anise_mole,
  index_failed: m.firm_sorrel_bass,
  index_retried: m.wise_cacao_panda,
};

type OperationsMetrics = FunctionReturnType<typeof api.knowledgeDocuments.metrics>;
const auditColumns = createColumnHelper<
  typeof managementTableFeatures,
  OperationsMetrics["events"][number]
>();
const auditIdentifiers = [
  ["_id", m.clean_jade_lark],
  ["actorId", m.cool_ebony_hare],
  ["subjectId", m.gentle_elm_moose],
  ["groupId", m.vivid_walnut_pup],
  ["collectionId", m.rosy_lilac_swan],
  ["documentId", m.rich_birch_newt],
] as const;

function Operations({
  metrics,
  collections,
  groups,
}: {
  metrics?: OperationsMetrics;
  collections?: Array<{ _id: Id<"knowledgeCollections">; name: string }>;
  groups?: Array<{ _id: Id<"knowledgeGroups">; name: string }>;
}) {
  const locale = getLocale();
  const columns = useMemo(() => {
    const collectionNames = new Map(collections?.map(({ _id, name }) => [_id, name] as const));
    const groupNames = new Map(groups?.map(({ _id, name }) => [_id, name] as const));
    const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium" });
    return auditColumns.columns([
      auditColumns.accessor(({ at }) => new Date(at).toISOString(), {
        id: "time",
        header: () => m.walnut_sky_tern(),
        cell: ({ getValue, row }) => (
          <time className="whitespace-nowrap" dateTime={getValue()}>
            {dateTime.format(row.original.at)}
          </time>
        ),
      }),
      auditColumns.accessor(({ kind }) => eventNames[kind](), {
        id: "event",
        header: () => m.rose_elm_otter(),
      }),
      auditColumns.accessor(
        ({ collectionId }) =>
          collectionId ? (collectionNames.get(collectionId) ?? collectionId) : "—",
        { id: "collection", header: () => m.salty_ginger_yak() },
      ),
      auditColumns.accessor(
        ({ groupId }) => (groupId ? (groupNames.get(groupId) ?? groupId) : "—"),
        { id: "department", header: () => m.cedar_indigo_wren() },
      ),
      auditColumns.display({
        id: "identifiers",
        header: () => m.strong_poppy_tiger(),
        cell: ({ row }) => (
          <details className="min-w-32">
            <summary className="cursor-pointer">{m.copper_cloud_finch()}</summary>
            <dl className="grid gap-1 break-all">
              {auditIdentifiers.map(([key, label]) => {
                const value = row.original[key];
                return value ? (
                  <div key={key}>
                    <dt className="font-medium">{label()}</dt>
                    <dd>{value}</dd>
                  </div>
                ) : null;
              })}
            </dl>
          </details>
        ),
      }),
    ]);
  }, [collections, groups, locale]);

  if (!metrics) return <p role="status">{m.light_moss_shrimp()}</p>;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{m.moist_plum_otter()}</CardTitle>
          <CardDescription>{m.satin_pine_horse({ count: metrics.sampleSize })}</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt>{m.fine_peach_seal()}</dt>
              <dd>{metrics.grounded}</dd>
            </div>
            <div>
              <dt>{m.mellow_fennel_pig()}</dt>
              <dd>{metrics.noEvidence}</dd>
            </div>
            <div>
              <dt>{m.mild_lavender_mare()}</dt>
              <dd>{metrics.failed}</dd>
            </div>
            <div>
              <dt>{m.silver_dill_finch()}</dt>
              <dd>
                {metrics.meanDurationMs === null
                  ? m.broad_oak_shrew()
                  : `${Math.round(metrics.meanDurationMs).toLocaleString(getLocale())} ms`}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{m.neat_almond_pony()}</CardTitle>
          <CardDescription>{m.perky_ash_heron()}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ManagementTable
            rows={metrics.events}
            columns={columns}
            label={m.neat_almond_pony()}
            empty={m.quick_pear_vole()}
            searchLabel={m.silver_iris_puma()}
          />
        </CardContent>
      </Card>
    </div>
  );
}
