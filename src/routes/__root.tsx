import { useAuthActions } from "@convex-dev/auth/react";
import type { QueryClient } from "@tanstack/react-query";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useLocation,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import {
  AuthLoading,
  Authenticated,
  Unauthenticated,
  useMutation,
  usePaginatedQuery,
  useQuery,
} from "convex/react";
import {
  BookOpen,
  ChevronsUpDown,
  CircleAlert,
  CircleUserRound,
  Ellipsis,
  FolderOpen,
  Languages,
  LogOut,
  Menu,
  MessageCircle,
  MessagesSquare,
  Pencil,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { ThemePicker, ThemeProvider } from "~/components/theme-provider";
import { Alert, AlertDescription } from "~/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Separator } from "~/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/spinner";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { AuthForm } from "../features/auth/components/auth-form.js";
import * as m from "../paraglide/messages.js";
import { getLocale, locales, setLocale } from "../paraglide/runtime.js";
import type { Locale } from "../paraglide/runtime.js";

import appCss from "../styles/app.css?url";

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
}>()({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: "Mindoc",
      },
    ],
    links: [
      { rel: "stylesheet", href: "/fonts/jetendard/jetendardvariable-dynamic-subset.css" },
      { rel: "stylesheet", href: "/fonts/pretendard/pretendard-variable-dynamic-subset.css" },
      { rel: "stylesheet", href: appCss },
      {
        rel: "apple-touch-icon",
        sizes: "180x180",
        href: "/apple-touch-icon.png",
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "32x32",
        href: "/favicon-32x32.png",
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "16x16",
        href: "/favicon-16x16.png",
      },
      { rel: "manifest", href: "/site.webmanifest", color: "#fffff" },
      { rel: "icon", href: "/favicon.ico" },
    ],
  }),
  notFoundComponent: () => <div>{m.route_not_found()}</div>,
  component: RootComponent,
});

function RootComponent() {
  return (
    <RootDocument>
      <AuthLoading>
        <div
          role="status"
          className="flex min-h-dvh items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <Spinner aria-hidden="true" /> {m.checking_session()}
        </div>
      </AuthLoading>
      <Unauthenticated>
        <div className="absolute inset-e-4 top-4 flex gap-2">
          <ThemePicker />
          <LanguagePicker />
        </div>
        <AuthForm />
      </Unauthenticated>
      <Authenticated>
        <WorkspaceLayout />
      </Authenticated>
    </RootDocument>
  );
}

