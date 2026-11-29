import { getByPath } from "@json-render/core";
import type { Spec, UIElement } from "@json-render/core";
import { z } from "zod";

import {
  isBoundedChatUiValue,
  isChatUiPath,
  MAX_CHAT_UI_JSON_LENGTH,
  parseChatUiSpec,
  validateChatUiSpec,
} from "./chat-ui-catalog.js";
import type { ChatUiSubmission } from "./chat-ui-catalog.js";

type Fields = Record<string, unknown>;
type SubmissionValues = ChatUiSubmission["values"];
type LegacySurface = { components: Map<string, Fields>; data: Fields };

const legacyCatalogIds = {
  "https://github.com/myodan/mindoc/a2ui/chat-v1": true,
  "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json": true,
};
const jsonRecord = z.record(z.string(), z.unknown());
const surfaceId = z.string().min(1);
const version = z.literal("1.0");
const createMessage = z.strictObject({
  version,
  createSurface: z.strictObject({
    surfaceId,
    catalogId: z.string().refine((id) => Object.hasOwn(legacyCatalogIds, id)).optional(),
    sendDataModel: z.boolean().optional(),
    metadata: jsonRecord.optional(),
    components: z.array(jsonRecord).optional(),
    dataModel: jsonRecord.optional(),
  }),
});
const componentsMessage = z.strictObject({
  version,
  updateComponents: z.strictObject({ surfaceId, components: z.array(jsonRecord) }),
});
const dataMessage = z.strictObject({
  version,
  updateDataModel: z.strictObject({ surfaceId, path: z.string().optional(), value: z.unknown() }),
});
const deleteMessage = z.strictObject({ version, deleteSurface: z.strictObject({ surfaceId }) });
const legacyMessage = z.union([createMessage, componentsMessage, dataMessage, deleteMessage]);

const line = (limit: number) => z.string().trim().min(1).max(limit);
const legacyReply = z.strictObject({
  summary: line(4000),
  messagesJson: z.string().min(2).max(MAX_CHAT_UI_JSON_LENGTH),
});
const legacyCard = z.strictObject({
  version,
  createSurface: z.strictObject({
    catalogId: z.literal("urn:mindoc:a2ui:chat-card:1"),
    surfaceId: z.literal("reply-card"),
    components: z.tuple([
      z.strictObject({
        id: z.literal("root"),
        component: z.literal("ChatCard"),
        title: line(120),
        layout: z.enum(["steps", "list"]),
        items: z.array(z.strictObject({ label: line(120), detail: line(480) })).min(2).max(8),
      }),
    ]),
  }),
});

