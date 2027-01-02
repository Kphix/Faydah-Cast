import type { ComponentChildren } from "preact";
import { brand } from "../../brand/brand";
import type { ToolId } from "../../brand/tools";
import { fastsOwed, isEmpty, PRAYERS } from "../../shared/tracker";
import type { Me, PrayerCalendar } from "../../shared/types";
import { hasAlerts } from "./alerts";
import { DailyBell } from "./DailyReminders";
import { clockTime } from "./format";
import { levelOpen } from "./levels";
import { OwnBell } from "./ownReminders";
import { hasCalendar } from "./pages/calendar";
import { DeedsBell, isForToday, myDeeds } from "./pages/deeds";
import { AlertsBell } from "./PrayerAlerts";
import { say } from "./say";
import { Store, useApi } from "./state";
import { localDay } from "./tasbih";
import { tracker } from "./tracker";
import { Icon, TabIcon } from "./ui";
import { daily, tools as words, trivia as triviaWords } from "./wording";

export interface Tool {
  name: string;
  to: string;
  icon: ComponentChildren;
  isOn: boolean;
  /** The lowest level that can use it. Without one, it is for everyone. */
  tier?: string | null;
  /** For a tool that decides for itself who can open it, in place of everyone who pays. */
  opensFor?: (who: Me) => boolean;
  /** People below that level can still open it with a code from someone who has it. */
  takesCodes?: boolean;
  /** For those who can use it, where things stand now, in place of the line under its name. Shows nothing until there is something to say. */
  Now?: (props: { usual: string }) => ComponentChildren;
  /** For a tool with reminders, for those who can use it: the time that is set, or an invitation to set one. */
  Reminds?: () => ComponentChildren;
}

function NextBlock({ usual }: { usual: string }) {
  const { data } = useApi<PrayerCalendar>("/calendar");
  const next = data?.blocks.find(({ startsAt, isSkipped }) => !isSkipped && startsAt > Date.now());
  if (!next) return <>{usual}</>;
  return <>{next.slot === "jumuah" ? daily.calendar.jumuah : daily.prayer.names[next.slot]} {clockTime(new Date(next.startsAt), data!.plan!.timeZone)}</>;
}

function SolatToday({ usual }: { usual: string }) {
  const marks = tracker.use().solat[localDay(new Date())] ?? {};
  const prayed = PRAYERS.filter((prayer) => marks[prayer] && marks[prayer] !== "missed").length;
  return <>{prayed ? say`${prayed} of ${PRAYERS.length} today` : usual}</>;
}
function FastsLeft({ usual }: { usual: string }) {
  const { marked, before } = fastsOwed(tracker.use());
  return <>{marked.length + before ? say`${marked.length + before} to make up` : usual}</>;
}
/** Someone whose membership ended can still read, save and delete what they marked. */
const canOpenTrackers = (who: Me) => who.trackers || !isEmpty(tracker.get());

function DeedsToday({ usual }: { usual: string }) {
  const { data } = myDeeds.use();
  const day = localDay(new Date());
  const today = (data?.deeds ?? []).filter((deed) => isForToday(deed, day));
  return <>{today.length > 0 ? say`Today: ${today.filter(({ done }) => done.includes(day)).length} of ${today.length} done` : usual}</>;
}