function WorkspaceLayout() {
  const thread = useSearch({ strict: false, select: (search) => search.thread });
  const pathname = useLocation({ select: (location) => location.pathname });
  const [open, setOpen] = useState(false);
  const history = usePaginatedQuery(api.chat.listThreads, {}, { initialNumItems: 20 });
  const access = useQuery(api.knowledgeAccess.access, {});
  const close = () => setOpen(false);
  const navigation = (
    <>
      <nav aria-label={m.workspace()} className="flex shrink-0 flex-col gap-2 p-3">
        <Link
          to="/"
          search={{}}
          onClick={close}
          className={buttonVariants({ variant: "outline", className: "justify-start" })}
        >
          <Plus data-icon="inline-start" /> {m.new_chat()}
        </Link>
        <Link
          to="/files"
          onClick={close}
          aria-current={pathname === "/files" ? "page" : undefined}
          className={buttonVariants({
            variant: pathname === "/files" ? "secondary" : "ghost",
            className: "justify-start",
          })}
        >
          <FolderOpen data-icon="inline-start" /> {m.my_files()}
        </Link>
        <Link
          to="/knowledge"
          search={{}}
          onClick={close}
          aria-current={pathname === "/knowledge" ? "page" : undefined}
          className={buttonVariants({
            variant: pathname === "/knowledge" ? "secondary" : "ghost",
            className: "justify-start",
          })}
        >
          <BookOpen data-icon="inline-start" /> {m.knowledge()}
        </Link>
        {access?.role === "admin" && (
          <Link
            to="/admin"
            onClick={close}
            aria-current={pathname === "/admin" ? "page" : undefined}
            className={buttonVariants({
              variant: pathname === "/admin" ? "secondary" : "ghost",
              className: "justify-start",
            })}
          >
            <Settings data-icon="inline-start" /> {m.silver_walnut_sparrow()}
          </Link>
        )}
      </nav>
      <Separator />
      <ScrollArea className="min-h-0 flex-1">
        <nav aria-label={m.chat_history()} className="flex flex-col gap-2 p-3">
          <h2 className="text-xs font-medium text-muted-foreground">{m.chat_history()}</h2>
          {history.status === "LoadingFirstPage" ? (
            <p role="status" className="text-xs text-muted-foreground">
              {m.loading_conversations()}
            </p>
          ) : history.results.length === 0 ? (
            <p className="text-xs text-muted-foreground">{m.no_conversations()}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {history.results.map((item) => (
                <ChatHistoryItem
                  key={item._id}
                  item={item}
                  active={pathname === "/" && item._id === thread}
                  onNavigate={close}
                />
              ))}
            </ul>
          )}
          {(history.status === "CanLoadMore" || history.status === "LoadingMore") && (
            <Button
              type="button"
              variant="ghost"
              disabled={history.status === "LoadingMore"}
              onClick={() => history.loadMore(20)}
            >
              {m.more_conversations()}
            </Button>
          )}
        </nav>
      </ScrollArea>
      <Separator />
      <UserMenu onAccountClick={close} />
    </>
  );

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center gap-2 bg-card px-3 py-2 text-card-foreground sm:px-5">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            aria-label={m.open_sidebar()}
            render={<Button variant="ghost" size="icon" className="md:hidden" />}
          >
            <Menu />
          </SheetTrigger>
          <SheetContent side="left">
            <SheetHeader>
              <SheetTitle>{m.workspace()}</SheetTitle>
              <SheetDescription>{m.workspace_description()}</SheetDescription>
            </SheetHeader>
            {navigation}
          </SheetContent>
        </Sheet>
        <Link to="/" className={buttonVariants({ variant: "ghost" })}>
          <MessagesSquare data-icon="inline-start" /> Mindoc
        </Link>
        <div className="ms-auto">
          <ThemePicker />
        </div>
      </header>
      <Separator />
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label={m.workspace_sidebar()}
          className="hidden w-64 shrink-0 flex-col border-e bg-sidebar text-sidebar-foreground md:flex"
        >
          {navigation}
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function ChatHistoryItem({
  item,
  active,
  onNavigate,
}: {
  item: { _id: Id<"chatThreads">; title: string };
  active: boolean;
  onNavigate: () => void;
}) {
  const router = useRouter();
  const rename = useMutation(api.chat.renameThread);
  const remove = useMutation(api.chat.deleteThread);
  const [dialog, setDialog] = useState<"rename" | "delete">();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const trimmedTitle = title.trim();
  const titleId = useId();

  function show(next: "rename" | "delete") {
    setTitle(item.title);
    setFailed(false);
    setDialog(next);
  }

  async function submit() {
    if (!dialog || busy || (dialog === "rename" && !trimmedTitle)) return;
    setBusy(true);
    setFailed(false);
    try {
      if (dialog === "rename") {
        await rename({ threadId: item._id, title: trimmedTitle });
      } else {
        await remove({ threadId: item._id });
      }
    } catch {
      setFailed(true);
      return;
    } finally {
      setBusy(false);
    }
    setDialog(undefined);
    const { pathname, search } = router.state.location;
    if (
      dialog === "delete" &&
      pathname === "/" &&
      "thread" in search &&
      search.thread === item._id
    ) {
      onNavigate();
      await router.navigate({ to: "/", search: {}, replace: true });
    }
  }

  const error = failed && (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{m.pine_orbit_badger()}</AlertDescription>
    </Alert>
  );

  return (
    <li className="flex min-w-0 items-center gap-1">
      <Link
        to="/"
        search={{ thread: item._id }}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        title={item.title}
        className={buttonVariants({
          variant: active ? "secondary" : "ghost",
          className: "min-w-0 flex-1 justify-start",
        })}
      >
        <MessageCircle data-icon="inline-start" />
        <span className="truncate">{item.title}</span>
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={m.quiet_river_otter({ title: item.title })}
          render={<Button variant="ghost" size="icon-sm" className="shrink-0" />}
        >
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => show("rename")}>
              <Pencil /> {m.silver_fern_mouse()}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => show("delete")}>
              <Trash2 /> {m.red_clover_finch()}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={dialog === "rename"}
        onOpenChange={(open) => {
          if (!open && !busy) setDialog(undefined);
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{m.silver_fern_mouse()}</DialogTitle>
            <DialogDescription>{m.amber_tulip_wren()}</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={titleId}>{m.tiny_cedar_fox()}</FieldLabel>
                <Input
                  id={titleId}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={100}
                  disabled={busy}
                  required
                />
              </Field>
            </FieldGroup>
            {error}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" disabled={busy} />}>
                {m.still_pearl_cat()}
              </DialogClose>
              <Button type="submit" disabled={busy || !trimmedTitle || trimmedTitle === item.title}>
                {m.green_hazel_lark()}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={dialog === "delete"}
        onOpenChange={(open) => {
          if (!open && !busy) setDialog(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.red_clover_finch()}</AlertDialogTitle>
            <AlertDialogDescription>
              {m.deep_maple_owl({ title: item.title })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{m.still_pearl_cat()}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void submit()}>
              {m.red_clover_finch()}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

function UserMenu({ onAccountClick }: { onAccountClick: () => void }) {
  const { signOut } = useAuthActions();
  const username = useQuery(api.users.currentUsername);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <div className="shrink-0 p-3">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" className="w-full justify-start" />}>
          {pending ? <Spinner aria-hidden="true" /> : <CircleUserRound />}
          <span className="min-w-0 truncate">
            {pending ? m.signing_out() : (username ?? m.account())}
          </span>
          <ChevronsUpDown className="ms-auto" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top">
          <DropdownMenuGroup>
            <DropdownMenuItem render={<Link to="/account" onClick={onAccountClick} />}>
              <CircleUserRound /> {m.account()}
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Languages aria-hidden="true" /> {m.language()}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={getLocale()}>
                  {localeItems.map(({ value, label }) => (
                    <DropdownMenuRadioItem
                      key={value}
                      value={value}
                      lang={value}
                      onClick={() => void setLocale(value)}
                    >
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem
              disabled={pending}
              onClick={async () => {
                setPending(true);
                setFailed(false);
                try {
                  await signOut();
                } catch {
                  setFailed(true);
                } finally {
                  setPending(false);
                }
              }}
            >
              <LogOut /> {m.sign_out()}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {failed && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{m.sign_out_error()}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

const localeNames = { en: "English", ko: "한국어" } satisfies Record<Locale, string>;
const localeItems = locales.map((value) => ({ value, label: localeNames[value] }));

function LanguagePicker() {
  const currentLocale = getLocale();
  return (
    <Select<Locale>
      items={localeItems}
      value={currentLocale}
      onValueChange={(locale) => {
        if (locale !== null && locale !== currentLocale) void setLocale(locale);
      }}
    >
      <SelectTrigger aria-label={m.language()}>
        <SelectValue lang={currentLocale} />
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        <SelectGroup>
          {localeItems.map(({ value, label }) => (
            <SelectItem key={value} value={value} lang={value}>
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang={getLocale()} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}
