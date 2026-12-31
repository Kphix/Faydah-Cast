import { Hono } from "hono";
import { weekly as words, type WeeklyKind } from "../../brand/weekly";
import type { AdminPoll, Touch } from "../../shared/types";
import { adminOnly, readyListener } from "../auth";
import type { AppEnv } from "../env";
import { pickGoodHours } from "../goodTime";
import { monthOf } from "../searches";
import { DAY_MS, fail, readJson, text, uuid, whole } from "../util";
import { clearVoices, readyVoice } from "../voice";
import { answersOf, ENOUGH_ANSWERS, type PollRow, resultsOf, weeklyFor, weeklySettings } from "../weekly";
import { logged } from "./admin";

const AUDIENCES = ["everyone", "members", "tag", "segment"] as const;
/** With fewer people than this, the hours could point to someone. */
const ENOUGH_PEOPLE = 5;
/** Only the names in this list ever become part of a query. */
const SWITCHES: Record<string, string> = { checkIns: "check_ins = ?1", searches: "keep_searches = ?1", goodTime: "good_time_since = CASE WHEN ?1 = 1 THEN COALESCE(good_time_since, ?3) END, good_hour = CASE WHEN ?1 = 1 THEN good_hour END" };

export const weekly = new Hono<AppEnv>()
  /** Asks for the message on the home page now. Asking counts as seeing it. */
  .post("/weekly", async (c) => c.json(await weeklyFor(c.env, readyListener(c).id, Date.now())))
  .put("/weekly/:id", async (c) => {
    const listener = readyListener(c);
    const db = c.env.MAIN_DB;
    const id = whole(Number(c.req.param("id")), "Message", 1, Number.MAX_SAFE_INTEGER);
    const body = await readJson(c);
    const card = await db.prepare("SELECT kind, about_id, outcome FROM weekly_messages WHERE id = ? AND user_id = ?").bind(id, listener.id).first<{ kind: WeeklyKind; about_id: string | null; outcome: string | null }>();
    if (!card) fail(404, "That message isn't here any more.");
    const now = Date.now();
    /** Only the first answer counts, however often it is sent. */
    const settle = async (outcome: "answered" | "closed") =>
      (await db.prepare("UPDATE weekly_messages SET outcome = ?, answered_at = ? WHERE id = ? AND outcome IS NULL").bind(outcome, now, id).run()).meta.changes === 1;
    if (body.closed === true) await settle("closed");
    else if (card.kind === "rating") {
      const stars = whole(body.stars, "Rating", 1, 5);
      const message = text(body.message, "Your message", 3000, false);
      if (await settle("answered")) {
        await db.batch([
          db.prepare("INSERT INTO ratings (month, stars, people) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET people = people + 1").bind(monthOf(now), stars),
          // Their words come with their email, as the card says. The stars never do.
          ...(message ? [db.prepare("INSERT INTO feedback (user_id, message, created_at) VALUES (?, ?, ?)").bind(listener.id, message, now)] : []),
        ]);
      }
    } else if (card.kind === "question") {
      const poll = await db.prepare("SELECT choices FROM polls WHERE id = ? AND ends_at > ?").bind(card.about_id, now).first<{ choices: string }>();
      if (!poll) fail(409, "That question has closed. Jazakum Allahu khayran for looking.");
      const choice = whole(body.choice, "Choice", 0, (JSON.parse(poll.choices) as string[]).length - 1);
      if (await settle("answered")) await db.prepare("UPDATE polls SET votes = json_set(votes, ?1, json_extract(votes, ?1) + 1) WHERE id = ?2").bind(`$[${choice}]`, card.about_id).run();
    } else await settle("answered");
    return c.json({ ok: true });
  })
  .put("/me/switches", async (c) => {
    const listener = readyListener(c);
    const { name, on } = await readJson(c);
    const change = typeof name === "string" && Object.hasOwn(SWITCHES, name) ? SWITCHES[name]! : fail(400, "That request was not understood.");
    if (typeof on !== "boolean") fail(400, "That request was not understood.");
    const now = Date.now();
    await c.env.MAIN_DB.prepare(`UPDATE profiles SET ${change} WHERE user_id = ?2 AND ?3 > 0`).bind(on ? 1 : 0, listener.id, now).run();
    if (name === "goodTime" && on) c.executionCtx.waitUntil(pickGoodHours(c.env, now, listener.id));
    return c.json({ ok: true });
  })

  .get("/admin/touch", adminOnly, async (c) => {
    const [settings, ratings, hours, poll, news] = await Promise.all([
      weeklySettings(c.env),
      c.env.MAIN_DB.prepare("SELECT stars, SUM(people) AS people FROM ratings WHERE month >= ? GROUP BY stars").bind(monthOf(Date.now() - 90 * DAY_MS)).all<{ stars: number; people: number }>(),
      c.env.MAIN_DB.prepare("SELECT good_hour AS hour, COUNT(*) AS people FROM profiles WHERE good_hour IS NOT NULL GROUP BY good_hour").all<{ hour: number; people: number }>(),
      c.env.MAIN_DB.prepare("SELECT question FROM polls WHERE ends_at > ? ORDER BY ends_at LIMIT 1").bind(Date.now()).first<{ question: string }>(),
      c.env.MAIN_DB.prepare("SELECT title FROM posts WHERE (poll_id IS NOT NULL OR opens <> '') AND published_at > ? ORDER BY published_at DESC LIMIT 1").bind(Date.now() - 28 * DAY_MS).first<{ title: string }>(),
    ]);
    const known = hours.results.reduce((sum, { people }) => sum + people, 0);
    const stars = [1, 2, 3, 4, 5].map((given) => ratings.results.find((one) => one.stars === given)?.people ?? 0);
    return c.json<Touch>({
      settings, question: poll?.question ?? null, news: news?.title ?? null,
      // With fewer, a rating could be matched to the words that came with it.
      ratings: stars.reduce((sum, one) => sum + one, 0) >= ENOUGH_ANSWERS ? stars : null,
      hours: known >= ENOUGH_PEOPLE ? Array.from({ length: 24 }, (_, hour) => hours.results.find((one) => one.hour === hour)?.people ?? 0) : null,
    });
  })
  .put("/admin/touch", adminOnly, async (c) => {
    const body = await readJson(c);
    const { turn, on } = body;
    if (typeof on !== "boolean" || !Array.isArray(turn) || turn.length !== words.turn.length || !words.turn.every((kind) => turn.includes(kind))) fail(400, "That request was not understood.");
    const voiceId = body.voiceId === null ? null : await readyVoice(c.env, body.voiceId);
    const old = (await weeklySettings(c.env)).voice;
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare(
        `INSERT INTO weekly_settings (id, is_on, turn, rating, thanks_title, thanks_body, voice_id) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT DO UPDATE SET is_on = ?1, turn = ?2, rating = ?3, thanks_title = ?4, thanks_body = ?5, voice_id = ?6`,
      ).bind(on ? 1 : 0, JSON.stringify(turn), text(body.rating, "The question", 120, false), text(body.thanksTitle, "Title", 60, false), text(body.thanksBody, "Message", 1000, false), voiceId),
      logged(c, on ? "Changed the weekly message" : "Switched off the weekly message", "weekly"),
    ]);
    if (old && old.id !== voiceId) await clearVoices(c.env, Date.now(), [old.id]);
    return c.json(await weeklySettings(c.env));
  })

  .get("/admin/polls", adminOnly, async (c) => {
    const { results } = await c.env.MAIN_DB.prepare(
      "SELECT p.*, COALESCE((SELECT name FROM tags WHERE id = target_id), (SELECT name FROM segments WHERE id = target_id)) AS target, (SELECT id FROM posts WHERE poll_id = p.id LIMIT 1) AS post_id FROM polls p ORDER BY created_at DESC LIMIT 100",
    ).all<PollRow & { target: string | null; post_id: string | null }>();
    return c.json(results.map((row): AdminPoll => ({ id: row.id, question: row.question, audience: row.audience, target: row.target, endsAt: row.ends_at, answers: answersOf(row), results: resultsOf(row), postId: row.post_id })));
  })
  .post("/admin/polls", adminOnly, async (c) => {
    const body = await readJson(c);
    const choices = Array.isArray(body.choices) ? body.choices.map((one) => text(one, "Choice", 80, false)).filter(Boolean) : [];
    if (choices.length < 2 || choices.length > 4 || new Set(choices).size < choices.length) fail(400, "Write two to four different choices.");
    const audience = AUDIENCES.find((one) => one === body.audience) ?? fail(400, "Choose who sees it.");
    const days = body.days === 14 ? 14 : 7;
    const [id, now] = [crypto.randomUUID(), Date.now()];
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO polls (id, question, choices, votes, audience, target_id, ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, text(body.question, "Your question", 200), JSON.stringify(choices), JSON.stringify(choices.map(() => 0)), audience, audience === "tag" || audience === "segment" ? uuid(body.targetId, "Group") : null, now + days * DAY_MS, now),
      logged(c, "Asked people a question", id),
    ]);
    return c.json({ id }, 201);
  })
  .post("/admin/polls/:id/end", adminOnly, async (c) => {
    const now = Date.now();
    await c.env.MAIN_DB.prepare("UPDATE polls SET ends_at = ?1 WHERE id = ?2 AND ends_at > ?1").bind(now, uuid(c.req.param("id"), "Question")).run();
    return c.json({ ok: true });
  })
  /** A draft of "You said, we did", with the results in it. The owner writes what changed, then publishes it. */
  .post("/admin/polls/:id/news", adminOnly, async (c) => {
    const poll = await c.env.MAIN_DB.prepare("SELECT * FROM polls WHERE id = ?").bind(uuid(c.req.param("id"), "Question")).first<PollRow>();
    if (!poll) fail(404, "That question isn't here.");
    if (!resultsOf(poll)) fail(409, `Wait for ${ENOUGH_ANSWERS} answers first, so nobody's answer can be guessed.`);
    const [id, now] = [crypto.randomUUID(), Date.now()];
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO posts (id, kind, title, body, poll_id, created_at) VALUES (?, 'news', ?, ?, ?, ?)").bind(id, "What we changed because of you", `${answersOf(poll)} of you answered: ${poll.question}`, poll.id, now),
      logged(c, "Created news from a question", id),
    ]);
    return c.json({ id }, 201);
  })
  .delete("/admin/polls/:id", adminOnly, async (c) => {
    const id = uuid(c.req.param("id"), "Question");
    await c.env.MAIN_DB.batch([c.env.MAIN_DB.prepare("DELETE FROM polls WHERE id = ?").bind(id), logged(c, "Deleted a question", id)]);
    return c.json({ ok: true });
  });
