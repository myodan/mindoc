// @vitest-environment node

import { expect, test } from "vitest";

import { openChatSurfaces } from "../src/features/chat/lib/chat-a2ui-catalog";
import { readChatA2uiReply } from "./chatA2ui";

test("an older chat card remains readable without accepting injected components", () => {
  const root = {
    id: "root",
    component: "ChatCard",
    title: "배포 순서",
    layout: "steps",
    items: [
      { label: "검증", detail: "테스트를 실행합니다." },
      { label: "배포", detail: "승인된 변경을 적용합니다." },
    ],
  };
  const read = (components: Array<unknown>) =>
    readChatA2uiReply("tool-show_chat_card", {
      version: "1.0",
      createSurface: {
        catalogId: "urn:mindoc:a2ui:chat-card:1",
        surfaceId: "reply-card",
        components,
      },
    });
  expect(read([root])?.summary).toBe(
    "배포 순서\n1. 검증: 테스트를 실행합니다.\n2. 배포: 승인된 변경을 적용합니다.",
  );
  for (const components of [
    [root, { id: "extra", component: "Button" }],
    [{ ...root, title: { "@path": "/private" } }],
    [{ ...root, action: { name: "submit" } }],
    [{ ...root, items: Array.from({ length: 9 }, () => root.items[0]) }],
  ]) {
    expect(read(components)).toBeUndefined();
  }
});

test("an A2UI batch renders the official catalog and applies ordered updates", () => {
  const surfaceId = "example";
  const media = "https://example.invalid/media";
  const components = [
    {
      id: "root",
      component: "Column",
      children: [
        "row",
        "list",
        "card",
        "tabs",
        "modal",
        "divider",
        "text",
        "image",
        "icon",
        "video",
        "audio",
        "input",
        "checkbox",
        "choice",
        "slider",
        "date",
        "button",
      ],
    },
    { id: "row", component: "Row", children: ["rowText"] },
    { id: "rowText", component: "Text", text: "Row text" },
    { id: "list", component: "List", children: ["listText"] },
    { id: "listText", component: "Text", text: "List text" },
    { id: "card", component: "Card", child: "cardText" },
    { id: "cardText", component: "Text", text: "Card text" },
    { id: "tabs", component: "Tabs", tabs: [{ title: "Details", child: "tabText" }] },
    { id: "tabText", component: "Text", text: "Tab body" },
    { id: "modal", component: "Modal", trigger: "trigger", content: "modalText" },
    { id: "trigger", component: "Text", text: "Open" },
    { id: "modalText", component: "Text", text: "Modal body" },
    { id: "divider", component: "Divider" },
    {
      id: "text",
      component: "Text",
      text: { "@call": "formatString", args: { value: "Hello ${/name}" } },
    },
    { id: "image", component: "Image", url: media },
    { id: "icon", component: "Icon", name: "accountCircle" },
    { id: "video", component: "Video", url: media },
    { id: "audio", component: "AudioPlayer", url: media },
    { id: "input", component: "TextField", label: "Name", value: { "@path": "/name" } },
    { id: "checkbox", component: "CheckBox", label: "Accept", value: { "@path": "/accepted" } },
    {
      id: "choice",
      component: "ChoicePicker",
      options: [{ label: "A", value: "a" }],
      value: { "@path": "/choice" },
    },
    { id: "slider", component: "Slider", max: 10, value: 3 },
    { id: "date", component: "DateTimeInput", value: "2027-01-20", enableDate: true },
    {
      id: "button",
      component: "Button",
      child: "buttonText",
      action: { event: { name: "submit" } },
    },
    { id: "buttonText", component: "Text", text: "Submit" },
  ];
  const processor = openChatSurfaces(
    JSON.stringify([
      {
        version: "1.0",
        createSurface: {
          catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
          surfaceId,
          dataModel: { name: "Initial", accepted: false, choice: [] },
        },
      },
      { version: "1.0", updateComponents: { surfaceId, components } },
      { version: "1.0", updateDataModel: { surfaceId, path: "/name", value: "Updated" } },
    ]),
  );
  try {
    const surface = processor?.getSurface(surfaceId);
    expect(surface?.componentsModel.get("button")?.properties.action).toEqual({
      event: { name: "submit" },
    });
    expect(surface?.dataModel.get("/name")).toBe("Updated");
  } finally {
    processor?.dispose();
  }
});

test.each([
  { data: [{ label: "January", value: "12" }] },
  { data: [] },
  { data: Array.from({ length: 31 }, () => ({ label: "January", value: 12 })) },
  { color: "red" },
])("chart rejects invalid or unsupported properties: %j", (properties) => {
  const chart = {
    id: "root",
    component: "Chart",
    kind: "line",
    title: "Monthly totals",
    seriesLabel: "Count",
    data: [{ label: "January", value: 12 }],
    ...properties,
  };
  expect(
    openChatSurfaces(
      JSON.stringify([
        { version: "1.0", createSurface: { surfaceId: "chart", components: [chart] } },
      ]),
    ),
  ).toBeUndefined();
});

test.each([
  { createSurface: { catalogId: "https://example.invalid", surfaceId: "invalid" } },
  {
    createSurface: {
      surfaceId: "invalid",
      components: [{ id: "root", component: "CustomScript" }],
    },
  },
  {
    createSurface: {
      surfaceId: "invalid",
      components: [{ id: "notRoot", component: "Text", text: "Invisible" }],
    },
  },
  {
    callRendererFunction: {
      callFunction: { "@call": "openUrl", args: { url: "https://example.invalid" } },
    },
  },
])("invalid catalog, topology, or unsolicited RPC is not accepted: %j", (message) => {
  expect(openChatSurfaces(JSON.stringify([{ version: "1.0", ...message }]))).toBeUndefined();
});
