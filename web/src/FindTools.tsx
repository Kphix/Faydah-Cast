import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { findTools, ideaFor, wordsThatMatter } from "../../shared/findTools";
import { api } from "./api";
import { go, goSignIn, Link } from "./router";
import { rich, say } from "./say";
import { useSearchLog } from "./searchLog";
import { me } from "./state";
import { PreviewSheet, Star } from "./ToolPreview";
import { allTools, pinnedOf, pins, sectionsFor, type ShownTool } from "./tools";
import { Icon, Problem, Slide } from "./ui";
import { examples, tools as words } from "./wording";

type Placed = ShownTool & { section: string };
export interface Matches {
  /** What fits, the likeliest first. */
  tools: Placed[];
  /** What may help with something that isn't here. */
  near: Placed[];
  /** The name of a tool that fits but isn't open to this person. */
  closed: { id: string; name: string } | null;
}

/** Works on the device: nothing is sent to find a tool. */
export function matchesFor(query: string, who: Parameters<typeof sectionsFor>[0]): Matches {
  const shown = sectionsFor(who).flatMap(({ name: section, tools }) => tools.map((tool) => ({ ...tool, section })));
  const tools = findTools(query, shown);
  const hidden = tools.length === 0 ? findTools(query, allTools())[0] : undefined;
  return { tools, near: shown.filter(({ id }) => ideaFor(query)?.tools.includes(id)), closed: hidden ?? null };
}

const Row = ({ tool, onOpen }: { tool: Placed; onOpen: (tool: Placed) => void }) => (
  <li><button class="row" onClick={() => onOpen(tool)}>{tool.icon}<span class="about"><span class="name">{tool.name}</span><span class="meta">{say`Tools, under ${tool.section}`}</span></span>{tool.isLocked && <Star />}</button></li>
);

/** Lets someone ask for what isn't here. It goes without their name. */
function AskForIt({ query }: { query: string }) {
  const who = me.use();
  const [typed, setTyped] = useState<string | null>(null);
  const [state, setState] = useState<"writing" | "sending" | "sent">("writing");
  const [error, setError] = useState<string | null>(null);
  const send = async (event: Event) => {
    event.preventDefault();
    setState("sending");
    setError(null);
    try {
      await api("/tool-requests", { method: "POST", body: { words: typed ?? query } });
      setState("sent");
    } catch (problem) {
      setError((problem as Error).message);
      setState("writing");
    }
  };
  if (state === "sent") return <section class="offer found" role="status"><h2>{say`Jazakum Allahu khayran`}</h2><p>{say`Your request is with us. If we build it, you'll see it in What's new.`}</p></section>;
  if (!who?.ready) return <section class="offer found"><h2>{say`We don't have that yet`}</h2><p>{say`Sign in to ask us for it.`}</p><button class="quiet" onClick={goSignIn}>{say`Sign in`}</button></section>;
  return (
    <form class="offer found" onSubmit={send}>
      <h2>{say`We don't have that yet`}</h2>
      <p>{say`Tell us what you hoped to find. We read these to choose what to build next.`}</p>
      <label>{say`Your words, change them if you like`}<textarea rows={2} required maxLength={300} value={typed ?? query} onInput={(event) => setTyped(event.currentTarget.value)} /><span class="meta">{say`It goes without your name. Leave out anything private.`}</span></label>
      <button class="primary" disabled={state === "sending"}>{say`Ask for this`}</button>
      {error && <Problem message={error} />}
    </form>
  );
}

