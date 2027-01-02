import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { broadcast, isOnAir } from "../broadcast";
import { clock } from "../format";
import { enter, leavePage, listen, live, quiet, sendLive } from "../live";
import { go, Link, path } from "../router";
import { say } from "../say";
import { me } from "../state";
import { Cover, Empty, Icon, Loading, Problem, useTitle } from "../ui";

export const LiveBadge = () => <span class="live-badge">{say`Live`}</span>;

/** How long the class has been going. */
export function Running({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span class="running">{clock((now - since) / 1000)}</span>;
}

/** On Home while a class is on. One tap opens it and starts the sound. */
export function LiveCard() {
  const now = me.use()?.live;
  const { on } = live.use();
  if (!now || on) return null;
  return (
    <button class="live-card" onClick={() => { if (now.open && !isOnAir()) listen(now); go("/live"); }}>
      <LiveBadge />
      <span class="about"><strong dir="auto">{now.title}</strong><span class="meta">{now.open ? say`Live now. Tap to listen.` : say`Live now, for members of a higher level.`}</span></span>
      <Icon name={now.open ? "play" : "lock"} />
    </button>
  );
}

/** Keeps a class within reach while they look around the app. */
export function LiveBar() {
  const { now, on, sounding } = live.use();
  const air = broadcast.use();
  const here = path.use();
  const who = me.use();
  if (air && isOnAir() && here !== `/admin/live/${air.id}`) return (
    <section class="player-bar on-air" aria-label="Your live class">
      <button class="open" onClick={() => go(`/admin/live/${air.id}`)}><LiveBadge /><span class="about"><span class="name">{air.step === "on" ? air.muted ? "You're muted" : "You're live" : "Your class needs you"}</span><span class="meta">Tap to go back to your class</span></span></button>
    </section>
  );
  if (!on || !now || !who || here === "/live") return null;
  return (
    <section class="player-bar" aria-label={say`Live class`}>
      <button class="open" onClick={() => go("/live")}><LiveBadge /><span class="about"><span class="name">{now.title}</span><span class="meta">{sounding ? say`You're listening live` : say`Connecting`}</span></span></button>
      <button class="round solid" aria-label={say`Stop listening`} onClick={() => { quiet(); leavePage(); }}><Icon name="pause" size={22} /></button>
    </section>
  );
}

function Ask() {
  const { mine } = live.use();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const send = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await sendLive(message);
      setMessage("");
    } catch (failure) {
      setProblem((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <form onSubmit={send}>
        <label>{say`Type a question or comment`}<textarea rows={2} required maxLength={brand.live.longestMessage} dir="auto" value={message} onInput={(event) => setMessage(event.currentTarget.value)} /><span class="meta">{say`Only the teacher sees it, with your name. Other listeners don't.`}</span></label>
        <button class="primary" disabled={busy || !message.trim()}>{say`Send`}</button>
      </form>
      {problem && <Problem message={problem} />}
      {mine.length > 0 && (
        <>
          <h2>{say`What you sent`}</h2>
          <ul class="thread" aria-live="polite">{mine.map((one) => <li key={one.id} class="own-message"><p dir="auto">{one.message}</p><p class="meta">{one.answered ? say`Answered` : say`Sent to the teacher`}</p></li>)}</ul>
        </>
      )}
    </section>
  );
}

export function LivePage() {
  useTitle(say`Live class`);
  const state = live.use();
  const who = me.use()!;
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => { setError(null); enter().then(() => setLoaded(true), (problem: Error) => setError(problem.message)); };
  useEffect(() => { load(); return leavePage; }, []);
  const { now, on, sounding, muted, here, listening, ended } = state;
  if (error && !now) return <Problem message={error} retry={load} />;
  if (ended && now) return (
    <Empty title={say`The class has ended`}>{say`Jazakallahu khayran for listening.`} <Link to="/">{say`Back to home`}</Link></Empty>
  );
  if (!loaded && !now) return <Loading />;
  if (!now) {
    const other = who.live;
    if (!other) return <Empty title={say`No live class right now`}>{say`When one starts, you'll see it at the top of your home page.`}</Empty>;
    return (
      <section class="offer locked">
        <h2><Icon name="lock" size={22} /><span dir="auto">{other.title}</span></h2>
        <p>{say`This live class isn't part of your membership.`}</p>
        {who.canBuy && <div class="actions"><Link to="/upgrade" class="primary">{say`See membership`}</Link></div>}
      </section>
    );
  }
  const status = !here ? say`The teacher's connection dropped. Stay here, the sound will come back.`
    : muted ? say`The teacher has paused the sound.` : on ? sounding ? say`You're listening live` : say`Connecting` : say`Tap to hear the class`;
  return (
    <div class="live-page">
      <div class="live-ring" data-on={on && sounding && here && !muted ? "" : undefined}><Cover src={null} title={now.title} /><LiveBadge /></div>
      <h1 dir="auto">{now.title}</h1>
      <p class="meta"><Running since={now.startedAt} />{listening > 0 && say` · ${listening} listening`}</p>
      <p role="status">{status}</p>
      <button class={on ? "quiet" : "primary"} disabled={isOnAir()} onClick={() => (on ? quiet() : listen(now))}><Icon name={on ? "pause" : "play"} />{on ? say`Stop listening` : say`Listen`}</button>
      {isOnAir() && <p class="meta">{say`This device is giving the class, so it can't play it too.`}</p>}
      <Ask />
    </div>
  );
}
