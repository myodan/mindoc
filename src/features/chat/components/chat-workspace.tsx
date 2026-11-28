import type { ActionMessage } from "@a2ui/web_core/v1_0";
import { useUIMessages } from "@convex-dev/agent/react";
import type { UIMessage } from "@convex-dev/agent/react";
import { ClientOnly, Link, getRouteApi, useRouter } from "@tanstack/react-router";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import {
  ArrowRight,
  ArrowUp,
  ChevronDown,
  CircleAlert,
  Copy,
  FileText,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import {
  Suspense,
  isValidElement,
  lazy,
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { ComponentProps } from "react";
import { Streamdown, defaultUrlTransform } from "streamdown";
import type { Components } from "streamdown";

import { Alert, AlertAction, AlertDescription } from "~/components/ui/alert";
import { Bubble, BubbleContent } from "~/components/ui/bubble";
import { Button } from "~/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "~/components/ui/code-block";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton } from "~/components/ui/input-group";
import { Message, MessageContent, MessageFooter, MessageHeader } from "~/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "~/components/ui/message-scroller";
import { Separator } from "~/components/ui/separator";
import { Spinner } from "~/components/ui/spinner";
import { chatHighlightCss, chatHighlighter } from "~/features/chat/lib/chat-highlight.js";

import { api } from "../../../../convex/_generated/api.js";
import { attachmentIdFromUrl } from "../../../../convex/attachmentConfig.js";
import { readChatA2uiReply } from "../../../../convex/chatA2ui.js";
import type { ChatA2uiReply } from "../../../../convex/chatA2ui.js";
import { MAX_PROMPT_LENGTH } from "../../../../convex/chatConfig.js";
import type { ReasoningEffort } from "../../../../convex/chatConfig.js";
import type { OpenAIModelList } from "../../../../convex/chatGeneration.js";
import * as m from "../../../paraglide/messages.js";
import { FileDownloadButton } from "../../files/components/user-files.js";
import type { FileChoice } from "../../files/components/user-files.js";
import { ChatAttachmentPicker } from "./chat-attachment-picker.js";
import { ChatFileMentions } from "./chat-file-mentions.js";
import {
  ChatKnowledgeSourceButtons,
  ChatKnowledgeSourceInspector,
} from "./chat-knowledge-sources.js";
import type { KnowledgeSourceSelection } from "./chat-knowledge-sources.js";

const ChatA2uiSurfaces = lazy(() => import("./chat-a2ui-surfaces.js"));

const effortLabels: Record<ReasoningEffort, () => string> = {
  none: m.summer_thimble_harbor,
  minimal: m.sleepy_lichen_puddle,
  low: m.warm_topaz_raven,
  medium: m.pale_cactus_hill,
  high: m.fuzzy_poppy_creek,
  xhigh: m.smooth_pelican_well,
  max: m.windy_otter_meadow,
};

const suggestions = [
  {
    id: "email",
    title: m.marble_cider_wing,
    prompt: m.blue_turtle_spire,
  },
  {
    id: "learn",
    title: m.red_juniper_finch,
    prompt: m.faint_moon_iris,
  },
  { id: "brainstorm", title: m.bitter_willow_bell, prompt: m.tiny_hazelnut_cove },
  { id: "plan", title: m.crisp_badger_drift, prompt: m.white_thistle_gate },
];

const chatRoute = getRouteApi("/");

const markdownComponents = {
  pre({ children }) {
    if (
      !isValidElement<ComponentProps<"code">>(children) ||
      typeof children.props.children !== "string"
    ) {
      return <pre>{children}</pre>;
    }
    const code = children.props.children;
    const language = children.props.className?.replace(/^language-/, "");
    const { tokens } = chatHighlighter.tokenize(code, { lang: language });
    return (
      <CodeBlock>
        <CodeBlockHeader>
          <CodeBlockTitle>
            {language && language !== "plaintext" ? language : m.cool_elm_river()}
          </CodeBlockTitle>
          <CodeBlockActions>
            <CodeBlockCopyButton value={code} />
          </CodeBlockActions>
        </CodeBlockHeader>
        <CodeBlockContent>
          {tokens.map(({ className, value }, index) =>
            className ? (
              <span key={index} className={`th-${className}`}>
                {value}
              </span>
            ) : (
              value
            ),
          )}
        </CodeBlockContent>
      </CodeBlock>
    );
  },
  img: () => null,
} satisfies Components;

const knowledgeMarkdownComponents = {
  ...markdownComponents,
  a: ({ children }) => <>{children}</>,
} satisfies Components;

const ChatMessage = memo(function ChatMessage({
  message,
  knowledgeThreadId,
  activeChunkId,
  panelId,
  onSourceOpen,
  onSurfaceAction,
  surfaceThreadId,
}: {
  message: UIMessage;
  knowledgeThreadId?: string;
  activeChunkId?: KnowledgeSourceSelection["chunkId"];
  panelId: string;
  onSourceOpen: (selection: KnowledgeSourceSelection) => void;
  onSurfaceAction?: (order: number, message: ActionMessage) => void;
  surfaceThreadId?: string;
}) {
  const [copyStatus, setCopyStatus] = useState<"success" | "error">();
  const nativeSurface = useQuery(
    api.chat.surfaceReply,
    surfaceThreadId && !knowledgeThreadId && message.role === "assistant"
      ? { threadId: surfaceThreadId, order: message.order }
      : "skip",
  );
  const { text } = message;
  const reference =
    knowledgeThreadId && message.role === "assistant" && message.status === "success" && text
      ? { threadId: knowledgeThreadId, order: message.order }
      : "skip";
  const sources = useQuery(api.chat.knowledgeSources, reference);

  if (message.role === "user") {
    const files = knowledgeThreadId
      ? []
      : message.parts.flatMap((part) => {
          const fileId = part.type === "file" ? attachmentIdFromUrl(part.url) : undefined;
          return fileId && part.type === "file"
            ? [{ fileId, name: part.filename ?? m.icy_lantern_hedge() }]
            : [];
        });
    if (!text && !files.length) return null;
    return (
      <Message align="end" role="article" aria-label={m.dusty_hawk_cave()}>
        <MessageContent>
          <Bubble align="end" variant="secondary">
            {text && (
              <BubbleContent className="wrap-anywhere whitespace-pre-wrap">{text}</BubbleContent>
            )}
            {!!files.length && (
              <ul aria-label={m.soft_cedar_lagoon()} className="flex flex-wrap gap-2">
                {files.map(({ fileId, name }) => (
                  <li key={fileId} className="min-w-0">
                    <FileDownloadButton fileId={fileId} name={name} />
                  </li>
                ))}
              </ul>
            )}
          </Bubble>
        </MessageContent>
      </Message>
    );
  }

  const messagesJson = knowledgeThreadId ? sources?.messagesJson : nativeSurface?.messagesJson;
  let surfaceReply: ChatA2uiReply | undefined = messagesJson
    ? { messagesJson, summary: "" }
    : undefined;
  if (!surfaceReply && !knowledgeThreadId && message.role === "assistant") {
    for (const part of message.parts) {
      if (
        !part.type.startsWith("tool-") ||
        !("state" in part) ||
        part.state !== "output-available" ||
        part.preliminary
      )
        continue;
      surfaceReply = readChatA2uiReply(part.type, part.output);
      if (surfaceReply) break;
    }
  }
  if (!text && !surfaceReply) return null;
  if (knowledgeThreadId && !sources) {
    return reference !== "skip" && sources === undefined ? (
      <p role="status" className="text-xs text-muted-foreground">
        {m.sweet_puffin_reef()}
      </p>
    ) : null;
  }

  let webSources: Map<string, string> | undefined;
  function addWebSource(rawUrl: string, title?: string) {
    try {
      const url = new URL(rawUrl);
      if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password)
        return;
      webSources ??= new Map();
      if (!webSources.has(url.href)) webSources.set(url.href, title?.trim() || url.hostname);
    } catch {
      // An invalid provider URL must not become a link.
    }
  }
  if (!knowledgeThreadId) {
    for (const part of message.parts) {
      if (part.type !== "text") continue;
      for (const { source } of part.citations ?? []) {
        if (source.sourceType === "url") addWebSource(source.url, source.title);
      }
    }
    if (!webSources) {
      for (const part of message.parts) {
        if (part.type === "source-url") addWebSource(part.url, part.title);
      }
    }
  }

  return (
    <Message role="article" aria-label="Mindoc">
      <MessageContent>
        <MessageHeader>Mindoc</MessageHeader>
        {text && (
          <Bubble variant="ghost" className="w-full">
            <BubbleContent className="chat-markdown w-full wrap-anywhere">
              <Streamdown
                mode="static"
                skipHtml
                controls={false}
                components={knowledgeThreadId ? knowledgeMarkdownComponents : markdownComponents}
                urlTransform={knowledgeThreadId ? () => undefined : defaultUrlTransform}
              >
                {text}
              </Streamdown>
            </BubbleContent>
          </Bubble>
        )}
        {surfaceReply && (
          <ClientOnly>
            <Suspense fallback={null}>
              <ChatA2uiSurfaces
                reply={surfaceReply}
                updates={nativeSurface?.updates}
                onAction={(event) => onSurfaceAction?.(message.order, event)}
              />
            </Suspense>
          </ClientOnly>
        )}
        {webSources && (
          <section aria-label={m.slate_iris_kite()} className="flex flex-col gap-1">
            <p className="text-xs font-medium text-muted-foreground">{m.slate_iris_kite()}</p>
            <ul className="flex flex-wrap gap-2">
              {Array.from(webSources, ([url, title]) => (
                <li key={url} className="max-w-full min-w-0">
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate text-sm underline underline-offset-4"
                    title={title}
                  >
                    {title}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        <MessageFooter className="flex-wrap gap-2">
          {sources && (
            <ChatKnowledgeSourceButtons
              result={sources}
              messageId={message.id}
              order={message.order}
              panelId={panelId}
              activeChunkId={activeChunkId}
              onOpen={onSourceOpen}
            />
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  [text, surfaceReply?.summary].filter(Boolean).join("\n\n"),
                );
                setCopyStatus("success");
              } catch {
                setCopyStatus("error");
              }
            }}
          >
            <Copy data-icon="inline-start" /> {m.clear_spruce_needle()}
          </Button>
          <span role="status">
            {copyStatus === "success"
              ? m.green_lemur_fen()
              : copyStatus === "error"
                ? m.still_gull_plum()
                : ""}
          </span>
        </MessageFooter>
      </MessageContent>
    </Message>
  );
});

type ChatModelControls = {
  catalog?: OpenAIModelList;
  modelError?: string;
  modelOption?: OpenAIModelList["chatModels"][number];
  effort?: ReasoningEffort;
  selectModel: (id: string) => void;
  selectEffort: (effort: ReasoningEffort | undefined) => void;
  refreshModels: () => void;
};

export function ChatWorkspace() {
  const { thread: threadId } = chatRoute.useSearch();
  const listModels = useAction(api.chatGeneration.listModels);
  const [catalog, setCatalog] = useState<OpenAIModelList>();
  const [modelError, setModelError] = useState<string>();
  const [modelRefresh, setModelRefresh] = useState(0);
  const [selectedModel, setSelectedModel] = useState<string>();
  const [selectedEffort, setSelectedEffort] = useState<ReasoningEffort>();
  const modelOption =
    catalog?.chatModels.find(({ id }) => id === selectedModel) ?? catalog?.chatModels[0];
  const effort = modelOption?.efforts.find((value) => value === selectedEffort);

  useEffect(() => {
    let active = true;
    void listModels({}).then(
      (result) => {
        if (active) setCatalog(result);
      },
      (error: unknown) => {
        if (active)
          setModelError(
            error instanceof ConvexError && typeof error.data === "string"
              ? error.data
              : m.sharp_ruby_pond(),
          );
      },
    );
    return () => {
      active = false;
    };
  }, [listModels, modelRefresh]);

  return (
    <ChatConversation
      key={threadId === undefined ? "new" : `thread:${threadId}`}
      threadId={threadId}
      models={{
        catalog,
        modelError,
        modelOption,
        effort,
        selectModel: (id) => {
          setSelectedModel(id);
          setSelectedEffort(undefined);
        },
        selectEffort: setSelectedEffort,
        refreshModels: () => {
          setModelError(undefined);
          setModelRefresh((count) => count + 1);
        },
      }}
    />
  );
}

function ChatConversation({ threadId, models }: { threadId?: string; models: ChatModelControls }) {
  const { catalog, modelError, modelOption, effort, selectModel, selectEffort, refreshModels } =
    models;
  const model = modelOption?.id;
  const effortLabel = effort === undefined ? m.neat_apricot_vine() : effortLabels[effort]();
  const navigate = chatRoute.useNavigate();
  const router = useRouter();
  const thread = useQuery(api.chat.getThread, threadId ? { threadId } : "skip");
  const threadCollection = thread?.knowledgeCollection;
  const scopedThread = !!(threadCollection || thread?.knowledgeMode);
  const access = useQuery(api.knowledgeAccess.access);
  const approved = !!access?.role;
  const collections = useQuery(api.knowledgeAccess.collections, approved ? {} : "skip");
  const knowledgeModelStatus = useQuery(
    api.chat.knowledgeModelStatus,
    approved && scopedThread ? {} : "skip",
  );
  const checkingScope =
    !!threadCollection && (access === undefined || (approved && collections === undefined));
  const scopeUnavailable =
    !!threadCollection &&
    !checkingScope &&
    (!approved || !collections?.some(({ _id }) => _id === threadCollection._id));
  const unavailable = !!threadId && (thread === null || scopeUnavailable);
  const transcript = useUIMessages(
    api.chat.listMessages,
    threadId && thread && !checkingScope && !unavailable ? { threadId } : "skip",
    { initialNumItems: 20, stream: !scopedThread },
  );
  const send = useMutation(api.chat.send);
  const retry = useMutation(api.chat.retry);
  const stop = useMutation(api.chat.stop);
  const [draft, setDraft] = useState("");
  const [attached, setAttached] = useState<Array<FileChoice>>([]);
  const [pending, setPending] = useState(false);
  const [requestError, setRequestError] = useState<string>();
  const composer = useRef<HTMLTextAreaElement>(null);
  const panelId = useId();
  const [selection, setSelection] = useState<KnowledgeSourceSelection | null>(null);
  const closeSource = useCallback((closed: KnowledgeSourceSelection) => {
    setSelection((current) => (current === closed ? null : current));
  }, []);
  const knowledgeThreadId = scopedThread && !checkingScope && !unavailable ? threadId : undefined;
  const opening =
    !!threadId &&
    !unavailable &&
    (thread === undefined || checkingScope || transcript.status === "LoadingFirstPage");
  const isLoading =
    !checkingScope &&
    !unavailable &&
    (thread?.status === "generating" || thread?.status === "stopping");
  const canSend = !!model && !pending && !isLoading && !opening && !unavailable;
  const showAttachments = !scopedThread && (!threadId || (!!thread && !unavailable));
  const hasMessage = !!draft.trim() || (showAttachments && attached.length > 0);
  const title =
    thread && !checkingScope && !unavailable
      ? thread.title
      : threadId
        ? m.royal_bison_ledge()
        : m.new_chat();
  const messages = transcript.results;
  const activeSelection =
    knowledgeThreadId && selection && messages.some(({ id }) => id === selection.messageId)
      ? selection
      : null;
  if (selection && !activeSelection) setSelection(null);

  const knowledgeNotice = !scopedThread
    ? null
    : !approved || knowledgeModelStatus === "disabled"
      ? m.early_swan_glade()
      : knowledgeModelStatus === "unconfigured"
        ? m.stony_wren_rain()
        : knowledgeModelStatus === undefined
          ? m.kind_trout_lawn()
          : null;
  const replyError =
    thread?.status === "unconfigured"
      ? scopedThread
        ? m.brisk_oyster_pine()
        : m.dark_orchid_arch()
      : thread?.status === "failed"
        ? m.calm_fox_moss()
        : null;

  const changeChat = useCallback(async (operation: () => Promise<unknown>) => {
    setPending(true);
    setRequestError(undefined);
    try {
      await operation();
    } catch (error) {
      setRequestError(
        error instanceof ConvexError && typeof error.data === "string"
          ? error.data
          : m.firm_mint_dove(),
      );
    } finally {
      setPending(false);
    }
  }, []);

  const submitSurfaceAction = useAction(api.chatGeneration.submitSurfaceAction);
  const sendSurfaceAction = useCallback(
    (order: number, message: ActionMessage) => {
      if (!threadId || scopedThread) return;
      void changeChat(() => submitSurfaceAction({ threadId, order, message }));
    },
    [threadId, scopedThread, changeChat, submitSurfaceAction],
  );

  function attachFile(file: FileChoice) {
    setAttached((files) => (files.some(({ _id }) => _id === file._id) ? files : [...files, file]));
  }

  function submit() {
    const prompt = draft.trim();
    if (!hasMessage || !model || !canSend) return;
    const location = router.state.location;
    void changeChat(async () => {
      const id = await send({
        threadId,
        prompt,
        model,
        reasoningEffort: effort,
        attachmentIds: showAttachments ? attached.map((file) => file._id) : undefined,
      });
      setDraft("");
      setAttached([]);
      if (!threadId && router.state.location === location)
        await navigate({ search: { thread: id } });
    });
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <style>{chatHighlightCss}</style>
        <header className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2 sm:px-6">
          <h1
            className="min-w-0 flex-1 basis-full truncate text-sm font-medium sm:basis-auto"
            title={title}
          >
            {title}
          </h1>
        </header>
        <Separator />

        {opening ? (
          <div
            role="status"
            className="m-auto flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Spinner aria-hidden="true" /> {m.slow_bronze_wheat()}
          </div>
        ) : unavailable ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{m.proud_fir_island()}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={() => void navigate({ search: {} })}>{m.tall_orange_elm()}</Button>
            </EmptyContent>
          </Empty>
        ) : messages.length === 0 && !isLoading && !replyError && thread?.status !== "stopped" ? (
          <Empty className="min-h-0 justify-center-safe overflow-y-auto">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Sparkles />
              </EmptyMedia>
              <EmptyTitle role="heading" aria-level={2}>
                {scopedThread ? m.glossy_lynx_peak() : m.round_lime_thrush()}
              </EmptyTitle>
              <EmptyDescription>
                {scopedThread ? m.gray_coconut_jay() : m.quick_pineapple_elm()}
              </EmptyDescription>
            </EmptyHeader>
            {!scopedThread && (
              <EmptyContent className="grid grid-cols-2">
                {suggestions.map(({ id, title: suggestion, prompt }) => (
                  <Button
                    key={id}
                    type="button"
                    variant="outline"
                    className="min-w-0 justify-between"
                    onClick={() => {
                      setDraft(prompt());
                      composer.current?.focus();
                    }}
                  >
                    <span className="truncate">{suggestion()}</span>
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                ))}
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <MessageScrollerProvider key={threadId} defaultScrollPosition="last-anchor" autoScroll>
            <MessageScroller className="flex-1">
              <MessageScrollerViewport>
                <MessageScrollerContent
                  role="log"
                  aria-label={m.dull_salmon_rock()}
                  aria-live="off"
                  className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8"
                >
                  {(transcript.status === "CanLoadMore" || transcript.status === "LoadingMore") && (
                    <MessageScrollerItem messageId="older-messages">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={transcript.status === "LoadingMore"}
                        onClick={() => transcript.loadMore(20)}
                      >
                        {transcript.status === "LoadingMore"
                          ? m.small_teal_pine()
                          : m.wavy_grape_moor()}
                      </Button>
                    </MessageScrollerItem>
                  )}
                  {messages.map((message) => (
                    <MessageScrollerItem
                      key={message.id}
                      messageId={message.id}
                      scrollAnchor={message.role === "user"}
                    >
                      <ChatMessage
                        message={message}
                        knowledgeThreadId={
                          message.order < (thread?.knowledgeStartOrder ?? 0)
                            ? undefined
                            : knowledgeThreadId
                        }
                        panelId={panelId}
                        activeChunkId={
                          activeSelection?.messageId === message.id
                            ? activeSelection.chunkId
                            : undefined
                        }
                        onSourceOpen={setSelection}
                        onSurfaceAction={sendSurfaceAction}
                        surfaceThreadId={threadId}
                      />
                    </MessageScrollerItem>
                  ))}
                  {isLoading && (
                    <MessageScrollerItem messageId="generation-status">
                      {(thread.replyPreview || thread.surfacePreview) && (
                        <Message role="article" aria-label="Mindoc">
                          <MessageContent>
                            <MessageHeader>Mindoc</MessageHeader>
                            {thread.replyPreview && (
                              <Bubble variant="ghost" className="w-full">
                                <BubbleContent className="chat-markdown w-full wrap-anywhere">
                                  <Streamdown
                                    isAnimating
                                    skipHtml
                                    controls={false}
                                    components={knowledgeMarkdownComponents}
                                    urlTransform={() => undefined}
                                  >
                                    {thread.replyPreview}
                                  </Streamdown>
                                </BubbleContent>
                              </Bubble>
                            )}
                            {thread.surfacePreview && (
                              <div inert>
                                <ClientOnly>
                                  <Suspense fallback={null}>
                                    <ChatA2uiSurfaces
                                      reply={{ messagesJson: thread.surfacePreview, summary: "" }}
                                    />
                                  </Suspense>
                                </ClientOnly>
                              </div>
                            )}
                          </MessageContent>
                        </Message>
                      )}
                      <p
                        role="status"
                        className="flex items-center gap-2 text-xs text-muted-foreground"
                      >
                        <Spinner aria-hidden="true" />{" "}
                        {thread.status === "stopping"
                          ? m.steady_squid_pier()
                          : scopedThread
                            ? m.snowy_maple_cup()
                            : m.bold_olive_sand()}
                      </p>
                    </MessageScrollerItem>
                  )}
                  {threadId && (replyError || thread?.status === "stopped") && (
                    <MessageScrollerItem messageId="generation-outcome">
                      <Alert variant={replyError ? "destructive" : "default"}>
                        {replyError && <CircleAlert />}
                        <AlertDescription>{replyError ?? m.silent_fawn_mesa()}</AlertDescription>
                        <AlertAction>
                          <Button
                            type="button"
                            disabled={!canSend}
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              if (model)
                                void changeChat(() =>
                                  retry({ threadId, model, reasoningEffort: effort }),
                                );
                            }}
                          >
                            {m.breezy_violet_koi()}
                          </Button>
                        </AlertAction>
                      </Alert>
                    </MessageScrollerItem>
                  )}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        )}

        <footer hidden={unavailable} className="shrink-0 px-4 pt-2 pb-3 sm:px-6 sm:pb-4">
          <div className="mx-auto flex max-w-3xl flex-col gap-2">
            {requestError && (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertDescription>{requestError}</AlertDescription>
              </Alert>
            )}
            {!threadId && approved && collections?.length === 0 && (
              <Alert>
                <CircleAlert />
                <AlertDescription>
                  <p>{m.raw_fennel_wood()}</p>
                  <Link to="/knowledge" search={{}} className="w-fit underline underline-offset-4">
                    {m.clever_falcon_drop()}
                  </Link>
                </AlertDescription>
              </Alert>
            )}
            {!opening && !unavailable && knowledgeNotice && (
              <p role="status" className="text-xs text-muted-foreground">
                {knowledgeNotice}
              </p>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
            >
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="chat-prompt" className="sr-only">
                    {scopedThread ? m.ruddy_beaver_jet() : m.plain_lotus_sun()}
                  </FieldLabel>
                  <InputGroup>
                    {showAttachments && attached.length > 0 && (
                      <InputGroupAddon align="block-start" className="flex-wrap">
                        <ul
                          aria-label={m.mellow_crow_iris()}
                          className="flex min-w-0 flex-wrap gap-2"
                        >
                          {attached.map((file) => (
                            <li
                              key={file._id}
                              className="flex min-w-0 items-center gap-1 border px-2"
                            >
                              <FileText size={14} className="shrink-0" aria-hidden="true" />
                              <span className="truncate text-xs">{file.name}</span>
                              <InputGroupButton
                                type="button"
                                size="icon-xs"
                                disabled={pending}
                                aria-label={m.lofty_walnut_wave({ name: file.name })}
                                onClick={() =>
                                  setAttached((files) =>
                                    files.filter(({ _id }) => _id !== file._id),
                                  )
                                }
                              >
                                <X />
                              </InputGroupButton>
                            </li>
                          ))}
                        </ul>
                      </InputGroupAddon>
                    )}
                    <ChatFileMentions
                      composer={composer}
                      enabled={
                        showAttachments && !pending && !isLoading && !opening && !unavailable
                      }
                      attached={attached}
                      onAttach={attachFile}
                      id="chat-prompt"
                      rows={1}
                      value={draft}
                      maxLength={MAX_PROMPT_LENGTH}
                      placeholder={scopedThread ? m.light_cobalt_flame() : m.fair_toucan_roof()}
                      disabled={pending || opening || unavailable}
                      className="max-h-32 min-h-10"
                      onDraftChange={setDraft}
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing
                        ) {
                          event.preventDefault();
                          if (canSend) event.currentTarget.form?.requestSubmit();
                        }
                      }}
                    />
                    <InputGroupAddon align="block-end" className="flex-wrap justify-end">
                      {showAttachments && (
                        <div className="mr-auto">
                          <ChatAttachmentPicker
                            attached={attached}
                            disabled={pending || isLoading || opening || unavailable}
                            onAttach={attachFile}
                          />
                        </div>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <InputGroupButton
                              type="button"
                              size="sm"
                              variant="outline"
                              className="max-w-[45vw]"
                            />
                          }
                          disabled={pending || isLoading}
                          aria-label={model ? m.satin_amber_ledge({ model }) : m.hazy_frog_bow()}
                        >
                          <span className="truncate">
                            {model ??
                              (modelError
                                ? m.shady_coral_duck()
                                : catalog
                                  ? m.wide_fig_bar()
                                  : m.nimble_yew_brick())}
                          </span>
                          <ChevronDown />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" side="top" className="max-h-72 w-64">
                          <DropdownMenuGroup>
                            <DropdownMenuLabel>OpenAI GPT-6</DropdownMenuLabel>
                            {catalog?.stale && (
                              <DropdownMenuLabel>{m.cozy_bamboo_ridge()}</DropdownMenuLabel>
                            )}
                            <DropdownMenuRadioGroup value={model} onValueChange={selectModel}>
                              {catalog?.chatModels.map(({ id }) => (
                                <DropdownMenuRadioItem
                                  key={id}
                                  value={id}
                                  closeOnClick
                                  className="break-all"
                                >
                                  {id}
                                </DropdownMenuRadioItem>
                              ))}
                            </DropdownMenuRadioGroup>
                            {!model && (
                              <DropdownMenuLabel>
                                {modelError ??
                                  (catalog ? m.hidden_jade_rain() : m.small_teal_pine())}
                              </DropdownMenuLabel>
                            )}
                            {(modelError || catalog?.stale || (catalog && !model)) && (
                              <DropdownMenuItem onClick={refreshModels}>
                                {m.lazy_mulberry_tide()}
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      {!!modelOption?.efforts.length && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={<InputGroupButton type="button" size="sm" variant="outline" />}
                            disabled={pending || isLoading}
                            aria-label={m.gentle_panther_bloom({ effort: effortLabel })}
                          >
                            <span className="hidden sm:inline">
                              {m.cold_gecko_beam({ effort: effortLabel })}
                            </span>
                            <span className="sm:hidden">{effortLabel}</span>
                            <ChevronDown />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" side="top">
                            <DropdownMenuGroup>
                              <DropdownMenuLabel>{m.shy_ash_stream()}</DropdownMenuLabel>
                              <DropdownMenuRadioGroup
                                value={effort ?? "default"}
                                onValueChange={(value) =>
                                  selectEffort(modelOption.efforts.find((level) => level === value))
                                }
                              >
                                <DropdownMenuRadioItem value="default" closeOnClick>
                                  {m.neat_apricot_vine()}
                                </DropdownMenuRadioItem>
                                {modelOption.efforts.map((level) => (
                                  <DropdownMenuRadioItem key={level} value={level} closeOnClick>
                                    {effortLabels[level]()}
                                  </DropdownMenuRadioItem>
                                ))}
                              </DropdownMenuRadioGroup>
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      {isLoading && threadId ? (
                        <InputGroupButton
                          key="stop"
                          variant="secondary"
                          size="icon-sm"
                          className="size-8"
                          aria-label={m.plush_onyx_quail()}
                          disabled={pending || thread.status === "stopping"}
                          onClick={() => void changeChat(() => stop({ threadId }))}
                        >
                          <Square />
                        </InputGroupButton>
                      ) : (
                        <InputGroupButton
                          key="send"
                          type="submit"
                          variant="default"
                          size="icon-sm"
                          className="size-8"
                          aria-label={m.spry_myrtle_stone()}
                          disabled={!hasMessage || !canSend}
                        >
                          <ArrowUp />
                        </InputGroupButton>
                      )}
                    </InputGroupAddon>
                  </InputGroup>
                </Field>
              </FieldGroup>
            </form>
            <p className="text-center text-xs text-muted-foreground">{m.merry_newt_breeze()}</p>
          </div>
        </footer>
      </main>
      {knowledgeThreadId && activeSelection && (
        <ChatKnowledgeSourceInspector
          threadId={knowledgeThreadId}
          selection={activeSelection}
          panelId={panelId}
          onClose={closeSource}
        />
      )}
    </div>
  );
}
