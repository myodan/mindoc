/// <reference types="vite/client" />
import { register as registerAgent } from "@convex-dev/agent/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { register as registerRag } from "@convex-dev/rag/test";
import { convexTest } from "convex-test";
import { createFunctionHandle } from "convex/server";
import type { FunctionArgs, GenericDatabaseWriter, SystemDataModel } from "convex/server";
import { v } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { parseChatUiSpec } from "../features/chat/lib/chat-ui-catalog";
import { readSavedChatUi } from "../features/chat/lib/chat-ui-history";
import { api, components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { DEFAULT_CHAT_MODEL } from "./chatConfig";
import { KNOWLEDGE_EMBEDDING_DIMENSIONS, MAX_KNOWLEDGE_CHUNKS } from "./knowledgeConfig";
import { retrieveKnowledge } from "./knowledgeRetrieval";
import schema, { chatModelSettings } from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js", "!./**/*.test.ts"]);
const cloudUrl = "https://knowledge-test.convex.cloud";
const paginationOpts = { cursor: null, numItems: 10 };
const access = api.knowledgeAccess;
const documents = api.knowledgeDocuments;
const search = api.knowledgeSearch;
const chat = api.chat;
const indexing = internal.knowledgeDocuments;
const embedding = Array.from({ length: KNOWLEDGE_EMBEDDING_DIMENSIONS }, (_, i) =>
  i === 0 ? 1 : 0,
);
const orthogonalEmbedding = Array.from({ length: KNOWLEDGE_EMBEDDING_DIMENSIONS }, (_, i) =>
  i === 1 ? 1 : 0,
);

function stubQueryEmbeddings(getVector: (question: string) => Array<number>) {
  const base = "https://search-test.example/v1";
  vi.stubEnv("OPENAI_API_KEY", "fixture-key");
  vi.stubEnv("OPENAI_BASE_URL", base);
  const fetch = vi.fn((url: string | URL, init: RequestInit) => {
    expect(String(url)).toBe(`${base}/embeddings`);
    const { input } = JSON.parse(String(init.body));
    expect(input).toHaveLength(1);
    return Promise.resolve(Response.json({ data: [{ index: 0, embedding: getVector(input[0]) }] }));
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function uiPatch(path: string, value: unknown, op = "add") {
  return JSON.stringify({ op, path, value });
}

function uiReply(prose: string, ...patches: string[]) {
  return `${prose}\n\`\`\`spec\n${patches.join("\n")}\n\`\`\``;
}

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
  vi.unstubAllGlobals();
});

function bytes(text: string) {
  return new TextEncoder().encode(text).buffer;
}

async function setup(testModules = modules) {
  const t = convexTest(schema, testModules);
  registerCore(t);
  registerUsername(t);
  registerAgent(t);
  registerRag(t);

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

  const { identity: admin } = await createAccount("first-admin");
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

  const publish = (
    { versionId, text }: { versionId: Id<"knowledgeVersions">; text: string },
    vector: Array<number> = embedding,
  ) =>
    t.mutation(indexing.publishVersion, {
      versionId,
      chunks: [{ ordinal: 0, text, section: "Policy", embedding: vector }],
    });

  async function completeIndex(version: Parameters<typeof publish>[0], vector?: Array<number>) {
    expect(await t.mutation(indexing.claimVersion, { versionId: version.versionId })).toMatchObject(
      {
        format: "markdown",
      },
    );
    expect(await publish(version, vector)).toBe(true);
  }

  return {
    t,
    admin,
    employee,
    employeeId,
    setMembership,
    collectionId,
    otherCollectionId,
    registerVersion,
    publish,
    completeIndex,
  };
}

test("loads the model catalog after a warm Node worker receives a new environment", async () => {
  const { admin } = await setup();
  await expect(admin.action(api.chatGeneration.listModels, {})).rejects.toThrow(
    "OpenAI is not configured.",
  );

  const previousEnv = Object.getOwnPropertyDescriptor(process, "env");
  if (!previousEnv) throw new Error("Expected the Node process.env property.");
  const baseUrl = "https://model-catalog.example/v1";
  vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    if (
      request.url !== `${baseUrl}/models` ||
      request.headers.get("Authorization") !== "Bearer test-key"
    ) {
      return Promise.resolve(new Response(null, { status: 401 }));
    }
    const data = ["gpt-6.1-terra", "gpt-6.2-astra", "gpt-6.2-sol", DEFAULT_CHAT_MODEL].map(
      (id) => ({ id }),
    );
    return Promise.resolve(Response.json({ data }));
  });
  try {
    Object.defineProperty(process, "env", {
      ...previousEnv,
      value: { ...previousEnv.value, OPENAI_API_KEY: "test-key", OPENAI_BASE_URL: baseUrl },
    });
    await expect(admin.action(api.chatGeneration.listModels, {})).resolves.toMatchObject({
      chatModels: [{ id: DEFAULT_CHAT_MODEL }, { id: "gpt-6.1-terra" }, { id: "gpt-6.2-sol" }],
      stale: false,
    });
  } finally {
    Object.defineProperty(process, "env", previousEnv);
  }
});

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
  });
  const saved = await t.run((ctx) => ctx.db.get("chatThreads", threadId));
  if (!saved?.jobId) throw new Error("Expected a queued chat reply.");
  const agentThreadId = saved.agentThreadId;

  await expect(
    admin.mutation(chat.renameThread, { threadId, title: "Other title" }),
  ).rejects.toThrow(/not found/i);
  await expect(admin.mutation(chat.deleteThread, { threadId })).rejects.toThrow(/not found/i);
  await expect(employee.mutation(chat.renameThread, { threadId, title: "   " })).rejects.toThrow(
    /invalid/i,
  );
  await employee.mutation(chat.renameThread, { threadId, title: "  Renamed chat  " });
  expect((await employee.query(chat.listThreads, { paginationOpts })).page).toEqual([
    { _id: threadId, title: "Renamed chat" },
  ]);
  expect(await employee.query(chat.getThread, { threadId })).toMatchObject({
    title: "Renamed chat",
  });

  await employee.mutation(chat.deleteThread, { threadId });
  expect((await employee.query(chat.listThreads, { paginationOpts })).page).toEqual([]);
  expect(await employee.query(chat.getThread, { threadId })).toBeNull();
  expect(
    await t.run((ctx) => ctx.db.system.get("_scheduled_functions", saved.jobId!)),
  ).toMatchObject({ state: { kind: "canceled" } });
  expect(await t.query(components.agent.threads.getThread, { threadId: agentThreadId })).toBeNull();
});

