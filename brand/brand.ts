// Everything about this copy of the app that isn't a colour (theme.css), the logo (logo.svg, icon.svg) or a secret.
// The app, its emails, its page titles and the name on people's phones all read from here.
export const brand = {
  name: "Faydah Cast",
  /** Shown under the icon on a phone. Keep it to about 12 characters. */
  shortName: "Faydah",
  language: "en",
  /** The logo's colour on light and dark backgrounds. Its shape is logo.svg, which has no background of its own. */
  logo: { light: "#16b2ff", dark: "#cdb166" },
  /** What everyone sees until they choose: "night", "day", "read", "sun" (day until sunset) or "device" (follows their phone). */
  startingMode: "night" as "night" | "day" | "read" | "sun" | "device",
  /** The section for audio people repeat. In Manage, tick a show to put it here. A copy could call it "Drills" or "Meditations". */
  invocations: { title: "Dhikr", hint: "Tap one to play it its usual number of times, or choose how long to repeat." },
  /** The choices offered for repeating. Listeners can also type their own number. */
  repeat: { times: [3, 7, 33, 100], minutes: [5, 10, 15, 30, 60] },
  /**
   * The levels of paid access, lowest first. Each includes everything in the ones before it.
   * An id is saved with people's access, so don't change it later. The names can change, in arabic.ts too.
   * Nobody is offered a level until you give it a price in Manage, under Payments.
   */
  tiers: [{ id: "member", name: "Member" }, { id: "premium", name: "Premium" }],
  /**
   * What prices are in, as a three-letter code. `live` allows real payments: until it is true the app only accepts a Stripe test key,
   * and only the testers you name in Manage can buy. Before turning it on, settle sales tax.
   * `refundDays` is how many working days you take to send someone's money back once they ask. It is shown wherever people pay.
   */
  payments: { currency: "cad", live: false, refundDays: 3 },
  /** The lowest level, from `tiers`, that can put prayer in a work calendar. Name a higher one here if you add it. */
  calendar: { tier: "member" },
  /** The lowest level that can keep their own adhkar, and the lowest that can write prayer points. null opens one to everyone who signs in. */
  adhkar: { tier: "member" as string | null },
  prayerPoints: { tier: "member" as string | null },
  /**
   * The lowest level, from `tiers`, that can play trivia and start challenges. Anyone else can play `freeGames`
   * challenges in all, when someone gives them a code. Use 0 to keep every game for members.
   * `round` is how many questions are in a round.
   */
  trivia: { tier: "member", freeGames: 3, round: 10 },
  /**
   * Live classes: the lowest level that can join one, and the longest message a listener can type.
   * A class ends by itself if you lose your connection for `endsAfterMinutes`.
   */
  live: { tier: "premium", longestMessage: 300, endsAfterMinutes: 20 },
  /** The lowest level that can have the adhan, a beep or a vibration at prayer times. */
  prayerAlerts: { tier: "member" },
  /** The lowest level that can mark in the solat and fasting trackers. */
  trackers: { tier: "member" },
  /** The lowest level that can plan and track good deeds. */
  deeds: { tier: "member" },
  /**
   * Stories for children. An id is saved with each story, so don't change it later. The names can change.
   * Between `night` hours, by the phone's clock, the space opens in its dark bedtime view for parents who leave that on.
   */
  kids: { groups: [{ id: "5-8", name: "Ages 5 to 8" }, { id: "9-12", name: "Ages 9 to 12" }], night: { from: 19, until: 5 } },
  /** Notifications you write wait for the morning if it is between these hours where the listener is. Reminders and replies to questions don't wait. */
  quietHours: { from: 22, until: 6 },
  /** Shown to visitors who haven't signed in. */
  welcome: "Sign in with your email to hear the free episodes.",
  /** The legal name and contact address in the privacy notice. Both are needed before launch. */
  businessName: "",
  contactEmail: "ask@mymuslim360.com",
  /**
   * How many reflections a free listener can write in total, on free episodes. Paying listeners have no limit.
   * Use 0 to keep reflections for paying listeners only. Anyone who has some can always read and delete them.
   */
  freeReflections: 10,
  /** One tap fills these in when you answer a listener. You can change the words before sending. */
  quickReplies: ["Jazakallahu khayran for your message.", "Yes, it's coming soon in shaa Allah."],
  /** The most often a free listener sees the upgrade invitation, and how long it stays away once closed. */
  invites: { perWeek: 2, restDays: 3 },
  /** Sent once to someone who hasn't opened the app for this many days, if something is new and they agreed to news. Use 0 days to turn it off. */
  away: {
    days: 3,
    title: "New since you were last here",
    one: (title: string) => `${title}. Tap to see it.`,
    more: (title: string, others: number) => `${title}, and ${others} more. Tap to see them.`,
  },
  /** The listener's floating goal opens by itself for someone who has been away this many days. */
  goalOpensAfterDays: 3,
  features: {
    /** Lets everyone choose Arabic. While this is off, only the owner sees the choice, to check the wording in arabic.ts. */
    arabic: true,
    /** Asks new listeners whether their listening may shape the offers they get. */
    targeting: true,
    /** The welcome at the top of the home page. Its words are in greetings.ts. */
    greetings: true,
    /** Unheard episodes from the shows each listener plays and favourites most. */
    recommended: true,
    /** The past week's most played episodes. Hidden until enough people are listening. */
    trending: true,
    reminders: true,
    /** Tools in the Tools tab. Their words are in daily.ts. With every one off, the tab goes. */
    tasbih: true,
    prayerTimes: true,
    qibla: true,
    /** Shows the Qiblah through the phone's camera, open to every listener. It needs qibla. */
    qiblaCamera: true,
    /** The Islamic calendar, today's Islamic date on the home page, and the date converter. Open to everyone. */
    hijri: true,
    /** Puts prayer in the listener's work calendar, at times they can move. It needs prayerTimes. Its words are in daily.ts. */
    prayerCalendar: true,
    /** Questions to answer alone, against friends, or family against family. Its words are in trivia.ts. */
    trivia: true,
    /** Alerts at prayer times. It needs prayerTimes. The words are in daily.ts and the recordings in adhans.ts. */
    prayerAlerts: true,
    /** Marks each solat with a streak, for members. Its words are in daily.ts. */
    solatTracker: true,
    /** Marks the fasts of Ramadan and the ones to make up, for members. */
    fastingTracker: true,
    /** Lets sisters record when menses start and end, which pauses both trackers. Each switches it on for herself. */
    menstruationMode: true,
    /** Morning adhkar, evening adhkar, salawat and tasbih reminders, in the Tools tab. */
    dailyReminders: true,
    /** Adhkar people type, record or add themselves, kept on their own device. In the Tools tab. Words in daily.ts. */
    adhkar: true,
    /** Things people want to ask for in their du'a, each with a reminder. In the Tools tab. Words in daily.ts. */
    prayerPoints: true,
    /** Good deeds members plan, are reminded of and tick off, in the Tools tab. The words are in daily.ts. */
    deeds: true,
    /** A goal listeners type for themselves. It floats above every page, and shrinks to an olive seed. */
    goal: true,
    /** What each listener has done so far, on their home page. */
    achievements: true,
    /** Private notes in the Library, with comments underneath. */
    ownNotes: true,
    /** A locked space of stories for children, opened from the home page. While this is off, only the owner sees it, to try it before its turn. */
    kidsStories: false,
    /** Classes you give live by voice, where listeners can type to you. While this is off, only the owner can join one, to try it before its turn. */
    liveClasses: false,
    feedback: true,
    /** Finds a tool from someone's own words, in the Tools tab and behind the search button. Its words are in finding.ts. */
    toolSearch: true,
    /** Keeps the words people search for, never who searched, to learn what to build. Each listener can turn it off. */
    searchLog: true,
    /** One message a week on the home page: a check-in, a question, a thank you, or what changed. Its words are in weekly.ts. */
    weekly: true,
    /** Lets listeners ask you questions privately, and get your reply in the app. */
    questions: true,
    /** Lets free listeners write reflections, up to the number above. Only those who could pay for more see this. */
    freeReflections: true,
    /** Invites free listeners to upgrade, as often as `invites` allows. Only those who can pay see it. */
    upgradeInvite: true,
  },
};
