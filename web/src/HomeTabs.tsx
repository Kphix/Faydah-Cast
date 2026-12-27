import { brand } from "../../brand/brand";
import { invocations } from "./invocations";
import { reflections, showsReflections } from "./reflections";
import { Link } from "./router";
import { me } from "./state";
import { Icon, Logo } from "./ui";
import { invocationWords } from "./wording";
import { say } from "./say";

const { tasbih, prayerTimes, qibla, solatTracker, fastingTracker, dailyReminders, hijri } = brand.features;
export const hasDaily = tasbih || prayerTimes || qibla || solatTracker || fastingTracker || dailyReminders || hijri;

/** The parts of the main page. A part with nothing for this person has no tab. */
export function HomeTabs({ here }: { here: "/" | "/invocations" | "/reflections" }) {
  const repeated = invocations.use();
  const mine = reflections.use();
  const who = me.use();
  const tabs = [["/", say`For you`]];
  if (repeated?.length) tabs.push(["/invocations", invocationWords.title]);
  if (showsReflections(mine)) tabs.push(["/reflections", say`Reflections`]);
  return (
    <>
    <div class="hometop">
      <Link to="/" class="brand"><Logo />{brand.name}</Link>
      {who?.ready && <Link to="/updates" class="round" aria-label={who.updates ? say`What's new, ${who.updates} unread` : say`What's new`}><Icon name="bell" />{who.updates > 0 && <span class="count">{who.updates > 99 ? "99+" : who.updates}</span>}</Link>}
      <Link to="/search" class="round" aria-label={say`Search`}><Icon name="search" /></Link>
      <Link to="/look" class="round" aria-label={say`Your look`}><Icon name="look" /></Link>
    </div>
    {tabs.length > 1 && <div class="tabs" role="navigation" aria-label={say`Main page`}>{tabs.map(([to, label]) => <Link key={to} to={to!} aria-current={to === here ? "page" : undefined}>{label}</Link>)}</div>}
    </>
  );
}
