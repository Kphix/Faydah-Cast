// What listeners read at the top of the home page. Edit freely: add, remove or reword any line.
// They see `hello` with their name if they gave one, then one compliment, then the question for that time.
// The compliment changes every day. None of them says that someone has prayed, because the app can't know.
export type TimeOfDay = "dawn" | "morning" | "afternoon" | "evening" | "night";

export const hello = "Assalamu alaikum";

export const greetings: Record<TimeOfDay, { question: string; compliments: string[] }> = {
  /** From first light to sunrise, worked out from the phone's time zone and the date. */
  dawn: {
    question: "How are you doing this early morning?",
    compliments: ["Welcome, Fajr champion", "Good to see you, dawn seeker", "Up before the sun, early riser", "Peace to you, keeper of the quiet hour"],
  },
  /** Until noon. */
  morning: {
    question: "How are you doing this morning?",
    compliments: ["Welcome, steadfast blazer", "Good morning, seeker of benefit", "Ready to grow, bright heart", "Welcome back, builder of good habits"],
  },
  /** Noon to 5 PM. */
  afternoon: {
    question: "How are you doing this afternoon?",
    compliments: ["Welcome, patient striver", "Good afternoon, seeker of knowledge", "Still going, steadfast one", "A pause well spent, thoughtful one"],
  },
  /** 5 to 9 PM. */
  evening: {
    question: "How are you doing this evening?",
    compliments: ["Good evening, grateful heart", "Welcome back, gentle soul", "You showed up, faithful learner", "Time to reflect, steady one"],
  },
  /** 9 PM until first light. */
  night: {
    question: "How are you doing tonight?",
    compliments: ["Welcome, night achiever", "The quiet is yours, night seeker", "Still learning, lamp in the dark", "Go gently, late-night striver"],
  },
};

/** Used instead of the lines above on one day of the week, from morning to 5 PM. Sunday is 0 and Friday is 5. Use null for none. */
export const specialDay: { weekday: number; compliments: string[] } | null = {
  weekday: 5,
  compliments: ["Jumu’ah mubarak, noble one", "A blessed Friday to you, seeker"],
};
