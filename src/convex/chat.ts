import {
  abortStream,
  createThread,
  listUIMessages,
  saveMessage,
  syncStreams,
  vStreamArgs,
  vStreamUIMessagesReturnValue,
} from "@convex-dev/agent";
import { vSource, vStreamDelta, vStreamMessage } from "@convex-dev/agent/validators";
import { getAuthUserId } from "@convex-dev/auth/server";
import { getFunctionName, paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";

import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { env, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { ATTACHMENT_PROTOCOL, MAX_CONTEXT_FILE_BYTES } from "./attachmentConfig";
import { MAX_PROMPT_LENGTH, isAllowedChatModel } from "./chatConfig";
import { readableCollection, readableVersion, viewer } from "./knowledgeAccess";
import {
  MAX_KNOWLEDGE_ANSWER_LENGTH,
  MAX_KNOWLEDGE_ANSWER_SOURCES,
  knowledgeCitationOrder,
  noKnowledgeEvidence,
} from "./knowledgeChatAnswer";
import type { KnowledgeGeneration } from "./knowledgeChatAnswer";
import schema, {
  chatModelOption,
  chatModelSettings,
  chatOutcome,
  knowledgeAnswerOutcome,
} from "./schema";

const threadStatus = v.union(chatOutcome, v.literal("generating"), v.literal("stopping"));
const threadItem = schema.doc("chatThreads").pick("_id", "title");
const knowledgeCollection = schema.doc("knowledgeCollections").pick("_id", "name");
const knowledgeSource = schema
  .doc("knowledgeChunks")
  .pick("_id", "documentId", "versionId", "text", "page", "section")
  .extend({
    title: v.string(),
    number: v.number(),
    effectiveDate: v.optional(v.string()),
  });
const generationSlot = { threadId: v.id("chatThreads"), promptMessageId: v.string() };

function configuredKnowledgeStatus() {
  return env.OPENAI_API_KEY?.trim() ? "ready" : "unconfigured";
}

export const knowledgeModelStatus = query({
  args: {},
  returns: v.union(v.literal("disabled"), v.literal("unconfigured"), v.literal("ready")),
  handler: async (ctx) =>
    (await viewer(ctx))?.knowledgeRole ? configuredKnowledgeStatus() : "disabled",
});

function readModelCatalog(ctx: QueryCtx) {
  return ctx.db
    .query("openaiModelCatalog")
    .withIndex("by_provider", (q) => q.eq("provider", "openai"))
    .unique();
}

export const modelCatalog = internalQuery({
  args: {},
  returns: v.union(v.null(), schema.doc("openaiModelCatalog")),
  handler: readModelCatalog,
});

export const saveModelCatalog = internalMutation({
  args: { chatModels: v.array(chatModelOption) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const catalog = await readModelCatalog(ctx);
    const fields = { ...args, updatedAt: Date.now(), version: 2 as const };
    if (catalog)
      await ctx.db.patch("openaiModelCatalog", catalog._id, { ...fields, models: undefined });
    else await ctx.db.insert("openaiModelCatalog", { provider: "openai", ...fields });
    return null;
  },
});

async function requireAvailableModel(
  ctx: QueryCtx,
  { model, reasoningEffort }: Infer<typeof chatModelSettings>,
) {
  const option = (await readModelCatalog(ctx))?.chatModels?.find(({ id }) => id === model);
  if (!isAllowedChatModel(model) || !option)
    throw new ConvexError("Select an available GPT-6 model.");
  if (reasoningEffort !== undefined && !option.efforts.includes(reasoningEffort)) {
    throw new ConvexError("This model does not support the selected reasoning effort.");
  }
}

async function ownedThread(ctx: QueryCtx, threadId: string, knownOwnerId?: Id<"users">) {
  const id = ctx.db.normalizeId("chatThreads", threadId);
  if (!id) return null;
  const ownerId = knownOwnerId ?? (await getAuthUserId(ctx, components.auth));
  if (!ownerId) return null;
  const thread = await ctx.db.get("chatThreads", id);
  return thread?.ownerId === ownerId ? thread : null;
}

async function activeAgentThread(ctx: QueryCtx, thread: Doc<"chatThreads">) {
  const saved = await ctx.runQuery(components.agent.threads.getThread, {
    threadId: thread.agentThreadId,
  });
  return saved?.status === "active" && saved.userId === thread.ownerId;
}

async function knowledgeThreadAccess(ctx: QueryCtx, thread: Doc<"chatThreads">) {
  if (!thread.knowledgeCollectionId && !thread.knowledgeMode) return null;
  const user = await ctx.db.get("users", thread.ownerId);
  if (!user?.knowledgeRole || !(await activeAgentThread(ctx, thread))) return null;
  const collection = thread.knowledgeCollectionId
    ? await readableCollection(ctx, user, thread.knowledgeCollectionId)
    : null;
  return thread.knowledgeCollectionId && !collection ? null : { user, collection };
}

async function activeKnowledgeSlot(
  ctx: QueryCtx,
  thread: Doc<"chatThreads">,
  promptMessageId: string,
) {
  if (!thread.jobId || thread.stopping || thread.lastPrompt?.messageId !== promptMessageId)
    return null;
  const job = await ctx.db.system.get("_scheduled_functions", thread.jobId);
  if (job?.state.kind !== "inProgress") return null;
  const generationName = getFunctionName(internal.chatGeneration.generate);
  // Deployed scheduler rows include the bundled module's .js extension.
  if (job.name !== generationName && job.name !== generationName.replace(":", ".js:")) return null;
  const [scheduled]: Array<unknown> = job.args;
  if (
    !scheduled ||
    typeof scheduled !== "object" ||
    !("threadId" in scheduled) ||
    scheduled.threadId !== thread._id ||
    !("promptMessageId" in scheduled) ||
    scheduled.promptMessageId !== promptMessageId
  )
    return null;
  return await knowledgeThreadAccess(ctx, thread);
}

async function knowledgeQuestion(
  ctx: QueryCtx,
  thread: Doc<"chatThreads">,
  promptMessageId: string,
  expectedOrder = thread.lastPrompt?.order,
) {
  const [prompt] = await ctx.runQuery(components.agent.messages.getMessagesByIds, {
    messageIds: [promptMessageId],
  });
  if (
    prompt?.threadId !== thread.agentThreadId ||
    prompt.userId !== thread.ownerId ||
    prompt.order !== expectedOrder ||
    prompt.status !== "success" ||
    prompt.message?.role !== "user" ||
    prompt.fileIds?.length
  )
    return null;
  const { content } = prompt.message;
  const question = (
    typeof content === "string"
      ? content
      : content.every((part) => part.type === "text")
        ? content.map((part) => part.text).join("\n")
        : ""
  ).trim();
  return question && question.length <= MAX_PROMPT_LENGTH ? question : null;
}

type ReadableKnowledgeVersion = {
  version: Doc<"knowledgeVersions">;
  document: Doc<"knowledgeDocuments">;
  collection: Doc<"knowledgeCollections">;
};
type VersionReader = (
  versionId: Id<"knowledgeVersions">,
) => Promise<ReadableKnowledgeVersion | null>;
type ReadableKnowledgeVersions = Map<Id<"knowledgeVersions">, ReadableKnowledgeVersion>;

async function readContextVersions(
  versionIds: Array<Id<"knowledgeVersions">>,
  collectionId: Id<"knowledgeCollections"> | undefined,
  readVersion: VersionReader,
) {
  if (
    versionIds.length > MAX_KNOWLEDGE_ANSWER_SOURCES ||
    new Set(versionIds).size !== versionIds.length
  )
    return null;
  const versions: ReadableKnowledgeVersions = new Map();
  for (const result of await Promise.all(versionIds.map(readVersion))) {
    if (!result || (collectionId && result.collection._id !== collectionId)) return null;
    versions.set(result.version._id, result);
  }
  return versions;
}

function answerAt(ctx: QueryCtx, threadId: Id<"chatThreads">, order: number) {
  return ctx.db
    .query("knowledgeAnswers")
    .withIndex("by_threadId_and_order", (q) => q.eq("threadId", threadId).eq("order", order))
    .unique();
}

async function readCitationSources(
  ctx: QueryCtx,
  citationIds: Array<Id<"knowledgeChunks">>,
  versions: ReadableKnowledgeVersions,
) {
  if (
    citationIds.length > MAX_KNOWLEDGE_ANSWER_SOURCES ||
    new Set(citationIds).size !== citationIds.length
  )
    return null;
  const sources = [];
  for (const chunk of await Promise.all(
    citationIds.map((id) => ctx.db.get("knowledgeChunks", id)),
  )) {
    if (!chunk) return null;
    const source = versions.get(chunk.versionId);
    if (
      !source ||
      chunk.documentId !== source.document._id ||
      chunk.collectionId !== source.collection._id
    )
      return null;
    const { _id, documentId, versionId, text, page, section } = chunk;
    const { title } = source.document;
    const { number, effectiveDate } = source.version;
    sources.push({ _id, documentId, versionId, title, number, effectiveDate, page, section, text });
  }
  return sources;
}

async function generationState(
  ctx: QueryCtx,
  thread: Doc<"chatThreads">,
): Promise<Infer<typeof threadStatus>> {
  if (!thread.jobId) return thread.outcome ?? "idle";
  const job = await ctx.db.system.get("_scheduled_functions", thread.jobId);
  if (job?.state.kind === "pending" || job?.state.kind === "inProgress") {
    return thread.stopping ? "stopping" : "generating";
  }
  return thread.stopping ? "stopped" : "failed";
}

async function queueReply(
  ctx: MutationCtx,
  threadId: Id<"chatThreads">,
  prompt: NonNullable<Doc<"chatThreads">["lastPrompt"]>,
  settings: Infer<typeof chatModelSettings>,
  knowledge = false,
) {
  if (knowledge && configuredKnowledgeStatus() !== "ready") {
    await ctx.db.patch("chatThreads", threadId, {
      jobId: undefined,
      lastPrompt: prompt,
      updatedAt: Date.now(),
      stopping: undefined,
      outcome: "unconfigured",
    });
    return;
  }
  const jobId = await ctx.scheduler.runAfter(0, internal.chatGeneration.generate, {
    threadId,
    promptMessageId: prompt.messageId,
    ...settings,
  });
  await ctx.db.patch("chatThreads", threadId, {
    jobId,
    lastPrompt: prompt,
    updatedAt: Date.now(),
    stopping: undefined,
    outcome: undefined,
  });
}

export const listThreads = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(threadItem),
  handler: async (ctx, { paginationOpts }) => {
    const ownerId = await getAuthUserId(ctx, components.auth);
    if (!ownerId) return { page: [], isDone: true, continueCursor: "" };
    const page = await ctx.db
      .query("chatThreads")
      .withIndex("by_ownerId_and_updatedAt", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .paginate(paginationOpts);
    if (!page.page.some((thread) => thread.knowledgeCollectionId || thread.knowledgeMode)) {
      return { ...page, page: page.page.map(({ _id, title }) => ({ _id, title })) };
    }
    const user = await ctx.db.get("users", ownerId);
    const collections = new Map<
      Id<"knowledgeCollections">,
      Promise<Doc<"knowledgeCollections"> | null>
    >();
    const items = await Promise.all(
      page.page.map(async (thread) => {
        const { _id, title, knowledgeCollectionId } = thread;
        if (
          thread.knowledgeMode &&
          (!user?.knowledgeRole || !(await activeAgentThread(ctx, thread)))
        )
          return null;
        if (knowledgeCollectionId) {
          if (!collections.has(knowledgeCollectionId)) {
            collections.set(
              knowledgeCollectionId,
              readableCollection(ctx, user, knowledgeCollectionId),
            );
          }
          if (
            !(await collections.get(knowledgeCollectionId)) ||
            !(await activeAgentThread(ctx, thread))
          )
            return null;
        }
        return { _id, title };
      }),
    );
    return { ...page, page: items.filter((item) => item !== null) };
  },
});

export const renameThread = mutation({
  args: { threadId: v.id("chatThreads"), title: v.string() },
  returns: v.null(),
  handler: async (ctx, { threadId, title: rawTitle }) => {
    const thread = await ownedThread(ctx, threadId);
    if (!thread) throw new ConvexError("Conversation not found.");
    const title = rawTitle.trim();
    if (!title || title.length > 100) throw new ConvexError("Invalid conversation title.");
    if (title !== thread.title) await ctx.db.patch("chatThreads", threadId, { title });
    return null;
  },
});

export const deleteThread = mutation({
  args: { threadId: v.id("chatThreads") },
  returns: v.null(),
  handler: async (ctx, { threadId }) => {
    const thread = await ownedThread(ctx, threadId);
    if (!thread) throw new ConvexError("Conversation not found.");
    if (thread.jobId) {
      const job = await ctx.db.system.get("_scheduled_functions", thread.jobId);
      if (job?.state.kind === "pending") await ctx.scheduler.cancel(thread.jobId);
    }
    await ctx.db.delete("chatThreads", threadId);
    await ctx.runMutation(components.agent.threads.deleteAllForThreadIdAsync, {
      threadId: thread.agentThreadId,
    });
    await ctx.runMutation(internal.chat.deleteThreadAnswers, { threadId });
    return null;
  },
});

export const deleteThreadAnswers = internalMutation({
  args: { threadId: v.id("chatThreads") },
  returns: v.null(),
  handler: async (ctx, { threadId }) => {
    const batch = await ctx.db
      .query("knowledgeAnswers")
      .withIndex("by_threadId_and_order", (q) => q.eq("threadId", threadId))
      .take(64);
    await Promise.all(batch.map(({ _id }) => ctx.db.delete("knowledgeAnswers", _id)));
    const surfaces = await ctx.db
      .query("chatSurfaces")
      .withIndex("by_threadId_and_order", (q) => q.eq("threadId", threadId))
      .take(64);
    await Promise.all(surfaces.map(({ _id }) => ctx.db.delete("chatSurfaces", _id)));
    if (batch.length === 64 || surfaces.length === 64) {
      await ctx.scheduler.runAfter(0, internal.chat.deleteThreadAnswers, { threadId });
    }
    return null;
  },
});

export const getThread = query({
  args: { threadId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      title: v.string(),
      status: threadStatus,
      replyPreview: v.optional(v.string()),
      surfacePreview: v.optional(v.string()),
      knowledgeCollection: v.optional(knowledgeCollection),
      knowledgeMode: v.optional(v.union(v.literal("auto"), v.literal("search"))),
      knowledgeStartOrder: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, { threadId }) => {
    const thread = await ownedThread(ctx, threadId);
    if (!thread) return null;
    const status = await generationState(ctx, thread);
    const preview = thread.replyPreview;
    const activePreview =
      status === "generating" && preview?.jobId === thread.jobId ? preview : undefined;
    if (!thread.knowledgeCollectionId && !thread.knowledgeMode)
      return {
        title: thread.title,
        status,
        replyPreview: activePreview?.text,
        surfacePreview: activePreview?.messagesJson,
      };
    const access = await knowledgeThreadAccess(ctx, thread);
    if (!access) return null;
    const previewVersions =
      activePreview?.contextVersionIds.length &&
      (await readContextVersions(activePreview.contextVersionIds, access.collection?._id, (id) =>
        readableVersion(ctx, access.user, id),
      ));
    return {
      title: thread.title,
      status,
      replyPreview: previewVersions ? activePreview.text : undefined,
      surfacePreview: previewVersions ? activePreview.messagesJson : undefined,
      knowledgeCollection: access.collection
        ? { _id: access.collection._id, name: access.collection.name }
        : undefined,
      knowledgeMode: thread.knowledgeMode,
      knowledgeStartOrder: thread.knowledgeStartOrder,
    };
  },
});

export const updateReplyPreview = internalMutation({
  args: {
    ...generationSlot,
    text: v.string(),
    messagesJson: v.optional(v.string()),
    contextVersionIds: v.array(v.id("knowledgeVersions")),
  },
  returns: v.boolean(),
  handler: async (ctx, { threadId, promptMessageId, text, messagesJson, contextVersionIds }) => {
    const thread = await ctx.db.get("chatThreads", threadId);
    if (
      !thread?.jobId ||
      thread.stopping ||
      thread.lastPrompt?.messageId !== promptMessageId ||
      text.length > MAX_KNOWLEDGE_ANSWER_LENGTH ||
      (messagesJson !== undefined && messagesJson.length > 24_000)
    )
      return false;
    if (thread.knowledgeCollectionId || thread.knowledgeMode) {
      const access = await activeKnowledgeSlot(ctx, thread, promptMessageId);
      if (
        !access ||
        !contextVersionIds.length ||
        !(await readContextVersions(contextVersionIds, access.collection?._id, (id) =>
          readableVersion(ctx, access.user, id),
        ))
      )
        return false;
    } else if (contextVersionIds.length) {
      return false;
    }
    await ctx.db.patch("chatThreads", threadId, {
      replyPreview:
        text || messagesJson
          ? { jobId: thread.jobId, text, messagesJson, contextVersionIds }
          : undefined,
    });
    return true;
  },
});

export const listMessages = query({
  args: { threadId: v.string(), paginationOpts: paginationOptsValidator, streamArgs: vStreamArgs },
  returns: vStreamUIMessagesReturnValue.extend({
    streams: v.union(
      v.object({ kind: v.literal("list"), messages: v.array(vStreamMessage) }),
      v.object({ kind: v.literal("deltas"), deltas: v.array(vStreamDelta) }),
    ),
  }),
  handler: async (ctx, args) => {
    const thread = await ownedThread(ctx, args.threadId);
    const emptyStreams =
      args.streamArgs?.kind === "deltas"
        ? { kind: "deltas" as const, deltas: [] }
        : { kind: "list" as const, messages: [] };
    if (!thread) return { page: [], isDone: true, continueCursor: "", streams: emptyStreams };
    const request = { ...args, threadId: thread.agentThreadId };
    if (thread.knowledgeCollectionId || thread.knowledgeMode) {
      const access = await knowledgeThreadAccess(ctx, thread);
      if (!access) return { page: [], isDone: true, continueCursor: "", streams: emptyStreams };
      const result = await listUIMessages(ctx, components.agent, request);
      const versions = new Map<Id<"knowledgeVersions">, Promise<ReadableKnowledgeVersion | null>>();
      const readVersion: VersionReader = (id) => {
        let version = versions.get(id);
        if (version === undefined) {
          version = readableVersion(ctx, access.user, id);
          versions.set(id, version);
        }
        return version;
      };
      const visible = await Promise.all(
        result.page.map(async (message) => {
          if (
            thread.knowledgeStartOrder !== undefined &&
            message.order < thread.knowledgeStartOrder
          )
            return true;
          if (message.status !== "success" || !message.parts.every((part) => part.type === "text"))
            return false;
          if (message.role === "user") return true;
          if (message.role !== "assistant") return false;
          const answer = await answerAt(ctx, thread._id, message.order);
          return (
            !!answer &&
            answer.outcome !== "failed" &&
            (await readContextVersions(
              answer.contextVersionIds,
              access.collection?._id,
              readVersion,
            )) !== null
          );
        }),
      );
      return {
        ...result,
        page: result.page.filter((_, index) => visible[index]),
        streams: emptyStreams,
      };
    }
    return {
      ...(await listUIMessages(ctx, components.agent, request)),
      streams: (await syncStreams(ctx, components.agent, request)) ?? emptyStreams,
    };
  },
});

export const knowledgeSources = query({
  args: { threadId: v.string(), order: v.number() },
  returns: v.union(
    v.null(),
    v.object({
      sources: v.array(knowledgeSource),
      outcome: knowledgeAnswerOutcome,
      messagesJson: v.optional(v.string()),
    }),
  ),
  handler: async (ctx, { threadId, order }) => {
    if (!Number.isSafeInteger(order) || order < 0) return null;
    const thread = await ownedThread(ctx, threadId);
    const access = thread && (await knowledgeThreadAccess(ctx, thread));
    if (!thread || !access) return null;
    const answer = await answerAt(ctx, thread._id, order);
    if (!answer || (answer.outcome === "grounded") !== answer.citationChunkIds.length > 0)
      return null;
    const versions = await readContextVersions(
      answer.contextVersionIds,
      access.collection?._id,
      (id) => readableVersion(ctx, access.user, id),
    );
    if (!versions) return null;
    const sources = await readCitationSources(ctx, answer.citationChunkIds, versions);
    return sources ? { sources, outcome: answer.outcome, messagesJson: answer.messagesJson } : null;
  },
});

export const send = mutation({
  args: {
    threadId: v.optional(v.string()),
    knowledgeCollectionId: v.optional(v.id("knowledgeCollections")),
    prompt: v.string(),
    attachmentIds: v.optional(v.array(v.id("userFiles"))),
    ...chatModelSettings.fields,
  },
  returns: v.id("chatThreads"),
  handler: async (
    ctx,
    {
      threadId: requestedThreadId,
      knowledgeCollectionId,
      prompt: rawPrompt,
      attachmentIds = [],
      ...settings
    },
  ) => {
    const prompt = rawPrompt.trim();
    if ((!prompt && !attachmentIds.length) || prompt.length > MAX_PROMPT_LENGTH)
      throw new ConvexError("Invalid message.");
    if (new Set(attachmentIds).size !== attachmentIds.length) {
      throw new ConvexError("Duplicate attachments.");
    }
    const currentUser = await getAuthUserId(ctx, components.auth);
    if (!currentUser) throw new ConvexError("Sign in to start a conversation.");
    const existing =
      requestedThreadId === undefined
        ? null
        : await ownedThread(ctx, requestedThreadId, currentUser);
    if (requestedThreadId !== undefined && !existing)
      throw new ConvexError("Conversation not found.");
    if (
      existing &&
      knowledgeCollectionId !== undefined &&
      existing.knowledgeCollectionId !== knowledgeCollectionId
    ) {
      throw new ConvexError("A conversation's knowledge scope cannot change.");
    }
    const collectionId = existing ? existing.knowledgeCollectionId : knowledgeCollectionId;
    const knowledgeMode = existing?.knowledgeMode;
    if (collectionId || knowledgeMode) {
      if (!prompt || attachmentIds.length)
        throw new ConvexError(
          "Knowledge chat requires a question and does not support private attachments.",
        );
      const access = existing
        ? await knowledgeThreadAccess(ctx, existing)
        : !!collectionId &&
          (await readableCollection(ctx, await ctx.db.get("users", currentUser), collectionId));
      if (!access) throw new ConvexError("Knowledge conversation not available.");
    }
    if ((!collectionId && !knowledgeMode) || configuredKnowledgeStatus() === "ready")
      await requireAvailableModel(ctx, settings);
    else if (!isAllowedChatModel(settings.model))
      throw new ConvexError("Select an available GPT-6 model.");
    const attachments = await Promise.all(
      attachmentIds.map(async (id) => {
        const file = await ctx.db.get("userFiles", id);
        if (file?.ownerId !== currentUser) throw new ConvexError("Attachment not available.");
        return {
          type: "file" as const,
          data: `${ATTACHMENT_PROTOCOL}${id}`,
          filename: file.name,
          mediaType: file.mediaType,
          size: file.size,
        };
      }),
    );
    if (attachments.reduce((bytes, file) => bytes + file.size, 0) > MAX_CONTEXT_FILE_BYTES) {
      throw new ConvexError("Combined attachments exceed the 36 MiB model request limit.");
    }

    let threadId: Id<"chatThreads">;
    let agentThreadId: string;
    const ownerId = currentUser;
    if (existing) {
      const state = await generationState(ctx, existing);
      if (state === "generating" || state === "stopping")
        throw new ConvexError("A reply is already in progress.");
      ({ _id: threadId, agentThreadId } = existing);
    } else {
      const title = (prompt || attachments[0].filename).replace(/\s+/g, " ").slice(0, 72);
      agentThreadId = await createThread(ctx, components.agent, { userId: ownerId, title });
      threadId = await ctx.db.insert("chatThreads", {
        ownerId,
        agentThreadId,
        title,
        updatedAt: Date.now(),
        ...(collectionId ? { knowledgeCollectionId: collectionId } : {}),
      });
    }

    const { messageId, message } = await saveMessage(ctx, components.agent, {
      threadId: agentThreadId,
      userId: ownerId,
      message: {
        role: "user",
        content: [
          ...(prompt ? [{ type: "text" as const, text: prompt }] : []),
          ...attachments.map(({ type, data, filename, mediaType }) => ({
            type,
            data,
            filename,
            mediaType,
          })),
        ],
      },
    });
    if (collectionId || knowledgeMode)
      await ctx.db.patch("chatThreads", threadId, {
        previousPrompt: existing?.lastPrompt,
      });
    await queueReply(
      ctx,
      threadId,
      { messageId, order: message.order },
      settings,
      !!(collectionId || knowledgeMode),
    );
    return threadId;
  },
});

export const retry = mutation({
  args: { threadId: v.string(), ...chatModelSettings.fields },
  returns: v.null(),
  handler: async (ctx, { threadId, ...settings }) => {
    const thread = await ownedThread(ctx, threadId);
    if (!thread?.lastPrompt) throw new ConvexError("Conversation not found.");
    if (
      (thread.knowledgeCollectionId || thread.knowledgeMode) &&
      !(await knowledgeThreadAccess(ctx, thread))
    ) {
      throw new ConvexError("Conversation not found.");
    }
    const status = await generationState(ctx, thread);
    if (status === "failed" || status === "unconfigured" || status === "stopped") {
      if (
        (!thread.knowledgeCollectionId && !thread.knowledgeMode) ||
        configuredKnowledgeStatus() === "ready"
      )
        await requireAvailableModel(ctx, settings);
      else if (!isAllowedChatModel(settings.model))
        throw new ConvexError("Select an available GPT-6 model.");
      await queueReply(
        ctx,
        thread._id,
        thread.lastPrompt,
        settings,
        !!(thread.knowledgeCollectionId || thread.knowledgeMode),
      );
    }
    return null;
  },
});

export const stop = mutation({
  args: { threadId: v.string() },
  returns: v.null(),
  handler: async (ctx, { threadId }) => {
    const thread = await ownedThread(ctx, threadId);
    if (
      !thread ||
      ((thread.knowledgeCollectionId || thread.knowledgeMode) &&
        !(await knowledgeThreadAccess(ctx, thread)))
    ) {
      throw new ConvexError("Conversation not found.");
    }
    if (!thread.jobId || !thread.lastPrompt || thread.stopping) return null;
    const job = await ctx.db.system.get("_scheduled_functions", thread.jobId);
    if (job?.state.kind === "pending") {
      await ctx.scheduler.cancel(thread.jobId);
      await ctx.db.patch("chatThreads", thread._id, { jobId: undefined, outcome: "stopped" });
    } else if (job?.state.kind === "inProgress") {
      await ctx.db.patch("chatThreads", thread._id, { stopping: true });
      if (!thread.knowledgeCollectionId && !thread.knowledgeMode) {
        await abortStream(ctx, components.agent, {
          threadId: thread.agentThreadId,
          order: thread.lastPrompt.order,
          reason: "User stopped generation",
        });
      }
    }
    return null;
  },
});

export const searchQuestion = internalQuery({
  args: generationSlot,
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, { threadId, promptMessageId }) => {
    const thread = await ctx.db.get("chatThreads", threadId);
    if (
      !thread?.jobId ||
      thread.stopping ||
      thread.lastPrompt?.messageId !== promptMessageId ||
      thread.knowledgeCollectionId ||
      thread.knowledgeMode
    )
      return null;
    return knowledgeQuestion(ctx, thread, promptMessageId);
  },
});

