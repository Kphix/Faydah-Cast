import { useEffect, useRef, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { TriviaAsked, TriviaChallenge, TriviaGame, TriviaInvite, TriviaPage, TriviaPlayer, TriviaProgress, TriviaResult, TriviaSide } from "../../../shared/types";
import { api } from "../api";
import { dayAndTime } from "../format";
import { go, Link } from "../router";
import { language, locale, say } from "../say";
import { me, useApi } from "../state";
import { Drawer, Icon, Loading, Problem, Slide, useTitle } from "../ui";
import { trivia } from "../wording";

const PATH = "/daily/trivia";
/** How often the scores are looked up again while someone watches them. */
const REFRESH_MS = 15_000;
const mine = <T,>(words: { english: T; arabic: T | null }): T => (language === "ar" && words.arabic) || words.english;
const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const versus = ([first, second]: [string, string]) => say`${first} against ${second}`;
const titleOf = ({ kind, families }: { kind: TriviaChallenge["kind"]; families: [string, string] | null }) => (families ? versus(families) : kind === "friends" ? say`Challenge between friends` : trivia.name);

/** Runs one thing at a time, and shows what went wrong. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    await work().catch((error: Error) => setProblem(error.message));
    setBusy(false);
  };
  return { busy, problem, run };
}

/** Tells someone playing free how many games they have left, and how to carry on after that. */
function JoinReminder({ left }: { left: number | null }) {
  if (left === null) return null;
  return (
    <section class="offer">
      <p>{left === 0 ? say`You've played your free games. Join to keep playing.` : left === 1 ? say`You have 1 free game left. Members play as much as they like.` : say`You have ${left} free games left. Members play as much as they like.`}</p>
      <div class="actions"><Link to="/upgrade" class={left === 0 ? "primary" : "quiet"}>{say`See membership`}</Link></div>
    </section>
  );
}

const { rewards } = trivia;
/** The title these points have earned, and the one after it. */
function titleFor(points: number) {
  const at = rewards.titles.reduce((best, one, i) => (points >= one.from ? i : best), 0);
  return { now: rewards.titles[at]!, next: rewards.titles[at + 1] ?? null };
}
/** The level that isn't open yet at these points, and what it needs. */
const neededFor = (level: string, points: number) => { const from = rewards.on ? rewards.opens[level] ?? 0 : 0; return points < from ? from : 0; };
const shieldFor = (count: number) => rewards.shields.reduce<(typeof rewards.shields)[number] | null>((best, one) => (count >= one.from ? one : best), null);

const Stars = ({ count }: { count: number }) => (
  <span class="won-stars" role="img" aria-label={count === 1 ? say`1 star of 3` : say`${count} stars of ${3}`}>{rewards.stars.map((_, i) => <span key={i} data-on={i < count ? "" : undefined}><Icon name="award" size={34} /></span>)}</span>
);

/** Points, title, stars and shields, and what comes next. */
function Progress({ progress: { points, stars, learned }, topics }: { progress: TriviaProgress; topics: string[] }) {
  const { now, next } = titleFor(points);
  const shields = trivia.topics.map((topic) => ({ ...topic, count: learned.find((one) => one.topic === topic.id)?.count ?? 0 })).filter(({ id, count }) => count > 0 || topics.includes(id)).sort((a, b) => b.count - a.count);
  const won = shields.filter(({ count }) => shieldFor(count)).length;
  return (
    <section class="offer progress" aria-label={say`Your progress`}>
      <div class="standing">
        <span><span class="meta">{say`Your title`}</span><strong class="average">{now.name}</strong></span>
        <ul><li><strong>{number.format(points)}</strong><span class="meta">{say`Points`}</span></li><li><strong>{number.format(stars)}</strong><span class="meta">{say`Stars`}</span></li><li><strong>{number.format(won)}</strong><span class="meta">{say`Shields`}</span></li></ul>
      </div>
      {next && <><div class="bar" aria-hidden="true"><span style={{ width: `${((points - now.from) / (next.from - now.from)) * 100}%` }} /></div><p class="meta">{say`${next.from - points} more points to become ${next.name}.`}</p></>}
      {shields.length > 0 && (
        <Drawer title={say`Your shields`} about={say`Get different questions right in a topic to win its shield.`}>
          <ul class="shields">{shields.map(({ id, name, count }) => {
            const [has, goal] = [shieldFor(count), rewards.shields.find(({ from }) => count < from)];
            return <li key={id}><span class="shield" data-shield={has?.id}><Icon name="shield" size={30} /></span><span><strong>{name}</strong><span class="meta under">{has && `${has.name}. `}{goal ? say`${count} of ${goal.from} for ${goal.name}` : say`Complete`}</span></span></li>;
          })}</ul>
        </Drawer>
      )}
    </section>
  );
}

interface About { topic: string | null; level: string | null }
/** What to be asked about, and how hard. Only shows what has enough questions. */
function Choice({ ready, value: { topic, level }, choose, points = Infinity }: { ready: About[]; value: About; choose: (about: About) => void; points?: number }) {
  const has = (topic: string | null, level: string | null) => ready.some((one) => one.topic === topic && one.level === level);
  const chips = (label: string, all: { id: string; name: string }[], value: string | null, pick: (id: string | null) => void) => all.length > 0 && (
    <Slide class="chips" label={label}>
      {[{ id: null, name: say`A mix` }, ...all].map(({ id, name }) => <button type="button" key={id} class="chip" aria-pressed={value === id} onClick={() => pick(id)}>{id !== null && neededFor(id, points) > 0 && <Icon name="lock" size={16} />}{name}</button>)}
    </Slide>
  );
  return (
    <>
      {chips(say`Topics`, trivia.topics.filter(({ id }) => has(id, null)), topic, (id) => choose({ topic: id, level: has(id, level) ? level : null }))}
      <h3>{say`Level`}</h3>
      {chips(say`Level`, trivia.levels.filter(({ id }) => has(topic, id)), level, (id) => choose({ topic, level: id }))}
    </>
  );
}

function CodeForm() {
  const [code, setCode] = useState("");
  return (
    <form class="inline" onSubmit={(event) => { event.preventDefault(); go(`${PATH}/join/${code.replace(/[^a-z0-9]/gi, "").toUpperCase()}`); }}>
      <label>{say`Invite code`}<input required dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck={false} pattern="\s*([A-Za-z0-9]\s*){6}" title={say`Six letters and numbers`} value={code} onInput={(event) => setCode(event.currentTarget.value)} /></label>
      <button class="quiet">{say`Join with a code`}</button>
    </form>
  );
}

function Board({ page, reload }: { page: TriviaPage; reload: () => void }) {
  const { busy, problem, run } = useRun();
  const [name, setName] = useState(page.mine.name ?? me.use()!.name ?? "");
  const save = (chosen: string | null) => run(() => api("/trivia/board", { method: "PUT", body: { name: chosen } }).then(reload));
  return (
    <section>
      <h2>{say`Community board`}</h2>
      <p class="meta">{say`How many different questions people got right this week. You have ${page.mine.correct}.`}</p>
      {page.board.length > 0 && <ol class="scores">{page.board.map((one) => <li key={`${one.rank} ${one.name}`} aria-current={one.isMe ? "true" : undefined}><span class="rank">{one.rank}</span><bdi class="who">{one.name}</bdi><strong>{one.correct}</strong></li>)}</ol>}
      {page.mine.hidden ? <p>{say`Your name was taken off the board. You can send us a message about it.`}</p> : page.mine.name !== null ? (
        <div class="actions"><button class="quiet" disabled={busy} onClick={() => save(null)}>{say`Take my name off the board`}</button></div>
      ) : (
        <details>
          <summary>{say`Show me on the board`}</summary>
          <form class="inline" onSubmit={(event) => { event.preventDefault(); void save(name); }}>
            <label>{say`Name to show`}<input required maxLength={30} dir="auto" value={name} onInput={(event) => setName(event.currentTarget.value)} /><span class="meta">{say`Every member can see it, so a nickname is fine.`}</span></label>
            <button class="primary" disabled={busy}>{say`Show me`}</button>
          </form>
        </details>
      )}
      {problem && <Problem message={problem} />}
    </section>
  );
}

export function TriviaHomePage() {
  useTitle(trivia.name);
  const { data, error, reload } = useApi<TriviaPage>("/trivia");
  const [about, setAbout] = useState<About>({ topic: null, level: null });
  const { busy, problem, run } = useRun();
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const needed = about.level === null ? 0 : neededFor(about.level, data.progress.points);
  const start = () => run(async () => go(`${PATH}/game/${(await api<{ id: string }>("/trivia/rounds", { method: "POST", body: about })).id}`));
  return (
    <>
      <h1>{trivia.name}</h1>
      <p>{trivia.about}</p>
      {!data.open && <><p>{say`This is for members.`} {brand.trivia.freeGames > 0 && say`If someone gives you a code, you can play their challenge.`}</p><JoinReminder left={data.freeLeft} /></>}
      {rewards.on && data.ready.length > 0 && (data.open || data.progress.points > 0) && <Progress progress={data.progress} topics={data.ready.flatMap(({ topic }) => topic ?? [])} />}
      {data.open && data.ready.length === 0 && <p>{say`The questions are being prepared. Look again soon.`} {me.get()!.isAdmin && <Link to="/admin/trivia">Approve questions</Link>}</p>}
      {data.open && data.ready.length > 0 && (
        <>
          <section>
            <h2>{say`Play a round`}</h2>
            <Choice ready={data.ready} value={about} choose={setAbout} points={data.progress.points} />
            {needed > 0 && <p role="status">{say`This level opens at ${needed} points. You have ${data.progress.points}.`}</p>}
            <div class="actions"><button class="primary" disabled={busy || needed > 0} onClick={start}>{say`Start`}</button></div>
            {problem && <Problem message={problem} />}
          </section>
          <section class="offer">
            <h2>{say`Play together`}</h2>
            <p>{say`Everyone gets the same questions and plays when it suits them.`} {brand.trivia.freeGames > 0 && say`People who aren't members get ${brand.trivia.freeGames} free games.`}</p>
            <div class="actions"><Link to={`${PATH}/new`} class="primary">{say`Start a challenge`}</Link></div>
          </section>
        </>
      )}
      {data.challenges.length > 0 && (
        <section>
          <h2>{say`Your challenges`}</h2>
          <ul class="episodes">{data.challenges.map((one) => (
            <li class="episode" key={one.id}><div class="about"><Link to={`${PATH}/game/${one.id}`} class="name">{titleOf(one)}</Link>
              <p class="meta">{one.endsAt <= Date.now() ? say`This challenge has ended.` : one.isDone ? say`You've played. It ends ${dayAndTime(one.endsAt)}.` : say`Your turn. It ends ${dayAndTime(one.endsAt)}.`}</p></div></li>
          ))}</ul>
        </section>
      )}
      {(data.open || data.freeLeft! > 0) && <CodeForm />}
      {data.open && <Board page={data} reload={reload} />}
    </>
  );
}

export function NewTriviaPage() {
  useTitle(say`Start a challenge`);
  const { data, error, reload } = useApi<TriviaPage>("/trivia");
  const [form, setForm] = useState({ kind: "families", topic: null as string | null, level: null as string | null, seconds: 30, days: 3, name: me.use()!.name ?? "", familyA: "", familyB: "" });
  const { busy, problem, run } = useRun();
  const set = (change: Partial<typeof form>) => setForm({ ...form, ...change });
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.open) return <><h1>{say`Start a challenge`}</h1><p>{say`This is for members.`}</p><JoinReminder left={data.freeLeft} /></>;
  const chip = (isOn: boolean, choose: () => void, label: string) => <button type="button" class="chip" key={label} aria-pressed={isOn} onClick={choose}>{label}</button>;
  return (
    <form class="narrow" onSubmit={(event) => { event.preventDefault(); void run(async () => go(`${PATH}/game/${(await api<{ id: string }>("/trivia/challenges", { method: "POST", body: form })).id}`, { replace: true })); }}>
      <h1>{say`Start a challenge`}</h1>
      <h2>{say`Who is playing?`}</h2>
      <div class="chips" role="group" aria-label={say`Who is playing?`}>
        {chip(form.kind === "families", () => set({ kind: "families" }), say`Family against family`)}
        {chip(form.kind === "friends", () => set({ kind: "friends" }), say`Friends`)}
      </div>
      {form.kind === "families" && (
        <>
          <label>{say`Your family's name`}<input required maxLength={30} dir="auto" value={form.familyA} onInput={(event) => set({ familyA: event.currentTarget.value })} /></label>
          <label>{say`The other family's name`}<input required maxLength={30} dir="auto" value={form.familyB} onInput={(event) => set({ familyB: event.currentTarget.value })} /></label>
          <p class="meta">{say`Each family's score is the average of its players, so a big family has no head start. Little ones can play beside you on your phone.`}</p>
        </>
      )}
      <label>{say`Your name in this challenge`}<input required maxLength={30} dir="auto" value={form.name} onInput={(event) => set({ name: event.currentTarget.value })} /></label>
      <h2>{say`Questions about`}</h2>
      <Choice ready={data.ready} value={form} choose={set} />
      <h2>{say`Time for each question`}</h2>
      <div class="chips" role="group" aria-label={say`Time for each question`}>{([[30, say`30 seconds`], [60, say`1 minute`], [0, say`No limit`]] as const).map(([seconds, label]) => chip(form.seconds === seconds, () => set({ seconds }), label))}</div>
      <h2>{say`How long it stays open`}</h2>
      <div class="chips" role="group" aria-label={say`How long it stays open`}>{([[1, say`1 day`], [3, say`3 days`], [7, say`1 week`]] as const).map(([days, label]) => chip(form.days === days, () => set({ days }), label))}</div>
      {problem && <Problem message={problem} />}
      <div class="actions"><button class="primary" disabled={busy}>{say`Make the invite code`}</button></div>
    </form>
  );
}

