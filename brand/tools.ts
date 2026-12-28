// The Tools tab: the order of its sections, the tools in each, and the words beside them. Switch a tool on or off under `features`
// in brand.ts. One that is off leaves no gap, and a section with nothing in it goes. A tool's name comes from daily.ts.
const sections = [
  { id: "prayer", name: "Prayer", tools: ["prayer", "qibla", "calendar", "solat"] },
  { id: "remembrance", name: "Remembrance", tools: ["tasbih", "adhkar", "prayerPoints"] },
  { id: "growth", name: "Growth", tools: ["deeds", "fasting", "trivia"] },
  { id: "guides", name: "Calendar and guides", tools: ["hijri", "convert"] },
] as const;

export type ToolId = (typeof sections)[number]["tools"][number];
/** What someone sees when they tap a tool that is only for members. `sample` is made up. `at` is in minutes after midnight. */
export interface Preview { about: string; sample: { name: string; note?: string; at?: number; done: boolean }[] }

export const tools = {
  sections: sections as readonly { id: string; name: string; tools: readonly ToolId[] }[],
  /** Pinned for everyone until they choose their own. The first four that are open to someone are used. */
  pinned: ["solat", "tasbih", "qibla", "deeds", "hijri", "convert"] as ToolId[],
  mostPinned: 4,
  /** The short line under each name. A tool for members needs a preview too. */
  about: {
    prayer: { line: "Today's times where you are" },
    qibla: { line: "By camera or compass" },
    calendar: {
      line: "Keep time for prayer at work",
      preview: {
        about: "Put each prayer in your work calendar, and move it within its time. Colleagues see that you're busy.",
        sample: [{ name: "Dhuhr", at: 12 * 60 + 45, done: true }, { name: "Asr", at: 15 * 60 + 30, done: true }],
      },
    },
    solat: {
      line: "Mark each solat, keep your streak",
      preview: {
        about: "Mark each solat as you pray it, and watch the moon fill as your days add up.",
        sample: [{ name: "Fajr", note: "Prayed on time", done: true }, { name: "Dhuhr", note: "Prayed on time", done: true }, { name: "Asr", note: "Not yet", done: false }],
      },
    },
    tasbih: { line: "Count with beads" },
    adhkar: {
      line: "Your own, typed or in your voice",
      preview: {
        about: "Type a dhikr, say it in your own voice, or add a sound or a picture. It stays on your device, and you can set a reminder for each.",
        sample: [{ name: "Ayat al-Kursi", at: 7 * 60, done: true }, { name: "Before sleep", at: 22 * 60 + 30, done: false }],
      },
    },
    prayerPoints: {
      line: "What you want to ask Allah for",
      preview: {
        about: "Write down what you want to ask Allah for, and choose when to be reminded of each.",
        sample: [{ name: "Good health for my parents", at: 4 * 60 + 50, done: true }, { name: "Ease in my new work", at: 13 * 60 + 30, done: false }],
      },
    },
    deeds: {
      line: "Plan them, and tick them off",
      preview: {
        about: "Plan good deeds in your own words, be reminded at the time you choose, and see what you've done.",
        sample: [{ name: "Call family", at: 18 * 60 + 30, done: true }, { name: "Visit the sick", at: 16 * 60, done: false }, { name: "Give sadaqah", note: "Every Friday", done: false }],
      },
    },
    fasting: {
      line: "Ramadan, and fasts to make up",
      preview: {
        about: "Mark each day of Ramadan, and keep count of the fasts you still have to make up.",
        sample: [{ name: "Day 1", note: "Fasted", done: true }, { name: "Day 2", note: "Fasted", done: true }, { name: "Day 3", note: "Today", done: false }],
      },
    },
    hijri: { line: "Each month, and the days to come" },
    convert: { line: "Hijri to Gregorian, and back" },
    trivia: {
      line: "Challenge friends and family",
      preview: {
        about: "Test what you know, and challenge your friends or another family.",
        sample: [{ name: "Your family", note: "8 of 10", done: true }, { name: "The other family", note: "7 of 10", done: false }],
      },
    },
  } as Record<ToolId, { line: string; preview?: Preview }>,
  invite: "Join to open every tool here, and every members' episode.",
};
