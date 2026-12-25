import { brand } from "../../../brand/brand";
import { daily } from "../../../brand/daily";
import { DailyReminders } from "../DailyReminders";
import { clockTime } from "../format";
import { readChoice } from "../prayer";
import { Link } from "../router";
import { Icon, TabIcon, useTitle } from "../ui";
import { until, usePrayers } from "./prayer";

function NextPrayer() {
  const { now, today, next } = usePrayers(readChoice());
  const { names, about, name } = daily.prayer;
  return (
    <Link to="/daily/prayer" class="today" aria-label={next ? `${names[next.name]} at ${clockTime(next.at)}. See all prayer times` : name}>
      {next ? <><span class="meta">Next prayer, in {until(next.at.getTime() - now.getTime())}</span><strong>{names[next.name]} {clockTime(next.at)}</strong></> : <><strong>{name}</strong><span class="meta">{about}</span></>}
      {today.length > 0 && <div class="strip">{today.map(({ name, at }) => <span key={name} aria-current={at.getTime() === next?.at.getTime() ? "true" : undefined}>{names[name]}<b>{clockTime(at).replace(/\s?[AP]M$/i, "")}</b></span>)}</div>}
    </Link>
  );
}

export function DailyPage() {
  useTitle(daily.title);
  const { tasbih, prayerTimes, qibla, dailyReminders } = brand.features;
  const today = new Date();
  return (
    <>
      <h1>Today</h1>
      <p class="meta">
        {today.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
        {prayerTimes && ` · ${today.toLocaleDateString(undefined, { calendar: "islamic-umalqura", day: "numeric", month: "long", year: "numeric" })}`}
      </p>
      {prayerTimes && <NextPrayer />}
      <ul class="tiles">
        {tasbih && <li><Icon name="beads" size={28} /><Link to="/daily/tasbih" class="name">{daily.tasbih.name}</Link><p class="meta">{daily.tasbih.about}</p></li>}
        {qibla && <li><TabIcon name="qibla" /><Link to="/daily/qibla" class="name">{daily.qibla.name}</Link><p class="meta">{daily.qibla.about}</p></li>}
      </ul>
      {dailyReminders && <section><h2>Daily reminders</h2><DailyReminders /></section>}
    </>
  );
}