export const beginKnowledgeSearch = internalMutation({
  args: generationSlot,
  returns: v.boolean(),
  handler: async (ctx, { threadId, promptMessageId }) => {
    const thread = await ctx.db.get("chatThreads", threadId);
    if (
      !thread?.jobId ||
      thread.stopping ||
      thread.lastPrompt?.messageId !== promptMessageId ||
      thread.knowledgeCollectionId ||
      thread.knowledgeMode ||
      configuredKnowledgeStatus() !== "ready" ||
      !(await ctx.db.get("users", thread.ownerId))?.knowledgeRole ||
      !(await activeAgentThread(ctx, thread)) ||
      !(await knowledgeQuestion(ctx, thread, promptMessageId))
    )
      return false;
    await ctx.db.patch("chatThreads", threadId, {
      knowledgeMode: "auto",
      knowledgeStartOrder: thread.lastPrompt.order,
    });
    return true;
  },
});

export const generation = internalQuery({
  args: generationSlot,
  returns: v.union(
    v.null(),
    v.string(),
    v.object({
      userId: v.id("users"),
      collectionId: v.optional(v.id("knowledgeCollections")),
      mode: v.optional(v.union(v.literal("auto"), v.literal("search"))),
      previousQuestion: v.optional(v.string()),
      question: v.string(),
    }),
  ),
  handler: async (
    ctx,
    { threadId, promptMessageId },
  ): Promise<null | string | KnowledgeGeneration> => {
    const thread = await ctx.db.get("chatThreads", threadId);
    if (!thread?.jobId || thread.stopping || thread.lastPrompt?.messageId !== promptMessageId)
      return null;
    if (!thread.knowledgeCollectionId && !thread.knowledgeMode) return thread.agentThreadId;
    const access = await activeKnowledgeSlot(ctx, thread, promptMessageId);
    if (!access) return null;
    const question = await knowledgeQuestion(ctx, thread, promptMessageId);
    if (!question) return null;
    const previous = thread.previousPrompt;
    const previousQuestion = previous
      ? await knowledgeQuestion(ctx, thread, previous.messageId, previous.order)
      : null;
    return {
      userId: access.user._id,
      collectionId: access.collection?._id,
      mode: thread.knowledgeMode,
      question,
      previousQuestion: previousQuestion ?? undefined,
    };
  },
});

