import { useAuthActions } from "@convex-dev/auth/react";
import type { QueryClient } from "@tanstack/react-query";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useLocation,
  useSearch,
} from "@tanstack/react-router";
import { AuthLoading, Authenticated, Unauthenticated, usePaginatedQuery, useQuery } from "convex/react";
import {
  BookOpen,
  ChevronsUpDown,
  CircleAlert,
  CircleUserRound,
  FolderOpen,
  Languages,
  LogOut,
  Menu,
  MessageCircle,
  MessagesSquare,
  Plus,
  Settings,
} from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button, buttonVariants } from "~/components/ui/button";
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
import { AuthForm } from "../features/auth/components/auth-form.js";
import { ThemePicker, ThemeProvider } from "~/components/theme-provider";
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
          className="text-muted-foreground flex min-h-dvh items-center justify-center gap-2 text-sm"
        >
          <Spinner aria-hidden="true" /> {m.checking_session()}
        </div>
      </AuthLoading>
      <Unauthenticated>
        <div className="absolute end-4 top-4 flex gap-2">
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
          search={{ thread }}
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
          <h2 className="text-muted-foreground text-xs font-medium">{m.chat_history()}</h2>
          {history.status === "LoadingFirstPage" ? (
            <p role="status" className="text-muted-foreground text-xs">
              {m.loading_conversations()}
            </p>
          ) : history.results.length === 0 ? (
            <p className="text-muted-foreground text-xs">{m.no_conversations()}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {history.results.map((item) => {
                const active = pathname === "/" && item._id === thread;
                return (
                  <li key={item._id} className="min-w-0">
                    <Link
                      to="/"
                      search={{ thread: item._id }}
                      onClick={close}
                      aria-current={active ? "page" : undefined}
                      title={item.title}
                      className={buttonVariants({
                        variant: active ? "secondary" : "ghost",
                        className: "w-full min-w-0 justify-start",
                      })}
                    >
                      <MessageCircle data-icon="inline-start" />
                      <span className="truncate">{item.title}</span>
                    </Link>
                  </li>
                );
              })}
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
      <header className="bg-card text-card-foreground flex shrink-0 items-center gap-2 px-3 py-2 sm:px-5">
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
          className="bg-sidebar text-sidebar-foreground hidden w-64 shrink-0 flex-col border-e md:flex"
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
          <span className="min-w-0 truncate">{pending ? m.signing_out() : (username ?? m.account())}</span>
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
