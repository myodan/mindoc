// @vitest-environment node

import { expect, test } from "vitest";

import { readHistoricalChatTool, readSavedChatUi } from "./chat-ui-history.js";

const basicCatalogId = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
const chartCatalogId = "https://github.com/myodan/mindoc/a2ui/chat-v1";
const path = (value: string) => ({ "@path": value });
const legacyBatch = (...messages: Array<Record<string, unknown>>) =>
  JSON.stringify(messages.map((message) => ({ version: "1.0", ...message })));
const savedUpdate = (componentId: string, values: unknown) =>
  JSON.stringify({ componentId, values });
const legacySubmission = (surfaceId: string, value: unknown) => JSON.stringify({
  version: "1.0",
  updateDataModel: { surfaceId, path: "/submission", value },
});

const form = {
  root: "root",
  elements: {
    root: { type: "Column", props: {}, children: ["name", "submit"] },
    name: { type: "TextField", props: { label: "Name", value: { $bindState: "/form/name" } } },
    submit: {
      type: "Button",
      props: { label: "Confirm" },
      on: { press: { action: "submit", params: { componentId: "submit", values: { name: { $state: "/form/name" } } } } },
    },
  },
  state: { form: { name: "Initial" }, metadata: { first: true } },
};

test("saved JSON Render specs keep their original state and the last valid submission", () => {
  const messagesJson = JSON.stringify(form);
  const spec = readSavedChatUi(messagesJson, [
    savedUpdate("submit", { previous: "not merged" }),
    savedUpdate("submit", { name: "Final", tags: ["primary"], optional: null, count: 4, confirmed: true }),
    savedUpdate("submit", { name: { nested: "unsupported" } }),
    '{"componentId":"submit","values":{"__proto__":"blocked"}}',
    '{"componentId":"submit","values":{"count":1e999}}',
    savedUpdate("submit", { name: [1] }),
    '{"componentId":"submit","values":{"name":"wrong"},"extra":true}',
    '{"componentId":false,"values":{"name":"wrong"}}',
    legacySubmission("does-not-apply", { name: "wrong" }),
    "invalid json",
  ]);
  expect(spec).toEqual({
    ...form,
    state: {
      ...form.state,
      submission: { name: "Final", tags: ["primary"], optional: null, count: 4, confirmed: true },
    },
  });
  expect(readSavedChatUi(messagesJson)).toEqual(form);
  expect(readSavedChatUi('{"root":"missing","elements":{}}')).toBeUndefined();
});

test("legacy batches replay create, add or replace components, data replacement and deletion in order", () => {
  const surfaceId = "main";
  const batch = legacyBatch(
    { createSurface: { surfaceId: "obsolete", components: [{ id: "root", component: "Text", text: "Gone" }] } },
    { createSurface: { surfaceId, catalogId: chartCatalogId, dataModel: { before: true } } },
    { updateComponents: { surfaceId, components: [{ id: "root", component: "Text", text: "First" }] } },
    { updateDataModel: { surfaceId, value: { user: { name: "Old", retired: true } } } },
    { updateComponents: { surfaceId, components: [{ id: "root", component: "Text", text: path("/user/name"), "@catalogId": basicCatalogId }] } },
    { updateDataModel: { surfaceId, path: "/user/name", value: "Last" } },
    { updateDataModel: { surfaceId, path: "/user/retired", value: null } },
    { deleteSurface: { surfaceId: "obsolete" } },
  );
  expect(readSavedChatUi(batch)).toEqual({
    root: "root",
    elements: { root: { type: "Text", props: { text: { $state: "/user/name" }, variant: "markdown" } } },
    state: { user: { name: "Last" } },
  });
});

