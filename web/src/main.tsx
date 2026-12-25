import "../../brand/theme.css";
import "./styles.css";
import { render } from "preact";
import { useEffect } from "preact/hooks";
import { brand } from "../../brand/brand";
import { AdminEpisodePage, AdminHome, AdminShowPage } from "./admin/admin";
import { StatsPage } from "./admin/stats";
import { Account, rememberSource, SignIn, Welcome } from "./pages/account";
import { EpisodePage, Home, LibraryPage, ShowPage } from "./pages/listen";
import { Privacy } from "./pages/privacy";
import { refreshProgress } from "./player";
import { PlayerBar } from "./PlayerBar";
import { go, Link, path } from "./router";
import { me, refreshMe } from "./state";
import { Empty, Icon, Loading } from "./ui";

/** Each page's address, who may open it, and what it shows. */
const PAGES: [RegExp, "anyone" | "listener" | "owner", (id: string) => preact.JSX.Element][] = [
  [/^\/$/, "anyone", () => <Home />],
  [/^\/show\/([\w-]+)$/, "anyone", (id) => <ShowPage key={id} id={id} />],
  [/^\/episode\/([\w-]+)$/, "anyone", (id) => <EpisodePage key={id} id={id} />],
  [/^\/privacy$/, "anyone", () => <Privacy />],
  [/^\/sign-in$/, "anyone", () => <SignIn />],
  [/^\/library$/, "listener", () => <LibraryPage />],
  [/^\/account$/, "listener", () => <Account />],
  [/^\/admin$/, "owner", () => <AdminHome />],
  [/^\/admin\/stats$/, "owner", () => <StatsPage />],
  [/^\/admin\/show\/([\w-]+)$/, "owner", (id) => <AdminShowPage key={id} id={id} />],
  [/^\/admin\/episode\/([\w-]+)$/, "owner", (id) => <AdminEpisodePage key={id} id={id} />],
];

const NotFound = () => <Empty title="That page isn't here">Go back to the <Link to="/">home page</Link>.</Empty>;

function Redirect({ to }: { to: string }) {
  useEffect(() => go(to, { replace: true }), [to]);
  return <Loading />;
}

function Page() {
  const here = path.use();
  const who = me.use();
  if (who === undefined) return <Loading />;
  const next = `?next=${encodeURIComponent(here)}`;
  if (here === "/welcome") return who && !who.ready ? <Welcome /> : <Redirect to="/" />;
  // Someone who left half-way through signing up picks up where they stopped.
  if (who && !who.ready && here !== "/privacy") return <Redirect to={`/welcome${next}`} />;

  for (const [address, audience, show] of PAGES) {
    const match = address.exec(here);
    if (!match) continue;
    if (audience !== "anyone" && !who) return <Redirect to={`/sign-in${next}`} />;
    if (audience === "owner" && !who!.isAdmin) return <NotFound />;
    return show(match[1] ?? "");
  }
  return <NotFound />;
}

function App() {
  const here = path.use();
  const who = me.use();
  const tab = (to: string, icon: Parameters<typeof Icon>[0]["name"], label: string) => (
    <Link to={to} aria-current={(to === "/" ? here === "/" : here.startsWith(to)) ? "page" : undefined}><Icon name={icon} />{label}</Link>
  );
  return (
    <>
      <nav aria-label="Main">
        <Link to="/" class="brand">{brand.name}</Link>
        {tab("/", "home", "Home")}
        {tab("/library", "library", "Library")}
        {tab(who ? "/account" : "/sign-in", "person", who ? "Account" : "Sign in")}
        {who?.isAdmin && tab("/admin", "sliders", "Manage")}
      </nav>
      <main><Page /></main>
      <PlayerBar />
    </>
  );
}

rememberSource();
render(<App />, document.getElementById("app")!);

// If this fails they are most likely offline. Show the public pages, which explain that themselves.
refreshMe().then(refreshProgress).catch(() => me.get() === undefined && me.set(null));
document.addEventListener("visibilitychange", () => {
  // Another device may have moved on since this one was last looked at.
  if (document.visibilityState === "visible") refreshProgress().catch((error) => console.warn("Places not refreshed:", error));
});
if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register("/sw.js");
