import { captions } from "../brand/captions";
import type { AppContext, Bindings } from "./env";
import { DAY_MS } from "./util";

const SONIOX = "https://api.soniox.com";
/** Soniox refuses anything longer. */
const LONGEST_MS = 300 * 60_000;
const AT_ONCE = 2;
/** A job that was being sent when the app stopped is not sent again by itself, because it may already be costing money. */
const LOST_MS = 10 * 60_000;
const TOO_LONG_MS = DAY_MS;

interface Job { audio_file_id: string; job_id: string | null; fetch_key: string; duration_ms: number; created_at: number; title: string; show_title: string }

/** Asks for the words of a recording. Does nothing on a copy of the app without a Soniox key. */
export function queueTranscript(env: Bindings, audioFileId: string): D1PreparedStatement[] {
  if (!env.SONIOX_API_KEY) return [];
  const fetchKey = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const now = Date.now();
  return [env.MAIN_DB.prepare(
    `INSERT INTO transcripts (audio_file_id, status, fetch_key, created_at, updated_at) VALUES (?1, 'queued', ?2, ?3, ?3)
     ON CONFLICT (audio_file_id) DO UPDATE SET status = 'queued', fetch_key = ?2, job_id = NULL, problem = NULL, created_at = ?3, updated_at = ?3 WHERE status IN ('done', 'failed')`,
  ).bind(audioFileId, fetchKey, now)];
}

const soniox = (env: Bindings, path: string, options: RequestInit = {}) =>
  fetch(`${env.SONIOX_URL || SONIOX}/v1${path}`, { ...options, headers: { authorization: `Bearer ${env.SONIOX_API_KEY}`, ...(options.body ? { "content-type": "application/json" } : {}) } });

/** What to tell the owner, in words they can act on. */
function problemFor(status: number): string {
  if (status === 401 || status === 403) return "Soniox didn't accept the key. Check SONIOX_API_KEY in Cloudflare, then try again.";
  if (status === 402) return "Your Soniox account is out of credit. Add some, then try again.";
  return "Soniox couldn't take this recording. Try again in a few minutes.";
}

const settle = (env: Bindings, id: string, status: "working" | "done" | "failed", { job = null, problem = null, now }: { job?: string | null; problem?: string | null; now: number }) =>
  env.MAIN_DB.prepare("UPDATE transcripts SET status = ?, job_id = COALESCE(?, job_id), problem = ?, fetch_key = CASE WHEN ? = 'working' THEN fetch_key END, updated_at = ? WHERE audio_file_id = ?")
    .bind(status, job, problem, status, now, id).run();

async function send(env: Bindings, job: Job, now: number): Promise<void> {
  const id = job.audio_file_id;
  // Claimed first, so two runs can't both pay for it.
  const { meta } = await env.MAIN_DB.prepare("UPDATE transcripts SET status = 'sending', updated_at = ? WHERE audio_file_id = ? AND status = 'queued'").bind(now, id).run();
  if (meta.changes === 0) return;
  if (job.duration_ms > LONGEST_MS) return void await settle(env, id, "failed", { problem: "This recording is longer than 5 hours, which is the most Soniox takes. Split it into parts.", now });
  if (now - job.created_at > TOO_LONG_MS) return void await settle(env, id, "failed", { problem: "Soniox has been too busy to take this recording. Try again.", now });
  const response = await soniox(env, "/transcriptions", {
    method: "POST",
    body: JSON.stringify({
      model: "stt-async-v6",
      audio_url: `${env.BASE_URL}/api/transcribing/${job.fetch_key}`,
      language_hints: captions.languages,
      context: { general: [{ key: "topic", value: captions.subject }, { key: "show", value: job.show_title }, { key: "title", value: job.title }], terms: captions.spellings },
    }),
  });
  if (response.status === 429 || response.status >= 500) {
    await env.MAIN_DB.prepare("UPDATE transcripts SET status = 'queued', updated_at = ? WHERE audio_file_id = ?").bind(now, id).run();
    return;
  }
  if (!response.ok) {
    console.error(`Soniox refused a recording: ${response.status} ${await response.text()}`);
    return void await settle(env, id, "failed", { problem: problemFor(response.status), now });
  }
  await settle(env, id, "working", { job: (await response.json<{ id: string }>()).id, now });
}