function object(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

function key(value: string): boolean {
  return !value.includes("/") && isChatUiPath(`/${value}`);
}

function readSubmission(value: unknown): SubmissionValues | undefined {
  if (!object(value) || !isBoundedChatUiValue(value)) return undefined;
  const result: SubmissionValues = {};
  for (const [name, field] of Object.entries(value)) {
    if (!key(name) || name.startsWith("_")) return undefined;
    if (field === null || typeof field === "boolean" || (typeof field === "string" && field.length <= 4000)) {
      result[name] = field;
    } else if (typeof field === "number" && Number.isFinite(field)) {
      result[name] = field;
    } else if (Array.isArray(field) && field.length <= 30 && field.every((item) => typeof item === "string" && item.length <= 120)) {
      result[name] = field;
    } else {
      return undefined;
    }
  }
  return result;
}

// Only the persisted submission update is replayed from the separate updates column.
function readUpdates(updates: readonly string[], surfaces?: Map<string, LegacySurface>) {
  const orderedSurfaces = surfaces && [...surfaces.values()];
  let latest: Fields | undefined;
  for (const json of updates) {
    if (json.length > 8192) continue;
    const value = parseJson(json);
    if (surfaces) {
      const historical = dataMessage.safeParse(value);
      if (historical.success) {
        const update = historical.data.updateDataModel;
        const surface = surfaces.get(update.surfaceId);
        const values = update.value;
        if (surface && update.path === "/submission" && object(values) && isBoundedChatUiValue(values)) {
          surface.data.submission = values;
          latest = values;
        }
        continue;
      }
    }
    if (
      !object(value) || Object.keys(value).length !== 2 ||
      typeof value.componentId !== "string" || !key(value.componentId)
    ) continue;
    const values = readSubmission(value.values);
    if (!values) continue;
    if (orderedSurfaces) {
      const match = /^legacy(\d+)_/.exec(value.componentId);
      const surface = orderedSurfaces[orderedSurfaces.length === 1 ? 0 : Number(match?.[1])];
      if (!surface) continue;
      surface.data.submission = values;
    }
    latest = values;
  }
  return latest;
}

function replaceData(surface: LegacySurface, path: string, value: unknown): boolean {
  if (value === undefined || !isBoundedChatUiValue(value)) return false;
  if (path === "/" || path === "") {
    if (value !== null && !object(value)) return false;
    surface.data = value ?? {};
    return true;
  }
  if (!isChatUiPath(path)) return false;
  const segments = path.slice(1).split("/");
  let target: Fields | Array<unknown> = surface.data;
  const index = (segment: string) => /^(0|[1-9]\d*)$/.test(segment) ? Number(segment) : -1;
  for (const [offset, segment] of segments.entries()) {
    const next = segments[offset + 1];
    const position = index(segment);
    if (Array.isArray(target) && (position < 0 || position > target.length)) return false;
    if (next === undefined) {
      if (Array.isArray(target)) {
        if (value === null) target.splice(position, 1);
        else target[position] = value;
      } else if (value === null) delete target[segment];
      else target[segment] = value;
      return true;
    }
    let child: unknown = Array.isArray(target)
      ? target[position]
      : Object.hasOwn(target, segment) ? target[segment] : undefined;
    if (!object(child) && !Array.isArray(child)) {
      if (value === null) return true;
      child = index(next) < 0 ? {} : [];
      if (Array.isArray(target)) target[position] = child;
      else target[segment] = child;
    }
    if (!object(child) && !Array.isArray(child)) return false;
    target = child;
  }
  return false;
}

const commonProperties = { id: true, component: true, "@catalogId": true, "@accessibility": true, "@checks": true, "@metadata": true, weight: true };
const legacyProperties = {
  Column: ["children", "align", "justify"],
  Row: ["children", "align", "justify"],
  List: ["children", "align", "direction"],
  Card: ["child"],
  Text: ["text", "variant"],
  Button: ["child", "action", "variant"],
  Chart: ["kind", "title", "seriesLabel", "data"],
  Divider: ["axis"],
  TextField: ["label", "placeholder", "variant", "value"],
  CheckBox: ["label", "value"],
  ChoicePicker: ["label", "filterable", "displayStyle", "variant", "options", "value"],
  Slider: ["label", "min", "max", "steps", "value"],
  Tabs: ["tabs"],
  Modal: ["trigger", "content"],
  DateTimeInput: ["label", "value", "enableDate", "enableTime", "min", "max"],
  Image: ["url", "description", "fit", "variant"],
  Icon: ["name"],
  Video: ["url", "posterUrl"],
  AudioPlayer: ["url", "description"],
} satisfies Record<string, Array<string>>;
type LegacyComponent = Fields & { id: string; component: keyof typeof legacyProperties };
const editables = { TextField: true, CheckBox: true, ChoicePicker: true, Slider: true, DateTimeInput: true };
const eventAction = z.strictObject({
  event: z.strictObject({ name: z.string().min(1), context: jsonRecord.optional(), userMessage: z.unknown().optional() }),
});

function component(value: Fields): value is LegacyComponent {
  const { id, component: type } = value;
  if (typeof id !== "string" || !id || typeof type !== "string" || !Object.hasOwn(legacyProperties, type)) return false;
  const catalog = value["@catalogId"];
  if (catalog !== undefined && (typeof catalog !== "string" || !Object.hasOwn(legacyCatalogIds, catalog))) return false;
  const allowed: Array<string> = legacyProperties[type as keyof typeof legacyProperties];
  return Object.keys(value).every((name) => allowed.includes(name) || Object.hasOwn(commonProperties, name));
}

function replayLegacy(messages: Array<unknown>): Map<string, LegacySurface> | undefined {
  if (!messages.length || messages.length > 32) return undefined;
  const surfaces = new Map<string, LegacySurface>();
  const addComponents = (surface: LegacySurface, components: Array<Fields>) => {
    const seen = new Set<string>();
    for (const value of components) {
      if (!component(value) || !isBoundedChatUiValue(value) || seen.has(value.id)) return false;
      seen.add(value.id);
      surface.components.set(value.id, value);
    }
    return true;
  };
  for (const message of messages) {
    if (!isBoundedChatUiValue(message)) return undefined;
    const result = legacyMessage.safeParse(message);
    if (!result.success) return undefined;
    const envelope = result.data;
    if ("createSurface" in envelope) {
      const create = envelope.createSurface;
      if (surfaces.has(create.surfaceId) || !isBoundedChatUiValue(create.dataModel)) return undefined;
      const surface: LegacySurface = { components: new Map(), data: create.dataModel ?? {} };
      if (create.components && !addComponents(surface, create.components)) return undefined;
      surfaces.set(create.surfaceId, surface);
    } else if ("updateComponents" in envelope) {
      const update = envelope.updateComponents;
      const surface = surfaces.get(update.surfaceId);
      if (!surface || !addComponents(surface, update.components)) return undefined;
    } else if ("updateDataModel" in envelope) {
      const update = envelope.updateDataModel;
      const surface = surfaces.get(update.surfaceId);
      if (!surface || !replaceData(surface, update.path ?? "/", update.value)) return undefined;
    } else if (!surfaces.delete(envelope.deleteSurface.surfaceId)) {
      return undefined;
    }
  }
  return surfaces;
}

function bindingPath(value: unknown, scope: string): string | undefined {
  if (!object(value) || Object.keys(value).length !== 1 || typeof value["@path"] !== "string") return undefined;
  const reference = value["@path"];
  const path = reference.startsWith("/") ? reference : `${scope}/${reference}`;
  return (scope || reference.startsWith("/")) && isChatUiPath(path) ? path : undefined;
}

function formatString(value: Fields, scope: string, rewrite: (path: string) => string) {
  const { args, catalogId } = value;
  if (
    value["@call"] !== "formatString" ||
    (catalogId !== undefined && (typeof catalogId !== "string" || !Object.hasOwn(legacyCatalogIds, catalogId))) ||
    Object.keys(value).some((name) => name !== "@call" && name !== "args" && name !== "catalogId") ||
    !object(args) || Object.keys(args).length !== 1 || typeof args.value !== "string"
  ) return undefined;
  let valid = true;
  const template = args.value.replace(/\$\{([^}]+)\}/g, (_, reference: string) => {
    const path = bindingPath({ "@path": reference }, scope);
    if (!path) {
      valid = false;
      return "";
    }
    return `\${${rewrite(path)}}`;
  });
  return valid ? template : undefined;
}

