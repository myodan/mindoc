/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as attachmentConfig from "../attachmentConfig.js";
import type * as auth from "../auth.js";
import type * as chat from "../chat.js";
import type * as chatConfig from "../chatConfig.js";
import type * as chatGeneration from "../chatGeneration.js";
import type * as files from "../files.js";
import type * as knowledgeAccess from "../knowledgeAccess.js";
import type * as knowledgeChatAnswer from "../knowledgeChatAnswer.js";
import type * as knowledgeConfig from "../knowledgeConfig.js";
import type * as knowledgeDocuments from "../knowledgeDocuments.js";
import type * as knowledgeEmbedding from "../knowledgeEmbedding.js";
import type * as knowledgeIndex from "../knowledgeIndex.js";
import type * as knowledgeParser from "../knowledgeParser.js";
import type * as knowledgeRag from "../knowledgeRag.js";
import type * as knowledgeRetrieval from "../knowledgeRetrieval.js";
import type * as knowledgeSearch from "../knowledgeSearch.js";
import type * as openaiEnv from "../openaiEnv.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  attachmentConfig: typeof attachmentConfig;
  auth: typeof auth;
  chat: typeof chat;
  chatConfig: typeof chatConfig;
  chatGeneration: typeof chatGeneration;
  files: typeof files;
  knowledgeAccess: typeof knowledgeAccess;
  knowledgeChatAnswer: typeof knowledgeChatAnswer;
  knowledgeConfig: typeof knowledgeConfig;
  knowledgeDocuments: typeof knowledgeDocuments;
  knowledgeEmbedding: typeof knowledgeEmbedding;
  knowledgeIndex: typeof knowledgeIndex;
  knowledgeParser: typeof knowledgeParser;
  knowledgeRag: typeof knowledgeRag;
  knowledgeRetrieval: typeof knowledgeRetrieval;
  knowledgeSearch: typeof knowledgeSearch;
  openaiEnv: typeof openaiEnv;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  agent: import("@convex-dev/agent/_generated/component.js").ComponentApi<"agent">;
  rag: import("@convex-dev/rag/_generated/component.js").ComponentApi<"rag">;
};