function searchToolStream(model: string, name: "search_web" | "search_company", query: string) {
  const item = { type: "function_call", id: "fc_search", call_id: "call_search", name };
  const events = [
    { type: "response.created", response: { id: "resp_tool", created_at: 1, model } },
    { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "" } },
    {
      type: "response.output_item.done",
      output_index: 0,
      item: { ...item, status: "completed", arguments: JSON.stringify({ query }) },
    },
    { type: "response.completed", response: {} },
  ];
  return new Response(
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n",
    {
      headers: { "content-type": "text/event-stream" },
    },
  );
}

function textStream(
  model: string,
  text: string,
  sourceUrl?: string,
  continuation?: { text: string; wait: Promise<void> },
) {
  const item = { type: "message", id: "msg_answer" };
  const events = [
    { type: "response.created", response: { id: "resp_answer", created_at: 1, model } },
    { type: "response.output_item.added", output_index: 0, item },
    {
      type: "response.output_text.delta",
      output_index: 0,
      item_id: item.id,
      content_index: 0,
      delta: text,
    },
    ...(sourceUrl
      ? [
          {
            type: "response.output_item.added",
            output_index: 1,
            item: { type: "web_search_call", id: "search_1", status: "in_progress" },
          },
          {
            type: "response.output_item.done",
            output_index: 1,
            item: {
              type: "web_search_call",
              id: "search_1",
              status: "completed",
              action: {
                type: "search",
                sources: [
                  { type: "url", url: sourceUrl },
                  { type: "url", url: "https://other.example/" },
                ],
              },
            },
          },
          {
            type: "response.output_text.annotation.added",
            annotation: {
              type: "url_citation",
              url: sourceUrl,
              title: "Public data",
              start_index: 0,
              end_index: 10,
            },
          },
        ]
      : []),
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: {} },
  ];
  const encode = (parts: Array<unknown>) =>
    parts.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
  const headers = { "content-type": "text/event-stream" };
  if (!continuation) return new Response(encode(events) + "data: [DONE]\n\n", { headers });
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start: async (controller) => {
        controller.enqueue(encoder.encode(encode(events.slice(0, 3))));
        await continuation.wait;
        controller.enqueue(
          encoder.encode(
            encode([{ ...events[2], delta: continuation.text }, ...events.slice(3)]) +
              "data: [DONE]\n\n",
          ),
        );
        controller.close();
      },
    }),
    { headers },
  );
}

