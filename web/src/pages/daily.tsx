import { brand } from "../../../brand/brand";
import { daily } from "../../../brand/daily";
import { DailyReminders } from "../DailyReminders";
import { HomeTabs } from "../HomeTabs";
import { Link } from "../router";
import { Icon, useTitle } from "../ui";

export function DailyPage() {
  useTitle(daily.title);
  const { tasbih, prayerTimes, qibla, dailyReminders } = brand.features;
  const tool = (to: string, icon: Parameters<typeof Icon>[0]["name"], { name, about }: { name: string; about: string }) => (
    <li class="episode"><span class="round" aria-hidden="true"><Icon name={icon} /></span><div class="about"><Link to={to} class="name">{name}</Link><p class="meta">{about}</p></div></li>
  );
  return (
    <>
      <HomeTabs here="/daily" />
      <h1>{daily.title}</h1>
      {prayerTimes && <p class="meta">{new Date().toLocaleDateString(undefined, { calendar: "islamic-umalqura", day: "numeric", month: "long", year: "numeric" })}</p>}
      <ul class="episodes">
        {tasbih && tool("/daily/tasbih", "beads", daily.tasbih)}
        {prayerTimes && tool("/daily/prayer", "clock", daily.prayer)}
        {qibla && tool("/daily/qibla", "compass", daily.qibla)}
      </ul>
      {dailyReminders && <section><h2>Daily reminders</h2><DailyReminders /></section>}
    </>
  );
}
