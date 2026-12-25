import { api } from "./api";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

/** iPhones only allow notifications from an app added to the Home Screen. */
export const needsInstalling = () => !supported() && /iPhone|iPad/.test(navigator.userAgent);

let key: string | null = null;
/** Fetched ahead of time, because phones only ask for permission straight after a tap. */
export async function prepareNotifications(): Promise<void> {
  if (supported() && !key) key = (await api<{ key: string | null }>("/push-key")).key;
}

/** Call straight from a tap. Returns whether reminders will reach this device as notifications. */
export async function allowNotifications(): Promise<boolean> {
  if (!key || (await Notification.requestPermission()) !== "granted") return false;
  try {
    const { pushManager } = await navigator.serviceWorker.ready;
    const phone = (await pushManager.getSubscription()) ?? (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(key) }));
    await api("/phones", { method: "POST", body: { endpoint: phone.endpoint } });
    return true;
  } catch (error) {
    console.warn("Notifications not turned on:", error); // Email still works.
    return false;
  }
}

/** Stops this device getting reminders meant for whoever is signing out. */
export async function forgetThisPhone(): Promise<void> {
  if (!supported()) return;
  const phone = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!phone) return;
  await api("/phones/remove", { method: "POST", body: { endpoint: phone.endpoint } });
  await phone.unsubscribe();
}
