import { useState } from "preact/hooks";
import { trivia } from "../../../brand/trivia";
import type { AdminTrivia, AdminTriviaQuestion, TriviaWords } from "../../../shared/types";
import { api } from "../api";
import { useApi } from "../state";
import { Drawer, Loading, Problem, useTitle } from "../ui";

type Run = (work: () => Promise<unknown>) => Promise<boolean>;
const BLANK: TriviaWords = { question: "", answers: ["", "", "", ""], explanation: "", source: "" };
const isBlank = (words: TriviaWords) => ![words.question, words.explanation, words.source, ...words.answers].some((one) => one.trim());
const topicName = (id: string) => trivia.topics.find((one) => one.id === id)?.name ?? id;

function Words({ words, change, needed }: { words: TriviaWords; change: (words: TriviaWords) => void; needed: boolean }) {
  return (
    <>
      <label>Question<textarea rows={2} required={needed} maxLength={300} dir="auto" value={words.question} onInput={(event) => change({ ...words, question: event.currentTarget.value })} /></label>
      {words.answers.map((one, i) => (
        <label key={i}>{i === 0 ? "Right answer" : `Wrong answer ${i}`}<input required={needed} maxLength={120} dir="auto" value={one} onInput={(event) => change({ ...words, answers: words.answers.map((old, at) => (at === i ? event.currentTarget.value : old)) })} /></label>
      ))}
      <label>Explanation, shown after they answer<textarea rows={2} required={needed} maxLength={600} dir="auto" value={words.explanation} onInput={(event) => change({ ...words, explanation: event.currentTarget.value })} /></label>
      <label>Source, such as Qur'an 2:185<input required={needed} maxLength={200} dir="auto" value={words.source} onInput={(event) => change({ ...words, source: event.currentTarget.value })} /></label>
    </>
  );
}

