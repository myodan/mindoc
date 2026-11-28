import { MessageProcessor, STRICT_VALIDATION } from "@a2ui/web_core";
import type { ActionListener, Catalog, ComponentApi } from "@a2ui/web_core";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { z } from "zod3";

export const chartApi = {
  name: "Chart",
  schema: z
    .object({
      kind: z.enum(["bar", "line"]).describe("Bar for comparisons; line for ordered trends."),
      title: z.string().min(1).max(120),
      seriesLabel: z.string().min(1).max(80).describe("Value label, including units when known."),
      data: z
        .array(
          z
            .object({
              label: z.string().min(1).max(80),
              value: z.number().min(-1e15).max(1e15),
            })
            .strict(),
        )
        .min(1)
        .max(30),
    })
    .strict(),
};

export const chatCatalog = basicCatalog.copyWith({
  catalogId: "https://github.com/myodan/mindoc/a2ui/chat-v1",
  components: [...basicCatalog.components.values(), chartApi],
});

const declarativeMessages = {
  createSurface: true,
  updateComponents: true,
  updateDataModel: true,
  deleteSurface: true,
};

export function openChatSurfaces<T extends ComponentApi>(
  messagesJson: string,
  onAction: ActionListener | undefined,
  catalog: Catalog<T>,
): MessageProcessor<T> | undefined;
export function openChatSurfaces(
  messagesJson: string,
  onAction?: ActionListener,
): MessageProcessor | undefined;
export function openChatSurfaces(
  messagesJson: string,
  onAction?: ActionListener,
  catalog: Catalog<ComponentApi> = chatCatalog,
) {
  let messages: unknown;
  try {
    messages = JSON.parse(messagesJson);
  } catch {
    return undefined;
  }
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 32) return undefined;

  // Chat messages may declare surfaces, not invoke renderer RPCs or register catalogs.
  for (const message of messages) {
    if (!message || typeof message !== "object" || message.version !== "1.0") return undefined;
    const keys = Object.keys(message).filter((key) => key !== "version");
    if (keys.length !== 1 || !Object.hasOwn(declarativeMessages, keys[0])) return undefined;
    if (keys[0] === "createSurface") {
      const surface = message.createSurface;
      if (
        !surface ||
        typeof surface !== "object" ||
        Array.isArray(surface) ||
        (surface.catalogId !== undefined &&
          surface.catalogId !== chatCatalog.id &&
          surface.catalogId !== basicCatalog.id)
      )
        return undefined;
      // Saved surfaces may still identify the original Basic Catalog.
      surface.catalogId = catalog.id;
    }
  }

  const processor = new MessageProcessor([catalog], onAction, {
    version: "1.0",
    validationConfig: STRICT_VALIDATION,
  });
  const errors = processor.processMessagesWithErrors(messages);
  const surfaces = processor.model.surfacesMap;
  if (
    errors.length ||
    !surfaces.size ||
    [...surfaces.values()].some((surface) => !surface.componentsModel.has("root"))
  ) {
    processor.dispose();
    return undefined;
  }
  return processor;
}
