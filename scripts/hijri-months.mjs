// Works out how long each Hijri month is, from 1300 to 1600 AH, by the two rules that depend on where the new moon could
// be seen, and writes shared/hijriMonths.ts. Takes about a minute. Run it again only if a council changes its rule.
//
// global: the 2016 Istanbul rule, used by the Fiqh Council of North America. A month begins the day after the new moon stands
//   5° high and 8° from the sun, both seen from the centre of the Earth, at sunset on any land before midnight UTC. After
//   midnight UTC only the American mainland counts, and only if the moon was new before dawn in New Zealand.
// southeastAsia: the 2021 MABIMS rule. 3° high as seen from the ground and 6.4° from the sun, at sunset anywhere in Indonesia.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { AngleBetween, GeoVector, KM_PER_AU, MakeTime, RotateVector, Rotation_EQJ_EQD, SearchMoonPhase, SiderealTime } from "astronomy-engine";
import { feature } from "topojson-client";

const [HOUR, DAY] = [3_600_000, 86_400_000];
const RADIANS = Math.PI / 180;
const { sin, cos, asin, acos, atan2 } = Math;
const turn = (angle) => atan2(sin(angle), cos(angle));

// Places to look from.
const { resolve } = createRequire(import.meta.url);
const map = JSON.parse(readFileSync(resolve("world-atlas/countries-50m.json"), "utf8"));
const shapes = (country) => {
  const { type, coordinates } = country.geometry;
  return (type === "MultiPolygon" ? coordinates : [coordinates]).map((rings) => {
    const [xs, ys] = [rings[0].map(([x]) => x), rings[0].map(([, y]) => y)];
    return { rings, west: Math.min(...xs), east: Math.max(...xs), south: Math.min(...ys), north: Math.max(...ys) };
  });
};
const countries = feature(map, map.objects.countries).features.filter(({ geometry }) => geometry);
const named = (...names) => names.flatMap((name) => shapes(countries.find(({ properties }) => properties.name === name)));

function isInside({ rings, west, east, south, north }, x, y) {
  if (x < west || x > east || y < south || y > north) return false;
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [[ax, ay], [bx, by]] = [ring[i], ring[j]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  }
  return inside;
}
function places(lands, step, south, north, west, east) {
  const found = [];
  for (let y = south + 0.01; y <= north; y += step) for (let x = west + 0.01; x < east; x += step) if (lands.some((land) => isInside(land, x, y))) found.push({ latitude: y * RADIANS, longitude: x * RADIANS });
  return found;
}
const world = places(countries.flatMap(shapes), 1, -60, 60, -180, 180);
// Only big pieces of land, so not the islands, and not Hawaii.
const mainland = named("United States of America", "Canada", "Mexico", "Guatemala", "Honduras", "Nicaragua", "Costa Rica", "Panama", "Colombia", "Ecuador", "Peru", "Chile", "Bolivia", "Brazil", "Argentina", "Venezuela")
  .filter(({ west, east, north }) => east - west > 5 && !(east < -150 && north < 30));
const america = places(mainland, 0.5, -60, 60, -169, -60);
const at = (latitude, longitude) => ({ latitude: latitude * RADIANS, longitude: longitude * RADIANS });
const rondo = at(6.07, 95.12); // Indonesia's far north-west, where the moon is usually highest.
const indonesia = [...places(named("Indonesia"), 0.5, -11, 6, 95, 141), rondo];
const eastCape = at(-37.7, -181.5); // Where New Zealand's day breaks first. West of the date line, so its day comes before.

