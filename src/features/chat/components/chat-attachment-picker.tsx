import { usePaginatedQuery } from "convex/react";
import { FileText, Paperclip } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { InputGroupButton } from "~/components/ui/input-group";
import { Separator } from "~/components/ui/separator";
import { Spinner } from "~/components/ui/spinner";

import { api } from "../../../../convex/_generated/api.js";
import { MAX_CONTEXT_FILE_BYTES, MAX_FILE_BYTES } from "../../../../convex/attachmentConfig.js";
import * as m from "../../../paraglide/messages.js";
import { UploadFileButton, formatFileSize } from "../../files/components/user-files.js";
import type { FileChoice } from "../../files/components/user-files.js";

export function ChatAttachmentPicker({
  attached,
  disabled,
  onAttach,
}: {
  attached: Array<FileChoice>;
  disabled: boolean;
  onAttach: (file: FileChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const files = usePaginatedQuery(api.files.list, open ? {} : "skip", { initialNumItems: 20 });

  function choose(file: FileChoice) {
    onAttach(file);
    setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!uploading) setOpen(next);
      }}
    >
      <DialogTrigger
        render={
          <InputGroupButton type="button" size="icon-sm" variant="outline" className="mr-auto" />
        }
        disabled={disabled}
        aria-label={m.copper_tulip_ridge()}
        title={m.copper_tulip_ridge()}
      >
        <Paperclip />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{m.copper_tulip_ridge()}</DialogTitle>
          <DialogDescription>
            {m.silver_kite_orchard({
              fileLimit: formatFileSize(MAX_FILE_BYTES),
              totalLimit: formatFileSize(MAX_CONTEXT_FILE_BYTES),
            })}
          </DialogDescription>
        </DialogHeader>
        <UploadFileButton
          disabled={disabled}
          onUploaded={choose}
          onUploadingChange={setUploading}
        />
        <Separator />
        <h3 className="font-medium">{m.quiet_garnet_brook()}</h3>
        {files.status === "LoadingFirstPage" ? (
          <p role="status" className="flex items-center gap-2">
            <Spinner /> {m.sandy_badger_fog()}
          </p>
        ) : !files.results.length ? (
          <p className="text-muted-foreground">{m.saffron_leaf_porch()}</p>
        ) : (
          <ul
            className="flex max-h-[40dvh] flex-col gap-1 overflow-y-auto"
            aria-label={m.misty_cricket_lane()}
          >
            {files.results.map(({ _id, name, size }) => (
              <li key={_id}>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full justify-start"
                  disabled={uploading || attached.some((file) => file._id === _id)}
                  aria-label={m.frosty_pebble_fern({ name })}
                  onClick={() => choose({ _id, name })}
                >
                  <FileText data-icon="inline-start" />
                  <span className="truncate">{name}</span>
                  <span className="text-muted-foreground ml-auto shrink-0">
                    {formatFileSize(size)}
                  </span>
                </Button>
              </li>
            ))}
            {(files.status === "CanLoadMore" || files.status === "LoadingMore") && (
              <li>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={files.status === "LoadingMore"}
                  onClick={() => files.loadMore(20)}
                >
                  {m.golden_starfish_dune()}
                </Button>
              </li>
            )}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
