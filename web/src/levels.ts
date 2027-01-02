import { brand } from "../../brand/brand";
import type { Me } from "../../shared/types";
import { hasAlerts } from "./alerts";
import { say } from "./say";
import { tiers } from "./wording";

/** Whether someone has this level or a higher one. */
export const levelOpen = (who: Me | null | undefined, tier: string): boolean => !!who && who.levels.includes(brand.tiers.some(({ id }) => id === tier) ? tier : brand.tiers[0]!.id);
export const levelName = (tier: string | undefined) => tiers.find(({ id }) => id === tier)?.name ?? "";
/** Who a tool is for, on its star and its preview. */
export const levelTag = (tier: string | null | undefined) => (!tier || tier === brand.tiers[0]!.id ? say`For members` : say`For ${levelName(tier)}`);

/** What each level opens that the ones below it don't, for the Membership page. Only what is switched on is named, so it is always true. */
export function opensAt(tier: string): string[] {
  const { features } = brand;
  const first = brand.tiers[0]!.id;
  const points: [string | null, boolean, string][] = [
    [first, true, say`Every members' episode`],
    [first, true, say`Reflections without a limit`],
    [first, true, say`Your choice of fonts`],
    [brand.trivia.tier, features.trivia, say`Trivia, with challenges for friends and families`],
    [brand.calendar.tier, features.prayerCalendar && features.prayerTimes, say`Prayer times in your work calendar`],
    [brand.prayerAlerts.tier, hasAlerts, say`The adhan or an alert at each prayer`],
    [brand.adhkar.tier, features.adhkar, say`Your own adhkar, typed or in your voice`],
    [brand.prayerPoints.tier, features.prayerPoints, say`Prayer points with reminders`],
    [brand.deeds.tier, features.deeds, say`Good deeds with reminders, ticked off as you go`],
    [brand.live.tier, features.liveClasses, say`Live classes, where you can type your questions`],
  ];
  return points.filter(([at, isOn]) => isOn && at === tier).map(([, , point]) => point);
}
