import type { CalendarProvider } from "../shared/types";
import type { Bindings } from "./env";
import { keyedHash } from "./util";

// Talking to Google Calendar and Outlook. Both are asked only for events this app made: it never lists anyone's meetings.

const WAIT_MS = 20_000;
/** Names our own events in Outlook. Never change it, or the app loses track of them. */
const OUTLOOK_MARK = "String {7c1f3f0e-52a4-4b43-9d5b-6a0e4f7b2d18} Name PrayerBlock";

export class CalendarError extends Error {
  /** needsSignIn: they took the permission back, or it ran out, so trying again won't help. */
  constructor(message: string, readonly needsSignIn = false) {
    super(message);
  }
}

export interface CalendarEvent { startsAt: number; endsAt: number; title: string; note: string }
/** A block found in the calendar. Its times are NaN if someone turned it into an all-day event. */
export interface Found { id: string; key: string; startsAt: number; endsAt: number }
export type Edit = { key: string; do: "add"; event: CalendarEvent } | { key: string; do: "change"; id: string; event: CalendarEvent } | { key: string; do: "remove"; id: string };
/** The event's id, or null when that one edit failed. */
export type Done = string | null;

interface Tokens { access_token?: string; refresh_token?: string; scope?: string; id_token?: string; error?: string }
interface Request { method: string; path: string; body?: unknown }

interface Service {
  clientId: (env: Bindings) => string | undefined;
  secret: (env: Bindings) => string | undefined;
  signIn: (env: Bindings) => string;
  token: (env: Bindings) => string;
  scope: string;
  /** The part of the scope without which nothing works. People can untick it on Google's page. */
  needs: string;
  extra: Record<string, string>;
  find: (env: Bindings, access: string, mark: string, from: number, to: number) => Promise<Found[]>;
  request: (edit: Edit, mark: string) => Request;
  /** Sends many at once, because the free Cloudflare plan allows few requests a run. Answers come back in order, as a status and a body. */
  sendAll: (env: Bindings, access: string, requests: Request[]) => Promise<{ status: number; id?: string }[]>;
  most: number;
}

async function ask(url: string, access: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(WAIT_MS) });
  if (!response.ok) throw new CalendarError(`The calendar answered ${response.status}: ${(await response.text()).slice(0, 300)}`, response.status === 401);
  return response;
}
const time = (value: { dateTime?: string } | undefined, zone = "") => Date.parse(value?.dateTime ? value.dateTime + zone : "");
const iso = (at: number) => new Date(at).toISOString();

const googleApi = (env: Bindings) => env.GOOGLE_URL || "https://www.googleapis.com";
const google: Service = {
  clientId: (env) => env.GOOGLE_CLIENT_ID,
  secret: (env) => env.GOOGLE_CLIENT_SECRET,
  signIn: (env) => `${env.GOOGLE_URL || "https://accounts.google.com"}/o/oauth2/v2/auth`,
  token: (env) => `${env.GOOGLE_URL || "https://oauth2.googleapis.com"}/token`,
  scope: "openid email https://www.googleapis.com/auth/calendar.events.owned",
  needs: "calendar.events.owned",
  // Google gives a lasting token only when it asks each time.
  extra: { access_type: "offline", prompt: "consent" },
  async find(env, access, mark, from, to) {
    const query = new URLSearchParams({ privateExtendedProperty: `madeBy=${mark}`, timeMin: iso(from), timeMax: iso(to), singleEvents: "true", maxResults: "500", fields: "items(id,start,end,extendedProperties/private)" });
    const { items = [] } = await (await ask(`${googleApi(env)}/calendar/v3/calendars/primary/events?${query}`, access))
      .json<{ items?: { id: string; start?: { dateTime?: string }; end?: { dateTime?: string }; extendedProperties?: { private?: { block?: string } } }[] }>();
    return items.map(({ id, start, end, extendedProperties }) => ({ id, key: extendedProperties?.private?.block ?? "", startsAt: time(start), endsAt: time(end) }));
  },
  request(edit, mark) {
    const events = "/calendar/v3/calendars/primary/events";
    if (edit.do === "remove") return { method: "DELETE", path: `${events}/${edit.id}` };
    const { startsAt, endsAt, title, note } = edit.event;
    const body = {
      // Clearing the date covers one that was turned into an all-day event.
      summary: title, description: note, start: { dateTime: iso(startsAt), date: null }, end: { dateTime: iso(endsAt), date: null }, transparency: "opaque",
      extendedProperties: { private: { madeBy: mark, block: edit.key } },
    };
    return edit.do === "add" ? { method: "POST", path: events, body } : { method: "PATCH", path: `${events}/${edit.id}`, body };
  },
  async sendAll(env, access, requests) {
    const edge = `batch_${crypto.randomUUID()}`;
    const parts = requests.map(({ method, path, body }, i) =>
      `--${edge}\r\nContent-Type: application/http\r\nContent-ID: <${i}>\r\n\r\n${method} ${path} HTTP/1.1\r\n${body ? `Content-Type: application/json\r\n\r\n${JSON.stringify(body)}` : ""}\r\n`);
    const response = await ask(`${googleApi(env)}/batch/calendar/v3`, access, { method: "POST", headers: { "content-type": `multipart/mixed; boundary=${edge}` }, body: `${parts.join("")}--${edge}--` });
    const theirs = /boundary="?([^";]+)"?/.exec(response.headers.get("content-type") ?? "")?.[1];
    if (!theirs) throw new CalendarError("Google's answer to several requests was not understood.");
    const answers = requests.map(() => ({ status: 0 }) as { status: number; id?: string });
    // Read as bytes: the server warns about reading several parts in one as text.
    for (const part of new TextDecoder().decode(await response.arrayBuffer()).split(`--${theirs}`)) {
      const which = Number(/content-id:\s*<response-(\d+)>/i.exec(part)?.[1] ?? NaN);
      const status = Number(/HTTP\/[\d.]+ (\d{3})/.exec(part)?.[1] ?? 0);
      if (!answers[which]) continue;
      const json = part.slice(part.indexOf("{"), part.lastIndexOf("}") + 1);
      answers[which] = { status, id: status < 300 && json ? (JSON.parse(json) as { id?: string }).id : undefined };
    }
    return answers;
  },
  most: 50,
};

