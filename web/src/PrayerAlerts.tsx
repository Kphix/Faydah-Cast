import { useEffect, useRef, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import { adhans } from "../../brand/adhans";
import { ALERTED, type Alerts, type Ring } from "../../shared/prayer";
import type { PrayerAlerts } from "../../shared/types";
import { alerts, hasAlerts, hasLeftover, keepAlerts, refreshAlerts, rings, sample, stopAdhan } from "./alerts";
import { api } from "./api";
import { allowNotifications, phoneState, prepareNotifications } from "./notify";
import { readChoice } from "./prayer";
import { BellLine } from "./ReminderParts";
import { levelOpen } from "./levels";
import { Link } from "./router";
import { say, translate } from "./say";
import { me } from "./state";
import { Drawer, Problem } from "./ui";
import { placeNow, where } from "./where";
import { daily } from "./wording";

const names = daily.prayer.names;
export const AlertsPlaceNote = () => say`To send your alerts at the right time, we save your place to about 10 km, and your time zone. Turning every alert off deletes them.`;

let turn = 0;
let failed: ((message: string) => void) | null = null;
/** Shows a change at once, then saves it. Turning everything off deletes it all. */
function save(next: Alerts | null) {
  const mine = ++turn;
  keepAlerts({ open: true, alerts: next });
  api<PrayerAlerts>("/prayer-alerts", next ? { method: "PUT", body: next } : { method: "DELETE" }).then(
    (answer) => { if (mine === turn) keepAlerts(answer); },
    (failure: Error) => { if (mine === turn) { failed?.(failure.message); refreshAlerts().catch(() => {}); } },
  );
}

/** When someone changes their place or how the times are worked out on the prayer times page, their alerts follow. */
export function followPlace() {
  const mine = alerts.get();
  if (mine && where.get()) save({ ...mine, ...placeNow(), ...readChoice() });
}

function Choices() {
  const mine = alerts.use();
  const phone = phoneState.use();
  const here = where.use();
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { failed = setProblem; return () => { failed = null; stopAdhan(); }; }, []);
  useEffect(() => { prepareNotifications().catch((failure) => console.warn("Notifications not ready:", failure)); }, []);
  const latest = useRef(mine);
  latest.current = mine;

  const set = (part: Partial<Alerts["rings"]>, ring: Ring) => {
    setProblem(null);
    const base = latest.current ?? { ...placeNow(), ...readChoice(), adhan: adhans[0]?.id ?? "", rings: allTo("off") };
    const next = { ...base, rings: { ...base.rings, ...part } };
    if (ring !== "off") {
      sample(ring, base.adhan);
      if (phone === "off") void allowNotifications();
    }
    save(ALERTED.some((name) => next.rings[name] !== "off") ? next : null);
  };
  const allTo = (ring: Ring) => Object.fromEntries(ALERTED.map((name) => [name, ring])) as Alerts["rings"];
  const now = mine?.rings ?? allTo("off");
  const same = ALERTED.every((name) => now[name] === now.fajr) ? now.fajr : "";
  const row = (label: string, value: Ring | "", change: (ring: Ring) => void) => (
    <label class="alert-row" key={label}><span>{label}</span>
      <select value={value} onChange={(event) => change(event.currentTarget.value as Ring)}>
        {value === "" && <option value="" disabled>{say`Different for each`}</option>}
        {rings.map((ring) => <option key={ring} value={ring}>{daily.alerts.rings[ring]}</option>)}
      </select>
    </label>
  );
  const usesAdhan = ALERTED.some((name) => now[name] === "adhan");
  const elsewhere = mine && here && mine.where !== here.name;
  return (
    <>
      {row(say`Every prayer`, same, (ring) => set(allTo(ring), ring))}
      {ALERTED.map((name) => row(names[name], now[name], (ring) => set({ [name]: ring }, ring)))}
      {usesAdhan && adhans.length > 1 && (
        <label>{say`Which adhan`}<select value={mine!.adhan} onChange={(event) => { const adhan = event.currentTarget.value; sample("adhan", adhan); save({ ...mine!, adhan }); }}>{adhans.map(({ id, name }) => <option key={id} value={id}>{translate(name)}</option>)}</select></label>
      )}
      {now.fajr === "adhan" && !adhans.find(({ id }) => id === mine!.adhan)?.fajr && <p class="meta">{say`The adhan for Fajr has an extra line, and we don't have a recording of it yet. Fajr gets a beep for now.`}</p>}
      {usesAdhan && <div class="actions"><button class="quiet" onClick={stopAdhan}>{say`Stop the sound`}</button></div>}
      {problem && <Problem message={problem} />}
      {elsewhere && <p class="meta">{say`Your alerts are for ${translate(mine.where)}.`} <button class="quiet" onClick={followPlace}>{say`Use ${here.name} instead`}</button></p>}
      {mine && me.get()?.muted && <p class="meta">{say`Your notifications are muted, so these won't come.`} <Link to="/account">{say`Change it on your You page`}</Link></p>}
      {mine && phone !== "on" && phone !== "checking" && <p class="meta">{say`Notifications are off on this device, so alerts only come while the app is open.`} <Link to="/notifications">{say`Turn on notifications`}</Link></p>}
      <p class="meta">{adhans.length > 0 ? say`The adhan plays by itself while the app is open. When it's closed, your phone shows a notification with its own sound or vibration, and you can open it to play the adhan.` : say`While the app is open, you get the beep or vibration you chose. When it's closed, your phone shows a notification with its own sound or vibration.`} {say`Muted shows the notification without a sound.`}</p>
      <p class="meta"><AlertsPlaceNote /></p>
    </>
  );
}

/** The prayers with an alert, or null when there is none. */
function inWords(mine: Alerts | null): string | null {
  const on = mine ? ALERTED.filter((name) => mine.rings[name] !== "off") : [];
  if (on.length === 0) return null;
  return on.length === ALERTED.length ? say`On for every prayer` : say`On for ${on.map((name) => names[name]).join(", ")}`;
}

/** Beside prayer times in the Tools tab: which prayers have an alert, or an invitation to set one. Only for those who can. */
export function AlertsBell() {
  const words = inWords(alerts.use());
  return levelOpen(me.use(), brand.prayerAlerts.tier) ? <BellLine on={words !== null}>{words ?? say`Set an alert`}</BellLine> : null;
}

/** On the prayer times page, for members and anyone who could become one. */
export function AlertsDrawer() {
  const who = me.use();
  const mine = alerts.use();
  const here = where.use();
  const leftover = hasLeftover.use();
  const isOpen = levelOpen(who, brand.prayerAlerts.tier);
  if (!hasAlerts || !(isOpen || who?.canBuy || leftover) || !(here || mine || leftover)) return null;
  const { name, about } = daily.alerts;
  return (
    <Drawer title={name} about={inWords(mine) ?? about}>
      {isOpen ? <Choices /> : (
        <>
          <p>{say`This is for members.`} {who?.canBuy && <Link to="/upgrade">{say`See membership`}</Link>}</p>
          {leftover && <div class="actions"><button class="quiet" onClick={() => save(null)}>{say`Delete my saved place and alerts`}</button></div>}
        </>
      )}
    </Drawer>
  );
}
