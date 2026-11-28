import { createFileRoute } from "@tanstack/react-router";

import { ChatWorkspace } from "../features/chat/components/chat-workspace";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { thread?: string } => ({
    thread:
      typeof search.thread === "string" && search.thread.length <= 128 ? search.thread : undefined,
  }),
  component: ChatWorkspace,
});
