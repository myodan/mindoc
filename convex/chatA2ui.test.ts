// @vitest-environment node

import { expect, test } from "vitest";

import { createChatCardSurface, readChatCardSurface } from "./chatA2ui";

const card = createChatCardSurface({
  title: "배포 순서",
  layout: "steps",
  items: [
    { label: "검증", detail: "테스트를 실행합니다." },
    { label: "배포", detail: "승인된 변경을 적용합니다." },
  ],
});

test("the chat accepts neither extra components nor binding or action fields", () => {
  const [root] = card.createSurface.components;
  for (const components of [
    [root, { id: "extra", component: "Button" }],
    [{ ...root, title: { "@path": "/private" } }],
    [{ ...root, action: { name: "submit" } }],
    [{ ...root, items: Array.from({ length: 9 }, () => root.items[0]) }],
  ]) {
    expect(readChatCardSurface({ ...card, createSurface: { ...card.createSurface, components } }))
      .toBeUndefined();
  }
});