export const canGenerateKnowledgeAnswer = internalQuery({
  args: { ...generationSlot, contextVersionIds: v.array(v.id("knowledgeVersions")) },
  returns: v.boolean(),
  handler: async (ctx, { threadId, promptMessageId, contextVersionIds }) => {
    const thread = await ctx.db.get("chatThreads", threadId);
    const access = thread && (await activeKnowledgeSlot(ctx, thread, promptMessageId));
    if (!thread || !access || !(await knowledgeQuestion(ctx, thread, promptMessageId)))
      return false;
    const versions = await readContextVersions(contextVersionIds, access.collection?._id, (id) =>
      readableVersion(ctx, access.user, id),
    );
    return (
      !!versions &&
      [...versions.values()].every(
        ({ document, version }) => document.publishedVersionId === version._id,
      )
    );
  },
});

export const publishKnowledgeAnswer = internalMutation({
  args: {
    ...generationSlot,
    text: v.string(),
    messagesJson: v.optional(v.string()),
    contextVersionIds: v.array(v.id("knowledgeVersions")),
    citationChunkIds: v.array(v.id("knowledgeChunks")),
    outcome: knowledgeAnswerOutcome,
    durationMs: v.number(),
  },
  returns: v.boolean(),
  handler: async (
    ctx,
    {
      threadId,
      promptMessageId,
      text,
      messagesJson,
      contextVersionIds,
      citationChunkIds,
      outcome,
      durationMs,
    },
  ) => {
    if (!Number.isFinite(durationMs) || durationMs < 0) return false;
    const thread = await ctx.db.get("chatThreads", threadId);
    const order = thread?.lastPrompt?.order;
    if (!thread || order === undefined) return false;
    const access = await activeKnowledgeSlot(ctx, thread, promptMessageId);
    if (!access) return false;
    const question = await knowledgeQuestion(ctx, thread, promptMessageId);
    if (!question) return false;
    const previous = await answerAt(ctx, threadId, order);
    if (previous && previous.outcome !== "failed") return false;
    const versions = await readContextVersions(contextVersionIds, access.collection?._id, (id) =>
      readableVersion(ctx, access.user, id),
    );
    if (!versions) return false;
    if (outcome === "grounded") {
      const numbers = knowledgeCitationOrder(text, citationChunkIds.length);
      if (
        !numbers?.length ||
        numbers.length !== citationChunkIds.length ||
        numbers.some((number, index) => number !== index + 1) ||
        !(await readCitationSources(ctx, citationChunkIds, versions))
      )
        return false;
    } else if (
      citationChunkIds.length ||
      messagesJson !== undefined ||
      (outcome === "general" &&
        (thread.knowledgeMode !== "auto" ||
          versions.size ||
          !text.trim() ||
          text.length > MAX_KNOWLEDGE_ANSWER_LENGTH)) ||
      (outcome === "no_evidence" && text !== noKnowledgeEvidence(question)) ||
      (outcome === "failed" && text)
    )
      return false;

    if (outcome !== "failed") {
      await saveMessage(ctx, components.agent, {
        threadId: thread.agentThreadId,
        userId: thread.ownerId,
        promptMessageId,
        message: { role: "assistant", content: text },
      });
    }
    // A retry of the same prompt replaces the failed metric instead of duplicating it.
    const fields = {
      threadId,
      order,
      contextVersionIds,
      messagesJson,
      citationChunkIds,
      outcome,
      durationMs,
      createdAt: Date.now(),
    };
    if (previous) await ctx.db.patch("knowledgeAnswers", previous._id, fields);
    else await ctx.db.insert("knowledgeAnswers", fields);
    await ctx.db.patch("chatThreads", threadId, {
      jobId: undefined,
      replyPreview: undefined,
      stopping: undefined,
      outcome: outcome === "failed" ? "failed" : "idle",
    });
    return true;
  },
});

