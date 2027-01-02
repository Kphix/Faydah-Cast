import "@fontsource-variable/rubik/index.css";
import "@fontsource-variable/figtree/index.css";
import "@fontsource/oxanium/latin-600.css";
import "../../brand/theme.css";
import "../../brand/arabic.css";
import "./styles.css";
import "./tracker.css";
import { render } from "preact";
import { useEffect } from "preact/hooks";
import { brand } from "../../brand/brand";
import { daily } from "./wording";
import { startScene } from "./scene";
import { startTaps } from "./taps";

import { TranscriptPage } from "./admin/transcript";
import { ChaptersPage } from "./admin/chapters";
import { DraftPage } from "./admin/draft";
import { AdminEpisodePage, AdminShowPage, AdminShowsPage, NewEpisodePage } from "./admin/admin";
import { AdminFeedbackPage } from "./admin/feedback";
import { AdminVoicePage } from "./admin/voice";
import { AdminAccessPage, GiveAccessPage } from "./admin/access";
import { DashboardPage } from "./admin/dashboard";
import { GroupPage, GroupsPage, SegmentPage, SegmentsPage, TagPage, TagsPage } from "./admin/groups";
import { AdminMembersPage, MemberPageFor } from "./admin/members";
import { AdminConversationPage, AdminMessagesPage } from "./admin/messages";
import { AdminNotificationsPage } from "./admin/notifications";
import { AdminPaymentsPage } from "./admin/payments";
import { Manage } from "./admin/tabs";
import { AdminTopicsPage } from "./admin/topics";
import { AdminPostPage, AdminPostsPage } from "./admin/posts";
import { StatsPage } from "./admin/stats";
import { Account, rememberSource, SignIn, Welcome } from "./pages/account";
import { EpisodePage, Home, LibraryPage, ShowPage } from "./pages/listen";
import { DailyPage, RemindersPage } from "./pages/daily";
import { MessagesFromUsPage } from "./pages/messagesFromUs";
import { SearchesPage } from "./admin/searches";
import { AskPage, PollsPage } from "./admin/polls";
import { TouchPage } from "./admin/touch";
import { refreshToolNames } from "./toolNames";
import { FeedbackPage } from "./pages/feedback";
import { ConvertPage, HijriPage } from "./pages/hijri";
import { PrayerPage } from "./pages/prayer";
import { CalendarPage, hasCalendar } from "./pages/calendar";
import { DeedsPage } from "./pages/deeds";
import { QiblaPage } from "./pages/qibla";
import { JoinTriviaPage, NewTriviaPage, TriviaGamePage, TriviaHomePage } from "./pages/trivia";
import { AdminTriviaPage } from "./admin/trivia";
import { SolatPage } from "./pages/solat";
import { FastingPage } from "./pages/fasting";
import { TasbihPage } from "./pages/tasbih";
import { AdhkarPage } from "./pages/adhkar";
import { PrayerPointsPage } from "./pages/prayerPoints";
import { InvocationsPage } from "./pages/invocations";
import { MessagesPage } from "./pages/messages";
import { NotificationsPage } from "./pages/notifications";
import { countOpening, refreshPhone } from "./notify";
import { BrowsePage } from "./pages/browse";
import { OwnNotesPage } from "./pages/ownNotes";
import { PostPage } from "./pages/post";
import { UpdatesPage } from "./pages/updates";
import { Privacy } from "./pages/privacy";
import { refreshProgress } from "./player";
import { refreshInvocations } from "./invocations";
import { letGo } from "./repeat";
import { refreshLibrary } from "./library";
import { TimeSheet } from "./reminders";
import { refreshOwnTags } from "./ownTags";
import { Cheer } from "./Cheer";
import { cameBack, FloatingGoal } from "./Goal";

