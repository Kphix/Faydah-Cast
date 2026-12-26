// What a member reads when they think about leaving, and the one invitation to come back. Cancelling always works, whatever
// they answer here, so nothing below may make it sound harder than it is. Everything in it must be true.

export interface Reason { id: string; name: string; answer: string; /** A page that helps, if there is one. */ link?: { opens: string; name: string } }

export const leaving = {
  /** The ids are saved with each answer, so keep an id when you change its words. */
  reasons: [
    { id: "price", name: "It costs too much", answer: "We understand. Tell us what would feel fair to you. The free episodes stay open to you either way." },
    { id: "time", name: "I don't have time to listen", answer: "Even a few minutes count. You can save episodes for later, and ask to be reminded at a time that suits you.", link: { opens: "/library", name: "Open your library" } },
    { id: "content", name: "I'm not finding what I want", answer: "What would you like to hear? Tell us below, because it helps us choose what to record next." },
    { id: "problem", name: "Something isn't working", answer: "We're sorry about that. Tell us what went wrong, so we can look into it." },
    { id: "done", name: "I've heard what I came for", answer: "We're glad it was useful. If there is a topic you'd come back for, tell us below." },
    { id: "break", name: "I'm taking a break", answer: "Your place in each episode, your favourites and your reflections will be here when you come back." },
    { id: "other", name: "Something else", answer: "Tell us in your own words, if you'd like to. We read every answer." },
  ] as Reason[],
  /** The invitation to come back is shown once, this many days after someone cancels. Use 0 to turn it off. */
  comeBackAfterDays: 3,
  /** The same invitation as a notification, only for people who agreed to offers. */
  notification: {
    open: (day: string) => ({ title: "Would you like to keep your membership?", body: `It stays open until ${day}. One tap keeps it going.` }),
    ended: { title: "You're welcome back any time", body: "Your place and your reflections are still here." },
  },
};
