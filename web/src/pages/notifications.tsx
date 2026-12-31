import { useEffect, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { EPISODES_CONSENT, NEWS_CONSENT, NOTIFICATIONS_ASK, OFFERS_CONSENT } from "../wording";
import { hour } from "../format";
import { useSuggestion } from "../look";
import { LookSuggestion } from "../LookPanel";
import { chooseKind, forgetThisPhone, phoneState, prepareNotifications, turnOn } from "../notify";
import { weekly } from "../../../brand/weekly";
import { Link } from "../router";
import { setSwitch } from "./messagesFromUs";
import { me, Store } from "../state";
import { Drawer, Loading, Problem, useTitle } from "../ui";
import { say } from "../say";

function usePhone() {
  useEffect(() => { prepareNotifications().catch((problem) => console.warn("Notifications not ready:", problem)); }, []);
  return phoneState.use();
}

function IPhoneSteps() {
  return (
    <>
      <p>{say`Apple only allows notifications from apps on your Home Screen. You need iOS 16.4 or later.`}</p>
      <ol class="steps">
        <li>{say`Open this page in Safari and tap Share.`}</li>
        <li>{say`Tap Add to Home Screen.`}</li>
        <li>{say`Open ${brand.name} from your Home Screen and sign in.`}</li>
        <li>{say`Go to You, then Notifications, and turn them on.`}</li>
      </ol>
    </>
  );
}

export function NotificationsPage() {
  useTitle(say`Notifications`);
  const who = me.use()!;
  const phone = usePhone();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work().catch((problem: Error) => setError(problem.message)).finally(() => setBusy(false));
  };
  const enable = () => run(async () => {
    if (!(await turnOn()) && phoneState.get() !== "blocked") throw new Error(say`Notifications weren't turned on. Allow them when your device asks.`);
  });
  const kind = (purpose: Parameters<typeof chooseKind>[0], checked: boolean, label: string) => (
    <label class="check"><input type="checkbox" checked={checked} disabled={busy} onChange={(event) => { const given = event.currentTarget.checked; run(() => chooseKind(purpose, given)); }} />{label}</label>
  );
  const { from, until } = brand.quietHours;

  return (
    <div class="narrow">
      <h1>{say`Notifications`}</h1>
      {phone === "checking" && <Loading />}
      {phone === "install" && <IPhoneSteps />}
      {phone === "unsupported" && <p>{say`This browser can't show notifications. On Android, open ${brand.name} in Chrome. Reminders you set will come by email.`}</p>}
      {phone === "notReady" && <p>{say`Notifications aren't available yet. Reminders you set will come by email.`}</p>}
      {phone === "blocked" && <p>{say`Notifications from ${brand.name} are blocked on this device. Allow them in your phone or browser settings, then come back here. On iPhone, look in Settings, then Notifications.`}</p>}
      {phone === "off" && (
        <>
          <p>{NOTIFICATIONS_ASK}</p>
          <button class="primary" disabled={busy} onClick={enable}>{say`Turn on notifications`}</button>
        </>
      )}
      {phone === "on" && (
        <>
          <p>{say`They're on for this device, even when the app is closed.`}</p>
          {/Android/.test(navigator.userAgent) && (
            <Drawer title={say`Did Chrome say "possible spam"?`} about={say`It can do this with a site it doesn't know yet`}>
              <p>{say`Open the notification behind that warning, then choose to always allow ${brand.name}. Chrome says it won't warn you about us again.`}</p>
            </Drawer>
          )}
          <fieldset>
            <legend>{say`Tell me about`}</legend>
            {kind("episodes", who.episodesConsent, EPISODES_CONSENT)}
            {kind("news", who.newsConsent, NEWS_CONSENT)}
            {brand.features.weekly && who.newsConsent && <label class="check"><input type="checkbox" checked={who.switches.goodTime} disabled={busy} onChange={(event) => { const on = event.currentTarget.checked; run(() => setSwitch("goodTime", on)); }} /><span>{say`Pick a good time for my news`}<span class="meta">{say`We look at the hours you listen, and keep only the best one, so we don't disturb you. While this is off, it's ${hour(weekly.hour)}.`}</span></span></label>}
            {kind("offers", who.offersConsent, OFFERS_CONSENT)}
          </fieldset>
          <p class="meta">{say`These choices cover all your devices. Nothing comes between ${hour(from)} and ${hour(until)} your time, except reminders you set and replies to your questions.`}</p>
          <button class="quiet" disabled={busy} onClick={() => run(forgetThisPhone)}>{say`Turn off on this device`}</button>
        </>
      )}
      {error && <Problem message={error} />}
    </div>
  );
}

const LATER = "notifications-not-now";
const ASK_AGAIN_MS = 30 * 86_400_000;
const answered = new Store(0);

/** Explains first and lets them decline, because once a phone's own question is refused it can't be asked again. */
function NotificationsOffer() {
  const phone = usePhone();
  answered.use();
  if ((phone !== "off" && phone !== "install") || Date.now() - Number(localStorage.getItem(LATER)) < ASK_AGAIN_MS) return null;
  return (
    <aside class="offer" aria-label={say`Notifications`}>
      <p><strong>{say`Want to know when the next one is out?`}</strong></p>
      <p class="meta">{say`We can tell you about new episodes, even when the app is closed. You choose what you get.`}</p>
      <div class="actions">
        <Link to="/notifications" class="primary">{say`See how it works`}</Link>
        <button class="quiet" onClick={() => { localStorage.setItem(LATER, String(Date.now())); answered.set(answered.get() + 1); }}>{say`Not now`}</button>
      </div>
    </aside>
  );
}

/** At most one card at a time. People are only asked about notifications once they have listened to something. */
export function HomeCard({ listened }: { listened: boolean }) {
  const look = useSuggestion(false);
  if (look) return <LookSuggestion />;
  return listened ? <NotificationsOffer /> : null;
}
