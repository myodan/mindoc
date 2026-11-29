import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { REASONING_EFFORTS } from "./chatConfig";

const reasoningEffort = v.union(...REASONING_EFFORTS.map((effort) => v.literal(effort)));
export const chatModelSettings = v.object({
  model: v.string(),
  reasoningEffort: v.optional(reasoningEffort),
});
export const chatModelOption = v.object({ id: v.string(), efforts: v.array(reasoningEffort) });

export const chatOutcome = v.union(
  v.literal("idle"),
  v.literal("failed"),
  v.literal("unconfigured"),
  v.literal("stopped"),
);

export const knowledgeRole = v.union(v.literal("employee"), v.literal("admin"));
export const knowledgeCollectionPolicy = v.object({
  allStaff: v.boolean(),
  groupIds: v.array(v.id("knowledgeGroups")),
});
export const knowledgeFormat = v.union(
  v.literal("pdf"),
  v.literal("docx"),
  v.literal("hwp"),
  v.literal("markdown"),
);
export const knowledgeVersionStatus = v.union(
  v.literal("queued"),
  v.literal("processing"),
  v.literal("ready"),
  v.literal("failed"),
);
export const knowledgeEmbeddingDimensions = 1536;
export const knowledgeChunkContent = v.object({
  ordinal: v.number(),
  text: v.string(),
  page: v.optional(v.number()),
  section: v.optional(v.string()),
});
export const knowledgeAuditKind = v.union(
  v.literal("bootstrap"),
  v.literal("staff_changed"),
  v.literal("staff_profile_changed"),
  v.literal("group_created"),
  v.literal("membership_changed"),
  v.literal("collection_created"),
  v.literal("collection_policy_changed"),
  v.literal("collection_user_granted"),
  v.literal("collection_user_revoked"),
  v.literal("document_registered"),
  v.literal("document_replaced"),
  v.literal("document_withdrawn"),
  v.literal("index_ready"),
  v.literal("index_failed"),
  v.literal("index_retried"),
);
export const knowledgeAnswerOutcome = v.union(
  v.literal("general"),
  v.literal("grounded"),
  v.literal("no_evidence"),
  v.literal("failed"),
);