export const finish = internalMutation({
  args: { threadId: v.id("chatThreads"), promptMessageId: v.string(), outcome: chatOutcome },
  returns: v.null(),
  handler: async (ctx, { threadId, promptMessageId, outcome }) => {
    const thread = await ctx.db.get("chatThreads", threadId);
    if (thread?.jobId && thread.lastPrompt?.messageId === promptMessageId) {
      await ctx.db.patch("chatThreads", threadId, {
        jobId: undefined,
        replyPreview: undefined,
        stopping: undefined,
        outcome: thread.stopping && outcome !== "idle" ? "stopped" : outcome,
      });
    }
    return null;
  },
});

const surfaceSlot = { threadId: v.string(), order: v.number() };

async function ownedSurface(ctx: QueryCtx, threadId: string, order: number, historical = false) {
  const thread = await ownedThread(ctx, threadId);
  if (!thread) return null;
  if (thread.knowledgeCollectionId || thread.knowledgeMode) {
    if (
      !historical ||
      thread.knowledgeStartOrder === undefined ||
      order >= thread.knowledgeStartOrder ||
      !(await knowledgeThreadAccess(ctx, thread))
    )
      return null;
  }
  return ctx.db
    .query("chatSurfaces")
    .withIndex("by_threadId_and_order", (q) => q.eq("threadId", thread._id).eq("order", order))
    .unique();
}

