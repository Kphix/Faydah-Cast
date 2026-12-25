// What listeners read at the top of the home page. Edit freely: add, remove or reword any line.
// They see `hello` with their name if they gave one, then one compliment, then the question for that time.
// The compliment changes every day. None of them says that someone has prayed, because the app can't know.
export type TimeOfDay = "dawn" | "morning" | "afternoon" | "evening" | "night";

export const hello = "Assalamu Alaykoum";

export const greetings: Record<TimeOfDay, { question: string; compliments: string[] }> = {
  /** From first light to sunrise, worked out from the phone's time zone and the date. */
  dawn: {
    question: "How are you doing this early morning?",
    compliments: ["Welcome, Fajr Champion", "Good to see you, Dawn Seeker", "Up before the sun, Early Riser", "Peace to you, keeper of the quiet hour"],
  },
  /** Until noon. */
  morning: {
    question: "How are you doing this morning?",
    compliments: ["Welcome, Steadfast Blazer", "Good morning, Seeker of Khayr", "Ready to grow, Bright Heart", "Welcome back, Builder of Good Habits"],
  },
  /** Noon to 5 PM. */
  afternoon: {
    question: "How are you doing this afternoon?",
    compliments: ["Welcome, Patient Striver", "Good afternoon, Seeker of Knowledge", "Still going, Steadfast One", "A pause well spent, Thoughtful Friend"],
  },
  /** 5 to 9 PM. */
  evening: {
    question: "How are you doing this evening?",
    compliments: ["Good evening, Shukr Harvester", "Welcome back, Soulful Retainer", "You showed up, Faithful Learner", "Time to reflect, Sabr Explorer"],
  },
  /** 9 PM until first light. */
  night: {
    question: "How are you doing tonight?",
    compliments: ["Welcome, Night Achiever", "The quiet is yours, Silent Seeker", "Still learning, lamp in the dark", "Go gently, late-night Achiever"],
  },
};

/** Used instead of the lines above on one day of the week, from morning to 5 PM. Sunday is 0 and Friday is 5. Use null for none. */
export const specialDay: { weekday: number; compliments: string[] } | null = {
  weekday: 5,
  compliments: ["Jumu’ah Mubarak, Noble Friend", "Jumu’ah Mufeedah to you, beloved"],
};
