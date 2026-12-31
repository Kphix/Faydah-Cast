import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { SearchReport, ToolNames } from "../../../shared/types";
import { fold } from "../../../shared/fold";
import { api } from "../api";
import { go, Link } from "../router";
import { useApi } from "../state";
import { refreshToolNames } from "../toolNames";
import { allTools } from "../tools";
import { Empty, Loading, Problem, useTitle } from "../ui";
import { startQuestion } from "./polls";

const quoted = (phrases: string[]) => phrases.map((one) => `“${one}”`).join(", ");
const monthName = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric" });

function Rename({ tool, onDone }: { tool: string; onDone: (said: string) => void }) {
  const { data } = useApi<ToolNames>("/tool-names");
  const [typed, setTyped] = useState<{ english?: string; arabic?: string }>({});
  const [error, setError] = useState<string | null>(null);
  if (!data) return <Loading />;
  const names = { english: typed.english ?? data[tool]?.english ?? "", arabic: typed.arabic ?? data[tool]?.arabic ?? "" };
  const save = (event: Event) => {
    event.preventDefault();
    api(`/admin/tool-names/${tool}`, { method: "PUT", body: names }).then(refreshToolNames).then(() => onDone("Saved. People see the new name the next time they open the app."), (problem: Error) => setError(problem.message));
  };
  return (
    <form onSubmit={save}>
      <label>New name<input maxLength={40} value={names.english} onInput={(event) => setTyped({ ...typed, english: event.currentTarget.value })} /></label>
      <label>New name in Arabic<input maxLength={40} dir="rtl" value={names.arabic} onInput={(event) => setTyped({ ...typed, arabic: event.currentTarget.value })} /><span class="meta">Leave one empty to keep the name it came with.</span></label>
      <div class="actions"><button class="primary">Save</button><button type="button" class="quiet" onClick={() => onDone("")}>Cancel</button></div>
      {error && <Problem message={error} />}
    </form>
  );
}

function Hard({ item }: { item: SearchReport["hard"][number] }) {
  const [renaming, setRenaming] = useState(false);
  const [said, setSaid] = useState("");
  const tools = allTools();
  const tool = tools.find(({ id }) => id === item.tool);
  if (!tool) return null;
  const inName = item.phrases.some((phrase) => fold(phrase).split(" ").some((word) => word.length > 2 && fold(tool.name).includes(word)));
  const why = !inName && item.phrases.length > 0 ? "Its name doesn't use the words people type." : tool.section === tools.at(-1)!.section ? "It sits in the last section of Tools." : `It sits under ${tool.section}.`;
  return (
    <li>
      <b class="tally-number">{item.times}</b>
      <div class="about">
        <span class="name">{tool.name}</span>
        {item.phrases.length > 0 && <p class="meta" dir="auto">{quoted(item.phrases)}</p>}
        <p>{why} {item.opened === 0 ? "Nobody opened it from there." : `Opened after ${item.opened} of ${item.times} searches.`}</p>
        {renaming ? <Rename tool={item.tool} onDone={(done) => { setRenaming(false); setSaid(done); }} /> : (
          <div class="actions">
            {brand.features.weekly && <button class="primary small" onClick={() => startQuestion({ from: `It started from ${item.times} searches that led to ${tool.name}.`, question: `Where would you look for ${tool.name}?`, choices: [`Under ${tool.section}, where it is now`, "On Home", ""] })}>Ask people</button>}
            <button class="quiet" onClick={() => setRenaming(true)}>Rename it</button>
          </div>
        )}
        {said && <p role="status">{said}</p>}
      </div>
    </li>
  );
}

export function SearchesPage() {
  useTitle("What people look for");
  const { data, error, reload } = useApi<SearchReport>("/admin/searches");
  const [problem, setProblem] = useState<string | null>(null);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  const { from, times, opened, missed, missing, others, hard, requests } = data;
  const parts = [["opened", "Found and opened", opened], ["unopened", "Found, not opened", Math.max(0, times - opened - missed)], ["missed", "Nothing found", missed]] as const;
  return (
    <>
      <h1>What people look for</h1>
      <p class="meta">Since {monthName(from)}.</p>
      {times === 0 ? <Empty title="No searches yet">When people search in Tools or from Home, what they look for shows here.</Empty> : (
        <section class="offer">
          <h2>{times === 1 ? "1 search" : `${times.toLocaleString()} searches`}, and {Math.round(((times - missed) / times) * 100)}% found something</h2>
          <div class="split-bar" aria-hidden="true">{parts.map(([kind, , count]) => count > 0 && <span key={kind} data-kind={kind} style={{ flexGrow: count }} />)}</div>
          <ul class="split-key">{parts.map(([kind, name, count]) => <li key={kind}><span data-kind={kind} aria-hidden="true" /><span class="about">{name}</span><b>{count.toLocaleString()}</b></li>)}</ul>
        </section>
      )}
      {(missing.length > 0 || others > 0) && (
        <section class="offer">
          <h2>Not here yet</h2>
          <p class="meta">Ideas for what to build next</p>
          <ul class="wanted">
            {missing.map(({ name, phrases, times }) => <li key={name}><b class="tally-number">{times}</b><div class="about"><span class="name" dir="auto">{name}</span>{phrases.length > 0 && <p class="meta" dir="auto">{quoted(phrases)}</p>}</div></li>)}
            {others > 0 && <li><b class="tally-number">{others}</b><div class="about"><span class="name">Other searches</span><p class="meta">Words show once 3 searches use them</p></div></li>}
          </ul>
        </section>
      )}
      {hard.length > 0 && (
        <section class="offer">
          <h2>Here, but hard to find</h2>
          <p class="meta">People search for these more than they open them</p>
          <ul class="wanted">{hard.map((item) => <Hard key={item.tool} item={item} />)}</ul>
        </section>
      )}
      {requests.length > 0 && (
        <section class="offer">
          <h2>Asked for</h2>
          <p class="meta">Sent with "Ask for this", without a name</p>
          {problem && <Problem message={problem} />}
          <ul class="wanted">{requests.map(({ id, month, words }) => <li key={id}><div class="about"><span dir="auto">{words}</span><p class="meta">{monthName(month)}</p></div><button class="quiet" aria-label={`Remove ${words}`} onClick={() => api(`/admin/tool-requests/${id}`, { method: "DELETE" }).then(reload, (failure: Error) => setProblem(failure.message))}>Remove</button></li>)}</ul>
        </section>
      )}
      {brand.features.weekly && <div class="actions"><button class="quiet" onClick={() => go("/admin/polls")}>Questions you've asked</button></div>}
      <p class="meta">You see words and counts, never who searched. Words go within 90 days. Your own searches count too. {!brand.features.searchLog && <>Keeping searches is switched off. </>}<Link to="/privacy">Privacy notice</Link></p>
    </>
  );
}
