// The weekly message on the home page. In Manage, "Staying in touch" changes the order, the question and the thank-you.
// Whatever is changed there is shown as you wrote it, in every language.
export const weekly = {
  /** The turn it starts with. A week with nothing to say, such as no open question, goes to the next in line. */
  turn: ["rating", "question", "thanks", "news"] as WeeklyKind[],
  /** How long a message waits on the home page before it leaves by itself. */
  staysDays: 3,
  /** Days after joining before the first one. */
  settleInDays: 7,
  /** Days between messages, and between them for someone who closed the last two. */
  everyDays: 7,
  calmDays: 28,
  /** The hour it reaches the phone of someone without a good time of their own. */
  hour: 19,
  rating: {
    label: "Checking in with you",
    question: "How is Faydah Cast doing for you?",
    /** What each number of stars means, from one to five. */
    stars: ["It isn't working for me", "It needs a lot of work", "It's all right", "It's good", "I love it"],
  },
  thanks: {
    title: "We're grateful for you",
    body: "Jazakum Allahu khayran for spending your time with us.\n\nWe can't build everything, but we're committed to serving you as well as we can. We read what you tell us, and it shapes what we do next.\n\nMay Allah put barakah in your time.",
  },
  /** What a phone shows, for people who agreed to news. Sent by the server, in English for now. */
  notices: {
    rating: { title: "How are we doing?", body: "Tap to tell us, and what you'd like differently." },
    question: { title: "Help us shape the app", body: "We have one short question for you." },
    thanks: { title: "We're grateful for you", body: "A short message of thanks is waiting for you." },
    news: { title: "You said, we did", body: "See what changed because of what people told us." },
  } as Record<WeeklyKind, { title: string; body: string }>,
};
export type WeeklyKind = "rating" | "question" | "thanks" | "news";
