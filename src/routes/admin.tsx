import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "lucide-react";

import { KnowledgeAdmin } from "../features/knowledge/components/knowledge-admin.js";
import * as m from "../paraglide/messages.js";

export const Route = createFileRoute("/admin")({
  component: AdminPage,
});

function AdminPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
      <h1 className="flex items-center gap-2 text-xl font-semibold">
        <Settings size={20} aria-hidden="true" /> {m.silver_walnut_sparrow()}
      </h1>
      <KnowledgeAdmin />
    </main>
  );
}
