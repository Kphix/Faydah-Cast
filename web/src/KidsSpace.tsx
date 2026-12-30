import { Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import type { KidsStories, Me, Story } from "../../shared/types";
import { isArabic, type Line } from "../../shared/words";
import { AlertCard } from "./AlertCard";
import { api } from "./api";
import { length } from "./format";
import { applyLook } from "./look";
import { CodePad, ForgotCode, Pane } from "./KidsCode";
import { choices, choose, hush, isNight, kidsPlayer, leaveKids, moveStory, open, playStory, setUntil, storyHeard, toggleStory, type Until, usePlaces } from "./kids";
import { go, goSignIn } from "./router";
import { say, translate } from "./say";
import { me, refreshMe, useApi } from "./state";
import { Cover, Empty, Icon, Loading, Problem, useTitle } from "./ui";
import { useLines, useSpoken } from "./words";

const STEP = 15;
type View = "stories" | "story" | "bedtime";

/** The night sky over the sea and the sand. It stays still, for calm. */
const Sky = () => (
  <svg class="kids-sky" viewBox="0 0 390 844" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="kids-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17324a" /><stop offset="1" stop-color="#0d5572" /></linearGradient></defs>
    <path fill="url(#kids-sky)" d="M0 0H390V844H0z" />
    <g fill="#f3e6bd">{[[40, 120], [112, 70], [206, 36], [352, 150], [248, 112], [20, 260], [372, 300]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.7" />)}</g>
    <path fill="#0f4a5e" d="M0 640C90 610 190 670 390 620V844H0z" /><path fill="#574b1d" d="M0 736C120 690 240 760 390 716V844H0z" /><path fill="#43380f" d="M0 792C140 760 260 816 390 782V844H0z" />
  </svg>
);

const GrownUps = ({ onAsk }: { onAsk: () => void }) => <button class="kids-pill" onClick={onAsk}><Icon name="lock" size={18} />{say`Grown-ups`}</button>;
const ToStories = ({ onBack }: { onBack: () => void }) => <button class="kids-back" onClick={onBack}><Icon name="down" size={22} />{say`Stories`}</button>;

function PlayPause() {
  const { playing } = kidsPlayer.use();
  return <button class="kids-play" aria-label={playing ? say`Pause` : say`Play`} onClick={toggleStory}><Icon name={playing ? "pause" : "play"} size={52} /></button>;
}

function Shelf({ stories, onOpen, onBedtime, onAsk }: { stories: Story[]; onOpen: (story: Story) => void; onBedtime: (group: Story[]) => void; onAsk: () => void }) {
  const { ages, group: last } = choices.use();
  const places = usePlaces();
  // An age group with no stories yet isn't offered.
  const groups = brand.kids.groups.filter(({ id }) => (ages === null || ages === id) && stories.some((story) => story.ages === id));
  const group = (groups.find(({ id }) => id === last) ?? groups[0])?.id;
  const shown = stories.filter((story) => story.ages === group);
  return (
    <>
      <header><h1>{say`Story time`}</h1><GrownUps onAsk={onAsk} /></header>
      {groups.length > 1 && <div class="kids-ages" role="group" aria-label={say`Age group`}>{groups.map(({ id, name }) => <button key={id} aria-pressed={id === group} onClick={() => choose({ group: id })}>{translate(name)}</button>)}</div>}
      {shown.length === 0 ? <Empty title={say`No stories yet`}>{say`New stories will appear here.`}</Empty> : (
        <>
          <button class="kids-bedtime" onClick={() => onBedtime(shown)}><Icon name="moon" />{say`Bedtime, sound only`}</button>
          <ul class="kids-shelf">
            {shown.map((story) => (
              <li key={story.id}><button onClick={() => onOpen(story)}>
                <Cover src={story.coverUrl} title={story.title} />
                <span class="name">{story.title}</span>
                <span class="meta">{places[story.id] ? say`${length(story.durationMs - places[story.id]! * 1000)} left` : length(story.durationMs)}</span>
              </button></li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** One line at a time, large, with the word being said lit up. */
function BigWords({ lines }: { lines: Line[] }) {
  const { playing, position } = kidsPlayer.use();
  const at = useSpoken(lines, { playing, position, heard: storyHeard });
  const line = lines[Math.max(0, at.line)];
  return <p class={`kids-words ${line && isArabic(line) ? "arabic" : ""}`} dir="auto">{line?.map(([word], i) => <Fragment key={i}><span class={at.line >= 0 && i === at.word ? "now" : undefined}>{word}</span> </Fragment>)}</p>;
}

function Listen({ story, onBack }: { story: Story; onBack: () => void }) {
  const { position, duration, ended, error } = kidsPlayer.use();
  const { words } = choices.use();
  const lines = useLines(story);
  if (ended) return (
    <>
      <header><ToStories onBack={onBack} /></header>
      <Cover src={story.coverUrl} title={story.title} class="small" />
      <h1 class="middle">{story.questions.length > 0 ? say`Talk about it together` : say`The end`}</h1>
      {story.questions.map((question) => <p key={question} class="kids-question" dir="auto">{question}</p>)}
      <div class="kids-foot"><button class="primary" onClick={onBack}>{say`Choose another story`}</button><button class="quiet" onClick={playStory}>{say`Hear it again`}</button></div>
    </>
  );
  return (
    <>
      <header><ToStories onBack={onBack} /></header>
      <Cover src={story.coverUrl} title={story.title} class="large" />
      <h1 class="middle">{story.title}</h1>
      {words && lines.length > 0 && <BigWords lines={lines} />}
      <div class="kids-foot">
        {error && <Problem message={error} />}
        <div class="kids-bar" role="progressbar" aria-label={say`How far through the story`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((position / (duration || 1)) * 100)}><span style={{ width: `${Math.min(100, (position / (duration || 1)) * 100)}%` }} /></div>
        <div class="kids-controls">
          <button class="kids-skip" aria-label={say`Back ${STEP} seconds`} onClick={() => moveStory(-STEP)}>−{STEP}</button>
          <PlayPause />
          <button class="kids-skip" aria-label={say`Forward ${STEP} seconds`} onClick={() => moveStory(STEP)}>+{STEP}</button>
        </div>
        {lines.length > 0 && <button class="kids-pill" onClick={() => choose({ words: !words })}>{words ? say`Hide the words` : say`Show the words`}</button>}
      </div>
    </>
  );
}

const STOPS: { until: Until; name: () => string }[] = [
  { until: { stories: 1 }, name: () => say`1 story` },
  { until: { stories: 2 }, name: () => say`2 stories` },
  { until: { minutes: 30 }, name: () => say`30 minutes` },
];

/** Nearly dark, with nothing to read or look at. It goes quiet by itself. */
function Bedtime({ stories, onBack, onAsk }: { stories: Story[]; onBack: () => void; onAsk: () => void }) {
  const { story, until, error, playing } = kidsPlayer.use();
  const [chosen, setChosen] = useState(0);
  const at = stories.findIndex(({ id }) => id === story?.id);
  const another = () => { const next = (at + 1) % stories.length; open(stories[next]!, following(stories, next)); if (playing) playStory(); };
  return (
    <>
      <header><ToStories onBack={onBack} /><GrownUps onAsk={onAsk} /></header>
      <svg class="kids-moon" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" fill="#1a2621" /><path fill="#8d8257" d="M62 12a40 40 0 1 0 26 58A36 36 0 0 1 62 12z" /></svg>
      <h1 class="middle">{story?.title}</h1>
      <p class="middle">{say`You can turn the screen off. The story carries on.`}</p>
      <PlayPause />
      {stories.length > 1 && <button class="kids-pill" onClick={another}>{say`Another story`}</button>}
      <div class="kids-foot">
        {error && <Problem message={error} />}
        <p class="middle" id="quiet-after">{say`Go quiet after`}</p>
        <div class="kids-stops" role="group" aria-labelledby="quiet-after">{STOPS.map((stop, i) => <button key={i} aria-pressed={i === chosen} onClick={() => { setChosen(i); setUntil(stop.until); }}>{stop.name()}</button>)}</div>
        <p class="middle meta" role="status">{"stories" in until && chosen === 1 && until.stories === 1 ? say`This is the last one.` : ""}</p>
      </div>
    </>
  );
}
const following = (stories: Story[], at: number) => [...stories.slice(at + 1), ...stories.slice(0, at)];

/** Only a grown-up gets past this. */
function Leaving({ onStay }: { onStay: () => void }) {
  const [forgot, setForgot] = useState(false);
  const out = () => { leaveKids(); go("/", { replace: true }); };
  return (
    <Pane label={say`Grown-ups only`} onClose={onStay}>
      {forgot ? <ForgotCode onDone={out} onBack={() => setForgot(false)} /> : (
        <CodePad title={say`Grown-ups only`} about={say`Type your code to go back to the full app.`} onCode={async (code) => { await api("/kids/leave", { method: "POST", body: { code } }); out(); }}>
          <div class="actions split"><button type="button" class="quiet" onClick={() => setForgot(true)}>{say`I forgot my code`}</button><button type="button" class="quiet" onClick={onStay}>{say`Back to stories`}</button></div>
        </CodePad>
      )}
    </Pane>
  );
}

/** Being offline looks like being signed out, so the way to the sign-in page opens only when the server says they are. */
function NoOne() {
  const [isSignedOut, setSignedOut] = useState(false);
  const look = () => void api<Me | null>("/me").then((who) => (who ? me.set(who) : setSignedOut(true)), () => {});
  useEffect(look, []);
  return (
    <Empty title={isSignedOut ? say`A grown-up needs to sign in` : say`We can't open the stories`}>
      {isSignedOut
        ? <button class="primary" onClick={() => { leaveKids(); go("/", { replace: true }); goSignIn(); }}>{say`Sign in`}</button>
        : <>{say`Check the internet connection, then try again.`} <button class="quiet" onClick={look}>{say`Try again`}</button></>}
    </Empty>
  );
}

function Stories({ onAsk }: { onAsk: () => void }) {
  const { data, error, reload } = useApi<KidsStories>("/kids");
  const { story } = kidsPlayer.use();
  const [view, setView] = useState<View>("stories");
  const [bedtime, setBedtime] = useState<Story[]>([]);
  const [asked, setAsked] = useState(false);

  // The phone's own Back goes to the stories, never past them into the app.
  useEffect(() => {
    const back = () => { hush(); setView("stories"); };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const show = (next: View) => { if (view === "stories") history.pushState({ inside: true }, "", location.href); setView(next); scrollTo(0, 0); };
  const back = () => { hush(); if (view !== "stories") history.back(); setView("stories"); };
  const toBedtime = (group: Story[]) => {
    setBedtime(group);
    setUntil({ stories: 1 });
    open(group[0]!, following(group, 0));
    show("bedtime");
  };
  useEffect(() => {
    if (!data || asked) return;
    setAsked(true);
    const { night, ages, group } = choices.get();
    const mine = data.stories.filter((one) => ages === null || one.ages === ages);
    const first = mine.filter((one) => one.ages === group);
    const tonight = first.length > 0 ? first : mine.filter((one) => one.ages === mine[0]!.ages);
    if (night && isNight() && tonight.length > 0) toBedtime(tonight);
  }, [data]);

  if (error) return <><header><h1>{say`Story time`}</h1><GrownUps onAsk={onAsk} /></header><Problem message={error} retry={reload} /></>;
  if (!data) return <Loading />;
  return (
    <div class={`kids-page ${view}`}>
      {view === "bedtime" ? <Bedtime stories={bedtime} onBack={back} onAsk={onAsk} />
        : view === "story" && story ? <Listen story={story} onBack={back} />
          : <Shelf stories={data.stories} onAsk={onAsk} onBedtime={toBedtime} onOpen={(one) => { open(one); playStory(); show("story"); }} />}
    </div>
  );
}

/** Everything a child can reach. No tabs, search, shop or messages, and only a parent's code leads out. */
export function KidsSpace() {
  useTitle(say`Kids stories`);
  const who = me.use();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    document.documentElement.dataset.kids = "";
    applyLook();
    return () => {
      delete document.documentElement.dataset.kids;
      applyLook();
      refreshMe().catch((error) => console.warn("Not refreshed:", error));
    };
  }, []);
  return (
    <main class="kids">
      <Sky />
      {who === undefined ? <Loading /> : who === null ? <NoOne /> : <Stories onAsk={() => setLeaving(true)} />}
      {leaving && <Leaving onStay={() => setLeaving(false)} />}
      <AlertCard />
    </main>
  );
}
