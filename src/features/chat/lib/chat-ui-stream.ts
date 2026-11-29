import { applySpecStreamPatch, parseSpecStreamLine } from "@json-render/core";

import {
  MAX_CHAT_UI_JSON_LENGTH,
  isBoundedChatUiValue,
  isChatUiPath,
  validateChatUiSpec,
} from "./chat-ui-catalog";

const specFenceOpen = "```spec";
const specFenceLine = /^ {0,3}```spec[ \t]*\r?$/;
const markdownFence = /^ {0,3}(`{3,}|~{3,})/;
const fenceWhitespace = /^[ \t]*\r?$/;
const maxPatches = 64;

export function openChatUiStream(chartOnly: boolean) {
  const spec: Record<string, unknown> = {};
  let fence: { marker: string; isSpec: boolean } | undefined;
  let pending = "";
  let prose = "";
  let specLength = 0;
  let patchCount = 0;
  let invalid = false;
  let changed = false;
  let messagesJson: string | undefined;

  function readPatch(line: string) {
    if (invalid) return;
    const trimmed = line.trim();
    if (!trimmed) return;

    changed = true;
    specLength += trimmed.length;
    const patch = ++patchCount <= maxPatches && specLength <= MAX_CHAT_UI_JSON_LENGTH
      ? parseSpecStreamLine(trimmed)
      : null;
    if (
      !patch ||
      (patch.op !== "add" && patch.op !== "replace" && patch.op !== "remove") ||
      !isChatUiPath(patch.path) ||
      !/^\/(?:root$|elements(?:\/|$)|state(?:\/|$))/.test(patch.path) ||
      patch.path.split("/").some((part) => /^\d+$/.test(part) && Number(part) > maxPatches) ||
      (patch.op !== "remove" && (!Object.hasOwn(patch, "value") || !isBoundedChatUiValue(patch.value)))
    ) {
      invalid = true;
      return;
    }
    try {
      applySpecStreamPatch(spec, patch);
    } catch {
      invalid = true;
    }
  }

  function readLine(line: string, newline: boolean) {
    const match = markdownFence.exec(line);
    if (match) {
      const [prefix, marker] = match;
      const info = line.slice(prefix.length);
      if (fence) {
        if (marker.startsWith(fence.marker) && fenceWhitespace.test(info)) {
          const { isSpec } = fence;
          fence = undefined;
          if (isSpec) return;
        }
      } else if (marker[0] === "~" || !info.includes("`")) {
        // Unlike the SDK's mixed stream transform, only the catalog's explicit fence is UI.
        const isSpec = specFenceLine.test(line);
        fence = { marker, isSpec };
        if (isSpec) return;
      }
    }
    if (fence?.isSpec) readPatch(line);
    else prose += line + (newline ? "\n" : "");
  }

  return (chunk: string, final: boolean) => {
    pending += chunk;
    let start = 0;
    for (let end = pending.indexOf("\n"); end !== -1; end = pending.indexOf("\n", start)) {
      readLine(pending.slice(start, end), true);
      start = end + 1;
    }
    pending = pending.slice(start);
    if (final) {
      readLine(pending, false);
      pending = "";
    }
    if (changed) {
      const candidate = invalid ? undefined : validateChatUiSpec(spec, chartOnly);
      messagesJson = candidate && JSON.stringify(candidate);
      if (messagesJson && messagesJson.length > MAX_CHAT_UI_JSON_LENGTH) messagesJson = undefined;
      changed = false;
    }
    const hideTrailing = fence?.isSpec ?? (
      specFenceOpen.startsWith(pending.replace(/^ {0,3}/, "")) || specFenceLine.test(pending)
    );
    const text = hideTrailing ? prose : prose + pending;
    return { text: text.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd(), messagesJson };
  };
}