test.each(["text", "routed", "explicit", "invalid"])("public web reply (%s)", async (mode) => {
  const { t, employee } = await setup();
  const model = DEFAULT_CHAT_MODEL;
  const base = "https://web-route-test.example/v1";
  vi.stubEnv("OPENAI_API_KEY", "fixture-key");
  vi.stubEnv("OPENAI_BASE_URL", base);
  await t.mutation(internal.chat.saveModelCatalog, { chatModels: [{ id: model, efforts: [] }] });
  const file = await employee.mutation(api.files.upload, {
    filename: "private.txt",
    bytes: bytes("Private attachment."),
  });
  const webQuery =
    mode === "text"
      ? "Latest public NVIDIA closing price"
      : "Public daily NVIDIA closing prices this week";
  const privateHistory = "Private prior thread details";
  const question =
    mode === "explicit"
      ? "이번 주 엔비디아 일별 종가를 꺾은선 차트로 보여줘"
      : mode === "text"
        ? "What was NVIDIA's latest closing price? My private project is Arbutus."
        : "How did NVIDIA's closing price move this week? My private project is Arbutus.";
  const sourceUrl = "https://example.com/public-prices";
  const valueLabel = mode === "explicit" ? "종가" : "Closing price";
  const publicAnswer = mode === "explicit" ? "엔비디아 일별 종가:" : "Public closing prices.";
  const seen: Array<"attachment" | "routing" | "web"> = [];
  const continuation = Promise.withResolvers<void>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url !== `${base}/responses`) throw new Error(`Unexpected URL: ${url}`);
    const body = JSON.parse(String(init.body));
    const input = JSON.stringify(body.input);
    expect(body.stream).toBe(true);
    if (body.tools?.some((tool: { name?: string }) => tool.name === "search_web")) {
      seen.push("routing");
      expect(input).toContain(question);
      return Promise.resolve(searchToolStream(model, "search_web", webQuery));
    }
    if (body.tools?.length) {
      seen.push("web");
      expect(input).toContain(webQuery);
      expect(input).not.toContain("Arbutus");
      expect(input).not.toContain(question);
      expect(input).not.toContain(privateHistory);
      expect(input).not.toContain("private.txt");
      expect(input).toContain(`Current date (UTC): ${new Date().toISOString().slice(0, 10)}`);
      if (mode === "explicit") {
        expect(input).toContain("Write the answer, table headers, and chart labels in Korean");
      } else {
        expect(input).not.toContain("chart labels in Korean");
      }
      if (mode === "text") return Promise.resolve(textStream(model, publicAnswer, sourceUrl));
      const data =
        mode === "invalid"
          ? []
          : [
              { label: "November 23, 2026", value: 165.05 },
              { label: "November 24, 2026", value: 155.38 },
              { label: "November 25, 2026", value: 149.3 },
              { label: "November 27, 2026", value: 150.49 },
            ];
      const chart = {
        type: "Chart",
        props: { kind: "line", title: valueLabel, seriesLabel: `${valueLabel} ($)`, data },
      };
      const root = uiPatch("/root", "prices");
      if (mode === "explicit") {
        const firstChart = uiPatch("/elements/prices", {
          ...chart,
          props: { ...chart.props, data: data.slice(0, 2) },
        });
        return Promise.resolve(
          textStream(model, `${publicAnswer}\n\`\`\`spec\n${root}\n${firstChart}\n`, sourceUrl, {
            // The last complete patch must survive even without a final newline or fence.
            text: uiPatch("/elements/prices/props/data", data, "replace"),
            wait: continuation.promise,
          }),
        );
      }
      const reply = uiReply(publicAnswer, root, uiPatch("/elements/prices", chart));
      return Promise.resolve(textStream(model, reply, sourceUrl));
    }
    seen.push("attachment");
    expect(input).toContain(privateHistory);
    return Promise.resolve(textStream(model, "Private conversation answer."));
  });
  const drain = async () => {
    vi.advanceTimersByTime(1_000);
    await t.finishInProgressScheduledFunctions();
  };
  const threadId = await employee.mutation(chat.send, {
    prompt: privateHistory,
    model,
    attachmentIds: [file._id],
  });
  await drain();
  await employee.mutation(chat.send, { threadId, prompt: question, model });
  if (mode === "explicit") {
    vi.advanceTimersByTime(1_000);
    try {
      await vi.waitFor(async () => {
        const pending = await employee.query(chat.getThread, { threadId });
        expect(pending?.status).toBe("generating");
        expect(pending?.replyPreview?.trim()).toBe(publicAnswer);
        expect(pending?.surfacePreview).toContain('"value":155.38');
        expect(pending?.surfacePreview).not.toContain('"value":150.49');
      });
    } finally {
      continuation.resolve();
    }
  }
  await drain();
  expect(seen).toEqual(["attachment", "routing", "web"]);
  expect((await employee.query(chat.getThread, { threadId }))?.surfacePreview).toBeUndefined();
  const { page } = await employee.query(chat.listMessages, { threadId, paginationOpts });
  const reply = page.find(
    (message) => message.role === "assistant" && message.text === publicAnswer,
  );
  if (!reply) throw new Error("Expected the original public web reply.");
  expect(reply.parts).toContainEqual(
    expect.objectContaining({ type: "source-url", url: sourceUrl, title: "Public data" }),
  );
  expect(reply.parts).toContainEqual(
    expect.objectContaining({ type: "source-url", url: "https://other.example/" }),
  );
  const surface = await employee.query(chat.surfaceReply, { threadId, order: reply.order });
  if (mode === "routed" || mode === "explicit") {
    const spec = surface && parseChatUiSpec(surface.messagesJson);
    const root = spec?.elements[spec.root];
    expect(root?.type).toBe("Chart");
    expect(root?.props).toMatchObject({
      kind: "line",
      seriesLabel: `${valueLabel} ($)`,
      data: [
        { label: "November 23, 2026", value: 165.05 },
        { label: "November 24, 2026", value: 155.38 },
        { label: "November 25, 2026", value: 149.3 },
        { label: "November 27, 2026", value: 150.49 },
      ],
    });
  } else {
    expect(surface).toBeNull();
  }
});

