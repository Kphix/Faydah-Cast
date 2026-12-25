import { choose as chooseTasbih, tasbih } from "../tasbih";
import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { EMAIL_CONSENT, LISTENING_NOTICE, NOTICE_VERSION, TARGETING_CONSENT } from "../../../brand/wording";
import type { Topic } from "../../../shared/types";
import { float, setFloat } from "../Goal";
import { api } from "../api";
import { refreshLibrary } from "../library";
import { refreshOwnTags } from "../ownTags";
import { date } from "../format";
import { LookPanel } from "../LookPanel";
import { forgetThisPhone } from "../notify";
import { refreshProgress, stop } from "../player";
import { refreshReflections } from "../reflections";
import { go, Link, nextPage } from "../router";
import { me, refreshMe, useApi } from "../state";
import { TopicPicker } from "../topics";
import { Drawer, Problem, useTitle } from "../ui";

/** Runs something when a form is sent, and shows what went wrong if it fails. */
function useSubmit(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event?: Event) => {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

const SOURCE = "signup-source";
/** Remembers how someone first arrived: a ?from= label on the link, or the site that sent them. */
export function rememberSource() {
  if (sessionStorage.getItem(SOURCE) !== null) return;
  const referrer = document.referrer && new URL(document.referrer).host;
  const source = new URLSearchParams(location.search).get("from") ?? (referrer === location.host ? "" : referrer);
  sessionStorage.setItem(SOURCE, source.slice(0, 200));
}

export function SignIn() {
  useTitle("Sign in");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);

  const ask = useSubmit(async () => {
    await api("/auth/email-otp/send-verification-otp", { method: "POST", body: { email: email.trim(), type: "sign-in" } });
    setSent(true);
    setCode("");
  });
  const enter = useSubmit(async () => {
    await api("/auth/sign-in/email-otp", { method: "POST", body: { email: email.trim(), otp: code.replace(/\s/g, "") } }).catch((problem: { status?: number }) => {
      if (problem.status === 400) throw new Error("That code isn't right, or it has expired. Check it, or ask for a new one.");
      if (problem.status === 403) throw new Error("Too many wrong tries. Ask for a new code.");
      throw problem;
    });
    await refreshMe();
    await Promise.all([refreshProgress(), refreshLibrary(), refreshReflections(), refreshOwnTags()]);
    if (me.get()?.ready) go(nextPage(), { replace: true });
    else go(`/welcome${location.search}`, { replace: true });
  });

  if (!sent) {
    return (
      <form class="narrow" onSubmit={ask.submit}>
        <h1>Sign in to listen</h1>
        <p>We'll email you a code. There's no password to remember, and if you're new this creates your account.</p>
        <label>Email<input type="email" name="email" autocomplete="email" required value={email} onInput={(event) => setEmail(event.currentTarget.value)} /></label>
        <button class="primary" disabled={ask.busy}>{ask.busy ? "Sending" : "Email me a code"}</button>
        {ask.error && <Problem message={ask.error} />}
        <p class="meta">See how we use your information in our <Link to="/privacy">privacy notice</Link>.</p>
      </form>
    );
  }
  return (
    <form class="narrow" onSubmit={enter.submit}>
      <h1>Enter your code</h1>
      <p>We sent it to <strong>{email.trim()}</strong>. It works for five minutes. Check your spam folder if you can't see it.</p>
      <label>Six-digit code<input class="code" inputMode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,8}" maxLength={8} required value={code} onInput={(event) => setCode(event.currentTarget.value)} /></label>
      <button class="primary" disabled={enter.busy}>{enter.busy ? "Checking" : "Sign in"}</button>
      {(enter.error ?? ask.error) && <Problem message={(enter.error ?? ask.error)!} />}
      <div class="actions">
        <button type="button" class="quiet" disabled={ask.busy} onClick={() => ask.submit()}>Send a new code</button>
        <button type="button" class="quiet" onClick={() => setSent(false)}>Use another email</button>
      </div>
    </form>
  );
}