async function collect(env: Bindings, job: Job, now: number): Promise<void> {
  const id = job.audio_file_id;
  const path = `/transcriptions/${job.job_id}`;
  const response = await soniox(env, path);
  if (!response.ok && response.status !== 404) return console.error(`Soniox status check failed: ${response.status}`);
  const { status, error_message } = response.ok ? await response.json<{ status: string; error_message?: string | null }>() : { status: "error", error_message: "The job is gone." };
  if (status === "error" || (status !== "completed" && now - job.created_at > TOO_LONG_MS)) {
    console.error(`Soniox couldn't finish a recording: ${error_message ?? status}`);
    await soniox(env, path, { method: "DELETE" });
    return void await settle(env, id, "failed", { problem: "Soniox couldn't make out this recording. Check that it plays, then try again.", now });
  }
  if (status !== "completed") return;

  const words = await soniox(env, `${path}/transcript`);
  if (!words.ok) return console.error(`Soniox transcript failed: ${words.status}`);
  // Stored as it came. The owner's own page turns it into lines, because an hour of speech is a lot of work for one request here.
  const key = `transcripts/${id}/${crypto.randomUUID()}`;
  await env.MEDIA.put(key, await words.arrayBuffer());
  const old = await env.MAIN_DB.prepare("SELECT draft_key, live_key FROM transcripts WHERE audio_file_id = ?").bind(id).first<{ draft_key: string | null; live_key: string | null }>();
  // The recording may have been replaced or deleted while Soniox was listening.
  if (!old) return void await env.MEDIA.delete(key);
  await env.MAIN_DB.prepare("UPDATE transcripts SET draft_key = ? WHERE audio_file_id = ?").bind(key, id).run();
  await settle(env, id, "done", { now });
  if (old.draft_key && old.draft_key !== old.live_key) await env.MEDIA.delete(old.draft_key);
  // Nothing of ours needs to stay with them. Anything missed here they delete themselves after 30 days.
  const { status: removed } = await soniox(env, path, { method: "DELETE" });
  if (removed >= 400) console.error(`Soniox kept a finished job: ${removed}`);
}

/** Runs every minute: sends what is waiting, and brings back what is finished. */
export async function runTranscripts(env: Bindings, now: number): Promise<void> {
  if (!env.SONIOX_API_KEY) return;
  await env.MAIN_DB.prepare("UPDATE transcripts SET status = 'failed', fetch_key = NULL, problem = 'Sending it was interrupted. Try again.', updated_at = ?1 WHERE status = 'sending' AND updated_at < ?2").bind(now, now - LOST_MS).run();
  const { results } = await env.MAIN_DB.prepare(
    `SELECT t.audio_file_id, t.job_id, t.fetch_key, t.created_at, t.status, a.duration_ms, e.title, s.title AS show_title
     FROM transcripts t JOIN audio_files a ON a.id = t.audio_file_id JOIN episodes e ON e.id = a.episode_id JOIN shows s ON s.id = e.show_id
     WHERE t.status IN ('queued', 'working') ORDER BY t.updated_at LIMIT ?`,
  ).bind(AT_ONCE).all<Job & { status: "queued" | "working" }>();
  for (const job of results) {
    try {
      await (job.status === "queued" ? send : collect)(env, job, now);
      if (job.status === "working") await env.MAIN_DB.prepare("UPDATE transcripts SET updated_at = ? WHERE audio_file_id = ? AND status = 'working'").bind(now, job.audio_file_id).run();
    } catch (error) {
      console.error("Transcript run failed:", error);
    }
  }
}

/** Where a recording's words are stored, for tidying up when it goes. */
export async function wordFiles(c: AppContext, audioFileIds: string[]): Promise<string[]> {
  const { results } = await c.env.MAIN_DB.prepare("SELECT draft_key, live_key FROM transcripts WHERE audio_file_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(audioFileIds)).all<{ draft_key: string | null; live_key: string | null }>();
  return [...new Set(results.flatMap(({ draft_key, live_key }) => [draft_key, live_key]).filter((key) => key !== null))];
}
