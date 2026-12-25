import { brand } from "../../brand/brand";
import { daily } from "../../brand/daily";
import { invocations } from "./invocations";
import { reflections, showsReflections } from "./reflections";
import { Link } from "./router";
import { Icon } from "./ui";

const { tasbih, prayerTimes, qibla } = brand.features;
export const hasDaily = tasbih || prayerTimes || qibla;

/** The parts of the main page. A part with nothing for this person has no tab. */
export function HomeTabs({ here }: { here: "/" | "/invocations" | "/daily" | "/reflections" }) {
  const repeated = invocations.use();
  const mine = reflections.use();
  const tabs = [["/", "For you"]];
  if (repeated?.length) tabs.push(["/invocations", brand.invocations.title]);
  if (hasDaily) tabs.push(["/daily", daily.title]);
  if (showsReflections(mine)) tabs.push(["/reflections", "Reflections"]);
  return (
    <div class="hometop">
      {tabs.length > 1 && <div class="tabs" role="navigation" aria-label="Main page">{tabs.map(([to, label]) => <Link key={to} to={to!} aria-current={to === here ? "page" : undefined}>{label}</Link>)}</div>}
      <Link to="/search" class="round" aria-label="Search"><Icon name="search" /></Link>
      <Link to="/look" class="round" aria-label="Your look"><Icon name="look" /></Link>
    </div>
  );
}