export const surfaceReply = query({
  args: surfaceSlot,
  returns: v.union(v.null(), v.object({ messagesJson: v.string(), updates: v.array(v.string()) })),
  handler: async (ctx, { threadId, order }) => {
    const row = await ownedSurface(ctx, threadId, order, true);
    return row
      ? { messagesJson: row.messagesJson, updates: row.updates.map(({ message }) => message) }
      : null;
  },
});

export const surfaceForAction = internalQuery({
  args: surfaceSlot,
  returns: v.union(v.null(), v.object({ messagesJson: v.string() })),
  handler: async (ctx, { threadId, order }) => {
    const row = await ownedSurface(ctx, threadId, order);
    return row ? { messagesJson: row.messagesJson } : null;
  },
});

export const storeSurfaceUpdate = internalMutation({
  args: { ...surfaceSlot, surfaceId: v.string(), message: v.string() },
  returns: v.null(),
  handler: async (ctx, { threadId, order, surfaceId, message }) => {
    const row = await ownedSurface(ctx, threadId, order);
    if (!row) throw new ConvexError("Surface action not available.");
    await ctx.db.patch("chatSurfaces", row._id, {
      updates: [
        ...row.updates.filter((update) => update.surfaceId !== surfaceId),
        { surfaceId, message },
      ],
    });
    return null;
  },
});

export const publishSurfaceReply = internalMutation({
  args: {
    ...generationSlot,
    text: v.string(),
    messagesJson: v.optional(v.string()),
    sources: v.optional(v.array(vSource)),
  },
  returns: v.boolean(),
  handler: async (ctx, { threadId, promptMessageId, text, messagesJson, sources }) => {
    const thread = await ctx.db.get("chatThreads", threadId);
    if (
      !thread?.jobId ||
      thread.stopping ||
      thread.lastPrompt?.messageId !== promptMessageId ||
      thread.knowledgeCollectionId ||
      thread.knowledgeMode
    )
      return false;
    const { message } = await saveMessage(ctx, components.agent, {
      threadId: thread.agentThreadId,
      userId: thread.ownerId,
      promptMessageId,
      message: { role: "assistant", content: text },
      metadata: sources ? { sources } : undefined,
    });
    if (messagesJson)
      await ctx.db.insert("chatSurfaces", {
        threadId,
        order: message.order,
        messagesJson,
        updates: [],
      });
    await ctx.db.patch("chatThreads", threadId, {
      jobId: undefined,
      replyPreview: undefined,
      stopping: undefined,
      outcome: "idle",
    });
    return true;
  },
});