test("legacy form inputs, readable bindings, formatString and event contexts use the new action contract", () => {
  const surfaceId = "form";
  const batch = legacyBatch({ createSurface: {
    surfaceId,
    catalogId: basicCatalogId,
    dataModel: { user: { name: "Initial" }, accepted: true },
    components: [
      { id: "root", component: "Column", children: ["hint", "name", "accepted", "date", "submit", "status"] },
      { id: "hint", component: "Text", variant: "body", text: { "@call": "formatString", args: { value: "Hello **${/user/name}**" } } },
      { id: "name", component: "TextField", label: "Name", value: path("/user/name") },
      { id: "accepted", component: "CheckBox", label: "Accept", value: path("/accepted") },
      { id: "date", component: "DateTimeInput", value: path("/form/date"), enableDate: true },
      { id: "submit", component: "Button", child: "label", variant: "default", action: { event: {
        name: "confirm", context: { user: path("/user/name"), accepted: path("/accepted"), source: "chat" },
      } } },
      { id: "label", component: "Text", text: "Confirm" },
      { id: "status", component: "Text", text: path("/submission/user") },
    ],
  } });
  expect(readSavedChatUi(batch)?.elements.status.props.text).toEqual({ $template: "${/submission/user}" });
  const spec = readSavedChatUi(batch, [
    legacySubmission(surfaceId, { user: "Previously saved", accepted: false }),
    savedUpdate("submit", { user: "Newly saved", accepted: true, source: "chat" }),
    legacySubmission("invalid", { user: "Do not replay" }),
    JSON.stringify({ version: "1.0", updateDataModel: { surfaceId, path: "/user/name", value: "Ignore" } }),
  ]);
  expect(spec?.state).toEqual({
    user: { name: "Initial" },
    accepted: true,
    form: { name: "Initial", accepted: true, date: "" },
    submission: { user: "Newly saved", accepted: true, source: "chat" },
  });
  expect(spec?.elements).toMatchObject({
    hint: { props: { variant: "markdown", text: { $template: "Hello **${/form/name}**" } } },
    name: { props: { value: { $bindState: "/form/name" } } },
    accepted: { props: { value: { $bindState: "/form/accepted" } } },
    date: { props: { value: { $bindState: "/form/date" } } },
    submit: {
      props: { label: "Confirm", variant: "secondary" },
      on: { press: { action: "submit", params: {
        componentId: "submit", values: {
          user: { $state: "/form/name" }, accepted: { $state: "/form/accepted" }, source: "chat",
        },
      } } },
    },
    status: { props: { text: { $state: "/submission/user" } } },
  });
  expect(spec?.elements).not.toHaveProperty("label");
  expect(readSavedChatUi(batch, [legacySubmission(surfaceId, { user: "Historical" })])?.state?.submission)
    .toEqual({ user: "Historical" });
});

test("legacy surfaces with the same element IDs keep their data and submissions separate", () => {
  const create = (surfaceId: string, name: string) => ({ createSurface: {
    surfaceId,
    dataModel: { user: name },
    components: [
      { id: "root", component: "Column", children: ["edit", "status", "button"] },
      { id: "edit", component: "TextField", label: "User", value: path("/user") },
      { id: "status", component: "Text", text: path("/submission/user") },
      { id: "button", component: "Button", child: "label", action: { event: { name: "save", context: { user: path("/user") } } } },
      { id: "label", component: "Text", text: "Save" },
    ],
  } });
  const spec = readSavedChatUi(legacyBatch(create("one", "First"), create("two", "Second")), [
    legacySubmission("one", { user: "Previously first" }),
    legacySubmission("two", { user: "Previously second" }),
    savedUpdate("legacy0_button", { user: "Latest first" }),
    savedUpdate("legacy8_button", { user: "No matching surface" }),
  ]);
  expect(spec?.elements.root.children).toEqual(["legacy0_root", "legacy1_root"]);
  expect(spec?.elements.legacy0_status.props.text).toEqual({ $state: "/legacy0_data/submission/user" });
  expect(spec?.elements.legacy1_button.on?.press).toEqual({ action: "submit", params: {
    componentId: "legacy1_button", values: { user: { $state: "/form/legacy1_user" } },
  } });
  expect(spec?.state).toEqual({
    legacy0_data: { user: "First", submission: { user: "Latest first" } },
    legacy1_data: { user: "Second", submission: { user: "Previously second" } },
    form: { legacy0_user: "First", legacy1_user: "Second" },
    submission: { user: "Latest first" },
  });
});

test("legacy list templates expand from saved items while retaining their scoped bindings", () => {
  const spec = readSavedChatUi(legacyBatch({ createSurface: {
    surfaceId: "template",
    dataModel: { rows: [{ label: "First" }, { label: "Second" }] },
    components: [
      { id: "root", component: "List", children: { path: "/rows", componentId: "label" } },
      { id: "label", component: "Text", text: path("label") },
    ],
  } }));
  expect(spec && spec.elements.root.children?.map((id) => spec.elements[id].props.text)).toEqual([
    { $state: "/rows/0/label" },
    { $state: "/rows/1/label" },
  ]);
});

