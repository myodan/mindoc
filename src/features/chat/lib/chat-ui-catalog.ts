import { defineCatalog, getByPath, resolvePropValue } from "@json-render/core";
import type { Spec } from "@json-render/core";
import { schema } from "@json-render/react/schema";
import { z } from "zod";

export const MAX_CHAT_UI_JSON_LENGTH = 24_000;
const maxElements = 64;
const keyPattern = /^[a-zA-Z0-9_-]{1,64}$/;
const isUnsafeKey = (name: string) => name === "__proto__" || name === "prototype" || name === "constructor";
const key = z.string().refine((value) => keyPattern.test(value) && !isUnsafeKey(value));
const fieldKey = key.refine((value) => !value.startsWith("_"));
const label = z.string().max(120);
const valueText = z.string().max(4000);
const strings = z.array(z.string().max(120)).max(30);
const submissionValue = z.union([valueText, z.number(), z.boolean(), strings, z.null()]);
const values = z.record(fieldKey, submissionValue);
export const chatUiSubmissionSchema = z.strictObject({ componentId: key, values });
export type ChatUiSubmission = z.infer<typeof chatUiSubmissionSchema>;

const url = z.url({ protocol: /^https?$/ }).max(2048).refine((value) => {
  const parsed = URL.parse(value);
  return parsed !== null && !parsed.username && !parsed.password;
});
const slots = ["default"];
const components = {
  Column: { props: z.strictObject({}), slots, description: "Vertical group." },
  Row: { props: z.strictObject({}), slots, description: "Horizontal group." },
  List: { props: z.strictObject({}), slots, description: "List of child elements." },
  Card: { props: z.strictObject({ title: label.optional() }), slots },
  Text: {
    props: z.strictObject({
      text: valueText,
      variant: z.enum(["body", "heading", "caption", "markdown"]).optional(),
    }),
  },
  Button: {
    props: z.strictObject({
      label,
      variant: z.enum(["primary", "secondary", "borderless"]).optional(),
    }),
    description: "Form submission button. Bind the submit action to its press event.",
  },
  Chart: {
    props: z.strictObject({
      kind: z.enum(["bar", "line"]).describe("Bar for comparisons; line for ordered trends."),
      title: z.string().min(1).max(120),
      seriesLabel: z.string().min(1).max(80).describe("Value label with units when known."),
      data: z.array(z.strictObject({
        label: z.string().min(1).max(80),
        value: z.number().min(-1e15).max(1e15),
      })).min(1).max(30),
    }),
  },
  Divider: { props: z.strictObject({ axis: z.enum(["horizontal", "vertical"]).optional() }) },
  TextField: {
    props: z.strictObject({
      label: label.optional(),
      placeholder: label.optional(),
      variant: z.enum(["shortText", "longText", "number", "obscured"]).optional(),
      value: valueText.optional(),
    }),
  },
  CheckBox: { props: z.strictObject({ label: label.optional(), value: z.boolean().optional() }) },
  ChoicePicker: {
    props: z.strictObject({
      label: label.optional(),
      filterable: z.boolean().optional(),
      displayStyle: z.enum(["chips", "checkboxes"]).optional(),
      variant: z.enum(["singleSelection", "multipleSelection"]).optional(),
      options: z.array(z.strictObject({ label, value: label })).min(1).max(30),
      value: strings.optional(),
    }),
  },
  Slider: {
    props: z.strictObject({
      label: label.optional(),
      min: z.number().optional(),
      max: z.number(),
      steps: z.number().int().min(1).max(1000).optional(),
      value: z.number().optional(),
    }),
  },
  Tabs: {
    props: z.strictObject({ titles: z.array(label).min(1).max(12) }),
    slots,
    description: "One child per title, in the same order.",
  },
  Modal: { props: z.strictObject({ title: label.optional(), triggerLabel: label }), slots },
  DateTimeInput: {
    props: z.strictObject({
      label: label.optional(),
      value: label.optional(),
      enableDate: z.boolean().optional(),
      enableTime: z.boolean().optional(),
      min: label.optional(),
      max: label.optional(),
    }),
  },
  Image: { props: z.strictObject({ url, alt: label.optional() }) },
  Icon: {
    props: z.strictObject({ name: label }),
    description: "Named camelCase icon, such as calendarToday, accountCircle, or search.",
  },
  Video: { props: z.strictObject({ url }) },
  AudioPlayer: { props: z.strictObject({ url }) },
};

export const chatUiCatalog = defineCatalog(schema, {
  components,
  actions: {
    submit: {
      params: chatUiSubmissionSchema,
      description: "Save form values on this reply. componentId is the Button's element key.",
    },
  },
});

const editable = { TextField: true, CheckBox: true, ChoicePicker: true, Slider: true, DateTimeInput: true };
const stateRef = z.strictObject({ $state: z.string() });
const binding = z.strictObject({ $bindState: z.string() });
const template = z.strictObject({ $template: valueText });
const propExpression = z.union([stateRef, binding, template]);
const submitDeclaration = z.strictObject({
  componentId: key,
  values: z.record(fieldKey, z.union([stateRef, submissionValue])),
});
const specSchema = z.strictObject({
  root: key,
  state: z.record(key, z.json()).optional(),
  elements: z.record(key, z.strictObject({
    type: z.enum(Object.keys(components) as Array<keyof typeof components>),
    props: z.record(key, z.unknown()),
    children: z.array(key).max(maxElements).optional(),
    on: z.strictObject({
      press: z.strictObject({ action: z.literal("submit"), params: submitDeclaration }),
    }).optional(),
  })),
});