test.each([true, false])("automatic company routing honors staff access (%s)", async (approved) => {
  const { t, employee, admin } = await setup();
  if (!approved) {
    const viewer = await employee.query(access.access);
    if (!viewer) throw new Error("Expected a signed-in account.");
    await admin.mutation(access.setStaffRole, { userId: viewer.userId, role: null });
  }
  const model = DEFAULT_CHAT_MODEL;
  const base = "https://company-route-test.example/v1";
  vi.stubEnv("OPENAI_API_KEY", "fixture-key");
  vi.stubEnv("OPENAI_BASE_URL", base);
  await t.mutation(internal.chat.saveModelCatalog, { chatModels: [{ id: model, efforts: [] }] });
  vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (String(url) === `${base}/embeddings`) {
      expect(approved).toBe(true);
      expect(body.input).toEqual(["internal leave policy"]);
      return Promise.resolve(Response.json({ data: [{ index: 0, embedding }] }));
    }
    expect(String(url)).toBe(`${base}/responses`);
    expect(body.stream).toBe(true);
    expect(body.tools.map(({ name }: { name: string }) => name)).toContain("search_company");
    return Promise.resolve(searchToolStream(model, "search_company", "internal leave policy"));
  });
  const threadId = await employee.mutation(chat.send, {
    prompt: "What is our company's leave policy?",
    model,
  });
  vi.advanceTimersByTime(1_000);
  await t.finishInProgressScheduledFunctions();
  const thread = await employee.query(chat.getThread, { threadId });
  expect(thread?.status).toBe("idle");
  expect(thread?.knowledgeMode).toBe(approved ? "auto" : undefined);
  const reply = (await employee.query(chat.listMessages, { threadId, paginationOpts })).page.find(
    (message) => message.role === "assistant",
  );
  if (!reply) throw new Error("Expected a company knowledge answer.");
  expect(await employee.query(chat.knowledgeSources, { threadId, order: reply.order })).toEqual(
    approved ? { outcome: "no_evidence", sources: [] } : null,
  );
});