test("legacy chart, media, choice, tabs and modal properties map to the current components", () => {
  const media = "https://example.invalid/media";
  const spec = readSavedChatUi(legacyBatch({ createSurface: {
    surfaceId: "catalog",
    dataModel: { media },
    components: [
      { id: "root", component: "Row", children: ["image", "video", "audio", "icon", "choice", "tabs", "modal", "chart", "slider", "divider"] },
      { id: "image", component: "Image", url: path("/media"), description: "Example" },
      { id: "video", component: "Video", url: media },
      { id: "audio", component: "AudioPlayer", url: media },
      { id: "icon", component: "Icon", name: "accountCircle" },
      { id: "choice", component: "ChoicePicker", options: [{ label: "A", value: "a" }], value: ["a"], variant: "mutuallyExclusive", displayStyle: "checkbox" },
      { id: "tabs", component: "Tabs", tabs: [{ title: "Contents", child: "tab-content" }] },
      { id: "tab-content", component: "Text", text: "Tab body" },
      { id: "modal", component: "Modal", trigger: "trigger", content: "modal-content" },
      { id: "trigger", component: "Text", text: "Open" },
      { id: "modal-content", component: "Text", text: "Modal body" },
      { id: "chart", component: "Chart", kind: "bar", title: "Trends", seriesLabel: "Count", data: [{ label: "Monday", value: 3 }] },
      { id: "slider", component: "Slider", min: 1, max: 10, steps: 9, value: 2 },
      { id: "divider", component: "Divider", axis: "vertical" },
    ],
  } }));
  expect(spec?.elements).toMatchObject({
    image: { props: { url: media, alt: "Example" } },
    video: { props: { url: media } },
    audio: { props: { url: media } },
    icon: { props: { name: "accountCircle" } },
    choice: { props: { variant: "singleSelection", displayStyle: "checkboxes", value: ["a"] } },
    tabs: { props: { titles: ["Contents"] }, children: ["tab-content"] },
    modal: { props: { triggerLabel: "Open" }, children: ["modal-content"] },
    chart: { props: { data: [{ label: "Monday", value: 3 }] } },
    slider: { props: { min: 1, max: 10, steps: 9, value: 2 } },
    divider: { props: { axis: "vertical" } },
  });
});

test("historical tool output retains its summary and the retired ChatCard becomes a spec", () => {
  const historical = { messagesJson: legacyBatch({ createSurface: {
    surfaceId: "prior", components: [{ id: "root", component: "Text", text: "Historical text" }],
  } }), summary: "Summary" };
  expect(readHistoricalChatTool("tool-show_a2ui", historical)).toEqual(historical);
  expect(readHistoricalChatTool("tool-show_a2ui", { ...historical, summary: "  " })).toBeUndefined();
  expect(readHistoricalChatTool("tool-other", historical)).toBeUndefined();

  const root = {
    id: "root", component: "ChatCard", title: "배포 순서", layout: "steps",
    items: [{ label: "검증", detail: "테스트를 실행합니다." }, { label: "배포", detail: "승인된 변경을 적용합니다." }],
  };
  const tool = (components: Array<unknown>) => readHistoricalChatTool("tool-show_chat_card", {
    version: "1.0",
    createSurface: { catalogId: "urn:mindoc:a2ui:chat-card:1", surfaceId: "reply-card", components },
  });
  const reply = tool([root]);
  expect(reply?.summary).toBe("배포 순서\n1. 검증: 테스트를 실행합니다.\n2. 배포: 승인된 변경을 적용합니다.");
  expect(reply && readSavedChatUi(reply.messagesJson)?.elements).toEqual({
    root: { type: "Card", props: { title: "배포 순서" }, children: ["items"] },
    items: { type: "Text", props: { text: "1. 검증: 테스트를 실행합니다.\n2. 배포: 승인된 변경을 적용합니다.", variant: "markdown" } },
  });
  expect(tool([root, { id: "extra", component: "Button" }])).toBeUndefined();
  expect(tool([{ ...root, title: path("/private") }])).toBeUndefined();
});

test.each([
  { createSurface: { catalogId: "https://example.invalid", surfaceId: "invalid" } },
  { createSurface: { surfaceId: "invalid", components: [{ id: "root", component: "CustomScript" }] } },
  { createSurface: { surfaceId: "invalid", components: [{ id: "wrong", component: "Text", text: "No root" }] } },
  { createSurface: { surfaceId: "invalid", components: [{ id: "root", component: "Row", children: ["root"] }] } },
  { createSurface: { surfaceId: "invalid", components: [{ id: "root", component: "Text", text: path("/__proto__/polluted") }] } },
  { createSurface: { surfaceId: "invalid", components: [{ id: "root", component: "Text", text: { "$state": "/x" } }] } },
  { createSurface: { surfaceId: "invalid", components: [{ id: "root", component: "Text", text: { "@call": "openUrl" } }] } },
  { createSurface: { surfaceId: "invalid", components: [
    { id: "root", component: "Button", child: "label", action: { functionCall: { "@call": "openUrl" } } },
    { id: "label", component: "Text", text: "Open" },
  ] } },
  { callRendererFunction: { callFunction: { "@call": "openUrl", args: { url: "https://example.invalid" } } } },
])("rejects unsupported catalog, topology, paths or RPC: %j", (message) => {
  expect(readSavedChatUi(legacyBatch(message))).toBeUndefined();
});

test.each([{ data: [] }, { data: [{ label: "Monday", value: "12" }] }, { color: "red" }])(
  "rejects invalid legacy chart properties: %j",
  (override) => {
    expect(readSavedChatUi(legacyBatch({ createSurface: {
      surfaceId: "chart",
      components: [{ id: "root", component: "Chart", kind: "line", title: "Trends", seriesLabel: "Count", data: [{ label: "Monday", value: 7 }], ...override }],
    } }))).toBeUndefined();
  },
);
