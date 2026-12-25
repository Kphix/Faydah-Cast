import type { Bindings } from "./env";

/** The companies that deliver notifications. Nothing is ever sent to any other address. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const PASS_LASTS_MS = 12 * 3_600_000;
const KEEP_TRYING_SECONDS = 3600;

export function isPushAddress(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && url.port === "" && PUSH_HOSTS.some((host) => host.test(url.hostname));
}

const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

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

/**
 * Wakes one phone. The message is empty on purpose: the app then asks us what to show, so the
 * push company never learns what someone listens to.
 */
export async function wake(env: Bindings, endpoint: string, now: number): Promise<"sent" | "gone" | "failed"> {
  const key = readKey(env);
  if (!key || !isPushAddress(endpoint)) return "failed";
  const pass = await passFor(env, key, new URL(endpoint).origin, now);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { authorization: `vapid t=${pass}, k=${publicKey(env)}`, ttl: String(KEEP_TRYING_SECONDS), urgency: "high" },
  });
  if (response.ok) return "sent";
  if (response.status === 404 || response.status === 410) return "gone";
  console.error(`A push service refused a reminder: ${response.status} ${await response.text()}`);
  return "failed";
}
