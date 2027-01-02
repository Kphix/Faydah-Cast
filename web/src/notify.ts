import { openedAlert } from "./alerts";
import { api } from "./api";
import { wanted } from "./player";
import { language } from "./say";
import { me, refreshMe, Store } from "./state";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

/** iPhones only allow notifications from an app added to the Home Screen. */
export const needsInstalling = () => !supported() && /iPhone|iPad/.test(navigator.userAgent);

/** Remembered on this device, so notifications can be put back if the phone quietly drops them. */
const ON = "notifications-on";

export type PhoneState = "checking" | "install" | "unsupported" | "notReady" | "blocked" | "off" | "on";
export const phoneState = new Store<PhoneState>("checking");

let key: string | null = null;

function readState(): PhoneState {
  if (needsInstalling()) return "install";
  if (!supported()) return "unsupported";
  if (!key) return "notReady";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && localStorage.getItem(ON) !== null ? "on" : "off";
}

/** Fetched ahead of time, because phones only ask for permission straight after a tap. */
export async function prepareNotifications(): Promise<void> {
  if (supported() && !key) key = (await api<{ key: string | null }>("/push-key")).key;
  phoneState.set(readState());
}

async function register(): Promise<void> {
  const { pushManager } = await navigator.serviceWorker.ready;
  const phone = (await pushManager.getSubscription()) ?? (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(key!) }));
  const { endpoint, keys } = phone.toJSON();
  await api("/phones", { method: "POST", body: { endpoint, p256dh: keys?.p256dh, auth: keys?.auth, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, language } });
}

/** Call straight from a tap. Returns whether this device will now get notifications. */
export async function allowNotifications(): Promise<boolean> {
  if (!key || (await Notification.requestPermission()) !== "granted") {
    phoneState.set(readState());
    return false;
  }
  try {
    await register();
    localStorage.setItem(ON, "yes");
    return true;
  } catch (error) {
    console.warn("Notifications not turned on:", error); // Reminders still go by email.
    return false;
  } finally {
    phoneState.set(readState());
  }
}

/** Each time the app opens: phones change their address now and then, and people travel. */
export async function refreshPhone(): Promise<void> {
  await prepareNotifications();
  if (me.get()?.ready && phoneState.get() === "on") await register();
}

export async function chooseKind(purpose: "episodes" | "news" | "offers", given: boolean): Promise<void> {
  await api("/me/consents", { method: "PUT", body: { purpose, given, language } });
  await refreshMe();
}

/** Turns notifications on for this device and, the first time, for the kinds the explanation named. */
export async function turnOn(): Promise<boolean> {
  if (!(await allowNotifications())) return false;
  const who = me.get();
  if (who && !who.episodesConsent && !who.newsConsent && !who.offersConsent) {
    await chooseKind("episodes", true);
    await chooseKind("news", true);
  }
  return true;
}

/** Stops this device getting anything, including what is meant for whoever is signing out. */
export async function forgetThisPhone(): Promise<void> {
  if (!supported()) return;
  localStorage.removeItem(ON);
  const phone = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (phone) {
    await api("/phones/remove", { method: "POST", body: { endpoint: phone.endpoint } });
    await phone.unsubscribe();
  }
  phoneState.set(readState());
}

/** A tapped notification carries a number, so the owner can see how many were opened. It is taken off the address straight away. */
export function countOpening(address: string): string {
  const url = new URL(address, location.origin);
  const id = url.searchParams.get("n");
  if (id) api(`/opened/${encodeURIComponent(id)}`, { method: "POST", body: {} }).catch((error) => console.warn("Opening not counted:", error));
  url.searchParams.delete("n");
  const [prayer, at] = [url.searchParams.get("alert"), Number(url.searchParams.get("at"))];
  if (prayer) openedAlert(prayer, at, url.searchParams.has("play"));
  else if (url.searchParams.has("play")) wanted.set(url.pathname.split("/").pop()!);
  for (const name of ["play", "alert", "at"]) url.searchParams.delete(name);
  return url.pathname + url.search;
}
