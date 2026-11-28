/// <reference types="vite/client" />
import { register as registerAgent } from "@convex-dev/agent/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { createFunctionHandle } from "convex/server";
import type { FunctionArgs, GenericDatabaseWriter, SystemDataModel } from "convex/server";
import { v } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { api, components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { DEFAULT_CHAT_MODEL } from "./chatConfig";
import schema, { chatModelSettings, knowledgeEmbeddingDimensions } from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js", "!./**/*.test.ts"]);
const cloudUrl = "https://knowledge-test.convex.cloud";
const paginationOpts = { cursor: null, numItems: 10 };
const access = api.knowledgeAccess;
const documents = api.knowledgeDocuments;
const search = api.knowledgeSearch;
const chat = api.chat;
const indexing = internal.knowledgeDocuments;
const embedding = Array.from({ length: knowledgeEmbeddingDimensions }, (_, i) => (i === 0 ? 1 : 0));

beforeEach(() => {
  // Hold scheduled actions while the tests exercise the worker mutations directly.
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2025-02-01T12:00:00Z"));
  vi.stubEnv("CONVEX_CLOUD_URL", cloudUrl);
  vi.stubEnv("OPENAI_API_KEY", undefined);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function bytes(text: string) {
  return new TextEncoder().encode(text).buffer;
}

async function setup(testModules = modules) {
  const t = convexTest(schema, testModules);
  registerCore(t);
  registerUsername(t);
  registerAgent(t);

  // Use real Auth sessions without invoking the password hasher in Vite.
  async function createAccount(username: string) {
    const tokens = await t.run(async (ctx) => {
      const account = await ctx.runMutation(components.auth.public._internal_dangerous_signUp, {
        claims: { method: "usernamePassword", profile: {} },
        componentPath: "authPassword",
        createUserHandle: await createFunctionHandle(internal.users.createUser),
        accessTokenTtlSeconds: 300,
        refreshInactivityTimeoutSeconds: 3600,
        sessionMaxLifetimeSeconds: 86400,
      });
      const result = await ctx.runMutation(components.authUsername.public.setUsername, {
        userId: account.userId,
        username,
      });
      if (!result.success) throw new Error(`Could not register fixture username ${username}.`);
      return account;
    });
    const identity = t.withIdentity({
      ...sessionIdentity(tokens),
      issuer: `${cloudUrl}/components/auth`,
    });
    const viewer = await identity.query(access.access);
    if (!viewer) throw new Error(`Could not resolve fixture session for ${username}.`);
    return { identity, userId: viewer.userId };
  }

  const { identity: admin, userId: adminId } = await createAccount("first-admin");
  await t.mutation(internal.knowledgeAccess.bootstrap, { userId: adminId });
  const { identity: employee, userId: employeeId } = await createAccount("other-account");
  await admin.mutation(access.setStaffRole, { userId: employeeId, role: "employee" });
  const groupId = await admin.mutation(access.createGroup, { name: "Operations" });
  const collectionId = await admin.mutation(access.createCollection, {
    name: "Runbooks",
    policy: { allStaff: false, groupIds: [groupId] },
  });
  const otherCollectionId = await admin.mutation(access.createCollection, { name: "All staff" });
  const setMembership = (member: boolean) =>
    admin.mutation(access.setGroupMember, { groupId, userId: employeeId, member });
  await setMembership(true);

  async function registerVersion({
    text,
    ...metadata
  }: {
    title: string;
    filename: string;
    text: string;
    documentId?: Id<"knowledgeDocuments">;
    effectiveDate?: string;
  }) {
    const content = bytes(`# Policy\n\n${text}\n`);
    const documentId = await admin.mutation(documents.register, {
      collectionId,
      ...metadata,
      bytes: content,
    });
    const document = await t.run((ctx) => ctx.db.get("knowledgeDocuments", documentId));
    if (!document?.pendingVersionId) throw new Error("Registered document has no pending version.");
    return { documentId, versionId: document.pendingVersionId, content, text };
  }

  const publish = ({ versionId, text }: { versionId: Id<"knowledgeVersions">; text: string }) =>
    t.mutation(indexing.publishVersion, {
      versionId,
      chunks: [{ ordinal: 0, text, section: "Policy", embedding }],
    });

  async function completeIndex(version: Parameters<typeof publish>[0]) {
    expect(await t.mutation(indexing.claimVersion, { versionId: version.versionId })).toMatchObject(
      {
        format: "markdown",
      },
    );
    expect(await publish(version)).toBe(true);
  }

  return {
    t,
    admin,
    employee,
    setMembership,
    collectionId,
    otherCollectionId,
    registerVersion,
    publish,
    completeIndex,
  };
}

test("only the owner can rename or delete a chat, even while generation is queued", async () => {
  const { t, employee, admin } = await setup();
  vi.stubEnv("OPENAI_API_KEY", "fixture-key");
  expect(await employee.query(chat.knowledgeModelStatus, {})).toBe("ready");
  await t.mutation(internal.chat.saveModelCatalog, {
    chatModels: [{ id: DEFAULT_CHAT_MODEL, efforts: [] }],
  });
  const threadId = await employee.mutation(chat.send, {
    prompt: "Original title",
    model: DEFAULT_CHAT_MODEL,
    searchEnabled: true,
  });
  const saved = await t.run((ctx) => ctx.db.get("chatThreads", threadId));
  if (!saved?.jobId) throw new Error("Expected a queued chat reply.");
  const agentThreadId = saved.agentThreadId;

  await expect(admin.mutation(chat.renameThread, { threadId, title: "Other title" }))
    .rejects.toThrow(/not found/i);
  await expect(admin.mutation(chat.deleteThread, { threadId })).rejects.toThrow(/not found/i);
  await expect(employee.mutation(chat.renameThread, { threadId, title: "   " }))
    .rejects.toThrow(/invalid/i);
  await employee.mutation(chat.renameThread, { threadId, title: "  Renamed chat  " });
  expect((await employee.query(chat.listThreads, { paginationOpts })).page)
    .toEqual([{ _id: threadId, title: "Renamed chat" }]);
  expect(await employee.query(chat.getThread, { threadId })).toMatchObject({ title: "Renamed chat" });

  await employee.mutation(chat.deleteThread, { threadId });
  expect((await employee.query(chat.listThreads, { paginationOpts })).page).toEqual([]);
  expect(await employee.query(chat.getThread, { threadId })).toBeNull();
  expect(await t.run((ctx) => ctx.db.system.get("_scheduled_functions", saved.jobId!)))
    .toMatchObject({ state: { kind: "canceled" } });
  expect(await t.query(components.agent.threads.getThread, { threadId: agentThreadId })).toBeNull();
});

test("web search refuses company knowledge and private attachments", async () => {
  const { employee, collectionId } = await setup();
  const prompt = { prompt: "Look up a public source.", model: DEFAULT_CHAT_MODEL, webSearch: true as const };
  await expect(employee.mutation(chat.send, { ...prompt, searchEnabled: true }))
    .rejects.toThrow(/cannot be combined/i);
  await expect(employee.mutation(chat.send, { ...prompt, knowledgeCollectionId: collectionId }))
    .rejects.toThrow(/cannot be combined/i);
  const file = await employee.mutation(api.files.upload, {
    filename: "private.txt",
    bytes: bytes("Private note"),
  });
  await expect(employee.mutation(chat.send, { ...prompt, attachmentIds: [file._id] }))
    .rejects.toThrow(/cannot be combined/i);
  expect((await employee.query(chat.listThreads, { paginationOpts })).page).toEqual([]);
});

test("registered knowledge is discoverable and downloadable only after publication", async () => {
  const { t, employee, collectionId, otherCollectionId, registerVersion, completeIndex, setMembership } =
    await setup();
  const title = "Incident guide";
  const filename = "incident-guide.md";
  const effectiveDate = "2025-01-01";
  const version = await registerVersion({
    title,
    filename,
    effectiveDate,
    text: "Escalate with camellia.",
  });
  const { documentId, versionId } = version;
  const browse = (id = collectionId) =>
    employee.query(search.browse, { collectionId: id, paginationOpts });
  const find = (text: string, id = collectionId) =>
    employee.query(search.find, { collectionId: id, text });

  expect((await browse()).page).toEqual([]);
  expect(await find("guide")).toEqual([]);
  expect(await employee.query(search.detail, { documentId })).toBeNull();

  await completeIndex(version);

  const expected = { _id: documentId, title, number: 1, effectiveDate };
  expect((await browse()).page).toEqual([expected]);
  expect(await find("guide")).toEqual([expected]);
  expect(await find("camellia")).toEqual([expected]);
  expect((await browse(otherCollectionId)).page).toEqual([]);
  expect(await find("camellia", otherCollectionId)).toEqual([]);
  expect(await t.query(search.detail, { documentId, versionId })).toBeNull();
  expect(await employee.query(search.detail, { documentId })).toMatchObject({
    _id: documentId,
    title,
    collection: { _id: collectionId, name: "Runbooks" },
    version: { _id: versionId, number: 1, filename, format: "markdown", effectiveDate },
    currentVersion: { _id: versionId, number: 1 },
    chunks: [{ ordinal: 0, section: "Policy", text: version.text }],
  });
  expect(await employee.action(search.download, { documentId, versionId })).toEqual({
    filename,
    format: "markdown",
    bytes: version.content,
  });
  const account = await employee.query(access.access);
  const detail = await employee.query(search.detail, { documentId });
  if (!account || !detail?.chunks[0]) throw new Error("Missing searchable fixture.");
  const scope = { userId: account.userId, chunkIds: [detail.chunks[0]._id] };
  expect(await t.query(internal.knowledgeSearch.retrievalCollections, { userId: account.userId }))
    .toEqual([collectionId, otherCollectionId]);
  expect(await t.query(internal.knowledgeSearch.hydrateAcrossCollections, scope))
    .toMatchObject([{ documentId, versionId }]);
  await setMembership(false);
  expect(await t.query(internal.knowledgeSearch.retrievalCollections, { userId: account.userId }))
    .toEqual([otherCollectionId]);
  expect(await t.query(internal.knowledgeSearch.hydrateAcrossCollections, scope)).toEqual([]);
});

test("replacement retains the live revision through failure and withdrawal rejects stale publication", async () => {
  const {
    t,
    admin,
    employee,
    setMembership,
    collectionId,
    registerVersion,
    publish,
    completeIndex,
  } = await setup();
  const title = "On-call policy";
  const first = await registerVersion({
    title,
    filename: "on-call-v1.md",
    text: "Use juniper for triage.",
  });
  await completeIndex(first);
  const { documentId } = first;
  const second = await registerVersion({
    documentId,
    title,
    filename: "on-call-v2.md",
    text: "Use willow for triage.",
  });
  const browse = () => employee.query(search.browse, { collectionId, paginationOpts });
  const find = (text: string) => employee.query(search.find, { collectionId, text });
  const archived = { documentId, versionId: first.versionId };

  expect((await browse()).page).toEqual([{ _id: documentId, title, number: 1 }]);
  expect(await find("willow")).toEqual([]);
  expect(
    await employee.query(search.detail, { documentId, versionId: second.versionId }),
  ).toBeNull();
  expect(await t.mutation(indexing.claimVersion, { versionId: second.versionId })).not.toBeNull();
  await t.mutation(indexing.failVersion, {
    versionId: second.versionId,
    error: "The upload could not be read.",
  });
  expect(
    (await admin.query(documents.managedDocuments, { collectionId, paginationOpts })).page,
  ).toMatchObject([
    {
      _id: documentId,
      publishedVersion: { _id: first.versionId },
      latestVersion: { _id: second.versionId, status: "failed" },
    },
  ]);
  expect(await employee.query(search.detail, { documentId })).toMatchObject({
    version: { _id: first.versionId },
  });
  expect(await find("juniper")).toEqual([{ _id: documentId, title, number: 1 }]);

  await admin.mutation(documents.retry, { documentId });
  await completeIndex(second);
  expect(await find("juniper")).toEqual([]);
  expect(await find("willow")).toEqual([{ _id: documentId, title, number: 2 }]);
  expect(await employee.query(search.detail, archived)).toMatchObject({
    version: { _id: first.versionId, number: 1 },
    currentVersion: { _id: second.versionId, number: 2 },
    chunks: [{ text: first.text }],
  });

  await setMembership(false);
  expect((await browse()).page).toEqual([]);
  expect(await find("willow")).toEqual([]);
  expect(await employee.query(search.detail, archived)).toBeNull();
  await expect(employee.action(search.download, archived)).rejects.toThrow(
    /knowledge document not available/i,
  );
  await setMembership(true);
  expect(await employee.query(search.detail, archived)).not.toBeNull();
  expect((await employee.action(search.download, archived)).bytes).toEqual(first.content);

  const stale = await registerVersion({
    documentId,
    title,
    filename: "on-call-v3.md",
    text: "Use aspen for triage.",
  });
  expect(await t.mutation(indexing.claimVersion, { versionId: stale.versionId })).not.toBeNull();
  await admin.mutation(documents.withdraw, { documentId });
  expect(await publish(stale)).toBe(false);
  expect((await browse()).page).toEqual([]);
  expect(await find("willow")).toEqual([]);
  expect(await find("aspen")).toEqual([]);
  expect(await employee.query(search.detail, { documentId })).toBeNull();
  expect(await employee.query(search.detail, archived)).toBeNull();
  await expect(employee.action(search.download, archived)).rejects.toThrow(
    /knowledge document not available/i,
  );
});

const generationJobNames = ["chatGeneration:generate", "chatGeneration.js:generate"];

test.each(generationJobNames)(
  "grounded chat preserves sources and access (%s)",
  async (jobName) => {
    type Completion = Omit<
      FunctionArgs<typeof internal.chat.publishKnowledgeAnswer>,
      "threadId" | "promptMessageId"
    >;
    const fixture: { completion?: Completion } = {};
    // Replace only the provider worker: run the real generation query and commit mutation.
    const generate = internalAction({
      args: {
        threadId: v.id("chatThreads"),
        promptMessageId: v.string(),
        ...chatModelSettings.fields,
      },
      returns: v.null(),
      handler: async (ctx, { threadId, promptMessageId }) => {
        const { completion } = fixture;
        if (!completion) throw new Error("The fixture answer was not prepared.");
        const slot = { threadId, promptMessageId };
        expect(await ctx.runQuery(internal.chat.generation, slot)).toMatchObject({
          collectionId,
          question: prompt,
        });
        const committed = await ctx.runMutation(internal.chat.publishKnowledgeAnswer, {
          threadId,
          promptMessageId,
          ...completion,
        });
        expect(committed).toBe(true);
        return null;
      },
    });
    const {
      t,
      admin,
      employee,
      setMembership,
      collectionId,
      otherCollectionId,
      registerVersion,
      completeIndex,
    } = await setup({ ...modules, "./chatGeneration.ts": () => Promise.resolve({ generate }) });
    const title = "Support windows";
    const cited = await registerVersion({
      title,
      filename: "support-v1.md",
      text: "The support window is twelve minutes.",
    });
    const uncited = await registerVersion({
      title: "Local hours",
      filename: "hours.md",
      text: "The operations desk opens at noon.",
    });
    await completeIndex(cited);
    await completeIndex(uncited);
    const citedDetail = await employee.query(search.detail, { documentId: cited.documentId });
    const chunk = citedDetail?.chunks[0];
    if (!chunk) throw new Error("Published fixture source has no chunk.");

    // Drain the already-published index jobs before opting into knowledge generation.
    vi.advanceTimersByTime(1_000);
    await t.finishInProgressScheduledFunctions();
    vi.stubEnv("OPENAI_API_KEY", "fixture-key");

    const model = DEFAULT_CHAT_MODEL;
    await t.mutation(internal.chat.saveModelCatalog, { chatModels: [{ id: model, efforts: [] }] });
    const prompt = "How long is the support window?";
    const threadId = await employee.mutation(chat.send, {
      prompt,
      model,
      knowledgeCollectionId: collectionId,
    });
    const messages = async () =>
      (await employee.query(chat.listMessages, { threadId, paginationOpts })).page;
    expect(await employee.query(chat.getThread, { threadId })).toMatchObject({
      knowledgeCollection: { _id: collectionId, name: "Runbooks" },
    });
    expect(await messages()).toMatchObject([{ role: "user", text: prompt }]);

    const text = `${cited.text} [1]`;
    fixture.completion = {
      text,
      contextVersionIds: [cited.versionId, uncited.versionId],
      citationChunkIds: [chunk._id],
      outcome: "grounded",
      durationMs: 25,
    };
    await t.run(async ({ db }) => {
      const thread = await db.get("chatThreads", threadId);
      if (!thread?.jobId) throw new Error("Expected a scheduled chat generation job.");
      // convex-test persists the function reference name; self-hosted Convex can include .js.
      // The fake database permits this fixture write; the production system API is read-only.
      const scheduler = db as unknown as Pick<GenericDatabaseWriter<SystemDataModel>, "patch">;
      await scheduler.patch("_scheduled_functions", thread.jobId, { name: jobName });
    });
    vi.advanceTimersByTime(1_000);
    await t.finishInProgressScheduledFunctions();

    const answer = (await messages()).find(({ role }) => role === "assistant");
    if (!answer) throw new Error("Published answer is missing from the thread.");
    expect(answer.text).toBe(text);
    const sources = () => employee.query(chat.knowledgeSources, { threadId, order: answer.order });
    const expectedSources = {
      outcome: "grounded",
      sources: [
        {
          _id: chunk._id,
          documentId: cited.documentId,
          versionId: cited.versionId,
          title,
          number: 1,
          section: "Policy",
          text: cited.text,
        },
      ],
    };
    expect(await sources()).toEqual(expectedSources);

    await expect(
      employee.mutation(chat.send, {
        threadId,
        prompt: "Switch scope",
        model,
        knowledgeCollectionId: otherCollectionId,
      }),
    ).rejects.toThrow(/collection|scope/i);
    const file = await employee.mutation(api.files.upload, {
      filename: "private.txt",
      bytes: bytes("My private note"),
    });
    await expect(
      employee.mutation(chat.send, {
        prompt,
        model,
        knowledgeCollectionId: collectionId,
        attachmentIds: [file._id],
      }),
    ).rejects.toThrow(/attachment|file/i);
    await expect(
      employee.mutation(chat.send, {
        threadId,
        prompt,
        model,
        attachmentIds: [file._id],
      }),
    ).rejects.toThrow(/attachment|file/i);

    const replacement = await registerVersion({
      documentId: cited.documentId,
      title,
      filename: "support-v2.md",
      text: "The support window is fifteen minutes.",
    });
    await completeIndex(replacement);
    expect(await sources()).toEqual(expectedSources);
    expect(await messages()).toEqual(
      expect.arrayContaining([expect.objectContaining({ role: "assistant", text })]),
    );

    await setMembership(false);
    expect(await employee.query(chat.getThread, { threadId })).toBeNull();
    const sidebar = await employee.query(chat.listThreads, { paginationOpts });
    expect(sidebar.page.map((thread) => thread.title).join("\n")).not.toContain(prompt);
    expect(await messages()).toEqual([]);
    expect(await sources()).toBeNull();
    await expect(employee.mutation(chat.send, { threadId, prompt, model })).rejects.toThrow();
    await expect(employee.mutation(chat.retry, { threadId, model })).rejects.toThrow();
    await setMembership(true);
    expect(await sources()).toEqual(expectedSources);

    await admin.mutation(documents.withdraw, { documentId: uncited.documentId });
    expect(
      await employee.query(search.detail, {
        documentId: cited.documentId,
        versionId: cited.versionId,
      }),
    ).not.toBeNull();
    expect(await messages()).toMatchObject([{ role: "user", text: prompt }]);
    expect(await sources()).toBeNull();
  },
);