const graph = (env: Bindings) => `${env.MICROSOFT_URL || "https://graph.microsoft.com"}/v1.0`;
const microsoftSignIn = (env: Bindings) => `${env.MICROSOFT_URL || "https://login.microsoftonline.com"}/common/oauth2/v2.0`;
const microsoft: Service = {
  clientId: (env) => env.MICROSOFT_CLIENT_ID,
  secret: (env) => env.MICROSOFT_CLIENT_SECRET,
  signIn: (env) => `${microsoftSignIn(env)}/authorize`,
  token: (env) => `${microsoftSignIn(env)}/token`,
  scope: "openid profile offline_access https://graph.microsoft.com/Calendars.ReadWrite",
  needs: "Calendars.ReadWrite",
  extra: { prompt: "select_account" },
  async find(env, access, mark, from, to) {
    // Outlook can only match the beginning of our own note on an event, so it is asked month by month.
    const months = new Set<string>();
    for (let at = from; at < to + 86_400_000; at += 86_400_000) months.add(iso(at).slice(0, 7));
    const query = new URLSearchParams({
      $filter: [...months].map((month) => `singleValueExtendedProperties/Any(ep: ep/id eq '${OUTLOOK_MARK}' and startswith(ep/value, '${mark}/${month}'))`).join(" or "),
      $expand: `singleValueExtendedProperties($filter=id eq '${OUTLOOK_MARK}')`, $select: "id,start,end,isAllDay", $top: "500",
    });
    const { value } = await (await ask(`${graph(env)}/me/events?${query}`, access))
      .json<{ value: { id: string; isAllDay?: boolean; start?: { dateTime?: string }; end?: { dateTime?: string }; singleValueExtendedProperties?: { value: string }[] }[] }>();
    return value.map(({ id, isAllDay, start, end, singleValueExtendedProperties: marks }) => ({
      id, key: marks?.[0]?.value.slice(mark.length + 1) ?? "", startsAt: isAllDay ? NaN : time(start, "Z"), endsAt: isAllDay ? NaN : time(end, "Z"),
    }));
  },
  request(edit, mark) {
    if (edit.do === "remove") return { method: "DELETE", path: `/me/events/${edit.id}` };
    const { startsAt, endsAt, title, note } = edit.event;
    const at = (value: number) => ({ dateTime: iso(value).slice(0, 19), timeZone: "UTC" });
    const body = { subject: title, body: { contentType: "text", content: note }, start: at(startsAt), end: at(endsAt), isAllDay: false, showAs: "busy" };
    return edit.do === "add"
      ? { method: "POST", path: "/me/events", body: { ...body, singleValueExtendedProperties: [{ id: OUTLOOK_MARK, value: `${mark}/${edit.key}` }] } }
      : { method: "PATCH", path: `/me/events/${edit.id}`, body };
  },
  async sendAll(env, access, requests) {
    const { responses } = await (await ask(`${graph(env)}/$batch`, access, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requests: requests.map(({ method, path, body }, i) => ({ id: String(i), method, url: path, ...(body ? { body, headers: { "content-type": "application/json" } } : {}) })) }),
    })).json<{ responses: { id: string; status: number; body?: { id?: string } }[] }>();
    const byId = new Map(responses.map((one) => [one.id, one]));
    return requests.map((_, i) => ({ status: byId.get(String(i))?.status ?? 0, id: byId.get(String(i))?.body?.id }));
  },
  most: 20,
};

const SERVICES: Record<CalendarProvider, Service> = { google, microsoft };

/** The calendars this copy of the app has keys for. */
export const providersOn = (env: Bindings) => (Object.keys(SERVICES) as CalendarProvider[]).filter((name) => SERVICES[name].clientId(env) && SERVICES[name].secret(env));

