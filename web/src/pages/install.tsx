import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { LanguageChoice } from "../LanguageChoice";
import { install, insideAnotherApp, iPhoneBrowser, isInstalled, isIPad, justInstalled, type Phone, question, safariMenu, thisPhone } from "../install";
import { Link } from "../router";
import { say } from "../say";
import { ShareLink } from "../Share";
import { me } from "../state";
import { Drawer, Icon, Problem, useTitle } from "../ui";
import { share } from "../wording";

const PAGE = `${location.origin}/install`;

/** The buttons people look for, drawn the way their phone shows them. */
const DRAWN = {
  lines: <path d="M4 7h16M4 12h16M4 17h10" />,
  dots: <path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.4" />,
  upright: <path d="M12 5v.01M12 12v.01M12 19v.01" stroke-width="3.4" />,
  share: <path d="M12 15V3.500M8 7l4-4 4 4M8 10.500H5.500v10h13v-10H16" />,
  add: <path d="M5 3.500h14A1.500 1.500 0 0 1 20.500 5v14a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 19V5A1.500 1.500 0 0 1 5 3.500zM12 8v8M8 12h8" />,
  install: <path d="M12 3.500v11M7.500 10.500 12 15l4.500-4.500M4.500 19.500h15" />,
};
const Drawn = ({ name }: { name: keyof typeof DRAWN }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">{DRAWN[name]}</svg>;

/** The browser's address bar, with a ring around the button to tap. */
const Bar = ({ before, after }: { before?: keyof typeof DRAWN; after?: keyof typeof DRAWN }) => (
  <div class="seen seen-bar" aria-hidden="true">{before && <i><Drawn name={before} /></i>}<span>{location.host}</span>{after && <i><Drawn name={after} /></i>}</div>
);
const Line = ({ name, children }: { name: keyof typeof DRAWN; children: string }) => <div class="seen seen-line" aria-hidden="true"><span>{children}</span><Drawn name={name} /></div>;
const Press = ({ children }: { children: string }) => <div class="seen" aria-hidden="true"><b>{children}</b></div>;
const OnScreen = () => <div class="seen seen-icon" aria-hidden="true"><img src="/icons/icon-192.png" alt="" width="60" height="60" /><small>{brand.shortName}</small></div>;

function Step({ title, children, picture }: { title: string; children?: ComponentChildren; picture: ComponentChildren }) {
  return <li><div><strong>{title}</strong>{children && <p class="meta">{children}</p>}</div>{picture}</li>;
}

function FindShare() {
  if (iPhoneBrowser === "chrome") return <Step title={say`Tap the Share button beside the address`} picture={<Bar after="share" />} />;
  if (isIPad) return <Step title={say`Tap the Share button beside the address`} picture={<Bar after="share" />}>{say`If you can't see it, tap the three lines or three dots there first.`}</Step>;
  if (safariMenu === "share") return <Step title={say`Tap the Share button at the bottom of Safari`} picture={<div class="seen" aria-hidden="true"><i><Drawn name="share" /></i></div>}>{say`If the buttons are hidden, scroll up a little and they come back.`}</Step>;
  return safariMenu === "lines"
    ? <Step title={say`Tap the three lines beside the address, then tap Share`} picture={<Bar before="lines" />}>{say`If you see three dots instead, tap those. If you already see a Share button, tap it.`}</Step>
    : <Step title={say`Tap the three dots beside the address, then tap Share`} picture={<Bar after="dots" />}>{say`If you already see a Share button, tap it.`}</Step>;
}

function IPhone() {
  return (
    <>
      <ol class="walk">
        {thisPhone !== "iphone" && <Step title={say`Open this page in Safari`} picture={<Bar />} />}
        <FindShare />
        <Step title={say`Scroll down and tap Add to Home Screen`} picture={<Line name="add">{say`Add to Home Screen`}</Line>}>{say`If it isn't there, tap View More.`}</Step>
        <Step title={say`Tap Add`} picture={<Press>{say`Add`}</Press>}>{say`If you see Open as Web App, leave it on.`}</Step>
        <Step title={say`Open ${brand.name} from its new icon`} picture={<OnScreen />}>{say`Sign in there with your email, even if you already signed in here. Your iPhone keeps the two apart.`}</Step>
      </ol>
      <Drawer title={say`Something not working?`} about={say`If you can't find a button`}>
        <p>{say`No Add to Home Screen in the list? Scroll to the very bottom, tap Edit Actions and add it.`}</p>
        <p>{say`Did you open this from another app, such as Instagram? Copy the link and open it in Safari.`}</p>
        <p>{say`On an older iPhone, update it first if you can. Notifications need iOS 16.4 or later.`}</p>
      </Drawer>
    </>
  );
}

function Android() {
  const asking = question.use();
  const done = justInstalled.use();
  const [error, setError] = useState(false);
  if (done) return <div class="offer"><p><strong>{say`It's on its way to your phone`}</strong></p><p>{say`Look for the ${brand.shortName} icon with your other apps, then open it and sign in with your email.`}</p><OnScreen /></div>;
  return (
    <>
      {asking && thisPhone === "android" && (
        <div class="offer">
          <p>{say`Your phone can do it in one tap.`}</p>
          <button class="primary" onClick={() => install().catch((problem) => { console.warn("Not installed:", problem); setError(true); })}><Icon name="down" />{say`Install ${brand.name}`}</button>
          <p class="meta">{say`If nothing happens, follow the steps below.`}</p>
        </div>
      )}
      {error && <Problem message={say`Your phone couldn't do it that way. The steps below do the same thing.`} />}
      <ol class="walk">
        {thisPhone !== "android" && <Step title={say`Open this page in Chrome`} picture={<Bar />} />}
        <Step title={say`Tap the three dots beside the address`} picture={<Bar after="upright" />} />
        <Step title={say`Tap Install and create shortcut`} picture={<Line name="install">{say`Install`}</Line>}>{say`On some phones it says Add to Home screen or Install app.`}</Step>
        <Step title={say`Tap Install`} picture={<Press>{say`Install`}</Press>}>{say`If it then asks to add the icon to your screen, say yes.`}</Step>
        <Step title={say`Open ${brand.name} from its new icon`} picture={<OnScreen />}>{say`Sign in with your email. There's no password to remember.`}</Step>
      </ol>
      <Drawer title={say`Something not working?`} about={say`If you can't find a button`}>
        <p>{say`Did you open this from another app, such as Instagram? Copy the link and open it in Chrome.`}</p>
        <p>{say`In Samsung's own browser, look for an install sign beside the address. If there isn't one, use Chrome.`}</p>
        <p>{say`Can't see the icon afterwards? Swipe up to see all your apps, then hold the icon and drag it to your first screen.`}</p>
      </Drawer>
    </>
  );
}

/** Shown where this browser can't install anything, whatever they tap. */
function WrongPlace({ onProblem }: { onProblem: (message: string | null) => void }) {
  if (!insideAnotherApp && !(thisPhone === "iphone" && iPhoneBrowser === "other")) return null;
  return (
    <section class="offer">
      <h2>{thisPhone === "iphone" ? say`First, open this page in Safari` : say`First, open this page in Chrome`}</h2>
      <p>{thisPhone === "iphone" ? say`The app can't be added from here. Copy the link, open Safari and paste it where the address goes.` : say`The app can't be added from here. Copy the link, open Chrome and paste it where the address goes.`}</p>
      <div class="actions"><ShareLink url={PAGE} label={say`Copy the link`} copyOnly onProblem={onProblem} /></div>
    </section>
  );
}

/** The page to send people who don't have the app yet. Anyone can open it, and its address is /install. */
export function InstallPage() {
  useTitle(say`Install the app`);
  const [phone, setPhone] = useState<Phone>(thisPhone ?? "iphone");
  const [problem, setProblem] = useState<string | null>(null);
  const who = me.use();
  const send = <ShareLink url={PAGE} title={share.install.title} text={share.install.about} label={say`Send this to someone`} onProblem={setProblem} />;
  return (
    <div class="narrow install">
      <img class="app-icon" src="/icons/icon-192.png" alt="" width="84" height="84" />
      <h1>{share.install.title}</h1>
      <p>{share.install.about}</p>
      {isInstalled ? (
        <section class="offer"><p><strong>{say`You're already using the installed app.`}</strong></p><div class="actions"><Link to="/" class="primary">{say`Go to Home`}</Link></div></section>
      ) : (
        <>
          {thisPhone === null && <section class="offer"><p><strong>{say`Are you on a computer?`}</strong></p><p>{say`Open this page on your phone to follow along. Type ${`${location.host}/install`} into its browser.`}</p></section>}
          <WrongPlace onProblem={setProblem} />
          <div class="topics" role="group" aria-label={say`Your phone`}>
            <button class="quiet" aria-pressed={phone === "iphone"} onClick={() => setPhone("iphone")}>{isIPad ? "iPad" : "iPhone"}</button>
            <button class="quiet" aria-pressed={phone === "android"} onClick={() => setPhone("android")}>Android</button>
          </div>
          {phone === "iphone" ? <IPhone /> : <Android />}
        </>
      )}
      {problem && <Problem message={problem} />}
      <div class="actions foot">{send}{!isInstalled && !who && <Link to="/" class="quiet">{say`Look around first`}</Link>}</div>
      <LanguageChoice />
    </div>
  );
}