type LegacyNode = { id: string; component: LegacyComponent; scope: string; children: Array<string> };

function translateSurface(
  surface: LegacySurface,
  spec: Spec & { state: Fields },
  prefix: string,
  root: string,
): boolean {
  const nodes: Array<LegacyNode> = [];
  const visited = new Map<string, Set<string>>();
  const ids = new Set<string>();
  let generated = 0;
  const allocateId = (original: string) => {
    const preferred = `${prefix}${original}`;
    if (key(preferred) && !ids.has(preferred)) return preferred;
    let id: string;
    do id = `${prefix}legacy_${++generated}`;
    while (ids.has(id) || surface.components.has(id.slice(prefix.length)));
    return id;
  };
  const visit = (value: unknown, scope: string, depth: number): string | undefined => {
    if (typeof value !== "string" || depth > 12 || nodes.length >= 64) return undefined;
    const source = surface.components.get(value);
    if (!source || !component(source)) return undefined;
    let inScope = visited.get(scope);
    if (!inScope) visited.set(scope, inScope = new Set());
    if (inScope.has(value)) return undefined;
    inScope.add(value);
    const id = allocateId(value);
    ids.add(id);
    const node: LegacyNode = { id, component: source, scope, children: [] };
    nodes.push(node);
    let children: Array<unknown> = [];
    switch (source.component) {
      case "Column":
      case "Row":
      case "List": {
        if (Array.isArray(source.children)) children = source.children;
        else {
          if (!object(source.children) || Object.keys(source.children).length !== 2) return undefined;
          const path = bindingPath({ "@path": source.children.path }, scope);
          if (!path || typeof source.children.componentId !== "string") return undefined;
          const items = getByPath(surface.data, path);
          if (items !== undefined && !Array.isArray(items)) return undefined;
          for (let index = 0; index < (items?.length ?? 0); index++) {
            const child = visit(source.children.componentId, `${path}/${index}`, depth + 1);
            if (!child) return undefined;
            node.children.push(child);
          }
          return id;
        }
        break;
      }
      case "Card": children = [source.child]; break;
      case "Modal": children = [source.content]; break;
      case "Tabs": {
        if (!Array.isArray(source.tabs) || !source.tabs.every((tab) => object(tab) && Object.keys(tab).length === 2))
          return undefined;
        children = source.tabs.map((tab: Fields) => tab.child);
        break;
      }
    }
    for (const value of children) {
      const child = visit(value, scope, depth + 1);
      if (!child) return undefined;
      node.children.push(child);
    }
    return id;
  };
  if (visit("root", "", 0) !== root) return false;

  // A read of the same legacy path as an editable value must track the new input.
  const aliases = new Map<string, string>();
  const usedAliases = new Set<string>();
  let form = object(spec.state.form) ? { ...spec.state.form } : undefined;
  let field = 0;
  for (const { component: source, scope } of nodes) {
    if (!Object.hasOwn(editables, source.component)) continue;
    const path = bindingPath(source.value, scope);
    if (!path || aliases.has(path)) continue;
    form ??= {};
    const name = path.slice(path.lastIndexOf("/") + 1);
    let alias = `${prefix}${name}`;
    if (!key(alias) || usedAliases.has(alias) || (Object.hasOwn(form, alias) && (prefix || path !== `/form/${alias}`))) {
      do alias = `${prefix}field_${++field}`;
      while (Object.hasOwn(form, alias) || usedAliases.has(alias));
    }
    usedAliases.add(alias);
    const initial = getByPath(surface.data, path);
    const defaultValue =
      source.component === "CheckBox" ? false :
      source.component === "ChoicePicker" ? [] :
      source.component === "Slider" ? source.min ?? 0 :
      "";
    form[alias] = source.component === "TextField" && typeof initial === "number"
      ? String(initial)
      : initial ?? defaultValue;
    aliases.set(path, `/form/${alias}`);
  }
  if (form) spec.state.form = form;

  const rewrite = (path: string) => aliases.get(path) ?? (prefix ? `/${prefix}data${path}` : path);
  const snapshot = (value: unknown, scope: string) => {
    const path = bindingPath(value, scope);
    if (object(value) && Object.hasOwn(value, "@call")) {
      return formatString(value, scope, rewrite)?.replace(/\$\{([^}]+)\}/g, (_, path: string) => {
        const resolved = getByPath(spec.state, path);
        return typeof resolved === "string" || typeof resolved === "number" || typeof resolved === "boolean"
          ? String(resolved)
          : "";
      });
    }
    return path ? getByPath(surface.data, path) : value;
  };
  const labelOf = (reference: unknown, scope: string): unknown => {
    if (typeof reference !== "string") return undefined;
    const child = surface.components.get(reference);
    if (child?.component === "Text") {
      if (object(child.text) && Object.hasOwn(child.text, "@call")) return snapshot(child.text, scope);
      return child.text;
    }
    if (child?.component === "Icon") return child.name;
    return undefined;
  };

  for (const { id, component: source, scope, children } of nodes) {
    const { component: type } = source;
    const props: Fields = {};
    const element: UIElement = { type, props };
    if (children.length) element.children = children;
    let valid = true;
    const copy = (name: string, value: unknown = source[name]) => {
      if (value === undefined) return;
      const path = bindingPath(value, scope);
      if (path) props[name] = name === "value" && Object.hasOwn(editables, type)
        ? { $bindState: rewrite(path) }
        : { $state: rewrite(path) };
      else if (object(value)) valid = false;
      else props[name] = value;
    };
    switch (type) {
      case "Column": case "Row": case "List": case "Card": break;
      case "Text": {
        if (object(source.text) && Object.hasOwn(source.text, "@call")) {
          const template = formatString(source.text, scope, rewrite);
          if (template === undefined) return false;
          props.text = { $template: template };
        } else {
          const path = bindingPath(source.text, scope);
          const target = path && rewrite(path);
          const initial = target ? getByPath(spec.state, target) : undefined;
          // Legacy text can be bound before its data exists, including before the first submit.
          if (target && (initial == null || typeof initial === "number" || typeof initial === "boolean")) {
            props.text = { $template: `\${${target}}` };
          } else copy("text");
        }
        copy("variant", source.variant === undefined || source.variant === "body" ? "markdown" : source.variant);
        break;
      }
      case "Button": {
        const label = labelOf(source.child, scope);
        if (label === undefined) return false;
        copy("label", label);
        copy("variant", source.variant === "default" ? "secondary" : source.variant);
        const action = eventAction.safeParse(source.action);
        if (!action.success) return false;
        const values: Fields = {};
        for (const [name, value] of Object.entries(action.data.event.context ?? {})) {
          if (!key(name) || name.startsWith("_")) return false;
          const path = bindingPath(value, scope);
          if (path) values[name] = { $state: rewrite(path) };
          else {
            const literal = readSubmission({ [name]: value });
            if (!literal) return false;
            values[name] = literal[name];
          }
        }
        element.on = { press: { action: "submit", params: { componentId: id, values } } };
        break;
      }
      case "Modal": {
        const trigger = typeof source.trigger === "string" ? surface.components.get(source.trigger) : undefined;
        const label = labelOf(trigger?.component === "Button" ? trigger.child : source.trigger, scope);
        if (label === undefined) return false;
        copy("triggerLabel", label);
        break;
      }
      case "Tabs": {
        if (!Array.isArray(source.tabs)) return false;
        props.titles = source.tabs.map((tab: Fields) => snapshot(tab.title, scope));
        break;
      }
      case "ChoicePicker": {
        copy("variant", source.variant === "mutuallyExclusive" ? "singleSelection" : source.variant);
        copy("displayStyle", source.displayStyle === "checkbox" ? "checkboxes" : source.displayStyle);
        for (const name of ["label", "filterable", "value"]) copy(name);
        if (!Array.isArray(source.options) || !source.options.every((option) => object(option) && Object.keys(option).length === 2))
          return false;
        props.options = source.options.map((option: Fields) => ({ label: snapshot(option.label, scope), value: option.value }));
        break;
      }
      case "Chart":
        for (const name of legacyProperties.Chart) props[name] = source[name];
        break;
      case "Image":
        props.url = snapshot(source.url, scope);
        if (source.description !== undefined) copy("alt", source.description);
        break;
      case "Video": case "AudioPlayer":
        props.url = snapshot(source.url, scope);
        break;
      default:
        for (const name of legacyProperties[type]) copy(name);
        break;
    }
    if (!valid) return false;
    spec.elements[id] = element;
  }
  return true;
}

