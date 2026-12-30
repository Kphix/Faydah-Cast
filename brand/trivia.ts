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
};
