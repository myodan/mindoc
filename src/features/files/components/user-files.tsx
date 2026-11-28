import { useAction, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { api } from "../../../../convex/_generated/api.js";
import type { Id } from "../../../../convex/_generated/dataModel.js";
import {
  ATTACHMENT_ACCEPT,
  MAX_FILE_BYTES,
  attachmentMediaType,
} from "../../../../convex/attachmentConfig.js";
import * as m from "../../../paraglide/messages.js";
import { getLocale } from "../../../paraglide/runtime.js";

export type FileChoice = { _id: Id<"userFiles">; name: string };

export function fileErrorMessage(error: unknown, fallback: string) {
  return error instanceof ConvexError && typeof error.data === "string" ? error.data : fallback;
}

export function formatFileSize(bytes: number) {
  const units = [
    [1024 ** 3, "GiB"],
    [1024 ** 2, "MiB"],
    [1024, "KiB"],
    [1, "B"],
  ] as const;
  const [scale, unit] = units.find(([size]) => bytes >= size) ?? units[3];
  const value = bytes / scale;
  return `${value.toLocaleString(getLocale(), { maximumFractionDigits: 1 })} ${unit}`;
}

export function UploadFileButton({
  disabled,
  onUploaded,
  onUploadingChange,
}: {
  disabled?: boolean;
  onUploaded?: (file: FileChoice) => void;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const upload = useMutation(api.files.upload);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string>();

  async function uploadFile(file: File) {
    setError(undefined);
    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      setError(m.peach_reef_iris({ size: formatFileSize(MAX_FILE_BYTES) }));
      return;
    }
    if (!attachmentMediaType(file.name)) {
      setError(m.thyme_moth_rainbow());
      return;
    }
    setUploading(true);
    onUploadingChange?.(true);
    try {
      const { _id, name } = await upload({ filename: file.name, bytes: await file.arrayBuffer() });
      onUploaded?.({ _id, name });
    } catch (cause) {
      setError(fileErrorMessage(cause, m.bronze_oriole_lane()));
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <input
        ref={input}
        type="file"
        accept={ATTACHMENT_ACCEPT}
        hidden
        disabled={disabled || uploading}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void uploadFile(file);
        }}
      />
      <Button
        type="button"
        variant="outline"
        disabled={disabled || uploading}
        onClick={() => input.current?.click()}
      >
        {uploading ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
        {uploading ? m.lilac_bay_twilight() : m.tulip_fox_pond()}
      </Button>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

export function FileDownloadButton({
  fileId,
  name,
  compact,
}: {
  fileId: string;
  name: string;
  compact?: boolean;
}) {
  const download = useAction(api.files.download);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function downloadFile() {
    setPending(true);
    setError(undefined);
    try {
      const file = await download({ fileId });
      const url = URL.createObjectURL(new Blob([file.bytes], { type: "application/octet-stream" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (cause) {
      setError(fileErrorMessage(cause, m.juniper_swan_field()));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <Button
        type="button"
        variant={compact ? "ghost" : "outline"}
        size={compact ? "icon-sm" : "sm"}
        className="max-w-full"
        aria-label={m.crimson_elm_fog({ name })}
        disabled={pending}
        onClick={() => void downloadFile()}
      >
        {pending ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
        {!compact && <span className="truncate">{name}</span>}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