export function JoinTriviaPage({ code }: { code: string }) {
  useTitle(trivia.name);
  const { data, error, reload } = useApi<TriviaInvite>(`/trivia/join/${code}`);
  const page = useApi<TriviaPage>("/trivia");
  const [name, setName] = useState(me.use()!.name ?? "");
  const [side, setSide] = useState<TriviaSide | null>(null);
  const { busy, problem, run } = useRun();
  useEffect(() => { if (data?.joined) go(`${PATH}/game/${data.id}`, { replace: true }); }, [data]);
  if (error) return <><h1>{trivia.name}</h1><Problem message={error} retry={reload} /><CodeForm /></>;
  if (!data || data.joined || !page.data) return page.error ? <Problem message={page.error} retry={page.reload} /> : <Loading />;
  const { freeLeft } = page.data;
  const ended = data.endsAt <= Date.now();
  return (
    <form class="narrow" onSubmit={(event) => { event.preventDefault(); void run(async () => go(`${PATH}/game/${(await api<{ id: string }>(`/trivia/join/${code}`, { method: "POST", body: { name, side } })).id}`, { replace: true })); }}>
      <h1 dir="auto">{titleOf(data)}</h1>
      {data.host !== null && <p>{say`${data.host} invited you.`}</p>}
      <p>{data.seconds ? say`${data.total} questions, with ${data.seconds} seconds for each.` : say`${data.total} questions, with no time limit.`} {ended ? say`This challenge has ended.` : say`It ends ${dayAndTime(data.endsAt)}.`}</p>
      {!ended && freeLeft !== 0 && (
        <>
          {data.families && (
            <>
              <h2>{say`Which family are you with?`}</h2>
              <div class="chips" role="group" aria-label={say`Which family are you with?`}>{data.families.map((family, i) => { const its = i ? "b" : "a"; return <button type="button" key={its} class="chip" dir="auto" aria-pressed={side === its} onClick={() => setSide(its)}>{family}</button>; })}</div>
            </>
          )}
          <label>{say`Your name in this challenge`}<input required maxLength={30} dir="auto" value={name} onInput={(event) => setName(event.currentTarget.value)} /><span class="meta">{say`Everyone in the challenge sees it with your score.`}</span></label>
          {problem && <Problem message={problem} />}
          <div class="actions"><button class="primary" disabled={busy || (data.families !== null && side === null)}>{say`Join`}</button></div>
        </>
      )}
      {!ended && <JoinReminder left={freeLeft} />}
    </form>
  );
}

