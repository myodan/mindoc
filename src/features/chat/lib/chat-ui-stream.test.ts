import { expect, test } from "vitest";

import { MAX_CHAT_UI_JSON_LENGTH, validateChatUiSpec } from "./chat-ui-catalog";
import { openChatUiStream } from "./chat-ui-stream";

const textElement = { type: "Text", props: { text: "Ready" } };
const root = JSON.stringify({ op: "add", path: "/root", value: "main" });
const element = JSON.stringify({ op: "add", path: "/elements/main", value: textElement });

test("streams Markdown and hides split spec fences, including a final patch without newline", () => {
  const read = openChatUiStream(false);
  expect(read("First paragraph\n\n- One", false).text).toBe("First paragraph\n\n- One");
  expect(read("\n- Two\n``", false).text).toBe("First paragraph\n\n- One\n- Two");
  expect(read(`\`spec\n${root}\n${element.slice(0, 20)}`, false)).toEqual({
    text: "First paragraph\n\n- One\n- Two",
    messagesJson: undefined,
  });
  const result = read(element.slice(20), true);
  expect(result.text).toBe("First paragraph\n\n- One\n- Two");
  expect(JSON.parse(result.messagesJson!)).toEqual({ root: "main", elements: { main: textElement } });
});

test.each([
  ["````markdown", "`````"],
  ["~~~markdown", "~~~"],
])("keeps literal SpecStream inside an ordinary %s fence", (open, close) => {
  const read = openChatUiStream(false);
  const prefix = `Example:\n\n${open}\n`;
  const example = `\`\`\`spec\n${root}\n${element}\n\`\`\``;
  expect(read(`${prefix}\`\``, false)).toEqual({
    text: `${prefix}\`\``,
    messagesJson: undefined,
  });
  expect(read(example.slice(2), false)).toEqual({
    text: prefix + example,
    messagesJson: undefined,
  });
  const code = `${prefix}${example}\n${root}\n${close}`;
  expect(read(`\n${root}\n${close}\n\n  \`\`\`spe`, false)).toEqual({
    text: code,
    messagesJson: undefined,
  });
  expect(read(`c\t\r\n  ${root}\r\n  ${element}\r\n\`\`\`\r\n\nResult.`, true)).toEqual({
    text: `${code}\n\n\nResult.`,
    messagesJson: JSON.stringify({ root: "main", elements: { main: textElement } }),
  });
});

test("keeps indented, bare and non-spec fenced patch examples as Markdown", () => {
  const read = openChatUiStream(false);
  const markdown = [
    "    ```spec",
    `    ${root}`,
    `    ${element}`,
    "    ```",
    "",
    root,
    element,
    "",
    "```json",
    root,
    element,
    "```",
    "",
    "```specification",
    root,
    element,
    "```",
  ].join("\n");
  expect(read(markdown, true)).toEqual({ text: markdown, messagesJson: undefined });
});

test.each([
  '{"op":"add","path":"/elements/constructor/prototype/injected","value":true}',
  '{"op":"replace","path":"/state","value":null}\n{"op":"add","path":"/state/form/name","value":"x"}',
])("invalid UI does not strip later prose or leave a publishable spec", (malformed) => {
  const read = openChatUiStream(false);
  expect(read(`Answer\n\`\`\`spec\n${root}\n${element}\n`, false).messagesJson).toBeDefined();
  expect(read(`${malformed}\n\`\`\`\nSource: report.`, true)).toEqual({
    text: "Answer\nSource: report.",
    messagesJson: undefined,
  });
});

test.each([
  ["patch count", `\n${root}`.repeat(63)],
  ["JSON length", `\n{"op":"add","path":"/state/example","value":"${"x".repeat(MAX_CHAT_UI_JSON_LENGTH)}"}`],
])("invalidates a partial spec that exceeds the %s limit", (_limit, overflow) => {
  const read = openChatUiStream(false);
  expect(read(`\`\`\`spec\n${root}\n${element}\n`, false).messagesJson).toBeDefined();
  expect(read(`${overflow}\n\`\`\`\nAfter.`, true)).toEqual({
    text: "After.",
    messagesJson: undefined,
  });
});

test("rejects a cycle, unknown action and non-Chart in chart-only replies", () => {
  expect(validateChatUiSpec({
    root: "main",
    elements: { main: { type: "Column", props: {}, children: ["main"] } },
  })).toBeUndefined();
  expect(validateChatUiSpec({
    root: "main",
    elements: {
      main: {
        type: "Button",
        props: { label: "Save" },
        on: { press: { action: "setState", params: { path: "/foo", value: "bar" } } },
      },
    },
  })).toBeUndefined();
  expect(validateChatUiSpec({ root: "main", elements: { main: textElement } }, true)).toBeUndefined();
});

test("allows submission templates without allowing dynamic Chart data", () => {
  const template = {
    root: "main",
    state: { submission: { date: "2027-01-20" } },
    elements: { main: { type: "Text", props: { text: { $template: "Saved: ${/submission/date}" } } } },
  };
  expect(validateChatUiSpec(template)).toEqual(template);

  const data = [{ label: "January", value: 10 }];
  const props = { kind: "bar", title: "Revenue", seriesLabel: "USD" };
  expect(validateChatUiSpec({
    root: "main",
    elements: { main: { type: "Chart", props: { ...props, data } } },
  }, true)).toBeDefined();
  expect(validateChatUiSpec({
    root: "main",
    state: { data },
    elements: { main: { type: "Chart", props: { ...props, data: { $state: "/data" } } } },
  })).toBeUndefined();
});