export function Welcome() {
  useTitle("Finish signing up");
  const [name, setName] = useState("");
  const topics = useApi<Topic[]>("/topics").data;
  const [chosen, setChosen] = useState<string[]>([]);
  const [emailConsent, setEmailConsent] = useState(false);
  const [targetingConsent, setTargetingConsent] = useState(false);
  const finish = useSubmit(async () => {
    if (chosen.length) await api("/me/topics", { method: "PUT", body: { topicIds: chosen } });
    await api("/me/finish", { method: "POST", body: { name, noticeVersion: NOTICE_VERSION, emailConsent, targetingConsent, source: sessionStorage.getItem(SOURCE) ?? "" } });
    await refreshMe();
    // Leave straight away: once they are ready, this page sends people home rather than where they were going.
    go(nextPage(), { replace: true });
    await Promise.all([refreshLibrary(), refreshReflections(), refreshOwnTags()]);
  });
  return (
    <form class="narrow" onSubmit={finish.submit}>
      <h1>Before you listen</h1>
      <p>{LISTENING_NOTICE} Our <Link to="/privacy">privacy notice</Link> has the details.</p>
      <label>What should we call you? (optional)<input autocomplete="given-name" maxLength={40} value={name} onInput={(event) => setName(event.currentTarget.value)} /></label>
      {topics && topics.length > 0 && <fieldset><legend>Topics you like (optional)</legend><TopicPicker topics={topics} chosen={chosen} onChange={setChosen} /></fieldset>}
      <fieldset>
        <legend>Optional. You can listen either way.</legend>
        <label class="check"><input type="checkbox" checked={emailConsent} onChange={(event) => setEmailConsent(event.currentTarget.checked)} />{EMAIL_CONSENT}</label>
        {brand.features.targeting && <label class="check"><input type="checkbox" checked={targetingConsent} onChange={(event) => setTargetingConsent(event.currentTarget.checked)} />{TARGETING_CONSENT}</label>}
      </fieldset>
      <button class="primary" disabled={finish.busy}>Continue</button>
      {finish.error && <Problem message={finish.error} />}
    </form>
  );
}

function NameForm({ current }: { current: string | null }) {
  const [name, setName] = useState(current ?? "");
  const [saved, setSaved] = useState(false);
  const save = useSubmit(async () => {
    await api("/me/name", { method: "PUT", body: { name } });
    await refreshMe();
    setSaved(true);
  });
  return (
    <form class="inline" onSubmit={save.submit}>
      <label>What should we call you?<input autocomplete="given-name" maxLength={40} value={name} onInput={(event) => { setName(event.currentTarget.value); setSaved(false); }} /></label>
      <button class="primary" disabled={save.busy}>{saved ? "Saved" : "Save name"}</button>
      {save.error && <Problem message={save.error} />}
    </form>
  );
}

function TopicChoices() {
  const { data: topics, reload } = useApi<Topic[]>("/topics");
  const [error, setError] = useState<string | null>(null);
  if (!topics?.length) return null;
  const choose = (topicIds: string[]) => api("/me/topics", { method: "PUT", body: { topicIds } }).then(() => { setError(null); reload(); }, (problem: Error) => setError(problem.message));
  return <fieldset><legend>Topics you like</legend><TopicPicker topics={topics} chosen={topics.filter((topic) => topic.chosen).map((topic) => topic.id)} onChange={choose} />{error && <Problem message={error} />}</fieldset>;
}

/** A line that leads to another page, beside the ones that open where they are. */
const Row = ({ to, title, about }: { to: string; title: string; about: string }) => <Link to={to} class="drawer onward"><span class="about"><strong>{title}</strong><span class="meta">{about}</span></span></Link>;

