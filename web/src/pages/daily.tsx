import { useEffect } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { daily } from "../wording";
import { DailyBell, DailyReminders } from "../DailyReminders";
import { DAY } from "../../../shared/hijri";
import { clockTime, fullDay, hijri } from "../format";
import { dateOf, method, shift, useToday } from "../hijri";
import { readChoice } from "../prayer";
import { Link } from "../router";
import { OwnBell } from "../ownReminders";
import { me } from "../state";
import { Icon, TabIcon, useTitle } from "../ui";
import { until, usePrayers } from "./prayer";
import { say } from "../say";

function NextPrayer() {
  const { now, today, next } = usePrayers(readChoice());
  const { names, about, name } = daily.prayer;
  return (
    <Link to="/daily/prayer" class="today" aria-label={next ? say`${names[next.name]} at ${clockTime(next.at)}. See all prayer times` : name}>
      {next ? <><span class="meta">{say`Next prayer, in ${until(next.at.getTime() - now.getTime())}`}</span><strong>{names[next.name]} {clockTime(next.at)}</strong></> : <><strong>{name}</strong><span class="meta">{about}</span></>}
      {today.length > 0 && <div class="strip">{today.map(({ name, at }) => <span key={name} aria-current={at.getTime() === next?.at.getTime() ? "true" : undefined}>{names[name]}<b>{clockTime(at).replace(/\s?[AP]M$/i, "")}</b></span>)}</div>}
    </Link>
  );
}

/** For everyone when it needs no level, and otherwise for members and anyone who could become one. */
const isFor = (tier: string | null, who: ReturnType<typeof me.get>) => tier === null || !!(who?.paying || who?.canBuy);

export function DailyPage() {
  useTitle(daily.title);
  const who = me.use();
  const { tasbih, prayerTimes, qibla, dailyReminders, adhkar, prayerPoints, hijri: hasHijri } = brand.features;
  const wantsReminders = new URLSearchParams(location.search).get("at") === "reminders";
  useEffect(() => { if (wantsReminders) document.getElementById("reminders")?.scrollIntoView(); }, [wantsReminders]);
  const [today, ahead, by] = [useToday(), shift.use(), method.use()];
  return (
    <>
      <h1>{say`Today`}</h1>
      <p class="meta">
        {fullDay(dateOf(today))}
        {hasHijri && ` · ${hijri(today + ahead * DAY, by)}`}
      </p>
      {prayerTimes && <NextPrayer />}
      <ul class="tiles">
        {tasbih && <li><Icon name="beads" size={28} /><Link to="/daily/tasbih" class="name">{daily.tasbih.name}</Link><p class="meta">{daily.tasbih.about}</p>{dailyReminders && <DailyBell only={["tasbih", "salawat"]} />}</li>}
        {adhkar && isFor(brand.adhkar.tier, who) && <li><Icon name="book" size={28} /><Link to="/daily/adhkar" class="name">{daily.adhkar.name}</Link><p class="meta">{daily.adhkar.about}</p><OwnBell kind="dhikr" /></li>}
        {prayerPoints && isFor(brand.prayerPoints.tier, who) && <li><Icon name="hands" size={28} /><Link to="/daily/prayer-points" class="name">{daily.prayerPoints.name}</Link><p class="meta">{daily.prayerPoints.about}</p><OwnBell kind="point" /></li>}
        {qibla && <li><TabIcon name="qibla" /><Link to="/daily/qibla" class="name">{daily.qibla.name}</Link><p class="meta">{daily.qibla.about}</p></li>}
        {hasHijri && <li><Icon name="calendar" size={28} /><Link to="/daily/hijri" class="name">{daily.hijri.name}</Link><p class="meta">{daily.hijri.about}</p></li>}
        {hasHijri && <li><Icon name="convert" size={28} /><Link to="/daily/convert" class="name">{daily.convert.name}</Link><p class="meta">{daily.convert.about}</p></li>}
      </ul>
      {dailyReminders && <section id="reminders"><h2>{say`Daily reminders`}</h2><p class="meta">{say`Tick one to switch it on, and tap its time to change it.`}</p><DailyReminders /></section>}
    </>
  );
}
