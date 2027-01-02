// The trivia in the Tools tab. Who can play is `trivia` in brand.ts, and the questions to begin with are in triviaQuestions.ts and trivia/.
// Everything else about questions is on the Trivia page in Manage.
export const trivia = {
  name: "Trivia",
  about: "Test what you know, and challenge friends or another family.",
  /** An id is saved with questions, so don't change it later. The names can change. */
  topics: [
    { id: "basics", name: "The basics" },
    { id: "duas", name: "Everyday duas" },
    { id: "ramadan", name: "Ramadan and Eid" },
    { id: "surahs", name: "Surah names" },
    { id: "animals", name: "Animals in the Qur'an" },
    { id: "quran", name: "The Qur'an" },
    { id: "prophets", name: "Prophets" },
    { id: "seerah", name: "The Prophet's life ﷺ" },
    { id: "companions", name: "Companions" },
    { id: "worship", name: "Worship" },
    { id: "history", name: "Islamic history" },
    { id: "events", name: "Great events" },
    { id: "places", name: "Historic places" },
    { id: "fiqh", name: "Maliki fiqh" },
    { id: "hadith", name: "Hadith" },
    { id: "tajwid", name: "Tajwid" },
    { id: "character", name: "Good character" },
    { id: "closer", name: "Closer to Allah" },
    { id: "names", name: "The names of Allah" },
  ],
  /** From the simplest. The same goes for these ids. */
  levels: [{ id: "easy", name: "Easy" }, { id: "medium", name: "Medium" }, { id: "hard", name: "Hard" }],
  /** Words for a finished round, by how much was right. The first that fits is shown. */
  results: [
    { from: 0.9, line: "Masha'Allah, what a round." },
    { from: 0.6, line: "Well done. You know a lot." },
    { from: 0, line: "Every question teaches something." },
  ],
  /** Shown under the result of a round played alone. */
  closing: "A good place to stop for today.",
  /** Points, stars, shields and titles. Nothing here is worth money. Set `on` to false to hide it all and open every level. */
  rewards: {
    on: true,
    /** Points for a question the first time someone gets it right, by its level, and for getting it right again. */
    points: { easy: 10, medium: 20, hard: 30 } as Record<string, number>,
    again: 2,
    /** Extra points for right answers in a row, in one round. */
    inARow: [{ count: 3, points: 5 }, { count: 5, points: 10 }, { count: 10, points: 20 }],
    /** How much of a round has to be right for one, two and three stars. */
    stars: [0.5, 0.7, 0.9],
    /** Points needed to play a round at this level alone. Challenges and mixed rounds are always open. */
    opens: { medium: 100, hard: 300 } as Record<string, number>,
    /** How many different questions in a topic have to be right. */
    shields: [{ id: "bronze", name: "Bronze", from: 3 }, { id: "silver", name: "Silver", from: 6 }, { id: "gold", name: "Gold", from: 10 }],
    /** The title beside someone's points. */
    titles: [
      { from: 0, name: "Footprint" },
      { from: 100, name: "Dune" },
      { from: 300, name: "Oasis" },
      { from: 700, name: "Caravan" },
      { from: 1500, name: "Crescent" },
      { from: 3000, name: "Half Moon" },
      { from: 5000, name: "Full Moon" },
    ],
  },
};