import { CancelPage } from "./leaving";
import { BoughtPage, UpgradePage } from "./shop";
import { SearchPage } from "./pages/search";
import { AlertCard } from "./AlertCard";
import { inKids } from "./kids";
import { KidsSpace } from "./KidsSpace";
import { arrived, refreshAlerts, startAlerts } from "./alerts";
import { startLook } from "./look";
import { LookPage } from "./LookPanel";
import { PlayerBar } from "./PlayerBar";
import { LiveBar, LivePage } from "./pages/live";
import { AdminClassPage, AdminLivePage } from "./admin/live";
import { ArrangePage } from "./pages/arrange";
import { KidsSettingsPage } from "./pages/kidsSettings";
import { Tour, TourPage } from "./Tour";
import { ReflectionsPage, refreshReflections } from "./reflections";
import { Back, go, Link, path } from "./router";
import { me, refreshMe } from "./state";
import { hasTools } from "./tools";
import { Empty, Icon, Loading, Logo, TabIcon } from "./ui";
import { rich, say } from "./say";

/** A page's address, who may open it, and what it shows. */
type PageEntry = [RegExp, "anyone" | "listener" | "owner", (id: string) => preact.JSX.Element];
const PAGES: PageEntry[] = [
  [/^\/$/, "anyone", () => <Home />],
  [/^\/show\/([\w-]+)$/, "anyone", (id) => <ShowPage key={id} id={id} />],
  [/^\/episode\/([\w-]+)$/, "anyone", (id) => <EpisodePage key={id} id={id} />],
  [/^\/invocations$/, "anyone", () => <InvocationsPage />],
  ...(hasTools ? [[/^\/daily$/, "anyone", () => <DailyPage />]] satisfies PageEntry[] : []),
  ...(brand.features.dailyReminders ? [[/^\/daily\/reminders$/, "anyone", () => <RemindersPage />]] satisfies PageEntry[] : []),
  ...(brand.features.tasbih ? [[/^\/daily\/tasbih$/, "anyone", () => <TasbihPage />]] satisfies PageEntry[] : []),
  ...(brand.features.prayerTimes ? [[/^\/daily\/prayer$/, "anyone", () => <PrayerPage />]] satisfies PageEntry[] : []),
  ...(hasCalendar ? [[/^\/daily\/prayer\/calendar$/, "listener", () => <CalendarPage />]] satisfies PageEntry[] : []),
  ...(brand.features.qibla ? [[/^\/daily\/qibla$/, "anyone", () => <QiblaPage />]] satisfies PageEntry[] : []),
  ...(brand.features.adhkar ? [[/^\/daily\/adhkar$/, "listener", () => <AdhkarPage />]] satisfies PageEntry[] : []),
  ...(brand.features.prayerPoints ? [[/^\/daily\/prayer-points$/, "listener", () => <PrayerPointsPage />]] satisfies PageEntry[] : []),
  ...(brand.features.trivia ? [
    [/^\/daily\/trivia$/, "listener", () => <TriviaHomePage />],
    [/^\/daily\/trivia\/new$/, "listener", () => <NewTriviaPage />],
    [/^\/daily\/trivia\/join\/([\w-]+)$/, "listener", (code) => <JoinTriviaPage key={code} code={code} />],
    [/^\/daily\/trivia\/game\/([\w-]+)$/, "listener", (id) => <TriviaGamePage key={id} id={id} />],
    [/^\/admin\/trivia$/, "owner", () => <AdminTriviaPage />],
  ] satisfies PageEntry[] : []),
  ...(brand.features.solatTracker ? [[/^\/daily\/solat$/, "listener", () => <SolatPage />]] satisfies PageEntry[] : []),
  ...(brand.features.fastingTracker ? [[/^\/daily\/fasting$/, "listener", () => <FastingPage />]] satisfies PageEntry[] : []),
  ...(brand.features.deeds ? [[/^\/daily\/deeds$/, "listener", () => <DeedsPage />]] satisfies PageEntry[] : []),
  ...(brand.features.hijri ? [[/^\/daily\/hijri$/, "anyone", () => <HijriPage />], [/^\/daily\/convert$/, "anyone", () => <ConvertPage />]] satisfies PageEntry[] : []),
  [/^\/live$/, "listener", () => <LivePage />],
  [/^\/admin\/live$/, "owner", () => <AdminLivePage />],
  [/^\/admin\/live\/([\w-]+)$/, "owner", (id) => <AdminClassPage key={id} id={id} />],
  [/^\/search$/, "anyone", () => <SearchPage />],
  [/^\/look$/, "anyone", () => <LookPage />],
  [/^\/privacy$/, "anyone", () => <Privacy />],
  [/^\/sign-in$/, "anyone", () => <SignIn />],
  [/^\/library$/, "listener", () => <LibraryPage />],
  [/^\/library\/(shows|audiobooks|books|notes|answers)$/, "listener", (part) => <BrowsePage key={part} part={part as Parameters<typeof BrowsePage>[0]["part"]} />],
  ...(brand.features.ownNotes ? [[/^\/library\/my-notes$/, "listener", () => <OwnNotesPage />]] satisfies PageEntry[] : []),
  [/^\/updates$/, "listener", () => <UpdatesPage />],
  [/^\/post\/([\w-]+)$/, "anyone", (id) => <PostPage key={id} id={id} />],
  [/^\/account$/, "listener", () => <Account />],
  [/^\/kids-stories$/, "listener", () => <KidsSettingsPage />],
  [/^\/arrange$/, "listener", () => <ArrangePage />],
  [/^\/tour$/, "listener", () => <TourPage />],
  [/^\/notifications$/, "listener", () => <NotificationsPage />],
  [/^\/messages-from-us$/, "listener", () => <MessagesFromUsPage />],
  [/^\/messages$/, "listener", () => <MessagesPage />],
  [/^\/reflections$/, "listener", () => <ReflectionsPage />],
  [/^\/upgrade$/, "listener", () => <UpgradePage />],
  [/^\/cancel$/, "listener", () => <CancelPage />],
  [/^\/bought$/, "listener", () => <BoughtPage />],
  [/^\/feedback$/, "listener", () => <FeedbackPage />],
  [/^\/admin$/, "owner", () => <DashboardPage />],
  [/^\/admin\/shows$/, "owner", () => <AdminShowsPage />],
  [/^\/admin\/members$/, "owner", () => <AdminMembersPage />],
  [/^\/admin\/messages$/, "owner", () => <AdminMessagesPage />],
  [/^\/admin\/messages\/([\w-]+)$/, "owner", (id) => <AdminConversationPage key={id} id={id} />],
  [/^\/admin\/notifications$/, "owner", () => <AdminNotificationsPage />],
  [/^\/admin\/posts$/, "owner", () => <AdminPostsPage />],
  [/^\/admin\/post\/([\w-]+)$/, "owner", (id) => <AdminPostPage key={id} id={id} />],
  [/^\/admin\/stats$/, "owner", () => <StatsPage />],
  [/^\/admin\/access$/, "owner", () => <AdminAccessPage />],
  [/^\/admin\/access\/new$/, "owner", () => <GiveAccessPage />],
  [/^\/admin\/members\/([\w-]+)$/, "owner", (id) => <MemberPageFor key={id} id={id} />],
  [/^\/admin\/searches$/, "owner", () => <SearchesPage />],
  ...(brand.features.weekly ? [
    [/^\/admin\/polls$/, "owner", () => <PollsPage />],
    [/^\/admin\/polls\/new$/, "owner", () => <AskPage />],
    [/^\/admin\/touch$/, "owner", () => <TouchPage />],
  ] satisfies PageEntry[] : []),
  [/^\/admin\/voice$/, "owner", () => <AdminVoicePage />],
  [/^\/admin\/groups$/, "owner", () => <GroupsPage />],
  [/^\/admin\/groups\/([\w-]+)$/, "owner", (id) => <GroupPage key={id} id={id} />],
  [/^\/admin\/tags$/, "owner", () => <TagsPage />],
  [/^\/admin\/tags\/([\w-]+)$/, "owner", (id) => <TagPage key={id} id={id} />],
  [/^\/admin\/segments$/, "owner", () => <SegmentsPage />],
  [/^\/admin\/segments\/([\w-]+)$/, "owner", (id) => <SegmentPage key={id} id={id} />],
  [/^\/admin\/payments$/, "owner", () => <AdminPaymentsPage />],
  [/^\/admin\/topics$/, "owner", () => <AdminTopicsPage />],
  [/^\/admin\/feedback$/, "owner", () => <AdminFeedbackPage />],
  [/^\/admin\/show\/([\w-]+)$/, "owner", (id) => <AdminShowPage key={id} id={id} />],
  [/^\/admin\/episodes\/new$/, "owner", () => <NewEpisodePage />],
  [/^\/admin\/chapters\/([\w-]+)$/, "owner", (id) => <ChaptersPage key={id} id={id} />],
  [/^\/admin\/draft\/([\w-]+)$/, "owner", (id) => <DraftPage key={id} id={id} />],
  [/^\/admin\/transcript\/([\w-]+)$/, "owner", (id) => <TranscriptPage key={id} id={id} />],
  [/^\/admin\/episode\/([\w-]+)$/, "owner", (id) => <AdminEpisodePage key={id} id={id} />],
];

