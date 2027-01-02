import type { Method } from "../shared/hijri";

type Lines = [title: string, under: string][];
/** `arabic` holds the same lines in the same order, for phones that use the app in Arabic. Without it they get the English. */
interface DailyKind { id: string; name: string; usually: string; opens: string; lines: Lines; arabic?: Lines }

// The tools people can use every day. Switch each one on or off under `features` in brand.ts, and set their order in tools.ts.
export const daily = {
  title: "Tools",
  tasbih: {
    name: "Tasbih",
    about: "Count with beads, up to a number you choose.",
    /** The first is chosen to begin with. An id is saved with people's counts, so don't change it later. */
    phrases: [
      { id: "subhanallah", arabic: "سبحان الله", name: "SubhanAllah" },
      { id: "alhamdulillah", arabic: "الحمد لله", name: "Alhamdulillah" },
      { id: "allahuakbar", arabic: "الله أكبر", name: "Allahu Akbar" },
      { id: "tahlil", arabic: "لا إله إلا الله", name: "La ilaha illa Allah" },
      { id: "istighfar", arabic: "أستغفر الله", name: "Astaghfirullah" },
      { id: "salawat", arabic: "اللهم صل على سيدنا محمد", name: "Salawat" },
    ],
    targets: [33, 100],
    done: "Complete. May it be accepted.",
  },
  prayer: {
    name: "Prayer times",
    about: "Today's times where you are.",
    names: { fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" },
    /** Used until someone picks another. One of the keys below. */
    method: "MuslimWorldLeague",
    methods: {
      MuslimWorldLeague: "Muslim World League", NorthAmerica: "Islamic Society of North America", MoonsightingCommittee: "Moonsighting Committee",
      Egyptian: "Egyptian General Authority", Karachi: "University of Islamic Sciences, Karachi", UmmAlQura: "Umm al-Qura, Makkah",
      Dubai: "Dubai", Kuwait: "Kuwait", Qatar: "Qatar", Singapore: "Singapore", Turkey: "Turkey (Diyanet)", Tehran: "Tehran",
    },
  },
  /** Prayer in the listener's own work calendar, for the level named under `calendar` in brand.ts. */
  calendar: {
    name: "Prayer in my calendar",
    about: "Keep time for prayer in your work calendar, so colleagues can see you're busy.",
    jumuah: "Jumu'ah",
    /** Asr blocks end this many minutes before sunset, to stay clear of the last part of its time. */
    asrStopsBeforeSunset: 20,
  },
  /** Alerts at prayer times, for the level named under `prayerAlerts` in brand.ts. */
  alerts: {
    name: "Adhan alerts",
    about: "Hear the adhan, or get a beep, a vibration or a silent note at each prayer.",
    /** What the notification says. */
    title: (prayer: string) => `It's time for ${prayer}`,
    rings: { off: "Off", adhan: "Adhan", beep: "Beep", vibrate: "Vibration", muted: "Muted" },
  },
  /** Marking each solat, and the days of Ramadan, for members. Everything marked stays on their own device. */
  solat: {
    name: "Solat tracker",
    about: "Mark each solat, and keep your streak.",
    /** Days in a row that earn a full moon. */
    milestones: [3, 7, 14, 30, 40, 100, 200, 354],
  },
  fasting: { name: "Fasting tracker", about: "Your days of Ramadan, and fasts to make up." },
  /** Reminders each listener can switch on, at a time they choose. The words take turns, a new pair each day: a title, then a line under it. */
  reminders: [
    { id: "morning", name: "Morning adhkar", usually: "07:00", opens: "/invocations", lines: [
      ["Time for your morning adhkar", "A few minutes to begin the day."],
      ["Begin with remembrance", "Your morning adhkar are waiting."],
      ["Listen to your morning adhkar today", "Start the day with a calm heart."],
    ] },
    { id: "evening", name: "Evening adhkar", usually: "17:30", opens: "/invocations", lines: [
      ["Time for your evening adhkar", "A few minutes to close the day."],
      ["Pause for remembrance", "Your evening adhkar are waiting."],
    ] },
    { id: "salawat", name: "Salawat", usually: "13:00", opens: "/daily/tasbih", lines: [
      ["Do your salawat today", "Take a quiet minute for the Prophet ﷺ."],
      ["Have you sent salawat today?", "Count your own on the tasbih."],
      ["Send your salawat", "A few now, and more when you can."],
    ] },
    { id: "tasbih", name: "Tasbih", usually: "20:30", opens: "/daily/tasbih", lines: [
      ["Time for your tasbih", "Your beads are ready when you are."],
      ["A quiet minute with your beads", "Tap to carry on counting."],
    ] },
    { id: "relief", name: "Relief Nudges", usually: "16:30", opens: "/", lines: [
      ["Long day? Try this", "Take two quiet minutes before you walk in the door."],
      ["Put one thing down", "Pick one task that can wait until tomorrow, and let it wait."],
      ["A small break for your eyes", "Leave your phone in another room for ten minutes."],
      ["Let your shoulders drop", "Breathe out slowly, three times."],
      ["Make room for your next prayer", "Find a quiet spot for it now, so you don't have to rush."],
      ["You don't have to carry it alone", "Send a short message to someone you trust."],
      ["A few minutes just for you", "Make a warm drink, and sit down while you have it."],
    ], arabic: [
      ["يوم طويل؟ جرّب هذا", "خذ دقيقتين من الهدوء قبل أن تدخل البيت."],
      ["ضع عنك شيئًا واحدًا", "اختر مهمة يمكنها الانتظار إلى الغد، ودعها تنتظر."],
      ["استراحة قصيرة لعينيك", "اترك هاتفك في غرفة أخرى عشر دقائق."],
      ["أرخِ كتفيك", "ازفر ببطء، ثلاث مرات."],
      ["أفسح وقتًا لصلاتك القادمة", "ابحث الآن عن مكان هادئ لها، حتى لا تستعجل."],
      ["لست مضطرًا إلى حمل ذلك وحدك", "أرسل رسالة قصيرة إلى شخص تثق به."],
      ["دقائق لك وحدك", "حضّر مشروبًا دافئًا، واجلس وأنت تشربه."],
    ] },
  ] as DailyKind[],
  /** Adhkar each person keeps for themselves: typed, recorded, or added as a sound or a picture. They stay on that person's device. */
  adhkar: {
    name: "My adhkar",
  },
  prayerPoints: {
    name: "Prayer points",
  },
  /** Good deeds people plan for themselves. One tap on an idea fills it in, and they can type anything else. */
  deeds: {
    name: "Good deeds",
    about: "Plan them, be reminded, and tick them off.",
    ideas: ["Visit the sick", "Visit family", "Call family", "Give sadaqah", "Help a neighbour", "Feed someone"],
  },
  hijri: {
    name: "Islamic calendar",
    about: "Today's Islamic date, each month, and the days to come.",
    /** Used until someone picks another. One of the keys below. */
    method: "ummAlQura" as Method,
    methods: {
      ummAlQura: { name: "Umm al-Qura, Saudi Arabia", about: "Saudi Arabia's official calendar." },
      global: { name: "One calendar for the world", about: "A month begins everywhere once the new moon could be seen from any land. The Fiqh Council of North America uses this rule. Turkey uses nearly the same one." },
      southeastAsia: { name: "Southeast Asia (MABIMS)", about: "A month begins once the new moon could be seen from Indonesia. Malaysia, Singapore and Brunei share the rule, but can be a day apart." },
      pattern: { name: "Fixed pattern", about: "Months of 30 and 29 days take turns, without checking the moon. Found in older books and tables, and often a day out." },
    } satisfies Record<Method, { name: string; about: string }>,
    /** Days marked in the calendar and counted down to on the home page, by the month's number and the date in it. */
    days: [
      { month: 1, date: 1, name: "Islamic New Year" },
      { month: 1, date: 10, name: "Ashura" },
      { month: 9, date: 1, name: "First day of Ramadan" },
      { month: 10, date: 1, name: "Eid al-Fitr" },
      { month: 12, date: 9, name: "Day of Arafah" },
      { month: 12, date: 10, name: "Eid al-Adha" },
    ],
  },
  convert: { name: "Date converter", about: "Turn a Hijri date into a Gregorian one, or the other way round." },
  /** The short quiz in the date converter. */
  age: {
    name: "How old are you in the Islamic calendar?",
    about: "Take a guess. The answer may surprise you.",
    guess: "How old do you think you are in Islamic years?",
    /** Follows the number. */
    answer: "in the Islamic calendar",
    why: "An Islamic year is about 11 days shorter, so everyone gains an extra year about every 32 and a half years.",
  },
  qibla: { name: "Qiblah", about: "See the direction of the Kaaba through your camera, or by compass." },
};