function QuestionForm({ question, run, close }: { question: AdminTriviaQuestion | null; run: Run; close: () => void }) {
  const [topic, setTopic] = useState(question?.topic ?? trivia.topics[0]!.id);
  const [english, setEnglish] = useState(question?.english ?? BLANK);
  const [arabic, setArabic] = useState(question?.arabic ?? BLANK);
  const save = () => {
    const body = { topic, english, arabic: isBlank(arabic) ? null : arabic };
    return run(() => (question ? api(`/admin/trivia/questions/${question.id}`, { method: "PUT", body }) : api("/admin/trivia/questions", { method: "POST", body })));
  };
  return (
    <form onSubmit={async (event) => { event.preventDefault(); if (await save()) close(); }}>
      <label>Topic<select value={topic} onChange={(event) => setTopic(event.currentTarget.value)}>{trivia.topics.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
      <Words words={english} change={setEnglish} needed />
      <Drawer title="In Arabic" about="Without it, Arabic listeners see the English"><Words words={arabic} change={setArabic} needed={!isBlank(arabic)} /></Drawer>
      <div class="actions"><button class="primary">Save question</button><button type="button" class="quiet" onClick={close}>Cancel</button></div>
    </form>
  );
}

function Question({ question, run }: { question: AdminTriviaQuestion; run: Run }) {
  const [state, setState] = useState<"shown" | "editing" | "deleting">("shown");
  const { id, english, arabic, approved } = question;
  if (state === "editing") return <li><QuestionForm question={question} run={run} close={() => setState("shown")} /></li>;
  const show = ({ question, answers: [right, ...wrong], explanation, source }: TriviaWords) => (
    <>
      <p dir="auto"><strong>{question}</strong></p>
      <p dir="auto">✓ {right}<span class="meta under">{wrong.join(" · ")}</span></p>
      <p dir="auto">{explanation}</p>
      <p class="meta" dir="auto">{source}</p>
    </>
  );
  return (
    <li>
      <p class="meta">{topicName(question.topic)}</p>
      {show(english)}
      {arabic && <details><summary>Arabic</summary>{show(arabic)}</details>}
      {state === "deleting" ? <div class="actions"><button class="quiet" onClick={() => setState("shown")}>Keep</button><button class="quiet danger" onClick={() => run(() => api(`/admin/trivia/questions/${id}`, { method: "DELETE" }))}>Delete for good</button></div> : (
        <div class="actions">
          <button class={approved ? "quiet" : "primary"} onClick={() => run(() => api("/admin/trivia/approve", { method: "POST", body: { ids: [id], approved: !approved } }))}>{approved ? "Stop asking it" : "Approve"}</button>
          <button class="quiet" onClick={() => setState("editing")}>Edit</button>
          <button class="quiet" onClick={() => setState("deleting")}>Delete</button>
        </div>
      )}
    </li>
  );
}

export function AdminTriviaPage() {
  useTitle("Trivia");
  const { data, error, reload } = useApi<AdminTrivia>("/admin/trivia");
  const [problem, setProblem] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [shown, setShown] = useState<boolean | null>(null);
  const [adding, setAdding] = useState(false);
  const [sure, setSure] = useState(false);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const run: Run = (work) => work().then(() => { setProblem(null); setSure(false); reload(); return true; }, (failure: Error) => { setProblem(failure.message); return false; });
  const inTopic = data.questions.filter((one) => !topic || one.topic === topic);
  const count = (approved: boolean) => inTopic.filter((one) => one.approved === approved).length;
  const approved = shown ?? count(false) === 0;
  const list = inTopic.filter((one) => one.approved === approved);
  return (
    <>
      <h1>Trivia</h1>
      <p>Only questions you've approved are asked. Changing one doesn't change a game that has already started.</p>
      {problem && <Problem message={problem} />}
      {data.startersLeft > 0 && (
        <section class="offer">
          <p>There are {data.startersLeft} starter questions, each with its source from the Qur'an or Sahih al-Bukhari. Please check them before you approve any.</p>
          <div class="actions"><button class="primary" onClick={() => run(() => api("/admin/trivia/starters", { method: "POST", body: {} }))}>Add starter questions</button></div>
        </section>
      )}
      {adding ? <QuestionForm question={null} run={run} close={() => setAdding(false)} /> : <div class="actions"><button class="quiet" onClick={() => setAdding(true)}>Write a question</button></div>}
      {data.questions.length > 0 && (
        <>
          <div class="chips" role="group" aria-label="Which questions">
            <button class="chip" aria-pressed={!approved} onClick={() => setShown(false)}>To check <small>{count(false)}</small></button>
            <button class="chip" aria-pressed={approved} onClick={() => setShown(true)}>Approved <small>{count(true)}</small></button>
          </div>
          <label>Topic<select value={topic} onChange={(event) => { setTopic(event.currentTarget.value); setSure(false); }}><option value="">All topics</option>{trivia.topics.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
          {!approved && list.length > 1 && (
            <div class="actions">{sure
              ? <><button class="quiet" onClick={() => setSure(false)}>Not yet</button><button class="primary" onClick={() => run(() => api("/admin/trivia/approve", { method: "POST", body: { ids: list.map(({ id }) => id), approved: true } }))}>Yes, I've checked all {list.length}</button></>
              : <button class="quiet" onClick={() => setSure(true)}>Approve all {list.length}</button>}</div>
          )}
          {list.length === 0 ? <p class="meta">Nothing here.</p> : <ul class="feedback-list">{list.map((one) => <Question key={one.id} question={one} run={run} />)}</ul>}
        </>
      )}
      {data.board.length > 0 && (
        <section>
          <h2>Names on the community board</h2>
          <p class="meta">Members chose these themselves. You can take one off if it isn't suitable.</p>
          <ul class="scores">{data.board.map((one) => <li key={one.userId}><bdi class="who">{one.name}</bdi><button class="quiet" onClick={() => run(() => api(`/admin/trivia/board/${one.userId}`, { method: "PUT", body: { hidden: !one.hidden } }))}>{one.hidden ? "Put back" : "Take off"}</button></li>)}</ul>
        </section>
      )}
    </>
  );
}
