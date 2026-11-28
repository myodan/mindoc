import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ArrowLeft, FileText, FolderOpen, Trash2 } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription } from "~/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button, buttonVariants } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Progress, ProgressLabel } from "~/components/ui/progress";
import { Spinner } from "~/components/ui/spinner";

import { api } from "../../convex/_generated/api";
import { MAX_FILE_BYTES } from "../../convex/attachmentConfig";
import * as m from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import {
  FileDownloadButton,
  UploadFileButton,
  fileErrorMessage,
  formatFileSize,
} from "../features/files/components/user-files.js";
import type { FileChoice } from "../features/files/components/user-files.js";

export const Route = createFileRoute("/files")({
  validateSearch: (search: Record<string, unknown>): { thread?: string } => ({
    thread:
      typeof search.thread === "string" && search.thread.length <= 128 ? search.thread : undefined,
  }),
  component: FilesPage,
});

function FilesPage() {
  const { thread } = Route.useSearch();
  const locale = getLocale();
  const usage = useQuery(api.files.usage);
  const files = usePaginatedQuery(api.files.list, {}, { initialNumItems: 20 });
  const remove = useMutation(api.files.remove);
  const [selected, setSelected] = useState<FileChoice>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const full = !!usage && usage.usedBytes >= usage.limitBytes;

  async function removeFile(file: FileChoice) {
    setPending(true);
    setError(undefined);
    try {
      await remove({ fileId: file._id });
      setSelected(undefined);
    } catch (cause) {
      setError(fileErrorMessage(cause, m.mint_sparrow_ridge()));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <FolderOpen size={18} aria-hidden="true" /> {m.velvet_comet_brook()}
        </h1>
        <Link to="/" search={{ thread }} className={buttonVariants({ variant: "ghost" })}>
          <ArrowLeft data-icon="inline-start" /> {m.amber_otter_leaf()}
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{m.cedar_breeze_pebble()}</CardTitle>
          <CardDescription>
            {m.silver_orchard_dawn({ size: formatFileSize(MAX_FILE_BYTES) })}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-4">
          {usage ? (
            <div className="flex w-full flex-col gap-2">
              <Progress
                className="w-full"
                value={
                  usage.limitBytes > 0
                    ? Math.min(100, (usage.usedBytes / usage.limitBytes) * 100)
                    : 100
                }
              >
                <ProgressLabel>{m.frost_maple_harbor()}</ProgressLabel>
                <span className="ml-auto text-xs tabular-nums">
                  {formatFileSize(usage.usedBytes)} / {formatFileSize(usage.limitBytes)}
                </span>
              </Progress>
              <p className="text-muted-foreground text-xs">
                {usage.fileCount === 1
                  ? m.olive_swallow_stone()
                  : m.willow_cloud_moss({ count: usage.fileCount.toLocaleString(locale) })}
              </p>
            </div>
          ) : usage === undefined ? (
            <span role="status" className="flex items-center gap-2">
              <Spinner /> {m.quiet_pine_moon()}
            </span>
          ) : (
            <p className="text-muted-foreground text-sm">{m.coral_raven_echo()}</p>
          )}
          {full && (
            <Alert>
              <AlertDescription>{m.lichen_kite_tide()}</AlertDescription>
            </Alert>
          )}
          <UploadFileButton disabled={!usage || full} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{m.indigo_fern_hill()}</CardTitle>
        </CardHeader>
        <CardContent>
          {files.status === "LoadingFirstPage" ? (
            <p role="status" className="flex items-center gap-2">
              <Spinner /> {m.plum_meadow_star()}
            </p>
          ) : files.results.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FolderOpen />
                </EmptyMedia>
                <EmptyTitle>{m.russet_dew_lark()}</EmptyTitle>
                <EmptyDescription>{m.oak_mist_cove()}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col divide-y" aria-label={m.sage_river_shell()}>
              {files.results.map((file) => (
                <li key={file._id} className="flex min-w-0 items-start gap-3 py-3">
                  <FileText
                    size={16}
                    className="text-muted-foreground mt-1 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium wrap-anywhere">{file.name}</div>
                    <div className="text-muted-foreground text-xs">
                      {formatFileSize(file.size)} ·{" "}
                      {new Date(file._creationTime).toLocaleDateString(locale)}
                    </div>
                  </div>
                  <FileDownloadButton fileId={file._id} name={file.name} compact />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={m.hazel_sun_crest({ name: file.name })}
                    onClick={() => {
                      setError(undefined);
                      setSelected(file);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {(files.status === "CanLoadMore" || files.status === "LoadingMore") && (
            <Button
              type="button"
              variant="outline"
              disabled={files.status === "LoadingMore"}
              onClick={() => files.loadMore(20)}
            >
              {m.ash_falcon_glade()}
            </Button>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && !pending) setSelected(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {m.apricot_lake_dove({ name: selected?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>{m.ivory_snow_valley()}</AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{m.copper_petal_wind()}</AlertDialogCancel>
            <AlertDialogAction
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() => {
                if (selected) void removeFile(selected);
              }}
            >
              {pending ? m.sable_wren_blossom() : m.birch_finch_rain()}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
