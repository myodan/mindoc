import { createStateStore } from "@json-render/react";
import type { Spec } from "@json-render/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { chatUiSubmissionSchema } from "../lib/chat-ui-catalog.js";
import type { ChatUiSubmission } from "../lib/chat-ui-catalog.js";
import { readSavedChatUi } from "../lib/chat-ui-history.js";
import { ChatUiInteractiveContext, ChatUiRenderer } from "./chat-ui-registry.js";

function LiveChatUi({
  spec,
  onAction,
}: {
  spec: Spec;
  onAction?: (event: ChatUiSubmission) => void;
}) {
  const [store] = useState(() => createStateStore(spec.state));
  const { state } = spec;
  useEffect(() => {
    // Applying saved state must not reset inputs edited since the submit.
    const updates: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(state ?? {})) {
      if (key !== "form") updates[`/${key}`] = value;
    }
    store.update(updates);
  }, [store, state]);

  // ActionProvider captures its handlers once; keep the callback current without
  // remounting the provider and discarding its state.
  const onActionRef = useRef(onAction);
  useLayoutEffect(() => {
    onActionRef.current = onAction;
  }, [onAction]);
  const dispatchAction = useCallback((name: string, params?: Record<string, unknown>) => {
    const submit = onActionRef.current;
    if (name !== "submit" || !submit || !params) return;

    const { values } = params;
    if (!values || typeof values !== "object" || Array.isArray(values)) return;
    const submission = chatUiSubmissionSchema.safeParse({
      ...params,
      values: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value ?? null])),
    });
    if (submission.success) submit(submission.data);
  }, []);

  return (
    <div className="grid w-full min-w-0 gap-2 wrap-anywhere">
      <ChatUiInteractiveContext.Provider value={Boolean(onAction)}>
        <ChatUiRenderer spec={spec} store={store} onAction={dispatchAction} />
      </ChatUiInteractiveContext.Provider>
    </div>
  );
}

export default function ChatUiSurface({
  reply: { messagesJson, summary },
  updates,
  onAction,
}: {
  reply: { messagesJson: string; summary: string };
  updates?: string[];
  onAction?: (event: ChatUiSubmission) => void;
}) {
  const spec = useMemo(() => readSavedChatUi(messagesJson, updates), [messagesJson, updates]);
  return spec ? (
    <LiveChatUi key={messagesJson} spec={spec} onAction={onAction} />
  ) : (
    <p className="whitespace-pre-wrap">{summary}</p>
  );
}
