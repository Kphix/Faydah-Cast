import { createExecutionContext, type D1Migration, waitOnExecutionContext } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import { vi } from "vitest";
import { NOTICE_VERSION } from "../brand/wording";
import type { Bindings } from "../src/env";
import worker from "../src/index";

export type TestEnv = Bindings & { MAIN_MIGRATIONS: D1Migration[]; LISTENING_MIGRATIONS: D1Migration[] };
export const env = rawEnv as unknown as TestEnv;
export const ORIGIN = "http://localhost:8787";
export const OWNER = "owner@example.com";

interface CallOptions { method?: string; cookie?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string>; ip?: string }

export async function call(path: string, { method = "GET", cookie, body, raw, headers = {}, ip = "203.0.113.1" }: CallOptions = {}): Promise<Response> {
  const request = new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      "cf-connecting-ip": ip,
      ...(method === "GET" ? {} : { origin: ORIGIN }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? raw : JSON.stringify(body),
  });
  const ctx = createExecutionContext();
  const response = await worker.fetch(request as Parameters<typeof worker.fetch>[0], env, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

/** Asks for a code and reads it from the log, which is where codes go when no email key is set. */
export async function requestCode(email: string, ip?: string): Promise<string> {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const response = await call("/api/auth/email-otp/send-verification-otp", { method: "POST", body: { email, type: "sign-in" }, ip });
  const line = log.mock.calls.flat().find((entry) => String(entry).startsWith("[sign-in code]"));
  log.mockRestore();
  if (response.status !== 200) throw new Error(`No code: ${response.status} ${await response.text()}`);
  return String(line).split(" ").at(-1)!;
}

export async function signIn(email: string, { finish = true, ip }: { finish?: boolean; ip?: string } = {}): Promise<string> {
  const otp = await requestCode(email, ip);
  const response = await call("/api/auth/sign-in/email-otp", { method: "POST", body: { email, otp }, ip });
  if (response.status !== 200) throw new Error(`No sign-in: ${response.status} ${await response.text()}`);
  const cookie = response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (finish) await finishSignUp(cookie);
  return cookie;
}

export async function finishSignUp(cookie: string, choices = { emailConsent: false, targetingConsent: false }): Promise<void> {
  const response = await call("/api/me/finish", { method: "POST", cookie, body: { noticeVersion: NOTICE_VERSION, ...choices } });
  if (response.status !== 200) throw new Error(`No sign-up: ${response.status} ${await response.text()}`);
}

export const DURATION_MS = 600_000;
export const AUDIO = new Uint8Array(1000).map((_, i) => i % 251);
AUDIO.set([0x49, 0x44, 0x33]);

interface EpisodeOptions { published?: boolean; showPublished?: boolean; publishAt?: number; isFree?: boolean; childAges?: string | null }

/** Puts an episode straight into the database, for tests that aren't about publishing. */
export async function addEpisode({ published = true, showPublished = true, publishAt = Date.now() - 1000, isFree = true, childAges = null }: EpisodeOptions = {}): Promise<string> {
  const [showId, id, audioId] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const key = `audio/${id}/${audioId}`;
  await env.MEDIA.put(key, AUDIO);
  await env.MAIN_DB.batch([
    env.MAIN_DB.prepare("INSERT INTO shows (id, title, published, created_at, updated_at) VALUES (?, 'A show', ?, 0, 0)").bind(showId, showPublished ? 1 : 0),
    env.MAIN_DB.prepare("INSERT INTO episodes (id, show_id, title, status, publish_at, is_free, audio_file_id, child_ages, created_at, updated_at) VALUES (?, ?, 'An episode', ?, ?, ?, ?, ?, 0, 0)")
      .bind(id, showId, published ? "published" : "draft", publishAt, isFree ? 1 : 0, audioId, childAges),
    env.MAIN_DB.prepare("INSERT INTO audio_files (id, episode_id, storage_key, status, content_type, bytes, duration_ms, created_at) VALUES (?, ?, ?, 'ready', 'audio/mpeg', ?, ?, 0)")
      .bind(audioId, id, key, AUDIO.length, DURATION_MS),
  ]);
  return id;
}

export const count = async (db: D1Database, sql: string, ...values: unknown[]) =>
  (await db.prepare(sql).bind(...values).first<{ n: number }>())!.n;

/** The example phone in RFC 8291, which publishes its private key too. */
export const PHONE_KEYS = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };

/** Lets these people buy, as if payments were connected in test mode. */
export async function openShop(...emails: string[]): Promise<void> {
  await env.MAIN_DB.prepare("INSERT INTO stripe_setup (id, live, webhook_id, webhook_secret, portal_id, testers, connected_at) VALUES (1, 0, 'we', 'whsec', 'bpc', ?, 0)").bind(JSON.stringify(emails)).run();
}
