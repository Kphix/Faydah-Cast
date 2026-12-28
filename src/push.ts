import type { Bindings } from "./env";

/** The companies that deliver notifications. Nothing is ever sent to any other address. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const PASS_LASTS_MS = 12 * 3_600_000;

export function isPushAddress(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && url.port === "" && PUSH_HOSTS.some((host) => host.test(url.hostname));
}

export const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

interface PushKey { kty: string; crv: string; x: string; y: string; d: string }
const readKey = (env: Bindings) => (env.PUSH_KEY ? (JSON.parse(env.PUSH_KEY) as PushKey) : null);

/** The half of the key that phones need when they agree to notifications. Null when notifications are off. */
export function publicKey(env: Bindings): string | null {
  const key = readKey(env);
  return key && encode(new Uint8Array([4, ...decode(key.x), ...decode(key.y)]));
}

/** A signed pass that proves to a push company who is sending (RFC 8292). */
async function passFor(env: Bindings, key: PushKey, audience: string, now: number): Promise<string> {
  const kept = await env.MAIN_DB.prepare("SELECT pass FROM push_passes WHERE audience = ? AND expires_at > ?").bind(audience, now + 60_000).first<{ pass: string }>();
  if (kept) return kept.pass;
  const expires = now + PASS_LASTS_MS;
  const json = (value: unknown) => encode(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${json({ typ: "JWT", alg: "ES256" })}.${json({ aud: audience, exp: Math.floor(expires / 1000), sub: env.BASE_URL })}`;
  const signer = await crypto.subtle.importKey("jwk", key, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, new TextEncoder().encode(unsigned));
  const pass = `${unsigned}.${encode(new Uint8Array(signature))}`;
  await env.MAIN_DB.prepare("INSERT INTO push_passes (audience, pass, expires_at) VALUES (?1, ?2, ?3) ON CONFLICT (audience) DO UPDATE SET pass = ?2, expires_at = ?3")
    .bind(audience, pass, expires).run();
  return pass;
}

export interface Phone { endpoint: string; p256dh: string; auth: string }
/** `path` is the page inside the app that a tap opens. */
export interface Notice {
  title: string; body: string; path: string;
  /** A newer notification with the same tag takes the place of the last. */
  tag?: string;
  silent?: boolean;
  /** For a prayer: how it should sound in an app that is open. sw.js reads it. */
  ring?: string;
}

export function isPhoneKey(p256dh: string, auth: string): boolean {
  try {
    const key = decode(p256dh);
    return key.length === 65 && key[0] === 4 && decode(auth).length === 16;
  } catch {
    return false;
  }
}

const bytes = (value: string) => new TextEncoder().encode(value);

async function derive(secret: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

const freshKeys = () => crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as Promise<CryptoKeyPair>;

/** Locks a message so that only that phone can read it, and not the company delivering it (RFC 8291). */
export async function lock(message: string, phone: Pick<Phone, "p256dh" | "auth">, salt = crypto.getRandomValues(new Uint8Array(16)), ours?: CryptoKeyPair): Promise<Uint8Array<ArrayBuffer>> {
  const keys = ours ?? (await freshKeys());
  const theirs = decode(phone.p256dh);
  const mine = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  // Cloudflare's types call this field $public, though the standard name is the one that works.
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, keys.privateKey, 256));
  const secret = await derive(shared, decode(phone.auth), new Uint8Array([...bytes("WebPush: info\0"), ...theirs, ...mine]), 32);
  const key = await crypto.subtle.importKey("raw", await derive(secret, salt, bytes("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await derive(secret, salt, bytes("Content-Encoding: nonce\0"), 12);
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new Uint8Array([...bytes(message), 2])));
  // The salt, a record size of 4096, then our public key and its length.
  return new Uint8Array([...salt, 0, 0, 16, 0, mine.length, ...mine, ...locked]);
}

/**
 * Sends a notification to one phone. It carries everything needed to show it, so it appears whether or not
 * the app is open. iPhones from iOS 18.4 read this layout themselves, and sw.js reads it everywhere else.
 */
export async function push(env: Bindings, phone: Phone, notice: Notice, now: number, keepTryingSeconds: number, passes = new Map<string, Promise<string>>()): Promise<"sent" | "gone" | "failed"> {
  const key = readKey(env);
  if (!key || !isPushAddress(phone.endpoint)) return "failed";
  const { origin } = new URL(phone.endpoint);
  if (!passes.has(origin)) passes.set(origin, passFor(env, key, origin, now));
  const notification = { title: notice.title, body: notice.body, navigate: `${env.BASE_URL}${notice.path}`, tag: notice.tag, silent: notice.silent, ring: notice.ring };
  const response = await fetch(phone.endpoint, {
    method: "POST",
    headers: {
      authorization: `vapid t=${await passes.get(origin)}, k=${publicKey(env)}`,
      "content-encoding": "aes128gcm", "content-type": "application/octet-stream",
      ttl: String(keepTryingSeconds), urgency: "high",
    },
    body: await lock(JSON.stringify({ web_push: 8030, notification }), phone),
  });
  if (response.ok) return "sent";
  if (response.status === 404 || response.status === 410) return "gone";
  console.error(`A push service refused a notification: ${response.status} ${await response.text()}`);
  return "failed";
}

/** Sends one notification and forgets a phone that has gone. Never throws, so one bad phone can't hold up the rest. */
export async function sendTo(env: Bindings, phone: Phone, notice: Notice, now: number, keepTryingSeconds: number): Promise<void> {
  try {
    if ((await push(env, phone, notice, now, keepTryingSeconds)) === "gone") await env.MAIN_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(phone.endpoint).run();
  } catch (error) {
    console.error("Notification failed:", error);
  }
}
