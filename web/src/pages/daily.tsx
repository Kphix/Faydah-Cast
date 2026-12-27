import { brand } from "../../../brand/brand";
import { daily, trivia } from "../wording";
import { DailyReminders } from "../DailyReminders";
import { DAY } from "../../../shared/hijri";
import { clockTime, fullDay, hijri } from "../format";
import { dateOf, method, shift, useToday } from "../hijri";
import { readChoice } from "../prayer";
import { Link } from "../router";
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

export function DailyPage() {
  useTitle(daily.title);
  const { tasbih, prayerTimes, qibla, dailyReminders, hijri: hasHijri, trivia: hasTrivia } = brand.features;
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
        {tasbih && <li><Icon name="beads" size={28} /><Link to="/daily/tasbih" class="name">{daily.tasbih.name}</Link><p class="meta">{daily.tasbih.about}</p></li>}
        {qibla && <li><TabIcon name="qibla" /><Link to="/daily/qibla" class="name">{daily.qibla.name}</Link><p class="meta">{daily.qibla.about}</p></li>}
        {hasTrivia && <li><Icon name="quiz" size={28} /><Link to="/daily/trivia" class="name">{trivia.name}</Link><p class="meta">{trivia.about}</p></li>}
        {hasHijri && <li><Icon name="calendar" size={28} /><Link to="/daily/hijri" class="name">{daily.hijri.name}</Link><p class="meta">{daily.hijri.about}</p></li>}
        {hasHijri && <li><Icon name="convert" size={28} /><Link to="/daily/convert" class="name">{daily.convert.name}</Link><p class="meta">{daily.convert.about}</p></li>}
      </ul>
      {dailyReminders && <section><h2>{say`Daily reminders`}</h2><DailyReminders /></section>}
    </>
  );
}
