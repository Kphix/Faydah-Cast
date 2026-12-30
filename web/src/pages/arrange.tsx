import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { HOME_PARTS, type HomeLayout, homeLayout, type HomePart } from "../../../shared/home";
import { api } from "../api";
import { say } from "../say";
import { me, refreshMe } from "../state";
import { Icon, Problem, useTitle } from "../ui";

export const homeParts: Record<HomePart, string> = {
  hijri: say`Islamic date`, keep: say`Keep listening`, kids: say`Kids stories`, opened: say`Opened for you`, recommended: say`Recommended for you`, trending: say`Trending this week`,
  journey: say`Your journey`, latest: say`Latest`, shows: say`Shows`,
};
const { recommended, trending, achievements, goal, hijri } = brand.features;
const isOn: Partial<Record<HomePart, boolean>> = { hijri, recommended, trending, journey: achievements || goal };

/** Where a listener chooses what comes first on their home page. */
export function ArrangePage() {
  useTitle(say`Your home page`);
  const { home, kids } = me.use()!;
  const [error, setError] = useState<string | null>(null);
  const parts = home.order.filter((part) => isOn[part] !== false && (part !== "kids" || kids !== null));

  const save = (layout: HomeLayout) => {
    setError(null);
    me.set({ ...me.get()!, home: layout });
    api("/me/home", { method: "PUT", body: layout }).catch((problem: Error) => { setError(problem.message); void refreshMe(); });
  };
  const move = (at: number, by: number) => {
    const order = [...parts];
    [order[at], order[at + by]] = [order[at + by]!, order[at]!];
    save(homeLayout({ order, hidden: home.hidden }));
  };
  const toggle = (part: HomePart) => save({ ...home, hidden: home.hidden.includes(part) ? home.hidden.filter((one) => one !== part) : [...home.hidden, part] });
  const isUsual = home.hidden.length === 0 && home.order.join() === HOME_PARTS.join();

  return (
    <div class="narrow">
      <h1>{say`Your home page`}</h1>
      <p>{say`Move what you use most to the top, and hide what you don't need. A part with nothing in it stays out of the way by itself.`}</p>
      <ul class="arrange">
        {parts.map((part, at) => {
          const isHidden = home.hidden.includes(part);
          const name = homeParts[part];
          return (
            <li key={part} class={isHidden ? "off" : undefined}>
              <span class="name">{name}</span>
              <button class="quiet" aria-label={isHidden ? say`Show ${name}` : say`Hide ${name}`} onClick={() => toggle(part)}>{isHidden ? say`Show` : say`Hide`}</button>
              <button class="round up" disabled={at === 0} aria-label={say`Move ${name} up`} onClick={() => move(at, -1)}><Icon name="down" /></button>
              <button class="round" disabled={at === parts.length - 1} aria-label={say`Move ${name} down`} onClick={() => move(at, 1)}><Icon name="down" /></button>
            </li>
          );
        })}
      </ul>
      {error && <Problem message={error} />}
      {!isUsual && <div class="actions"><button class="quiet" onClick={() => save(homeLayout(null))}>{say`Put it back as it was`}</button></div>}
    </div>
  );
}
