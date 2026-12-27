/** The parts of the home page a listener can move or hide, in their usual order. The ids are saved, so don't rename them. */
export const HOME_PARTS = ["hijri", "keep", "opened", "recommended", "trending", "journey", "latest", "shows"] as const;
export type HomePart = (typeof HOME_PARTS)[number];
export interface HomeLayout { order: HomePart[]; hidden: HomePart[] }

const known = (list: unknown): HomePart[] => (Array.isArray(list) ? HOME_PARTS.filter((part) => list.includes(part)).sort((a, b) => list.indexOf(a) - list.indexOf(b)) : []);

/** Fills in what a saved layout leaves out, so a part added to the app later still appears. */
export function homeLayout(saved: unknown): HomeLayout {
  const { order, hidden } = (saved ?? {}) as Partial<Record<keyof HomeLayout, unknown>>;
  const chosen = known(order);
  // The date was added after people had arranged their pages. It starts at the top for them too, and they can move it.
  if (!chosen.includes("hijri")) chosen.unshift("hijri");
  return { order: [...chosen, ...HOME_PARTS.filter((part) => !chosen.includes(part))], hidden: known(hidden) };
}