// The sun and moon for each hour of a day and a half, from the centre of the Earth. In between, a straight line is close enough.
function sky(day) {
  const hours = Array.from({ length: 38 }, (_, i) => {
    const time = MakeTime(new Date(day + i * HOUR));
    const [moon, sun] = ["Moon", "Sun"].map((body) => RotateVector(Rotation_EQJ_EQD(time), GeoVector(body, time, true)));
    const [m, s] = [moon, sun].map(({ x, y, z }) => { const far = Math.hypot(x, y, z); return { across: atan2(y, x), up: asin(z / far), far }; });
    return { m, s, spin: SiderealTime(time) * 15 * RADIANS, apart: AngleBetween(moon, sun) };
  });
  return (time) => {
    const passed = Math.min(36.999, Math.max(0, (time - day) / HOUR));
    const [a, b, part] = [hours[Math.floor(passed)], hours[Math.floor(passed) + 1], passed % 1];
    const between = (from, to) => from + (to - from) * part;
    const around = (from, to) => from + turn(to - from) * part;
    return { moonAcross: around(a.m.across, b.m.across), moonUp: between(a.m.up, b.m.up), moonFar: between(a.m.far, b.m.far), sunAcross: around(a.s.across, b.s.across), sunUp: between(a.s.up, b.s.up), spin: around(a.spin, b.spin), apart: between(a.apart, b.apart) };
  };
}
/** When the sun reaches a height, going down (1) or coming up (-1), starting from a guess. Null where it doesn't that day. */
function sunAt(look, { latitude, longitude }, height, guess, way) {
  let time = guess;
  for (let i = 0; i < 4; i++) {
    const { sunUp, sunAcross, spin } = look(time);
    const angle = (sin(height * RADIANS) - sin(latitude) * sin(sunUp)) / (cos(latitude) * cos(sunUp));
    if (Math.abs(angle) > 1) return null;
    time += (turn(way * acos(angle) - (spin + longitude - sunAcross)) / (2 * Math.PI)) * DAY;
  }
  return time;
}
const sunset = (look, place, day) => sunAt(look, place, -0.8333, day + 18 * HOUR - (place.longitude / RADIANS / 15) * HOUR, 1);

function moonFrom(look, { latitude, longitude }, time) {
  const { moonUp, moonAcross, moonFar, spin, apart } = look(time);
  const central = asin(sin(latitude) * sin(moonUp) + cos(latitude) * cos(moonUp) * cos(spin + longitude - moonAcross));
  const seen = (central - asin(6378.14 / (moonFar * KM_PER_AU)) * cos(central)) / RADIANS;
  // The air lifts the moon a little near the horizon.
  const lifted = seen > -1 ? seen + 1 / 60 / Math.tan((seen + 7.31 / (seen + 4.4)) * RADIANS) : seen;
  return { central: central / RADIANS, lifted, apart };
}

const rules = {
  global(look, day, newMoon) {
    const isHigh = (place, time) => { const { central, apart } = moonFrom(look, place, time); return central >= 5 && apart >= 8; };
    const sets = (place) => sunset(look, place, day);
    if (world.some((place) => { const time = sets(place); return time !== null && time > newMoon && time < day + DAY && isHigh(place, time); })) return true;
    const dawn = sunAt(look, eastCape, -18, day + 17 * HOUR, -1);
    return newMoon < dawn && america.some((place) => { const time = sets(place); return time !== null && isHigh(place, time); });
  },
  southeastAsia(look, day, newMoon) {
    return indonesia.some((place) => {
      const time = sunset(look, place, day);
      const { lifted, apart } = moonFrom(look, place, time);
      return time > newMoon && lifted >= 3 && apart >= 6.4;
    });
  },
};

const MONTHS = 301 * 12;
const [START, USUAL_MONTH] = [Date.UTC(1882, 10, 12), 29.530588]; // 1 Muharram 1300, near enough to find its new moon.
const starts = { global: [], southeastAsia: [] };
for (let number = 0; number <= MONTHS; number++) {
  const newMoon = SearchMoonPhase(0, new Date(START + (number * USUAL_MONTH - 3) * DAY), 8).date.getTime();
  const missing = new Set(Object.keys(rules));
  for (let day = Math.floor(newMoon / DAY) * DAY; missing.size; day += DAY) {
    const look = sky(day);
    for (const rule of missing) if (rules[rule](look, day, newMoon)) { starts[rule].push(day + DAY); missing.delete(rule); }
  }
}

const written = Object.entries(starts).map(([rule, days]) => {
  const long = days.slice(1).map((day, i) => {
    const length = (day - days[i]) / DAY;
    if (length !== 29 && length !== 30) throw new Error(`${rule}: month ${i} has ${length} days`);
    return length - 29;
  });
  const packed = Array.from({ length: MONTHS / 4 }, (_, i) => parseInt(long.slice(i * 4, i * 4 + 4).join(""), 2).toString(16)).join("");
  return `  ${rule}: { first: "${new Date(days[0]).toISOString().slice(0, 10)}", long: "${packed}" },`;
});
writeFileSync(new URL("../shared/hijriMonths.ts", import.meta.url), `// Written by scripts/hijri-months.mjs, which explains both rules. Don't edit it by hand.
/** The first day of 1300 AH, then one bit for each month: 1 for 30 days, 0 for 29. Four months to each letter. */
export const hijriMonths = {
${written.join("\n")}
};
`);