export function isChatUiPath(path: unknown): path is string {
  return typeof path === "string" && /^\/(?:[a-zA-Z0-9_-]{1,64}\/){0,15}[a-zA-Z0-9_-]{1,64}$/.test(path)
    && path.slice(1).split("/").every((part) => !isUnsafeKey(part));
}

export function isBoundedChatUiValue(value: unknown, depth = 0): boolean {
  if (depth > 16) return false;
  if (Array.isArray(value)) {
    return value.length <= maxElements && value.every((item) => isBoundedChatUiValue(item, depth + 1));
  }
  if (!value || typeof value !== "object") return true;
  const entries = Object.entries(value);
  return entries.length <= maxElements && entries.every(([name, item]) =>
    !isUnsafeKey(name) && isBoundedChatUiValue(item, depth + 1),
  );
}

function resolvedProps(
  element: z.infer<typeof specSchema>["elements"][string],
  state: Spec["state"],
): Record<string, unknown> | undefined {
  const props: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(element.props)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      props[name] = value;
      continue;
    }
    const expression = propExpression.safeParse(value);
    if (!expression.success) return undefined;
    const parsed = expression.data;
    if ("$template" in parsed) {
      if (element.type !== "Text" || name !== "text") return undefined;
      for (const [, path] of parsed.$template.matchAll(/\$\{([^}]+)\}/g)) {
        if (!isChatUiPath(path)) return undefined;
        const item = getByPath(state, path);
        if (item !== undefined && !submissionValue.safeParse(item).success) return undefined;
      }
    } else {
      const path = "$state" in parsed ? parsed.$state : parsed.$bindState;
      if (!isChatUiPath(path) || name === "url" || element.type === "Chart") return undefined;
      if ("$bindState" in parsed) {
        const form = state?.form;
        if (
          name !== "value" ||
          !Object.hasOwn(editable, element.type) ||
          !/^\/form\/[^/]+$/.test(path) ||
          (form !== undefined && (form === null || typeof form !== "object" || Array.isArray(form)))
        ) return undefined;
      }
    }
    props[name] = resolvePropValue(parsed, { stateModel: state ?? {} });
  }
  return props;
}

// The SDK's generated shape accepts broader renderer features and does not enforce
// per-component resolved props in a multi-component catalog. Check Mindoc's subset here.
export function validateChatUiSpec(value: unknown, chartOnly = false): Spec | undefined {
  if (!isBoundedChatUiValue(value)) return undefined;
  const result = specSchema.safeParse(value);
  if (!result.success) return undefined;
  const { root, elements, state } = result.data;
  const count = Object.keys(elements).length;
  if (chartOnly && (count !== 1 || elements[root]?.type !== "Chart" || state)) return undefined;

  const seen = new Set<string>();
  function visit(id: string, depth: number): boolean {
    if (!Object.hasOwn(elements, id) || seen.has(id) || depth > 12) return false;
    seen.add(id);
    const element = elements[id];
    const component = components[element.type];
    const props = resolvedProps(element, state);
    if (!props || !component.props.safeParse(props).success) return false;
    const children = element.children ?? [];
    if (children.length && !("slots" in component)) return false;
    if (element.type === "Tabs" && Array.isArray(props.titles) && props.titles.length !== children.length)
      return false;
    if (element.on) {
      if (element.type !== "Button" || element.on.press.params.componentId !== id) return false;
      for (const param of Object.values(element.on.press.params.values)) {
        if (param && typeof param === "object" && "$state" in param && !isChatUiPath(param.$state))
          return false;
      }
    }
    return children.every((child) => visit(child, depth + 1));
  }

  return visit(root, 0) && seen.size === count ? result.data : undefined;
}

export function parseChatUiSpec(json: string): Spec | undefined {
  if (json.length > MAX_CHAT_UI_JSON_LENGTH) return undefined;
  try {
    return validateChatUiSpec(JSON.parse(json));
  } catch {
    return undefined;
  }
}

export function parseChatUiSubmission(spec: Spec, value: unknown): ChatUiSubmission | undefined {
  const result = chatUiSubmissionSchema.safeParse(value);
  if (!result.success) return undefined;
  const { componentId, values } = result.data;
  if (!Object.hasOwn(spec.elements, componentId)) return undefined;
  const params = spec.elements[componentId]?.on?.press;
  if (!params || Array.isArray(params) || params.action !== "submit") return undefined;
  const declared = submitDeclaration.safeParse(params.params);
  if (!declared.success) return undefined;
  const fields = Object.keys(declared.data.values);
  return fields.length === Object.keys(values).length && fields.every((field) => Object.hasOwn(values, field))
    ? result.data
    : undefined;
}
