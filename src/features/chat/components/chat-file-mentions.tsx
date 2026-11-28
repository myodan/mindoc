import { usePaginatedQuery } from "convex/react";
import { FileText } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ComponentProps, RefObject } from "react";

import { Command, CommandGroup, CommandItem, CommandList } from "~/components/ui/command";
import { InputGroupTextarea } from "~/components/ui/input-group";
import { Popover, PopoverContent } from "~/components/ui/popover";

import { api } from "../../../../convex/_generated/api.js";
import * as m from "../../../paraglide/messages.js";
import { formatFileSize } from "../../files/components/user-files.js";
import type { FileChoice } from "../../files/components/user-files.js";

const pageSize = 20;
const more = "load-more";

export function ChatFileMentions({
  composer,
  value,
  enabled,
  attached,
  onDraftChange,
  onAttach,
  onKeyDown,
  ...props
}: Omit<ComponentProps<typeof InputGroupTextarea>, "ref" | "value" | "onChange"> & {
  composer: RefObject<HTMLTextAreaElement | null>;
  value: string;
  enabled: boolean;
  attached: Array<FileChoice>;
  onDraftChange: (value: string) => void;
  onAttach: (file: FileChoice) => void;
}) {
  const popupId = useId();
  const list = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [composing, setComposing] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [selection, setSelection] = useState("");
  const match =
    enabled && !composing && !dismissed && caret !== null
      ? /(?:^|[\s(])@([^@\r\n]*)$/u.exec(value.slice(0, caret))
      : null;
  const files = usePaginatedQuery(api.files.list, match ? {} : "skip", {
    initialNumItems: pageSize,
  });
  const query = match?.[1].trim().toLowerCase() ?? "";
  const matches = match
    ? files.results.filter(
        (file) =>
          file.name.toLowerCase().includes(query) && !attached.some(({ _id }) => file._id === _id),
      )
    : [];
  const canLoadMore = files.status === "CanLoadMore";
  const choices = matches.map(({ _id }) => String(_id));
  if (canLoadMore) choices.push(more);
  const active = choices.includes(selection) ? selection : (choices[0] ?? "");

  useEffect(() => {
    if (match && active) {
      list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    }
  }, [active, !!match]);
  const loading = files.status === "LoadingFirstPage" || files.status === "LoadingMore";

  function choose(id: string) {
    if (id === more) {
      files.loadMore(pageSize);
      return;
    }
    const file = matches.find(({ _id }) => _id === id);
    if (!file || !match || caret === null) return;
    const start = caret - match[1].length - 1;
    onDraftChange(value.slice(0, start) + value.slice(caret));
    onAttach({ _id: file._id, name: file.name });
    setDismissed(true);
    requestAnimationFrame(() => {
      composer.current?.focus();
      composer.current?.setSelectionRange(start, start);
    });
  }

  return (
    <Popover
      open={!!match}
      onOpenChange={(open) => {
        if (!open) setDismissed(true);
      }}
    >
      <InputGroupTextarea
        {...props}
        ref={composer}
        value={value}
        aria-controls={match ? popupId : undefined}
        onChange={(event) => {
          setDismissed(false);
          setSelection("");
          setCaret(event.currentTarget.selectionStart);
          onDraftChange(event.currentTarget.value);
        }}
        onSelect={(event) => {
          const { selectionStart, selectionEnd } = event.currentTarget;
          setCaret(selectionStart === selectionEnd ? selectionStart : null);
        }}
        onBlur={() => setCaret(null)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || composing) return;
          if (match && event.key === "Escape") {
            event.preventDefault();
            setDismissed(true);
            return;
          }
          if (match && choices.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            const direction = event.key === "ArrowDown" ? 1 : -1;
            setSelection(
              choices[(choices.indexOf(active) + direction + choices.length) % choices.length],
            );
            return;
          }
          if (match && event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            if (active) choose(active);
            return;
          }
          onKeyDown?.(event);
        }}
      />
      <PopoverContent
        id={popupId}
        anchor={composer}
        side="top"
        align="start"
        initialFocus={false}
        finalFocus={false}
        aria-label={m.faded_mint_swan()}
        className="max-w-(--available-width) p-0"
        onMouseDown={(event) => event.preventDefault()}
      >
        <Command
          label={m.faded_mint_swan()}
          shouldFilter={false}
          value={active}
          onValueChange={setSelection}
        >
          <CommandList ref={list}>
            <CommandGroup heading={m.faded_mint_swan()}>
              {matches.map(({ _id, name, size }) => (
                <CommandItem key={_id} value={_id} onSelect={choose}>
                  <FileText aria-hidden="true" />
                  <span className="truncate">{name}</span>
                  <span className="text-muted-foreground ms-auto shrink-0">
                    {formatFileSize(size)}
                  </span>
                </CommandItem>
              ))}
              {canLoadMore && (
                <CommandItem value={more} onSelect={choose}>
                  {m.golden_starfish_dune()}
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
          {loading && (
            <p role="status" className="px-2 py-2">
              {m.sandy_badger_fog()}
            </p>
          )}
          {!matches.length && !loading && (
            <p role="status" className="px-2 py-2">
              {m.cobalt_woven_deer()}
            </p>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