test.each(["Choose a date.", ""])(
  "native UI publishes and handles a typed action with prose %j",
  async (prose) => {
    const { t, employee, admin } = await setup();
    const model = DEFAULT_CHAT_MODEL;
    const prompt = "Make a date form and a bar chart for January: 12, February: 18.";
    vi.stubEnv("OPENAI_API_KEY", "fixture-key");
    vi.stubEnv("OPENAI_BASE_URL", "https://card-test.example/v1");
    await t.mutation(internal.chat.saveModelCatalog, { chatModels: [{ id: model, efforts: [] }] });

    const reply = uiReply(
      prose,
      uiPatch("/root", "schedule"),
      uiPatch("/state/form/date", "2027-01-20"),
      uiPatch("/elements", {
        schedule: { type: "Column", props: {}, children: ["date", "confirm", "chart"] },
        date: {
          type: "DateTimeInput",
          props: { value: { $bindState: "/form/date" }, enableDate: true },
        },
        confirm: {
          type: "Button",
          props: { label: "Confirm date" },
          on: {
            press: {
              action: "submit",
              params: { componentId: "confirm", values: { date: { $state: "/form/date" } } },
            },
          },
        },
        chart: {
          type: "Chart",
          props: {
            kind: "bar",
            title: "Monthly totals",
            seriesLabel: "Count",
            data: [
              { label: "January", value: 12 },
              { label: "February", value: 18 },
            ],
          },
        },
      }),
    );
    const item = { type: "message", id: "msg_ui" };
    let providerCalls = 0;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url !== "https://card-test.example/v1/responses")
        throw new Error(`Unexpected URL: ${url}`);
      providerCalls++;
      const body = JSON.parse(String(init.body));
      expect(body.stream).toBe(true);
      expect(body.tools.map(({ name }: { name: string }) => name)).toEqual([
        "search_company",
        "search_web",
      ]);
      const events = [
        { type: "response.created", response: { id: "resp_card", created_at: 1, model } },
        { type: "response.output_item.added", output_index: 0, item },
        {
          type: "response.output_text.delta",
          output_index: 0,
          item_id: item.id,
          content_index: 0,
          delta: reply,
        },
        { type: "response.output_item.done", output_index: 0, item },
        { type: "response.completed", response: {} },
      ];
      return Promise.resolve(
        new Response(
          events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n",
          {
            headers: { "content-type": "text/event-stream" },
          },
        ),
      );
    });

    const threadId = await employee.mutation(chat.send, { prompt, model });
    vi.advanceTimersByTime(1_000);
    await t.finishInProgressScheduledFunctions();
    expect(providerCalls).toBe(1);
    expect(await employee.query(chat.getThread, { threadId })).toMatchObject({ status: "idle" });
    const { page } = await employee.query(chat.listMessages, { threadId, paginationOpts });
    const assistant = page.find(({ role }) => role === "assistant");
    expect(assistant?.text).toBe(prose);
    if (!assistant) throw new Error("Expected an assistant turn.");
    const slot = { threadId, order: assistant.order };
    expect(await employee.query(chat.surfaceReply, slot)).toMatchObject({
      messagesJson: expect.stringContaining('"type":"Chart"'),
    });
    const submission = { componentId: "confirm", values: { date: "2027-02-20" } };
    expect(await admin.query(chat.surfaceReply, slot)).toBeNull();
    await expect(
      admin.action(api.chatGeneration.submitSurfaceAction, {
        ...slot,
        message: submission,
      }),
    ).rejects.toThrow(/not available/i);
    await expect(
      employee.action(api.chatGeneration.submitSurfaceAction, {
        ...slot,
        message: { ...submission, componentId: "date" },
      }),
    ).rejects.toThrow(/not available/i);
    await expect(
      employee.action(api.chatGeneration.submitSurfaceAction, {
        ...slot,
        message: { ...submission, values: { undeclared: "2027-02-20" } },
      }),
    ).rejects.toThrow(/not available/i);
    await employee.action(api.chatGeneration.submitSurfaceAction, {
      ...slot,
      message: submission,
    });
    const saved = await employee.query(chat.surfaceReply, slot);
    expect(saved?.updates.map((update) => JSON.parse(update))).toEqual([submission]);
    expect(saved && readSavedChatUi(saved.messagesJson, saved.updates)?.state?.submission).toEqual({
      date: "2027-02-20",
    });
    expect((await employee.query(chat.listMessages, { threadId, paginationOpts })).page).toEqual(
      page,
    );
  },
);

