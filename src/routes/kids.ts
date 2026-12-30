import { Hono } from "hono";
import { brand } from "../../brand/brand";
import type { KidsStories, StoryPlays } from "../../shared/types";
import { isOpen, isPaying, OPENED, openedValues } from "../access";
import { adminOnly, readyListener } from "../auth";
import type { AppContext, AppEnv, Bindings, Listener } from "../env";
import { EPISODE_COLUMNS, EPISODE_TABLES, type EpisodeRow, IS_STORY, isFreeNow, seesStories, toEpisode } from "../episodes";
import { DAY_MS, fail, keyedHash, readJson, utcDay } from "../util";

const MAX_WRONG = 5;
const WAIT_MS = 5 * 60_000;
/** Someone who just typed the code we emailed has shown who they are, so they can choose a new parent code. */
const FRESH_MS = 10 * 60_000;
const PLAYS_DAYS = 30;
const groups = JSON.stringify(brand.kids.groups.map(({ id }) => id));

type StoryRow = EpisodeRow & { child_ages: string; child_questions: string };

function parentCode(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) fail(400, "The code is four numbers.");
  return value;
}
const scramble = (env: Bindings, userId: string, code: string) => keyedHash(env.BETTER_AUTH_SECRET, `kids:${userId}:${code}`);

/** Refuses a wrong code, and makes someone who keeps guessing wait. No code means there is nothing to check. */
async function checkCode(c: AppContext, listener: Listener, value: unknown): Promise<void> {
  const db = c.env.MAIN_DB;
  const saved = await db.prepare("SELECT code_hash FROM kids_codes WHERE user_id = ?").bind(listener.id).first<{ code_hash: string }>();
  if (!saved) return;
  const hash = await scramble(c.env, listener.id, parentCode(value));
  const now = Date.now();
  // The try is counted before it is checked, so many at once can't slip through.
  const { meta } = await db.prepare(
    "UPDATE kids_codes SET wrong = CASE WHEN wrong_at > ?2 THEN wrong + 1 ELSE 1 END, wrong_at = ?1 WHERE user_id = ?3 AND NOT (wrong >= ?4 AND wrong_at > ?2)",
  ).bind(now, now - WAIT_MS, listener.id, MAX_WRONG).run();
  if (meta.changes === 0) fail(429, "Too many wrong tries. Wait five minutes, or get a new code by email.");
  if (hash !== saved.code_hash) fail(403, "That code isn't right. Try again.");
  await db.prepare("UPDATE kids_codes SET wrong = 0, wrong_at = 0 WHERE user_id = ?").bind(listener.id).run();
}

/** What /me says: null when Kids stories isn't there for them. The owner sees it before anyone else, to try it. */
export async function kidsFor(env: Bindings, listener: Listener): Promise<{ hasCode: boolean } | null> {
  if (!listener.ready || !seesStories(listener)) return null;
  const row = await env.MAIN_DB.prepare(
    `SELECT EXISTS (SELECT 1 FROM ${EPISODE_TABLES} WHERE ${IS_STORY} AND e.child_ages IN (SELECT value FROM json_each(?))) AS any_story, EXISTS (SELECT 1 FROM kids_codes WHERE user_id = ?) AS has_code`,
  ).bind(Date.now(), groups, listener.id).first<{ any_story: number; has_code: number }>();
  return listener.isAdmin || row!.any_story === 1 ? { hasCode: row!.has_code === 1 } : null;
}

export const kids = new Hono<AppEnv>()
  /** Only the stories this family can play. A child never sees a locked one. */
  .get("/kids", async (c) => {
    const listener = readyListener(c);
    if (!seesStories(listener)) return c.json<KidsStories>({ stories: [], locked: 0 });
    const now = Date.now();
    const [{ results }, opened] = await Promise.all([
      c.env.MAIN_DB.prepare(
        `SELECT ${EPISODE_COLUMNS}, e.child_ages, e.child_questions FROM ${EPISODE_TABLES} WHERE ${IS_STORY} AND e.child_ages IN (SELECT value FROM json_each(?)) ORDER BY e.publish_at DESC, e.number LIMIT 500`,
      ).bind(now, groups).all<StoryRow>(),
      c.env.MAIN_DB.prepare(OPENED).bind(...openedValues(listener, now)).raw<[string | null]>(),
    ]);
    const theirs = new Set(opened.map(([id]) => id));
    const open = results.filter((row) => isFreeNow(row) || isPaying(listener) || theirs.has(row.id));
    return c.json<KidsStories>({
      stories: open.map((row) => {
        const { id, title, coverUrl, durationMs, audioVersion, hasWords } = toEpisode(row);
        return { id, title, coverUrl, durationMs, audioVersion, hasWords, ages: row.child_ages, questions: JSON.parse(row.child_questions) as string[] };
      }),
      locked: results.length - open.length,
    });
  })
  /** Counts a story being started. Nothing about who started it is kept. */
  .post("/kids/plays/:id", async (c) => {
    const listener = readyListener(c);
    const id = c.req.param("id");
    const row = await c.env.MAIN_DB.prepare(`SELECT e.is_free, e.paid_from FROM ${EPISODE_TABLES} WHERE ${IS_STORY} AND e.id = ?`).bind(Date.now(), id).first<{ is_free: number; paid_from: number | null }>();
    if (!row || !seesStories(listener) || !(await isOpen(c.env, listener, { id, isFree: isFreeNow(row) }))) fail(404, "That story isn't here.");
    await c.env.LISTENING_DB.prepare("INSERT INTO story_plays (day, episode_id, plays) VALUES (?, ?, 1) ON CONFLICT (episode_id, day) DO UPDATE SET plays = plays + 1")
      .bind(utcDay(Date.now()), id).run();
    return c.json({ ok: true });
  })
  // These two stay open whatever happens to the stories, so nobody can be shut inside.
  .post("/kids/leave", async (c) => {
    await checkCode(c, readyListener(c), (await readJson(c)).code);
    return c.json({ ok: true });
  })
  /** Sets the code. Changing it takes the old one, or a sign-in code typed in the last few minutes. */
  .put("/kids/code", async (c) => {
    const listener = readyListener(c);
    const body = await readJson(c);
    const code = parentCode(body.code);
    if (body.old !== undefined || Date.now() - listener.signedInAt > FRESH_MS) await checkCode(c, listener, body.old);
    await c.env.MAIN_DB.prepare("INSERT INTO kids_codes (user_id, code_hash) VALUES (?1, ?2) ON CONFLICT (user_id) DO UPDATE SET code_hash = ?2, wrong = 0, wrong_at = 0")
      .bind(listener.id, await scramble(c.env, listener.id, code)).run();
    return c.json({ ok: true });
  })
  .get("/admin/episodes/:id/story-plays", adminOnly, async (c) => {
    const row = await c.env.LISTENING_DB.prepare("SELECT COALESCE(SUM(plays), 0) AS plays FROM story_plays WHERE episode_id = ? AND day > ?")
      .bind(c.req.param("id"), utcDay(Date.now() - PLAYS_DAYS * DAY_MS)).first<{ plays: number }>();
    return c.json<StoryPlays>({ days: PLAYS_DAYS, plays: row!.plays });
  });
