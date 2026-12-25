// The font pairings paying listeners can choose from. Everyone else gets --display and --body from theme.css.
// Each is fetched only when chosen. To add one, install its package from fontsource.org and copy a line.
export interface Pairing {
  /** Saved with the listener's account, so don't change it later. Small letters, numbers and dashes. */
  id: string;
  name: string;
  /** Headings, then everything else. */
  display: string;
  body: string;
  load: () => Promise<unknown>;
}

export const pairings: Pairing[] = [
  {
    id: "alexandria", name: "Alexandria", display: "Alexandria Variable", body: "Alexandria Variable",
    load: () => import("@fontsource-variable/alexandria/index.css"),
  },
  {
    id: "rubik", name: "Rubik and Figtree", display: "Rubik Variable", body: "Figtree Variable",
    load: () => Promise.all([import("@fontsource-variable/rubik/index.css"), import("@fontsource-variable/figtree/index.css")]),
  },
  {
    id: "baloo", name: "Baloo and Nunito", display: "Baloo Bhaijaan 2 Variable", body: "Nunito Variable",
    load: () => Promise.all([import("@fontsource-variable/baloo-bhaijaan-2/index.css"), import("@fontsource-variable/nunito/index.css")]),
  },
];
