import { Store } from "./state";
import { say } from "./say";

/** Where the listener is, for prayer times and the qibla. It is kept on this device. Only someone who puts prayer in their calendar, or turns on alerts, sends it, rounded to about 10 km. */
export interface Where { name: string; latitude: number; longitude: number }

const KEY = "where";
function read(): Where | null {
  const kept = localStorage.getItem(KEY);
  return kept ? (JSON.parse(kept) as Where) : null;
}
export const where = new Store<Where | null>(read());

export function setWhere(value: Where | null) {
  if (value) localStorage.setItem(KEY, JSON.stringify(value));
  else localStorage.removeItem(KEY);
  where.set(value);
}

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** For the server, which rounds it. */
export const placeNow = () => {
  const { name, latitude, longitude } = where.get()!;
  return { where: name, latitude, longitude, timeZone: deviceZone() };
};

/** Call straight from a tap, because phones ask for permission then. About a kilometre is close enough. */
export function useMyLocation(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error(say`This browser can't share your location. Choose a city instead.`));
    const round = (value: number) => Math.round(value * 100) / 100;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setWhere({ name: say`Your location`, latitude: round(coords.latitude), longitude: round(coords.longitude) });
        resolve();
      },
      ({ code }) => reject(new Error(code === 1 ? say`Your location wasn't shared. Choose a city instead, or allow it in your browser's settings.` : say`We couldn't find where you are. Try again, or choose a city.`)),
      { timeout: 15_000, maximumAge: 10 * 60_000 },
    );
  });
}
