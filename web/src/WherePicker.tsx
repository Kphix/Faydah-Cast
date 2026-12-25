import { useEffect, useState } from "preact/hooks";
import { fold } from "../../shared/fold";
import { Problem } from "./ui";
import { setWhere, useMyLocation, where } from "./where";

type City = [name: string, country: string, latitude: number, longitude: number];
const countries = new Intl.DisplayNames(undefined, { type: "region" });
const label = ([name, country]: City) => `${name}, ${countries.of(country) ?? country}`;

function Choices({ onDone }: { onDone: () => void }) {
  const [cities, setCities] = useState<City[]>([]);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    import("./cities.json").then((loaded) => setCities(loaded.default as City[]), () => setError("The city list didn't load. Check your connection, or use your location."));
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
      <p><strong>Where are you?</strong></p>
      <p class="meta">This stays on your device. We never see it.</p>
      <div class="actions"><button class="primary" disabled={busy} onClick={locate}>{busy ? "Finding you" : "Use my location"}</button></div>
      <label>Or type your nearest large city<input type="search" autocomplete="off" value={find} onInput={(event) => setFind(event.currentTarget.value)} /></label>
      {found.length > 0 && <div class="choices">{found.map((city) => <button key={city.join()} class="quiet" onClick={() => { setWhere({ name: label(city), latitude: city[2], longitude: city[3] }); onDone(); }}>{label(city)}</button>)}</div>}
      {wanted.length >= 2 && cities.length > 0 && found.length === 0 && <p class="meta">We don't have that one. Try the nearest larger city.</p>}
      {error && <Problem message={error} />}
    </div>
  );
}

/** Shows the place in use, with a way to change it, or asks for one. */
export function WherePicker() {
  const here = where.use();
  const [changing, setChanging] = useState(false);
  if (!here || changing) return <Choices onDone={() => setChanging(false)} />;
  return <p class="split"><span>{here.name}</span><button class="quiet" onClick={() => setChanging(true)}>Change place</button></p>;
}
