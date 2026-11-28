import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useId, useState } from "react";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

import { api } from "../../../../convex/_generated/api.js";
import type { Doc, Id } from "../../../../convex/_generated/dataModel.js";
import { CollectionSettings, GroupSettings, StaffSettings } from "./knowledge-admin-access.js";
import * as m from "../../../paraglide/messages.js";
import { getLocale } from "../../../paraglide/runtime.js";
import { fileErrorMessage, formatFileSize } from "~/features/files/components/user-files";

const pageSize = 20;
const maxFileBytes = 5 * 1024 * 1024;
const supportedExtension = /\.(?:pdf|docx|md|markdown)$/i;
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
      <Alert>
        <AlertDescription>
          {metrics === undefined
            ? m.soft_juniper_fox()
            : metrics.modelEnabled
              ? m.faint_sesame_moth()
              : m.round_mustard_owl()}{" "}
          {m.sandy_holly_crow()}
        </AlertDescription>
      </Alert>
      <Tabs defaultValue="documents">
        <TabsList
          aria-label={m.calm_mulberry_deer()}
          className="flex-wrap justify-start gap-y-1 group-data-horizontal/tabs:h-auto [&>[role=tab]]:h-7"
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
                  <Select value={collection._id} onValueChange={(value) => setSelection(value ?? undefined)}>
                    <SelectTrigger id={collectionLabel} className="w-full">
                      <SelectValue>{collection.name}</SelectValue>
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      <SelectGroup>
                        {collections.map(({ _id, name }) => (
                          <SelectItem key={_id} value={_id}>{name}</SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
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
            accept=".pdf,.docx,.md,.markdown"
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

  async function retryIndex(documentId: Id<"knowledgeDocuments">) {
    setRetryError(undefined);
    setBusy(documentId);
    try {
      await retry({ documentId });
    } catch (error) {
      setRetryError({ documentId, message: fileErrorMessage(error, m.wild_sage_bream()) });
    } finally {
      setBusy(undefined);
    }
  }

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
          ) : documents.results.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{m.ripe_lily_carp()}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-3">
              {documents.results.map((document) => {
                const { _id, title, latestVersion, publishedVersion } = document;
                const indexing =
                  latestVersion?.status === "queued" || latestVersion?.status === "processing";
                return (
                  <li key={_id} className="flex flex-col gap-2 border p-3">
                    <h3 className="font-medium break-words">{title}</h3>
                    <div className="flex flex-wrap gap-2">
                      <Badge variant={publishedVersion ? "default" : "outline"}>
                        {publishedVersion
                          ? m.spicy_bean_dingo({ version: publishedVersion.number })
                          : latestVersion
                            ? m.fresh_pepper_orca()
                            : m.lucid_peony_lion()}
                      </Badge>
                      {latestVersion && (
                        <Badge
                          variant={latestVersion.status === "failed" ? "destructive" : "secondary"}
                        >
                          {m.merry_lemon_dodo({
                            version: latestVersion.number,
                            status: versionStatus[latestVersion.status](),
                          })}
                        </Badge>
                      )}
                    </div>
                    {latestVersion && (
                      <p className="text-muted-foreground text-sm break-words">
                        {latestVersion.filename}
                        {latestVersion.effectiveDate
                          ? ` · ${m.proud_oat_ibis({
                              date: new Date(latestVersion.effectiveDate).toLocaleDateString(
                                getLocale(),
                                { timeZone: "UTC" },
                              ),
                            })}`
                          : ""}
                      </p>
                    )}
                    {latestVersion?.error && (
                      <Alert variant="destructive">
                        <AlertDescription>{latestVersion.error}</AlertDescription>
                      </Alert>
                    )}
                    {retryError?.documentId === _id && (
                      <Alert variant="destructive">
                        <AlertDescription>{retryError.message}</AlertDescription>
                      </Alert>
                    )}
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
                      {latestVersion?.status === "failed" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!!busy}
                          aria-label={m.airy_wheat_robin({ title })}
                          onClick={() => void retryIndex(_id)}
                        >
                          {busy === _id && !withdrawal
                            ? m.shady_lotus_ape()
                            : m.sweet_clove_koala()}
                        </Button>
                      )}
                      {(publishedVersion || indexing || latestVersion?.status === "failed") && (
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
                  </li>
                );
              })}
            </ul>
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
  bootstrap: m.frosty_lime_falcon,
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

function Operations({
  metrics,
  collections,
  groups,
}: {
  metrics?: FunctionReturnType<typeof api.knowledgeDocuments.metrics>;
  collections?: Array<{ _id: Id<"knowledgeCollections">; name: string }>;
  groups?: Array<{ _id: Id<"knowledgeGroups">; name: string }>;
}) {
  if (!metrics) return <p role="status">{m.light_moss_shrimp()}</p>;
  const collectionNames = new Map(collections?.map(({ _id, name }) => [_id, name] as const));
  const groupNames = new Map(groups?.map(({ _id, name }) => [_id, name] as const));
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
        <CardContent>
          {metrics.events.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{m.quick_pear_vole()}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-3">
              {metrics.events.map(
                ({ _id, kind, at, actorId, subjectId, groupId, collectionId, documentId }) => (
                  <li key={_id} className="flex flex-col gap-1 border p-3">
                    <h3 className="font-medium">{eventNames[kind]()}</h3>
                    <time
                      className="text-muted-foreground text-sm"
                      dateTime={new Date(at).toISOString()}
                    >
                      {new Date(at).toLocaleString(getLocale())}
                    </time>
                    {collectionId && collectionNames.has(collectionId) && (
                      <p className="text-sm break-words">
                        {m.wiry_oregano_dolphin({ name: collectionNames.get(collectionId) ?? "" })}
                      </p>
                    )}
                    {groupId && groupNames.has(groupId) && (
                      <p className="text-sm break-words">
                        {m.plump_aloe_magpie({ name: groupNames.get(groupId) ?? "" })}
                      </p>
                    )}
                    <details className="text-sm">
                      <summary className="cursor-pointer">{m.strong_poppy_tiger()}</summary>
                      <dl className="grid break-all">
                        <div>
                          <dt className="inline font-medium">{m.clean_jade_lark()}</dt>
                          <dd className="inline">{_id}</dd>
                        </div>
                        {actorId && (
                          <div>
                            <dt className="inline font-medium">{m.cool_ebony_hare()}</dt>
                            <dd className="inline">{actorId}</dd>
                          </div>
                        )}
                        {subjectId && (
                          <div>
                            <dt className="inline font-medium">{m.gentle_elm_moose()}</dt>
                            <dd className="inline">{subjectId}</dd>
                          </div>
                        )}
                        {groupId && (
                          <div>
                            <dt className="inline font-medium">{m.vivid_walnut_pup()}</dt>
                            <dd className="inline">{groupId}</dd>
                          </div>
                        )}
                        {collectionId && (
                          <div>
                            <dt className="inline font-medium">{m.rosy_lilac_swan()}</dt>
                            <dd className="inline">{collectionId}</dd>
                          </div>
                        )}
                        {documentId && (
                          <div>
                            <dt className="inline font-medium">{m.rich_birch_newt()}</dt>
                            <dd className="inline">{documentId}</dd>
                          </div>
                        )}
                      </dl>
                    </details>
                  </li>
                ),
              )}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