/** Counts down from what the server says is left, so a wrong clock on the phone doesn't matter. */
function useCountdown(asked: TriviaAsked | null, stopped: boolean): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!asked || asked.msLeft === null) return setLeft(null);
    if (stopped) return;
    const end = performance.now() + asked.msLeft;
    const tick = () => setLeft(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [asked, stopped]);
  return left;
}

function Playing({ game, onDone }: { game: TriviaGame; onDone: () => void }) {
  const [asked, setAsked] = useState<TriviaAsked | null>(null);
  const [result, setResult] = useState<TriviaResult | null>(null);
  const { busy, problem, run } = useRun();
  const heading = useRef<HTMLHeadingElement>(null);
  const next = () => run(async () => {
    const question = await api<TriviaAsked | null>(`/trivia/games/${game.id}/question`, { method: "POST", body: {} });
    if (!question) return onDone();
    setResult(null);
    setAsked(question);
  });
  const answer = (picked: number | null) => run(async () => setResult(await api<TriviaResult>(`/trivia/games/${game.id}/answer`, { method: "POST", body: { number: asked!.number, picked } })));
  const left = useCountdown(asked, result !== null);
  useEffect(() => void next(), []);
  // The page doesn't change address between questions, so someone listening to it is told where they are.
  useEffect(() => heading.current?.focus(), [asked]);
  useEffect(() => { if (left === 0 && !result && !busy && !problem) void answer(null); }, [left, result, busy, problem]);
  if (!asked) return problem ? <Problem message={problem} retry={next} /> : <Loading />;
  const { question, answers } = mine(asked);
  const why = result && mine(result);
  return (
    <section class="quiz">
      <p class="meta">{say`Question ${asked.number + 1} of ${game.total}`}{left !== null && !result && <span class="left" data-soon={left <= 5 ? "" : undefined}> · {say`${left} seconds left`}</span>}</p>
      <div class="bar" aria-hidden="true"><span style={{ width: `${((asked.number + (result ? 1 : 0)) / game.total) * 100}%` }} /></div>
      <h2 ref={heading} tabIndex={-1} dir="auto">{question}</h2>
      <div class="answers">
        {answers.map((one, i) => {
          const mark = result ? (i === result.right ? "right" : i === result.picked ? "wrong" : "other") : undefined;
          return (
            <button key={i} class="quiet" data-mark={mark} disabled={busy || result !== null} onClick={() => answer(i)}>
              <span dir="auto">{one}</span>
              {mark === "right" && <b><Icon name="check" size={20} />{say`Right answer`}</b>}
              {mark === "wrong" && <b><Icon name="close" size={20} />{say`Your answer`}</b>}
            </button>
          );
        })}
      </div>
      {problem && <Problem message={problem} retry={left === 0 ? () => answer(null) : undefined} />}
      <div role="status">
        {result && why && (
          <div class="why">
            <strong>{result.isRight ? say`That's right.` : result.picked === null ? say`The time ran out.` : say`Not this time.`}</strong>
            {result.earned && <p class="earned"><span>{say`+${result.earned.points} points`}</span>{result.earned.extra > 0 && <span>{say`${result.earned.run} in a row: +${result.earned.extra}`}</span>}</p>}
            <p dir="auto">{why.explanation}</p>
            <p class="meta" dir="auto">{why.source}</p>
          </div>
        )}
      </div>
      {result && <div class="actions"><button class="primary" disabled={busy} onClick={result.isLast ? onDone : next}>{result.isLast ? say`See how I did` : say`Next question`}</button></div>}
    </section>
  );
}

