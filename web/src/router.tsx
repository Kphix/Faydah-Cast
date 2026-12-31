import type { AnchorHTMLAttributes, ComponentChildren } from "preact";
import { changesLanguage, say } from "./say";
import { Store } from "./state";

export const path = new Store(location.pathname);
addEventListener("popstate", () => path.set(location.pathname));

export function go(to: string, { replace = false } = {}) {
  if (changesLanguage(to)) return location.assign(to);
  if (replace) history.replaceState(history.state, "", to);
  else history.pushState({ inside: true }, "", to);
  path.set(location.pathname);
  scrollTo(0, 0);
}

export function Link({ to, children, ...rest }: { to: string; children: ComponentChildren } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "role">) {
  return (
    <a
      {...rest}
      href={to}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}

/** The page this one sits under, or null for the pages the main buttons and tabs already open. */
function parentOf(here: string): string | null {
  const [, first, second, third] = here.split("/");
  if (first === "admin") {
    if (!second || (!third && ["stats", "members", "access"].includes(second))) return null;
    if (second === "transcript" || second === "draft") return `/admin/episode/${third}`;
    if (third) return ({ show: "/admin/shows", episode: "/admin/shows", post: "/admin/posts", episodes: "/admin" } as Record<string, string>)[second] ?? `/admin/${second}`;
    return ({ polls: "/admin/searches", tags: "/admin/members", segments: "/admin/members", groups: "/admin/access" } as Record<string, string>)[second] ?? "/admin";
  }
  if (first === "daily" && second) return third ? `/daily/${second}` : "/daily";
  if (["notifications", "messages", "feedback", "upgrade", "cancel", "arrange", "kids-stories", "messages-from-us"].includes(first!)) return "/account";
  return ["", "invocations", "reflections", "library", "daily", "account", "welcome", "bought"].includes(first!) ? null : "/";
}

/** Returns to wherever they came from. Someone who arrived straight here, such as from a notification, goes up a level. */
export function Back({ here }: { here: string }) {
  const parent = parentOf(here);
  if (!parent) return null;
  const back = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    if (history.state?.inside) history.back();
    else go(parent, { replace: true });
  };
  return <a href={parent} class="back" onClick={back}><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M15.500 5 8.500 12l7 7 1.400-1.400-5.600-5.600 5.600-5.600z" /></svg>{say`Back`}</a>;
}

/** Sends someone to sign in, and back here afterwards. */
export function goSignIn() {
  go(`/sign-in?next=${encodeURIComponent(location.pathname)}`);
}

/** Where to go after signing in. Only ever a page inside this app. */
export function nextPage(): string {
  const next = new URLSearchParams(location.search).get("next") ?? "/";
  return new URL(next, location.origin).origin === location.origin && next.startsWith("/") ? next : "/";
}
