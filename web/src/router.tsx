import type { AnchorHTMLAttributes, ComponentChildren } from "preact";
import { Store } from "./state";

export const path = new Store(location.pathname);
addEventListener("popstate", () => path.set(location.pathname));

export function go(to: string, { replace = false } = {}) {
  history[replace ? "replaceState" : "pushState"](null, "", to);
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

/** Sends someone to sign in, and back here afterwards. */
export function goSignIn() {
  go(`/sign-in?next=${encodeURIComponent(location.pathname)}`);
}

/** Where to go after signing in. Only ever a page inside this app. */
export function nextPage(): string {
  const next = new URLSearchParams(location.search).get("next") ?? "/";
  return new URL(next, location.origin).origin === location.origin && next.startsWith("/") ? next : "/";
}