const comesBackTo = (env: Bindings) => `${new URL(env.BASE_URL).origin}/api/calendar/back`;
const verifierFor = (env: Bindings, state: string) => keyedHash(env.BETTER_AUTH_SECRET, `calendar-verifier ${state}`);

/** Google's or Microsoft's own page, where someone agrees. */
export async function signInPage(env: Bindings, provider: CalendarProvider, state: string): Promise<string> {
  const service = SERVICES[provider];
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(await verifierFor(env, state)));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${service.signIn(env)}?${new URLSearchParams({
    client_id: service.clientId(env)!, redirect_uri: comesBackTo(env), response_type: "code", scope: service.scope, state, code_challenge: challenge, code_challenge_method: "S256", ...service.extra,
  })}`;
}

async function askForTokens(env: Bindings, provider: CalendarProvider, values: Record<string, string>): Promise<Tokens & { access_token: string }> {
  const service = SERVICES[provider];
  const response = await fetch(service.token(env), {
    method: "POST", body: new URLSearchParams({ client_id: service.clientId(env) ?? "", client_secret: service.secret(env) ?? "", ...values }), signal: AbortSignal.timeout(WAIT_MS),
  });
  const reply = (await response.json<Tokens>().catch(() => null)) ?? {};
  if (!response.ok || !reply.access_token) throw new CalendarError(`${provider} gave no token: ${response.status} ${reply.error ?? ""}`, ["invalid_grant", "interaction_required", "consent_required"].includes(reply.error ?? ""));
  return reply as Tokens & { access_token: string };
}

/** Swaps the code they came back with for a lasting token. */
export async function finishSignIn(env: Bindings, provider: CalendarProvider, code: string, state: string): Promise<{ token: string; account: string }> {
  const reply = await askForTokens(env, provider, { grant_type: "authorization_code", code, redirect_uri: comesBackTo(env), code_verifier: await verifierFor(env, state) });
  if (!reply.refresh_token || !reply.scope?.includes(SERVICES[provider].needs)) throw new CalendarError(`${provider} didn't allow changes to the calendar.`, true);
  // It came straight from the service over a secure connection, so its signature needs no check. It is only shown back to them.
  const [, claims = ""] = (reply.id_token ?? "").split(".");
  const bytes = Uint8Array.from(atob(claims.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
  const about = claims ? (JSON.parse(new TextDecoder().decode(bytes)) as { email?: string; preferred_username?: string }) : {};
  return { token: reply.refresh_token, account: about.email ?? about.preferred_username ?? "" };
}

/** Someone's calendar, open for a short while. */
export interface OpenCalendar {
  /** A newer lasting token, when the service handed one out. */
  token: string;
  find(from: number, to: number): Promise<Found[]>;
  edit(edits: Edit[]): Promise<Done[]>;
}

export async function openCalendar(env: Bindings, provider: CalendarProvider, token: string): Promise<OpenCalendar> {
  const service = SERVICES[provider];
  const mark = new URL(env.BASE_URL).host;
  const { access_token: access, refresh_token: newer } = await askForTokens(env, provider, { grant_type: "refresh_token", refresh_token: token });
  return {
    token: newer ?? token,
    find: (from, to) => service.find(env, access, mark, from, to),
    async edit(edits) {
      const done: Done[] = [];
      for (let i = 0; i < edits.length; i += service.most) {
        const some = edits.slice(i, i + service.most);
        const answers = await service.sendAll(env, access, some.map((edit) => service.request(edit, mark)));
        answers.forEach(({ status, id }, n) => {
          const edit = some[n]!;
          const worked = (status >= 200 && status < 300) || (edit.do === "remove" && (status === 404 || status === 410));
          if (!worked) console.warn(`The calendar refused to ${edit.do} a block: ${status}`);
          done.push(worked ? (edit.do === "add" ? id ?? null : edit.id) : null);
        });
      }
      return done;
    },
  };
}

/** Gives the permission back. Microsoft has no way to ask for that, so people remove it from their account page. */
export async function giveBack(env: Bindings, provider: CalendarProvider, token: string): Promise<void> {
  if (provider === "google") await fetch(`${env.GOOGLE_URL || "https://oauth2.googleapis.com"}/revoke`, { method: "POST", body: new URLSearchParams({ token }), signal: AbortSignal.timeout(WAIT_MS) });
}

async function lockKey(env: Bindings): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.BETTER_AUTH_SECRET), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: new TextEncoder().encode("calendar tokens") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/** Tokens are kept locked, so a copy of the database alone opens nobody's calendar. */
export async function lock(env: Bindings, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await lockKey(env), new TextEncoder().encode(token)));
  return Buffer.concat([iv, locked]).toString("base64");
}
export async function unlock(env: Bindings, kept: string): Promise<string> {
  const bytes = new Uint8Array(Buffer.from(kept, "base64"));
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, await lockKey(env), bytes.subarray(12)));
  } catch {
    throw new CalendarError("A calendar token can't be read. Was BETTER_AUTH_SECRET changed?", true);
  }
}
