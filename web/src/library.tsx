import type { Episode, Library } from "../../shared/types";
import { api } from "./api";
import { goSignIn } from "./router";
import { me, Store } from "./state";
import { Icon } from "./ui";
import { say } from "./say";

const EMPTY: Library = { history: [], favourites: [], saved: [], reminders: [], recommended: [], opened: [] };

/** Everything this listener has kept, shared by every page and the player. */
export const library = new Store<Library>(EMPTY);

export async function refreshLibrary(): Promise<void> {
  library.set(me.get()?.ready ? await api<Library>("/library") : EMPTY);
}

const MARKS = {
  favourites: { icon: "heart", off: say`Favourite`, on: say`Favourited` },
  saved: { icon: "bookmark", off: say`Save for later`, on: say`Saved for later` },
} as const;

export function MarkButton({ list, episode, iconOnly = false, onProblem }: { list: keyof typeof MARKS; episode: Episode; iconOnly?: boolean; onProblem?: (message: string | null) => void }) {
  const mine = library.use();
  const { icon, off, on } = MARKS[list];
  const marked = mine[list].some((item) => item.id === episode.id);
  const toggle = async () => {
    if (!me.get()?.ready) return goSignIn();
    onProblem?.(null);
    // Show the change at once. The refresh afterwards puts it right if it didn't go through.
    const rest = library.get()[list].filter((item) => item.id !== episode.id);
    library.set({ ...library.get(), [list]: marked ? rest : [{ ...episode, progress: null }, ...rest] });
    try {
      await api(`/${list}/${episode.id}`, { method: marked ? "DELETE" : "PUT" });
    } catch (problem) {
      onProblem?.((problem as Error).message);
    }
    await refreshLibrary().catch((problem) => console.warn("Library not refreshed:", problem));
  };
  return (
    <button class={`mark ${iconOnly ? "round" : "quiet"}`} aria-pressed={marked} aria-label={iconOnly ? off : undefined} onClick={toggle}>
      <Icon name={icon} size={iconOnly ? 26 : 20} />{!iconOnly && (marked ? on : off)}
    </button>
  );
}
