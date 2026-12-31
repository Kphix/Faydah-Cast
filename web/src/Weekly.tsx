import { useEffect, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import type { WeeklyCard } from "../../shared/types";
import { api } from "./api";
import { go } from "./router";
import { say } from "./say";
import { me } from "./state";
import { Icon, Problem } from "./ui";
import { VoicePlayer } from "./voice";
import { weekly as words } from "./wording";

type Answer = { closed: true } | { stars: number; message: string } | { choice: number } | { read: true };

function Rating({ question, busy, onAnswer }: { question: string; busy: boolean; onAnswer: (answer: Answer) => void }) {
  const [stars, setStars] = useState(0);
  const [message, setMessage] = useState("");
  return (
    <form onSubmit={(event) => { event.preventDefault(); onAnswer({ stars, message }); }}>
      <p class="eyebrow">{words.rating.label}</p>
      <h2 dir="auto">{question || words.rating.question}</h2>
      <div class="stars" role="group" aria-label={say`Your rating`}>
        {words.rating.stars.map((meaning, i) => <button key={meaning} type="button" aria-pressed={stars === i + 1} data-on={i < stars ? "" : undefined} aria-label={say`${i + 1} of 5. ${meaning}`} onClick={() => setStars(i + 1)}><svg width="42" height="42" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.500l2.900 6.100 6.600.9-4.800 4.600 1.200 6.600L12 17.500l-5.900 3.200 1.200-6.600L2.500 9.500l6.600-.9z" /></svg></button>)}
      </div>
      <p class="said" role="status">{stars > 0 && words.rating.stars[stars - 1]}</p>
      <label>{say`What would you like differently?`}<textarea rows={3} maxLength={3000} dir="auto" placeholder={say`Only if you want to`} value={message} onInput={(event) => setMessage(event.currentTarget.value)} /><span class="meta">{say`Your rating is counted without your name. What you write comes with your email, so we can reply.`}</span></label>
      <div class="actions"><button class="primary" disabled={busy || stars === 0}>{say`Send`}</button><button type="button" class="quiet" disabled={busy} onClick={() => onAnswer({ closed: true })}>{say`Not now`}</button></div>
    </form>
  );
}

function Question({ question, choices, busy, onAnswer }: { question: string; choices: string[]; busy: boolean; onAnswer: (answer: Answer) => void }) {
  const [choice, setChoice] = useState<number | null>(null);
  return (
    <>
      <p class="eyebrow">{say`Help us shape the app`}</p>
      <h2 dir="auto">{question}</h2>
      <div class="picks" role="group" aria-label={say`Choices`}>{choices.map((name, i) => <button key={name} type="button" dir="auto" aria-pressed={choice === i} onClick={() => setChoice(i)}>{name}</button>)}</div>
      <p class="meta">{say`We count the answers. Nobody sees which one is yours.`}</p>
      <div class="actions"><button class="primary" disabled={busy || choice === null} onClick={() => onAnswer({ choice: choice! })}>{say`Send`}</button><button class="quiet" disabled={busy} onClick={() => onAnswer({ closed: true })}>{say`Not now`}</button></div>
    </>
  );
}

/** What one message looks like. Manage shows it too, so the owner sees exactly what listeners will. */
export function WeeklyView({ card, busy = false, onAnswer }: { card: WeeklyCard; busy?: boolean; onAnswer: (answer: Answer) => void }) {
  if (card.kind === "rating") return <Rating question={card.question} busy={busy} onAnswer={onAnswer} />;
  if (card.kind === "question") return <Question question={card.question} choices={card.choices} busy={busy} onAnswer={onAnswer} />;
  if (card.kind === "thanks") return (
    <>
      <span class="badge"><Icon name="heart" size={32} /></span>
      <h2 class="large" dir="auto">{card.title || words.thanks.title}</h2>
      <p class="prose" dir="auto">{card.body || words.thanks.body}</p>
      {card.voice && <VoicePlayer voice={card.voice} label={say`Or hear it from us`} />}
      <button class="quiet" disabled={busy} onClick={() => onAnswer({ read: true })}>{say`Close`}</button>
    </>
  );
  return (
    <>
      <p class="eyebrow">{say`You said, we did`}</p>
      <h2 class="large" dir="auto">{card.title}</h2>
      <p class="prose" dir="auto">{card.body.length > 200 ? `${card.body.slice(0, 199).trimEnd()}…` : card.body}</p>
      <div class="actions"><button class="primary" disabled={busy} onClick={() => onAnswer({ read: true })}>{say`See what changed`}</button><button class="quiet" disabled={busy} onClick={() => onAnswer({ closed: true })}>{say`Close`}</button></div>
    </>
  );
}

/** One message a week from the publisher, in the page rather than over it. */
export function Weekly() {
  const who = me.use();
  const [card, setCard] = useState<WeeklyCard | null>(null);
  const [thanks, setThanks] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isOn = brand.features.weekly && who?.switches.checkIns === true;
  useEffect(() => { if (isOn) api<WeeklyCard | null>("/weekly", { method: "POST", body: {} }).then(setCard, (problem) => console.warn("No message:", problem)); }, [isOn]);
  if (!isOn || (!card && !thanks)) return null;
  const answer = async (given: Answer) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/weekly/${card!.id}`, { method: "PUT", body: given });
      if (card!.kind === "rating") setThanks("closed" in given ? say`No problem. We hope it's serving you well.` : say`Jazakum Allahu khayran. We read every one of these.`);
      if (card!.kind === "question") setThanks("closed" in given ? say`No problem. We won't ask this one again.` : say`Jazakum Allahu khayran. We'll tell you in What's new what people chose, and what we did.`);
      setCard(null);
      if (card!.kind === "news" && "read" in given) go(`/post/${card!.postId}`);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section class="offer weekly" aria-label={say`A message from us`}>
      {thanks ? <p role="status">{thanks}</p> : <WeeklyView card={card!} busy={busy} onAnswer={(given) => void answer(given)} />}
      {error && <Problem message={error} />}
    </section>
  );
}
