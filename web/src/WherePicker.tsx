import { useEffect, useState } from "preact/hooks";
import { fold } from "../../shared/fold";
import { Problem } from "./ui";
import { setWhere, useMyLocation, where } from "./where";
import { locale, say } from "./say";

type City = [name: string, country: string, latitude: number, longitude: number];
const countries = new Intl.DisplayNames(locale, { type: "region" });
const label = ([name, country]: City) => `${name}, ${countries.of(country) ?? country}`;

function Choices({ onDone, note }: { onDone: () => void; note?: string }) {
  const [cities, setCities] = useState<City[]>([]);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    import("./cities.json").then((loaded) => setCities(loaded.default as City[]), () => setError(say`The city list didn't load. Check your connection, or use your location.`));
  }, []);
  const wanted = fold(find.trim());
  const found = wanted.length < 2 ? [] : cities.filter(([name]) => fold(name).startsWith(wanted)).slice(0, 6);
  const locate = () => {
    setBusy(true);
    setError(null);
    useMyLocation().then(onDone, (problem: Error) => setError(problem.message)).finally(() => setBusy(false));
  };
  return (
    <div class="offer">
      <p><strong>{say`Where are you?`}</strong></p>
      <p class="meta">{note ?? say`This stays on your device. We never see it.`}</p>
      <div class="actions"><button class="primary" disabled={busy} onClick={locate}>{busy ? say`Finding you` : say`Use my location`}</button></div>
      <label>{say`Or type your nearest large city`}<input type="search" autocomplete="off" value={find} onInput={(event) => setFind(event.currentTarget.value)} /></label>
      {found.length > 0 && <div class="choices">{found.map((city) => <button key={city.join()} class="quiet" onClick={() => { setWhere({ name: label(city), latitude: city[2], longitude: city[3] }); onDone(); }}>{label(city)}</button>)}</div>}
      {wanted.length >= 2 && cities.length > 0 && found.length === 0 && <p class="meta">{say`We don't have that one. Try the nearest larger city.`}</p>}
      {error && <Problem message={error} />}
    </div>
  );
}

/** Shows the place in use, with a way to change it, or asks for one. A page that sends the place somewhere says so in `note`, and can show another in `using`. */
export function WherePicker({ note, using, onPick }: { note?: string; using?: string; onPick?: () => void }) {
  const here = where.use();
  const [changing, setChanging] = useState(false);
  const name = using ?? here?.name;
  if (!name || changing) return <Choices note={note} onDone={() => { setChanging(false); onPick?.(); }} />;
  return <p class="split"><span>{name}</span><button class="quiet" onClick={() => setChanging(true)}>{say`Change place`}</button></p>;
}