function Invite({ game }: { game: TriviaGame }) {
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const url = `${location.origin}${PATH}/join/${game.code}`;
  const text = game.families ? say`Join ${versus(game.families)} in ${brand.name}. The code is ${game.code}.` : say`Join my trivia challenge in ${brand.name}. The code is ${game.code}.`;
  const send = async () => {
    setProblem(null);
    try {
      if (navigator.share) return await navigator.share({ title: trivia.name, text, url });
      await navigator.clipboard.writeText(`${text} ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch (error) {
      if ((error as DOMException).name !== "AbortError") setProblem(say`This device couldn't share it. You can copy this link instead: ${url}`);
    }
  };
  return (
    <section class="offer">
      <h2>{say`Invite code`}</h2>
      <p class="invite-code" dir="ltr">{game.code}</p>
      <p class="meta">{say`Only people with this code can join and see the scores.`}</p>
      <div class="actions"><button class="primary" onClick={() => void send()}><Icon name={copied ? "check" : "share"} /><span aria-live="polite">{copied ? say`Link copied` : say`Share the invite`}</span></button></div>
      {problem && <Problem message={problem} />}
    </section>
  );
}

function Scores({ game, players, onRemove }: { game: TriviaGame; players: TriviaPlayer[]; onRemove: ((player: TriviaPlayer) => void) | null }) {
  const [removing, setRemoving] = useState<string | null>(null);
  const status = ({ isDone, answered, correct }: TriviaPlayer) => (correct !== null ? (isDone ? null : say`Answered ${answered}`) : game.ended ? say`Didn't play` : answered > 0 ? say`Playing now` : say`Still to play`);
  return (
    <ul class="scores">
      {players.map((one) => (
        <li key={one.id} aria-current={one.isMe ? "true" : undefined}>
          <span class="who"><bdi>{one.name}</bdi>{one.isMe && <span class="meta"> {say`(you)`}</span>}{status(one) && <span class="meta under">{status(one)}</span>}</span>
          {one.correct !== null && <strong>{say`${one.correct} of ${game.total}`}</strong>}
          {onRemove && !one.isMe && (removing === one.id
            ? <span class="row-links"><button class="quiet" onClick={() => setRemoving(null)}>{say`Keep`}</button><button class="quiet danger" onClick={() => onRemove(one)}>{say`Remove for good`}</button></span>
            : <button class="round" aria-label={say`Remove ${one.name}`} onClick={() => setRemoving(one.id)}><Icon name="close" size={20} /></button>)}
        </li>
      ))}
    </ul>
  );
}

function Families({ game, onRemove }: { game: TriviaGame; onRemove: Parameters<typeof Scores>[0]["onRemove"] }) {
  const { a, b } = game.averages!;
  const [first, second] = game.families!;
  const ahead = a === null || b === null || a === b ? null : a > b ? first : second;
  return (
    <>
      {a !== null && b !== null && <p class="verdict" role="status" dir="auto">{ahead === null ? (game.ended ? say`It's a draw. Well played, both families.` : say`Level so far.`) : game.ended ? say`Winner: ${ahead}. Well played, everyone.` : say`Ahead so far: ${ahead}`}</p>}
      <div class="families">
        {(["a", "b"] as const).map((side, i) => {
          const average = game.averages![side];
          const players = game.players.filter((one) => one.side === side);
          return (
            <section key={side}>
              <h2 dir="auto">{game.families![i]}</h2>
              <p class="average">{average === null ? say`No score yet` : say`${number.format(average)} of ${game.total}`}</p>
              <div class="bar" aria-hidden="true"><span style={{ width: `${((average ?? 0) / game.total) * 100}%` }} /></div>
              {players.length ? <Scores game={game} players={players} onRemove={onRemove} /> : <p class="meta">{say`Nobody has joined yet.`}</p>}
            </section>
          );
        })}
      </div>
    </>
  );
}

export function TriviaGamePage({ id }: { id: string }) {
  const { data, error, reload } = useApi<TriviaGame>(`/trivia/games/${id}`);
  // Kept while a newer one loads, so the scores don't flicker.
  const [game, setGame] = useState<TriviaGame | null>(null);
  const [playing, setPlaying] = useState(false);
  const [ending, setEnding] = useState(false);
  /** They finished it just now, so a new title is news. */
  const [fresh, setFresh] = useState(false);
  const { busy, problem, run } = useRun();
  useTitle(game ? titleOf(game) : trivia.name);
  useEffect(() => {
    if (!data) return;
    setGame(data);
    if (data.kind === "solo" && data.mine.answered < data.total) setPlaying(true);
  }, [data]);
  const watching = game !== null && game.kind !== "solo" && !game.ended && !playing;
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => document.visibilityState === "visible" && reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [watching]);
  if (error && !game) return <Problem message={error} retry={reload} />;
  if (!game) return <Loading />;
  if (playing) return <div class="narrow"><h1 class="small" dir="auto">{titleOf(game)}</h1><Playing game={game} onDone={() => { setPlaying(false); setFresh(true); reload(); }} /></div>;

  const { answered, correct } = game.mine;
  const done = answered >= game.total;
  const again = () => run(async () => go(`${PATH}/game/${(await api<{ id: string }>("/trivia/rounds", { method: "POST", body: { topic: game.topic, level: game.level } })).id}`, { replace: true }));
  const change = (work: () => Promise<unknown>) => run(() => work().then(reload));
  const remove = game.isHost && !game.ended ? (one: TriviaPlayer) => void change(() => api(`/trivia/games/${id}/players/${one.id}`, { method: "DELETE" })) : null;
  const title = titleFor(game.points).now;
  const isNewTitle = rewards.on && fresh && done && title.from > game.points - game.mine.points;
  const line = trivia.results.find(({ from }) => correct / game.total >= from)?.line;
  return (
    <>
      <h1 dir="auto">{titleOf(game)}</h1>
      {game.endsAt !== null && <p class="meta">{game.ended ? say`This challenge has ended.` : say`It ends ${dayAndTime(game.endsAt)}.`}</p>}
      {done && (
        <section class="offer result" role="status">
          {rewards.on && <Stars count={game.mine.stars} />}
          <p class="average">{say`You got ${correct} of ${game.total}`}</p>
          {rewards.on && game.mine.points > 0 && <p class="earned"><span>{say`+${game.mine.points} points`}</span></p>}
          {isNewTitle && <p><strong>{say`You have a new title: ${title.name}`}</strong></p>}
          <p>{line}</p>
          {game.kind === "solo" && <p class="meta">{trivia.closing}</p>}
        </section>
      )}
      {game.kind === "solo" && done && <div class="actions"><button class="primary" disabled={busy} onClick={again}>{say`Play another round`}</button><Link to={PATH} class="quiet">{say`Choose a topic`}</Link></div>}
      {game.kind !== "solo" && !done && !game.ended && !game.locked && <div class="actions"><button class="primary" onClick={() => setPlaying(true)}>{answered > 0 ? say`Carry on` : say`Play my round`}</button></div>}
      {(problem ?? error) && <Problem message={(problem ?? error)!} />}
      {(done || game.locked) && <JoinReminder left={game.freeLeft} />}
      {game.averages ? <Families game={game} onRemove={remove} /> : game.kind === "friends" && <section><h2>{say`Scores`}</h2><Scores game={game} players={game.players} onRemove={remove} /></section>}
      {game.kind !== "solo" && !game.ended && <Invite game={game} />}
      {game.isHost && !game.ended && (
        <div class="actions">
          {ending ? <><span class="meta">{say`Nobody can answer after this.`}</span><button class="quiet" onClick={() => setEnding(false)}>{say`Keep it open`}</button><button class="quiet danger" disabled={busy} onClick={() => change(() => api(`/trivia/games/${id}/end`, { method: "POST", body: {} }))}>{say`End and show the winner`}</button></>
            : <button class="quiet" onClick={() => setEnding(true)}>{say`End it now`}</button>}
        </div>
      )}
      {game.ended && game.isHost && <div class="actions"><Link to={`${PATH}/new`} class="primary">{say`Start a challenge`}</Link></div>}
    </>
  );
}