/** The tools that fit what someone typed, and what to do when none does. `others` is what else the page found, such as episodes, or null while it looks. */
export function FoundTools({ query, matches, others = 0, onOpened, onWrong }: { query: string; matches: Matches; others?: number | null; onOpened: () => void; onWrong: () => void }) {
  const who = me.use();
  const [wrong, setWrong] = useState(false);
  const [locked, setLocked] = useState<ShownTool | null>(null);
  pins.use();
  useEffect(() => setWrong(false), [query]);
  const { tools: [best, ...rest], near, closed } = matches;
  const open = (tool: Placed) => {
    onOpened();
    if (tool.isLocked) setLocked(tool);
    else go(tool.to);
  };
  const all = sectionsFor(who).flatMap(({ tools }) => tools);
  const pinned = pinnedOf(all);
  // With every place taken, the last one makes room.
  const pin = (id: string) => pins.keep([id, ...pinned.filter((one) => one !== id)].slice(0, words.mostPinned));
  const foundAny = best !== undefined || closed !== null || others === null || others > 0;
  return (
    <>
      {best && !wrong && (
        <section class="offer found">
          <p class="meta">{say`This is the one, we think`}</p>
          <h2>{best.icon}<span>{best.name}</span>{best.isLocked && <Star />}</h2>
          <p>{words.about[best.id].line}</p>
          <p class="place">{rich`You'll always find it in ${<b>{say`Tools`}</b>}, under ${<b>{best.section}</b>}.`}</p>
          <div class="actions">
            <button class="primary" onClick={() => open(best)}>{say`Open it`}</button>
            {!best.isLocked && (pinned.includes(best.id) ? <span class="pinned" role="status"><Icon name="check" size={20} />{say`Pinned in Tools`}</span> : <button class="quiet" onClick={() => pin(best.id)}>{say`Pin it`}</button>)}
          </div>
        </section>
      )}
      {!wrong && rest.length > 0 && <section class="offer found list"><h2>{say`Or one of these`}</h2><ul class="rows">{rest.map((tool) => <Row key={tool.id} tool={tool} onOpen={open} />)}</ul></section>}
      {!best && closed && !wrong && (
        <section class="offer found"><h2>{closed.name}</h2><p>{say`We have this one, and it's for members.`}</p>{who === null && <button class="quiet" onClick={goSignIn}>{say`Sign in`}</button>}</section>
      )}
      {foundAny && !wrong ? others !== null && <button class="fold" onClick={() => { setWrong(true); onWrong(); }}>{say`None of these is what I meant`}</button> : <AskForIt key={query} query={query} />}
      {!best && near.length > 0 && <section class="offer found list"><h2>{say`These may help for now`}</h2><ul class="rows">{near.map((tool) => <Row key={tool.id} tool={tool} onOpen={open} />)}</ul></section>}
      {locked && <PreviewSheet tool={locked} onClose={() => setLocked(null)} />}
    </>
  );
}

/** Said wherever searches are counted, and only to people whose searches are. */
export function SearchNote() {
  const who = me.use();
  if (!brand.features.searchLog || !who?.ready || !who.switches.searches) return null;
  return <p class="meta foot">{say`We keep the words people search, never who searched. It shows us what to build and what is hard to find.`} <Link to="/messages-from-us">{say`Turn this off`}</Link></p>;
}

/** The box at the top of Tools. While nothing is asked for, it shows the page it is wrapped around. */
export function ToolSearch({ children }: { children: ComponentChildren }) {
  const who = me.use();
  const [query, setQuery] = useState("");
  const asked = query.trim().length > 1;
  const matches = matchesFor(asked ? query : "", who);
  const log = useSearchLog(query, asked && wordsThatMatter(query).length > 0 ? (matches.tools[0]?.id ?? matches.closed?.id ?? "") : null);
  const useful = examples.filter((one) => matchesFor(one, who).tools.length > 0);
  return (
    <>
      <div class="search tool-search" role="search">
        <label>{say`What are you looking for?`}<input type="search" value={query} maxLength={120} autocomplete="off" placeholder={say`Say it in your own words`} onInput={(event) => setQuery(event.currentTarget.value)} /></label>
        {!asked && useful.length > 0 && <Slide class="chips" label={say`For example`}>{useful.map((one) => <button key={one} type="button" class="chip" onClick={() => setQuery(one)}>{one}</button>)}</Slide>}
      </div>
      {asked ? <><FoundTools query={query} matches={matches} onOpened={log.opened} onWrong={log.wrong} /><SearchNote /></> : children}
    </>
  );
}
