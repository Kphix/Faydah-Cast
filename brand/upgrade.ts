// The invitation free listeners see now and then, as often as `invites` in brand.ts allows. Everything in it must be true, so the app shows one
// only when its facts are real, fills in the real titles and numbers, and shows nothing when none applies.
export type InviteFacts =
  | { kind: "becomingPaid"; title: string; paidFrom: number }
  | { kind: "newEpisodes"; titles: string[] }
  | { kind: "fewLeft"; left: number; written: number };

interface Words { headline: string; body: string }

export const upgrade = {
  /** A free episode becomes one for members within seven days. */
  becomingPaid: (title: string, lastDay: string): Words => ({
    headline: `This one is free until ${lastDay}`,
    body: `After that, ${title} is for members. Listen now, or join and keep it in your library.`,
  }),
  /** Members' episodes came out in the past seven days. Up to two titles are named. */
  newEpisodes: (titles: string[]): Words => ({
    headline: "New this week, and waiting for you",
    body: `${titles.slice(0, 2).join(" and ")} ${titles.length === 1 ? "is" : "are"} out now for members. Join to hear ${titles.length === 1 ? "it" : "them"} this week.`,
  }),
  /** They have one to three free reflections left. */
  fewLeft: (left: number, written: number): Words => ({
    headline: `You have ${left} free ${left === 1 ? "reflection" : "reflections"} left`,
    body: `You’ve written ${written} so far. Don’t let the next moment pass without writing it down. Members have no limit.`,
  }),
  /** Shown in the player, not as a pop-up, when they try to add one more than the limit. */
  limitReached: (limit: number): Words => ({
    headline: `You’ve used your ${limit} free reflections`,
    body: "They’re yours to keep, read and edit. To add this moment too, join as a member.",
  }),
  accept: "See membership",
  close: "Not now",
};