export default defineSchema({
  users: defineTable({
    name: v.optional(v.string()),
    fileQuotaBytes: v.optional(v.number()),
    fileBytesUsed: v.optional(v.number()),
    fileCount: v.optional(v.number()),
    knowledgeRole: v.optional(knowledgeRole),
  })
    .index("by_knowledgeRole", ["knowledgeRole"])
    .searchIndex("search_name", { searchField: "name", filterFields: ["knowledgeRole"] }),
  userFiles: defineTable({
    ownerId: v.id("users"),
    storageId: v.id("_storage"),
    name: v.string(),
    mediaType: v.string(),
    size: v.number(),
  }).index("by_ownerId", ["ownerId"]),
  openaiModelCatalog: defineTable({
    provider: v.literal("openai"),
    models: v.optional(v.array(v.string())),
    chatModels: v.optional(v.array(chatModelOption)),
    version: v.optional(v.literal(2)),
    updatedAt: v.number(),
  }).index("by_provider", ["provider"]),
  chatThreads: defineTable({
    ownerId: v.id("users"),
    knowledgeCollectionId: v.optional(v.id("knowledgeCollections")),
    knowledgeMode: v.optional(v.union(v.literal("auto"), v.literal("search"))),
    previousPrompt: v.optional(v.object({ messageId: v.string(), order: v.number() })),
    knowledgeStartOrder: v.optional(v.number()),
    // Historical search control; retained for already-saved conversations.
    skipKnowledge: v.optional(v.boolean()),
    agentThreadId: v.string(),
    title: v.string(),
    updatedAt: v.number(),
    lastPrompt: v.optional(
      v.object({
        messageId: v.string(),
        order: v.number(),
        // Historical per-turn choice, no longer used to schedule replies.
        webSearch: v.optional(v.literal(true)),
        // Older saved turns can still contain this flag; generation no longer reads it.
        cardReply: v.optional(v.literal(true)),
      }),
    ),
    jobId: v.optional(v.id("_scheduled_functions")),
    replyPreview: v.optional(
      v.object({
        jobId: v.id("_scheduled_functions"),
        text: v.string(),
        // JSON-render spec snapshot; prior jobs used this key for a message batch.
        messagesJson: v.optional(v.string()),
        contextVersionIds: v.array(v.id("knowledgeVersions")),
      }),
    ),
    stopping: v.optional(v.boolean()),
    outcome: v.optional(chatOutcome),
  }).index("by_ownerId_and_updatedAt", ["ownerId", "updatedAt"]),
  chatSurfaces: defineTable({
    threadId: v.id("chatThreads"),
    order: v.number(),
    // Keep the persisted keys so previously stored surfaces remain readable.
    messagesJson: v.string(),
    updates: v.array(v.object({ surfaceId: v.string(), message: v.string() })),
  }).index("by_threadId_and_order", ["threadId", "order"]),
  knowledgeGroups: defineTable({
    name: v.string(),
  }),
  knowledgeMemberships: defineTable({
    userId: v.id("users"),
    groupId: v.id("knowledgeGroups"),
  })
    .index("by_userId_and_groupId", ["userId", "groupId"])
    .index("by_groupId_and_userId", ["groupId", "userId"]),
  knowledgeCollections: defineTable({
    name: v.string(),
    accessPolicy: v.optional(knowledgeCollectionPolicy),
    // Collections created before multi-department access keep their original policy.
    groupId: v.optional(v.id("knowledgeGroups")),
  }),
  knowledgeCollectionGrants: defineTable({
    collectionId: v.id("knowledgeCollections"),
    userId: v.id("users"),
  })
    .index("by_collectionId_and_userId", ["collectionId", "userId"])
    .index("by_userId_and_collectionId", ["userId", "collectionId"]),
  knowledgeDocuments: defineTable({
    collectionId: v.id("knowledgeCollections"),
    title: v.string(),
    searchable: v.boolean(),
    publishedVersionId: v.optional(v.id("knowledgeVersions")),
    pendingVersionId: v.optional(v.id("knowledgeVersions")),
    latestVersionId: v.optional(v.id("knowledgeVersions")),
    versionCount: v.number(),
    publicationEpoch: v.number(),
    updatedAt: v.number(),
  })
    .index("by_collectionId_and_updatedAt", ["collectionId", "updatedAt"])
    .index("by_collectionId_and_searchable_and_updatedAt", [
      "collectionId",
      "searchable",
      "updatedAt",
    ])
    .searchIndex("search_title", {
      searchField: "title",
      filterFields: ["collectionId", "searchable"],
    }),
  knowledgeVersions: defineTable({
    documentId: v.id("knowledgeDocuments"),
    number: v.number(),
    filename: v.string(),
    format: knowledgeFormat,
    storageId: v.id("_storage"),
    effectiveDate: v.optional(v.string()),
    publicationEpoch: v.number(),
    status: knowledgeVersionStatus,
    error: v.optional(v.string()),
    jobId: v.optional(v.id("_scheduled_functions")),
  }).index("by_documentId_and_number", ["documentId", "number"]),
  knowledgeChunks: defineTable({
    collectionId: v.id("knowledgeCollections"),
    documentId: v.id("knowledgeDocuments"),
    versionId: v.id("knowledgeVersions"),
    active: v.boolean(),
    // One equality must filter both collection and active state in vector search.
    activeScope: v.string(),
    searchText: v.string(),
    embedding: v.array(v.float64()),
    ...knowledgeChunkContent.fields,
  })
    .index("by_versionId_and_ordinal", ["versionId", "ordinal"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["collectionId", "active"],
    })
    .vectorIndex("by_embedding", {
      vectorField: "embedding",
      dimensions: knowledgeEmbeddingDimensions,
      filterFields: ["activeScope"],
    }),
  knowledgeAnswers: defineTable({
    threadId: v.id("chatThreads"),
    order: v.number(),
    contextVersionIds: v.array(v.id("knowledgeVersions")),
    citationChunkIds: v.array(v.id("knowledgeChunks")),
    messagesJson: v.optional(v.string()),
    outcome: knowledgeAnswerOutcome,
    durationMs: v.number(),
    createdAt: v.number(),
  })
    .index("by_threadId_and_order", ["threadId", "order"])
    .index("by_createdAt", ["createdAt"]),
  knowledgeAudit: defineTable({
    kind: knowledgeAuditKind,
    actorId: v.optional(v.id("users")),
    collectionId: v.optional(v.id("knowledgeCollections")),
    documentId: v.optional(v.id("knowledgeDocuments")),
    subjectId: v.optional(v.id("users")),
    groupId: v.optional(v.id("knowledgeGroups")),
    at: v.number(),
  })
    .index("by_at", ["at"])
    .index("by_kind", ["kind"]),
});
