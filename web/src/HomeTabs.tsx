import { brand } from "../../brand/brand";
import { invocations } from "./invocations";
import { reflections, showsReflections } from "./reflections";
import { Link } from "./router";

/** The parts of the main page. A part with nothing for this person has no tab. */
export function HomeTabs({ here }: { here: "/" | "/invocations" | "/reflections" }) {
  const repeated = invocations.use();
  const mine = reflections.use();
  const tabs = [["/", "For you"]];
  if (repeated?.length) tabs.push(["/invocations", brand.invocations.title]);
  if (showsReflections(mine)) tabs.push(["/reflections", "Reflections"]);
  if (tabs.length === 1) return null;
  return <div class="tabs" role="navigation" aria-label="Main page">{tabs.map(([to, label]) => <Link key={to} to={to!} aria-current={to === here ? "page" : undefined}>{label}</Link>)}</div>;
}
