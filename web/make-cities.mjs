// Rebuilds web/src/cities.json: every city of 100,000 people or more, largest first, as [name, country, latitude, longitude].
// The data comes from GeoNames. Run it with: npm i --no-save all-the-cities && node web/make-cities.mjs
import { writeFileSync } from "node:fs";
import cities from "all-the-cities";

const round = (value) => Number(value.toFixed(2));
const kept = cities.filter(({ population, featureCode }) => population >= 100_000 && featureCode !== "PPLX") // PPLX is part of a city.
  .sort((a, b) => b.population - a.population)
  .map(({ name, country, loc: { coordinates: [longitude, latitude] } }) => [name, country, round(latitude), round(longitude)]);
writeFileSync(new URL("./src/cities.json", import.meta.url), JSON.stringify(kept));
console.log(`${kept.length} cities`);
