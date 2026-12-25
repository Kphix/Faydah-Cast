// A few warm words when someone finishes something. The lines take turns, in this order.
// The owner approved these words on 25 December 2026. Empty a list to say nothing at that moment.
export const encouragement = {
  /** Said first, each time. */
  opens: "مَا شَاءَ اللَّهُ",
  lines: {
    /** After a tasbih count, or a dhikr or adhkar session. */
    dhikr: [
      "Shaitan is far away from you, bi idhnillah.",
      "May Allah accept it from you, again and again.",
      "You just protected yourself, bi idhnillah.",
      "May Allah keep Shaitan far away from you.",
      "You just sought Allah's blessing.",
      "May Allah protect you through it.",
      "You did it again.",
      "May Allah bless you for seeking Him.",
    ],
    /** After an episode, or a goal they set themselves. */
    done: ["You did it again.", "Small and steady. That's how it grows.", "One more good thing in your day."],
  },
  /** Said last, each time. */
  closes: "Come back again tomorrow.",
};
