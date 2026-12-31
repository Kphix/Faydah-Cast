import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { weekly } from "../../../brand/weekly";
import { api } from "../api";
import { hour } from "../format";
import { chooseKind, phoneState, prepareNotifications } from "../notify";
import { Link } from "../router";
import { say } from "../say";
import { me, refreshMe } from "../state";
import { Problem, useTitle } from "../ui";
import type { Me } from "../../../shared/types";

export const setSwitch = (name: keyof Me["switches"], on: boolean) => api("/me/switches", { method: "PUT", body: { name, on } }).then(refreshMe);

/** Every message the publisher can send, and what each choice is used for. One tap changes any of them. */
export function MessagesFromUsPage() {
  useTitle(say`Messages from us`);
  const who = me.use()!;
  const phone = phoneState.use();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { prepareNotifications().catch((problem) => console.warn("Notifications not ready:", problem)); }, []);
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work().catch((problem: Error) => setError(problem.message)).finally(() => setBusy(false));
  };
  const line = (title: string, about: string, on: boolean, change: (on: boolean) => Promise<unknown>) => (
    <label class="switch"><span class="about"><span class="name">{title}</span><span class="meta">{about}</span></span><input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(event) => { const wanted = event.currentTarget.checked; run(() => change(wanted)); }} /></label>
  );
  const { checkIns, searches, goodTime } = who.switches;
  return (
    <div class="narrow">
      <h1>{say`Messages from us`}</h1>
      <p class="meta">{say`Change these whenever you like.`}</p>
      {error && <Problem message={error} />}
      {brand.features.weekly && (
        <>
          <section class="offer switches"><h2>{say`On Home`}</h2>
            {line(say`Check-ins and questions`, say`At most once a week. Your answers help us put right what isn't working for you.`, checkIns, (on) => setSwitch("checkIns", on))}
          </section>
          <section class="offer switches"><h2>{say`On my phone`}</h2>
            {phone !== "on" && <p class="meta">{say`Notifications are off on this device.`} <Link to="/notifications">{say`Turn on notifications`}</Link></p>}
            {line(say`News from us`, say`Includes the weekly message.`, who.newsConsent, (on) => chooseKind("news", on))}
            {line(say`Pick a good time for me`, say`We look at the hours you listen, and keep only the best one, so we don't disturb you. While this is off, it's ${hour(weekly.hour)}.`, goodTime, (on) => setSwitch("goodTime", on))}
          </section>
        </>
      )}
      {brand.features.searchLog && (
        <section class="offer switches"><h2>{say`Search`}</h2>
          {line(say`Help improve the app`, say`Keep the words I search, without my name. They show us what people need and can't find.`, searches, (on) => setSwitch("searches", on))}
        </section>
      )}
      <p><Link to="/privacy">{say`Privacy notice`}</Link></p>
    </div>
  );
}