const NotFound = () => <Empty title={say`That page isn't here`}>{rich`Go back to the ${<Link to="/">{say`home page`}</Link>}.`}</Empty>;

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
    const page = show(match[1] ?? "");
    return audience === "owner" ? <Manage here={here}><Back here={here} />{page}</Manage> : <><Back here={here} />{page}</>;
  }
  return <NotFound />;
}

/** Whatever address is opened, a device locked in Kids stories shows only that. */
const Shown = () => (inKids.use() ? <KidsSpace /> : <App />);

function App() {
  const here = path.use();
  const who = me.use();
  const tab = (to: string, icon: Parameters<typeof TabIcon>[0]["name"], label: string, count = 0) => (
    <Link to={to} aria-current={(to === "/" ? here === "/" || /^\/(invocations|reflections)\b/.test(here) : here.startsWith(to)) ? "page" : undefined}><TabIcon name={icon} /><span>{label}{count > 0 && <span class="count" aria-label={say`, ${count} new`}>{count > 99 ? "99+" : count}</span>}</span></Link>
  );
  return (
    <>
      <nav id="main-tabs" aria-label={say`Main`}>
        <Link to="/" class="brand"><Logo />{brand.name}</Link>
        {tab("/", "home", say`Home`)}
        {tab("/library", "library", say`Library`)}
        {hasTools && tab("/daily", "daily", daily.title)}
        {who?.isAdmin && tab("/admin", "manage", say`Manage`, who.waiting)}
        {tab(who ? "/account" : "/sign-in", "you", who ? say`You` : say`Sign in`, who?.hasReply ? 1 : 0)}
      </nav>
      <main><Page /></main>
      <PlayerBar />
      <LiveBar />
      <FloatingGoal />
      <AlertCard />
      <Cheer />
      <TimeSheet />
      <Tour />
    </>
  );
}

