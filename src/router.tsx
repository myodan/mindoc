import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexQueryClient } from "@convex-dev/react-query";
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routerWithQueryClient } from "@tanstack/react-router-with-query";

import { api } from "../convex/_generated/api";
import * as m from "./paraglide/messages.js";
import { routeTree } from "./route-tree.gen";

export function getRouter() {
  const convexUrl = import.meta.env.VITE_CONVEX_URL;
  if (!convexUrl) {
    throw new Error("VITE_CONVEX_URL is required");
  }
  const convexQueryClient = new ConvexQueryClient(convexUrl);

  const queryClient: QueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: convexQueryClient.queryFn(),
        gcTime: 5000,
      },
    },
  });
  convexQueryClient.connect(queryClient);

  const router = routerWithQueryClient(
    createRouter({
      routeTree,
      defaultPreload: "intent",
      context: { queryClient },
      scrollRestoration: true,
      defaultPreloadStaleTime: 0, // Let React Query handle all caching
      defaultErrorComponent: ({ error }) => (
        <div role="alert">
          <p>{m.silver_swaying_dove()}</p>
          {import.meta.env.DEV && <pre>{error instanceof Error ? error.stack : String(error)}</pre>}
        </div>
      ),
      defaultNotFoundComponent: () => <p>{m.route_not_found()}</p>,
      Wrap: ({ children }) => (
        <ConvexAuthProvider client={convexQueryClient.convexClient} api={api.auth}>
          {children}
        </ConvexAuthProvider>
      ),
    }),
    queryClient,
  );

  return router;
}