function translateLegacy(messages: Array<unknown>, updates: readonly string[]): Spec | undefined {
  const surfaces = replayLegacy(messages);
  if (!surfaces?.size) return undefined;
  const latest = readUpdates(updates, surfaces);
  const multiple = surfaces.size > 1;
  const first = surfaces.values().next().value;
  if (!first) return undefined;
  const scoped = multiple || (first.data.form !== undefined && !object(first.data.form));
  const spec: Spec & { state: Fields } = { root: "root", elements: {}, state: scoped ? {} : first.data };
  const roots: Array<string> = [];
  for (const [index, surface] of [...surfaces.values()].entries()) {
    const prefix = scoped ? `legacy${index}_` : "";
    const root = `${prefix}root`;
    roots.push(root);
    if (prefix) spec.state[`${prefix}data`] = surface.data;
    if (!translateSurface(surface, spec, prefix, root)) return undefined;
  }
  if (scoped) spec.elements.root = { type: "Column", props: {}, children: roots };
  if (latest) spec.state.submission = latest;
  return validateChatUiSpec(spec);
}

export function readSavedChatUi(messagesJson: string, updates: readonly string[] = []): Spec | undefined {
  if (messagesJson.length > MAX_CHAT_UI_JSON_LENGTH) return undefined;
  // Arrays are only recognized here, never on the live JSON Render generation path.
  if (messagesJson.trimStart().startsWith("[")) {
    const messages = parseJson(messagesJson);
    return Array.isArray(messages) ? translateLegacy(messages, updates) : undefined;
  }
  const spec = parseChatUiSpec(messagesJson);
  if (!spec || !updates.length) return spec;
  const latest = readUpdates(updates);
  if (!latest) return spec;
  return validateChatUiSpec({ ...spec, state: { ...spec.state, submission: latest } }) ?? spec;
}

export function readHistoricalChatTool(
  toolType: string,
  value: unknown,
): { messagesJson: string; summary: string } | undefined {
  if (toolType === "tool-show_a2ui") {
    const result = legacyReply.safeParse(value);
    return result.success ? result.data : undefined;
  }
  if (toolType !== "tool-show_chat_card") return undefined;
  const result = legacyCard.safeParse(value);
  if (!result.success) return undefined;
  const { title, layout, items } = result.data.createSurface.components[0];
  const lines = items.map(({ label, detail }, index) =>
    `${layout === "steps" ? `${index + 1}.` : "-"} ${label}: ${detail}`,
  );
  return {
    summary: [title, ...lines].join("\n"),
    messagesJson: JSON.stringify({
      root: "root",
      elements: {
        root: { type: "Card", props: { title }, children: ["items"] },
        items: { type: "Text", props: { text: lines.join("\n"), variant: "markdown" } },
      },
    } satisfies Spec),
  };
}
