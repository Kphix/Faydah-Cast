import { Store } from "./state";

// What this device is, and whether the app can be added to it from here.

export type Phone = "iphone" | "android";
/** Chrome's own question, kept until they tap our button. Only Chrome and browsers built on it send one. */
interface InstallQuestion extends Event {
  prompt: () => Promise<{ outcome: "accepted" | "dismissed" }>;
}

export const INSTALL = /^\/install\/?$/i;
const agent = navigator.userAgent;
/** iPads say they are Macs, but no Mac has a touch screen. */
export const isIPad = /iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
/** null on a computer. */
export const thisPhone: Phone | null = isIPad || /iPhone/.test(agent) ? "iphone" : /Android/.test(agent) ? "android" : null;
/** Already opened from its own icon. */
export const isInstalled = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
/** Pages opened inside apps such as Instagram can't add anything to the Home Screen. */
export const insideAnotherApp = thisPhone !== null && !isInstalled
  && (/Instagram|FBAN|FBAV|Snapchat|TikTok|musical_ly|LinkedInApp|MicroMessenger|; wv\)/.test(agent) || (thisPhone === "iphone" && !/Safari\//.test(agent)));
/** Chrome can do it on iPhone, with its buttons in other places. The rest are sent to Safari. */
export const iPhoneBrowser = /CriOS\//.test(agent) ? "chrome" : /FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo/.test(agent) ? "other" : "safari";
/**
 * Where Safari keeps Share: behind three lines since version 27, behind three dots in 26, and on show before that.
 * Safari's own number is read, because since 26 iPhones no longer give their real iOS number.
 */
export const safariMenu = ((version) => (version >= 27 ? "lines" : version >= 26 ? "dots" : "share"))(Number((thisPhone === "iphone" && /Version\/(\d+)/.exec(agent)?.[1]) || 27));

export const question = new Store<InstallQuestion | null>(null);
export const justInstalled = new Store(false);

/** Chrome asks early and only once, so this listens before any page is drawn. */
export function startInstall() {
  addEventListener("beforeinstallprompt", (event) => {
    // Our button takes the place of Chrome's own banner here. Other pages leave the banner alone.
    if (INSTALL.test(location.pathname)) event.preventDefault();
    question.set(event as InstallQuestion);
  });
  addEventListener("appinstalled", () => {
    question.set(null);
    justInstalled.set(true);
  });
}

/** Call straight from a tap. Each question can only be asked once. */
export async function install(): Promise<void> {
  const asking = question.get();
  question.set(null);
  await asking?.prompt();
}