startLook();
startScene();
startTaps();
startAlerts();
cameBack();
if (/[?&](n|play|alert)=/.test(location.search)) history.replaceState(null, "", countOpening(location.href));
rememberSource();
render(<Shown />, document.getElementById("app")!);

// If this fails they are most likely offline. Show the public pages, which explain that themselves.
refreshMe().then(() => Promise.all([refreshProgress(), refreshLibrary(), refreshReflections(), refreshOwnTags(), refreshAlerts().catch((error) => console.warn("Alerts not refreshed:", error)), refreshPhone().catch((error) => console.warn("Notifications not refreshed:", error))])).catch(() => me.get() === undefined && me.set(null));
refreshToolNames().catch((error) => console.warn("Names not refreshed:", error));
refreshInvocations().catch((error) => console.warn("Invocations not loaded:", error));
void letGo(); // A track held for repeating last time, if the app was closed part-way.
document.addEventListener("visibilitychange", () => {
  // Another device may have moved on since this one was last looked at.
  if (document.visibilityState === "visible") cameBack();
  if (document.visibilityState === "visible" && me.get()) Promise.all([refreshProgress(), refreshMe()]).catch((error) => console.warn("Not refreshed:", error));
});
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register("/sw.js");
  // A tapped notification opens its page in the window that is already open.
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (typeof event.data?.open === "string") go(countOpening(event.data.open));
    if (typeof event.data?.prayer === "string") arrived(event.data.prayer);
    if (event.data?.arrived && me.get()) refreshMe().catch((error) => console.warn("Not refreshed:", error)); // So a reply or question shows straight away.
  });
}
