// The Daily tab: tools people can use every day. Switch each one on or off under `features` in brand.ts.
export const daily = {
  title: "Daily",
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
  qibla: { name: "Qibla", about: "The direction of the Kaaba from where you are." },
};
