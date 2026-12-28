// "Set a time", on every episode: listeners choose when they want to hear it, and are reminded then.
export const listenTimes = {
  /** Who can use it: "free" for everyone, or the id of the lowest level that can, from `tiers` in brand.ts. */
  tier: "free" as string,
  /**
   * The parts of the day offered. Each fills in a time, which the listener can change. An id is saved with the reminder, so don't rename it.
   * `notice` is the line under the episode's title in the notification.
   */
  moments: [
    { id: "commute", name: "On my way to work", usually: "08:00", notice: "Something to listen to on your way to work." },
    { id: "break", name: "On my break", usually: "12:30", notice: "Something to listen to on your break." },
    { id: "evening", name: "In the evening", usually: "20:00", notice: "Something to listen to this evening." },
    { id: "sleep", name: "Before I sleep", usually: "22:00", notice: "Something to listen to before you sleep." },
  ],
  /** The same line, when they chose their own time. */
  notice: "It's the time you set to listen.",
};