test("registered knowledge is discoverable and downloadable only after publication", async () => {
  const {
    t,
    employee,
    collectionId,
    otherCollectionId,
    registerVersion,
    completeIndex,
    setMembership,
  } = await setup();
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
  expect(
    await t.query(internal.knowledgeSearch.retrievalCollections, { userId: account.userId }),
  ).toEqual([collectionId, otherCollectionId]);
  expect(await t.query(internal.knowledgeSearch.hydrateAcrossCollections, scope)).toMatchObject([
    { documentId, versionId },
  ]);
  await setMembership(false);
  expect(
    await t.query(internal.knowledgeSearch.retrievalCollections, { userId: account.userId }),
  ).toEqual([otherCollectionId]);
  expect(await t.query(internal.knowledgeSearch.hydrateAcrossCollections, scope)).toEqual([]);
});

test("chat retrieval finds title-only and semantic-only matches without leaking restricted evidence", async () => {
  const { t, admin, employeeId, collectionId, otherCollectionId, registerVersion, setMembership } =
    await setup();
  const version = await registerVersion({
    title: "Incident response",
    filename: "incident.md",
    text: "Page the duty manager.",
  });
  await t.mutation(indexing.claimVersion, { versionId: version.versionId });
  expect(
    await t.mutation(indexing.publishVersion, {
      versionId: version.versionId,
      chunks: Array.from({ length: MAX_KNOWLEDGE_CHUNKS }, (_, ordinal) => ({
        ordinal,
        text: ordinal === MAX_KNOWLEDGE_CHUNKS - 1 ? "Contact the backup lead." : version.text,
        embedding: ordinal === MAX_KNOWLEDGE_CHUNKS - 1 ? embedding : orthogonalEmbedding,
      })),
    }),
  ).toBe(true);

  const retrieve = (question: string, scope?: Id<"knowledgeCollections">) =>
    t.action((ctx) =>
      retrieveKnowledge(
        ctx,
        { userId: employeeId, collectionId: scope, question },
        new AbortController().signal,
      ),
    );
  expect(await retrieve("incident", collectionId)).toMatchObject([
    { versionId: version.versionId, text: version.text },
  ]);

  const embeddingFetch = stubQueryEmbeddings(() => embedding);
  const question = "contingency escalation";
  expect(await retrieve(question)).toMatchObject([
    { versionId: version.versionId, text: "Contact the backup lead." },
  ]);
  expect(embeddingFetch).toHaveBeenCalledTimes(1);
  expect(await retrieve(question, otherCollectionId)).toEqual([]);
  await setMembership(false);
  embeddingFetch.mockClear();
  expect(await retrieve(question, collectionId)).toEqual([]);
  expect(embeddingFetch).not.toHaveBeenCalled();
  expect(await retrieve(question)).toEqual([]);
  await setMembership(true);
  await admin.mutation(documents.withdraw, { documentId: version.documentId });
  expect(await retrieve(question, collectionId)).toEqual([]);
});

