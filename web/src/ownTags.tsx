import { useState } from "preact/hooks";
import { fold } from "../../shared/fold";
import type { OwnTag } from "../../shared/types";
import { api } from "./api";
import { me, Store } from "./state";
import { Icon, Problem } from "./ui";
import { say } from "./say";

/** The listener's private tags on episodes and reflections. Nobody else can load them. */
export const ownTags = new Store<OwnTag[]>([]);

export async function refreshOwnTags(): Promise<void> {
  ownTags.set(me.get()?.ready ? await api<OwnTag[]>("/own-tags") : []);
}

export const tagsOn = (tags: OwnTag[], kind: "episodes" | "reflections", id: string): string[] =>
  tags.filter((tag) => (kind === "episodes" ? tag.episodeId : tag.reflectionId) === id).map((tag) => tag.name);

export const allNames = (tags: OwnTag[]): string[] => [...new Set(tags.map((tag) => tag.name))];

/** Shows the tags on one episode or reflection, and adds or removes them. */
export function OwnTags({ kind, id }: { kind: "episodes" | "reflections"; id: string }) {
  const tags = ownTags.use();
  const here = tagsOn(tags, kind, id);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = async (names: string[]) => {
    setError(null);
    try {
      ownTags.set(await api<OwnTag[]>(`/own-tags/${kind}/${id}`, { method: "PUT", body: { names } }));
      setName("");
      return true;
    } catch (problem) {
      setError((problem as Error).message);
      return false;
    }
  };
  const add = async (chosen: string) => {
    // Typing a tag they already use, in any spelling, joins the two up.
    const known = allNames(tags).find((each) => fold(each) === fold(chosen)) ?? chosen;
    if (await save([...here.filter((each) => each !== known), known])) setAdding(false);
  };
  const others = allNames(tags).filter((each) => !here.includes(each)).slice(0, 12);
  return (
    <div class="own-tags">
      <div class="chips">
        {here.map((each) => <button key={each} type="button" class="chip" aria-label={say`Remove tag ${each}`} onClick={() => save(here.filter((other) => other !== each))}>{each}<Icon name="close" size={16} /></button>)}
        {!adding && <button type="button" class="chip" onClick={() => setAdding(true)}><Icon name="tag" size={18} />{say`Add a tag`}</button>}
      </div>
      {adding && (
        <form class="inline" onSubmit={(event) => { event.preventDefault(); void add(name.trim()); }}>
          <label>{say`Your own tag`}<input required maxLength={30} value={name} onInput={(event) => setName(event.currentTarget.value)} /></label>
          <button class="primary">{say`Add`}</button>
          <button type="button" class="quiet" onClick={() => { setAdding(false); setName(""); setError(null); }}>{say`Cancel`}</button>
          {others.length > 0 && <div class="chips">{others.map((each) => <button key={each} type="button" class="chip" onClick={() => add(each)}>{each}</button>)}</div>}
          <span class="meta">{say`Only you can see your tags.`}</span>
        </form>
      )}
      {error && <Problem message={error} />}
    </div>
  );
}