export function Account() {
  useTitle("You");
  const who = me.use()!;
  const beads = tasbih.use();
  const goal = float.use();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const leave = async () => {
    stop();
    me.set(null);
    await Promise.all([refreshProgress(), refreshLibrary(), refreshReflections(), refreshOwnTags()]);
    go("/");
  };
  const choose = async (purpose: "email" | "targeting", given: boolean) => {
    setError(null);
    await api("/me/consents", { method: "PUT", body: { purpose, given } }).catch((problem: Error) => setError(problem.message));
    await refreshMe();
  };
  const mute = async (muted: boolean) => {
    setError(null);
    await api("/me/muted", { method: "PUT", body: { muted } }).catch((problem: Error) => setError(problem.message));
    await refreshMe();
  };
  const signOut = useSubmit(async () => {
    await forgetThisPhone();
    await api("/auth/sign-out", { method: "POST", body: {} });
    await leave();
  });
  const remove = useSubmit(async () => {
    await forgetThisPhone();
    await api("/me", { method: "DELETE" });
    await leave();
  });

  return (
    <div class="narrow">
      <h1>You</h1>
      <p>You're signed in as <strong>{who.email}</strong>.</p>
      {who.access && who.paying && <p>You've been given {brand.tiers.find((tier) => tier.id === who.access!.tier)?.name} access{who.access.expiresAt !== null && ` until ${date(who.access.expiresAt)}`}, at no cost.</p>}
      <h2>Your look</h2>
      <LookPanel />
      <h2>Settings</h2>
      {error && <Problem message={error} />}
      <Drawer group="you" title="Name and topics" about={who.name ?? "What to call you, and what you like"}>
        <NameForm current={who.name} />
        <TopicChoices />
      </Drawer>
      <Row to="/notifications" title="Notifications" about="What we tell you about, and when" />
      <Drawer group="you" title="Mute and vibrate" about={who.muted ? "Notifications are muted" : "Sounds, touch and floating goals"}>
        <label class="check"><input type="checkbox" checked={who.muted} onChange={(event) => mute(event.currentTarget.checked)} /><span>Mute all notifications<span class="meta">Nothing pops up on any of your devices until you turn this off. Reminders you set on episodes, and replies to your questions, come by email instead.</span></span></label>
        {brand.features.tasbih && "vibrate" in navigator && <label class="check"><input type="checkbox" checked={beads.vibrate} onChange={(event) => chooseTasbih({ vibrate: event.currentTarget.checked })} />Vibrate when I count</label>}
        {brand.features.goal && <label class="check"><input type="checkbox" checked={!goal.off} onChange={(event) => setFloat({ off: !event.currentTarget.checked })} />Keep my goals floating on every page</label>}
      </Drawer>
      <Drawer group="you" title="Emails and privacy" about="What we send, and what we use">
        <label class="check"><input type="checkbox" checked={who.emailConsent} onChange={(event) => choose("email", event.currentTarget.checked)} />{EMAIL_CONSENT}</label>
        {brand.features.targeting && <label class="check"><input type="checkbox" checked={who.targetingConsent} onChange={(event) => choose("targeting", event.currentTarget.checked)} />{TARGETING_CONSENT}</label>}
        <p><Link to="/privacy">Privacy notice</Link></p>
      </Drawer>
      <Drawer group="you" title="Install the app" about="Keep it on your home screen">
        <p>On iPhone, open this page in Safari, tap Share, then Add to Home Screen. On Android, open your browser's menu, then tap Install app or Add to Home screen.</p>
      </Drawer>
      <h2>Talk to us</h2>
      {brand.features.questions && <Row to="/messages" title={who.hasReply ? "You have a reply" : "Ask a question"} about="Replies come back here" />}
      {brand.features.feedback && <Row to="/feedback" title="Send feedback" about="Tell us what to make better" />}
      <div class="actions foot">
        <button class="quiet" disabled={signOut.busy} onClick={() => signOut.submit()}>Sign out</button>
        {!deleting && <button class="quiet danger" onClick={() => setDeleting(true)}>Delete account</button>}
      </div>
      {signOut.error && <Problem message={signOut.error} />}
      {deleting && (
        <div class="problem">
          <p>This deletes your account, favourites, saved episodes, reminders, reflections, notes, goals, messages, feedback and listening history for good.</p>
          <div class="actions">
            <button class="primary danger" disabled={remove.busy} onClick={() => remove.submit()}>Delete my account</button>
            <button class="quiet" onClick={() => setDeleting(false)}>Keep it</button>
          </div>
          {remove.error && <p role="alert">{remove.error}</p>}
        </div>
      )}
    </div>
  );
}
