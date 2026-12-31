import type { ToolId } from "./tools";

// How people find a tool by describing it. Add the everyday words someone might use, in either language. A tool's own name always counts.
export const finding = {
  /** Offered under the empty search box. */
  examples: ["Count my dhikr", "Fasts I missed", "When is Ramadan?", "Which way to face"],
  words: {
    prayer: "time times when prayer pray salah salat solat namaz fajr sunrise dhuhr zuhr asr maghrib isha today adhan azan athan call alert alarm sound beep وقت أوقات مواقيت متى صلاة الصلاة أصلي الفجر الشروق الظهر العصر المغرب العشاء أذان الأذان تنبيه منبه",
    qibla: "qiblah qibla kaaba kabah makkah mecca direction way face facing compass قبلة القبلة الكعبة مكة اتجاه بوصلة أين",
    calendar: "work job calendar meeting meetings google outlook colleagues busy office schedule عمل العمل تقويم اجتماع اجتماعات زملاء مشغول دوام",
    solat: "track tracker prayed missed streak log mark solat salah salat prayer prayers qada habit متابعة تتبع صليت فاتتني فاتني قضاء صلاة الصلاة سجل",
    tasbih: "count counter counting beads bead tasbih tasbeeh misbaha dhikr zikr subhanallah repeat number clicker عداد عد أعد سبحة مسبحة تسبيح ذكر سبحان استغفار",
    adhkar: "adhkar dhikr zikr azkar record voice own save sleep morning evening أذكار ذكر تسجيل صوتي صباح مساء نوم",
    prayerPoints: "dua duas ask list points request requests supplication write remember دعاء أدعية أدعو حاجات قائمة أكتب",
    deeds: "good deeds deed sadaqah charity kindness plan planner habit visit sick khayr خير أعمال صدقة حسنات أخطط زيارة",
    fasting: "fast fasts fasting ramadan qada missed make up owe owed days sawm siyam صيام صوم أصوم رمضان قضاء أيام أفطرت",
    trivia: "quiz trivia game games play family friends challenge questions learn knowledge test لعبة ألعاب مسابقة أسئلة تحدي عائلة أصدقاء معلومات",
    hijri: "islamic hijri calendar month months eid ashura arafah ramadan date moon today when تقويم هجري شهر عيد عاشوراء عرفة رمضان تاريخ اليوم متى",
    convert: "convert converter birthday birth date hijri gregorian change age تحويل ميلاد ميلادي هجري تاريخ عمر",
  } satisfies Record<ToolId, string> as Record<ToolId, string>,
  /** Words too common to say what someone wants. */
  skip: "a an the i im me my we our to for of in on at is it and or with that this can do does did how much many want need find show something somewhere some thing help please while what where which when am are be you your near nearby around walk get have has not dont no tool app أن من في على إلى عن هل كيف ماذا ما أين متى أريد أحتاج أبحث شيء لي أنا هذا هذه مع أو و قريب مني أقرب",
  /**
   * Things people may ask for that the app doesn't have. Searches with any of these words are counted together under the name,
   * which only the owner sees. `tools` may help in the meantime. Take one out once it is built.
   */
  ideas: [
    { name: "A mosque nearby", words: "mosque mosques masjid masajid jumuah jumaah jummah jumah congregation iqamah iqama مسجد مساجد جامع الجمعة جمعة إقامة", tools: ["prayer", "qibla"] },
    { name: "Zakat calculator", words: "zakat zakah zakaat nisab زكاة الزكاة نصاب", tools: ["deeds"] },
    { name: "Reading the Qur'an", words: "quran quraan koran surah surahs juz ayah khatm khatmah القرآن قرآن سورة جزء آية ختمة", tools: ["adhkar"] },
    { name: "Halal food nearby", words: "halal restaurant restaurants food حلال مطعم مطاعم", tools: [] },
  ] as { name: string; words: string; tools: ToolId[] }[],
};