const { prayerTimes, qibla, solatTracker, tasbih, adhkar, prayerPoints, dailyReminders, deeds, fastingTracker, hijri, trivia } = brand.features;
/** Every tool in the Tools tab. To add one, give it a place and a line in brand/tools.ts, then an entry here. */
const TOOLS: Record<ToolId, Tool> = {
  prayer: { name: daily.prayer.name, to: "/daily/prayer", icon: <Icon name="clock" size={26} />, isOn: prayerTimes, ...(hasAlerts && { Reminds: AlertsBell }) },
  qibla: { name: daily.qibla.name, to: "/daily/qibla", icon: <TabIcon name="qibla" size={26} />, isOn: qibla },
  calendar: { name: daily.calendar.name, to: "/daily/prayer/calendar", icon: <Icon name="work" size={26} />, isOn: hasCalendar, tier: brand.calendar.tier, Now: NextBlock },
  solat: { name: daily.solat.name, to: "/daily/solat", icon: <Icon name="check" size={26} />, isOn: solatTracker, tier: brand.trackers.tier, opensFor: canOpenTrackers, Now: SolatToday },
  tasbih: { name: daily.tasbih.name, to: "/daily/tasbih", icon: <Icon name="beads" size={26} />, isOn: tasbih, ...(dailyReminders && { Reminds: () => <DailyBell only={["tasbih", "salawat"]} /> }) },
  adhkar: { name: daily.adhkar.name, to: "/daily/adhkar", icon: <Icon name="book" size={26} />, isOn: adhkar, tier: brand.adhkar.tier, Reminds: () => <OwnBell kind="dhikr" /> },
  prayerPoints: { name: daily.prayerPoints.name, to: "/daily/prayer-points", icon: <Icon name="hands" size={26} />, isOn: prayerPoints, tier: brand.prayerPoints.tier, Reminds: () => <OwnBell kind="point" /> },
  deeds: { name: daily.deeds.name, to: "/daily/deeds", icon: <Icon name="seedling" size={26} />, isOn: deeds, tier: brand.deeds.tier, Now: DeedsToday, Reminds: DeedsBell },
  fasting: { name: daily.fasting.name, to: "/daily/fasting", icon: <Icon name="moon" size={26} />, isOn: fastingTracker, tier: brand.trackers.tier, opensFor: canOpenTrackers, Now: FastsLeft },
  hijri: { name: daily.hijri.name, to: "/daily/hijri", icon: <Icon name="calendar" size={26} />, isOn: hijri },
  convert: { name: daily.convert.name, to: "/daily/convert", icon: <Icon name="convert" size={26} />, isOn: hijri },
  trivia: { name: triviaWords.name, to: "/daily/trivia", icon: <Icon name="quiz" size={26} />, isOn: trivia, tier: brand.trivia.tier, takesCodes: true },
};
const opensFor = ({ tier, opensFor }: Tool, who: Me | null | undefined) => !tier || (!!who && (opensFor?.(who) ?? levelOpen(who, tier)));
export const hasTools = brand.features.dailyReminders || Object.values(TOOLS).some(({ isOn }) => isOn);

export interface ShownTool extends Tool { id: ToolId; isLocked: boolean }
/** The sections this person sees. Tools for members show to members, and to anyone who could become one. One that takes codes opens for everyone else signed in. */
export function sectionsFor(who: Me | null | undefined): { id: string; name: string; tools: ShownTool[] }[] {
  const shown = (id: ToolId): ShownTool[] => {
    const tool = TOOLS[id];
    const isForOthers = !opensFor(tool, who);
    if (!tool.isOn || (isForOthers && !who?.canBuy && !(who && tool.takesCodes))) return [];
    return [{ ...tool, id, isLocked: isForOthers && !!who?.canBuy }];
  };
  return words.sections.map(({ id, name, tools }) => ({ id, name, tools: tools.flatMap(shown) })).filter(({ tools }) => tools.length > 0);
}
/** Every tool that is switched on, whoever it is for, so a search never says one isn't here. */
export const allTools = () => words.sections.flatMap(({ name: section, tools }) => tools.filter((id) => TOOLS[id].isOn).map((id) => ({ id, name: TOOLS[id].name, to: TOOLS[id].to, section })));

/** A list kept on this device only. null until they change it. */
class Kept extends Store<string[] | null> {
  constructor(private key: string) {
    const kept = localStorage.getItem(key);
    super(kept ? (JSON.parse(kept) as string[]) : null);
  }
  keep(list: string[]) {
    localStorage.setItem(this.key, JSON.stringify(list));
    this.set(list);
  }
}
export const pins = new Kept("tools-pinned");
/** What is pinned now: their own choice, or the ones everyone starts with. */
export function pinnedOf(tools: ShownTool[]): string[] {
  const open = tools.filter(({ isLocked }) => !isLocked);
  return (pins.get() ?? words.pinned).filter((id) => open.some((tool) => tool.id === id)).slice(0, words.mostPinned);
}
/** The sections left open on the Tools page. */
export const opened = new Kept("tools-open");