test("replacement retains the live revision through failure and withdrawal rejects stale publication", async () => {
  const {
    t,
    admin,
    employee,
    employeeId,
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
  const byMeaning = (question: string) =>
    t.action((ctx) =>
      retrieveKnowledge(
        ctx,
        { userId: employeeId, collectionId, question },
        new AbortController().signal,
      ),
    );
  stubQueryEmbeddings((question) => (question === "previous" ? embedding : orthogonalEmbedding));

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
  expect(await byMeaning("previous")).toMatchObject([{ versionId: first.versionId }]);

  await admin.mutation(documents.retry, { documentId });
  await completeIndex(second, orthogonalEmbedding);
  expect(await find("juniper")).toEqual([]);
  expect(await find("willow")).toEqual([{ _id: documentId, title, number: 2 }]);
  expect(await byMeaning("previous")).toEqual([]);
  expect(await byMeaning("latest")).toMatchObject([{ versionId: second.versionId }]);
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
  expect(await byMeaning("latest")).toEqual([]);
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
        const text = "The support window is";
        expect(
          await ctx.runMutation(internal.chat.updateReplyPreview, {
            ...slot,
            text,
            messagesJson: completion.messagesJson,
            contextVersionIds: completion.contextVersionIds,
          }),
        ).toBe(true);
        expect(await employee.query(chat.getThread, { threadId })).toMatchObject({
          status: "generating",
          replyPreview: text,
          surfacePreview: completion.messagesJson,
        });
        expect(await admin.query(chat.getThread, { threadId })).toBeNull();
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
      text: "The support window is twelve minutes on weekdays and twenty minutes on weekends.",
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
    const messagesJson = JSON.stringify({
      root: "support",
      elements: {
        support: {
          type: "Chart",
          props: {
            kind: "bar",
            title: "Support window",
            seriesLabel: "Minutes",
            data: [
              { label: "Weekdays", value: 12 },
              { label: "Weekends", value: 20 },
            ],
          },
        },
      },
    });
    fixture.completion = {
      text,
      messagesJson,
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
    expect((await employee.query(chat.getThread, { threadId }))?.replyPreview).toBeUndefined();
    const sources = () => employee.query(chat.knowledgeSources, { threadId, order: answer.order });
    const expectedSources = {
      outcome: "grounded",
      messagesJson,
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
