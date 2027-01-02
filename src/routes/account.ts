import { Hono } from "hono";
import { arabic } from "../../brand/arabic";
import { EMAIL_CONSENT, EPISODES_CONSENT, NEWS_CONSENT, NOTICE_VERSION, NOTIFICATIONS_ASK, OFFERS_CONSENT, TARGETING_CONSENT } from "../../brand/wording";
import { brand } from "../../brand/brand";
import { homeLayout } from "../../shared/home";
import type { Achievements, Goal, Me } from "../../shared/types";
import { endMemberships, membershipOf } from "../payments";
import { forgetGiven, isPaying, reaches } from "../access";
import { ownerNews } from "../alerts";
import { stopWaiting } from "../announcements";
import { readyListener, signedIn } from "../auth";
import type { AppContext, AppEnv } from "../env";
import { fail, readJson, text } from "../util";
import { disconnect } from "../calendars";
import { comeBackFor } from "../leaving";
import { kidsFor } from "./kids";
import { liveFor } from "../live";
import { countUnread, wasHere } from "../updates";
import { clearVoices, voicesOf, welcomeThem } from "../voice";

const MAX_NAME = 40;
const MAX_GOAL = 120;
const MAX_GOALS = 5;
/** Someone who puts the walkthrough off is asked again the next day, even if they open the app a little earlier. */
const TOUR_AGAIN_MS = 20 * 60 * 60_000;

type Purpose = "email" | "targeting" | "episodes" | "news" | "offers";
const inEnglish = (text: string) => text;
const inArabic = (text: string) => String(arabic[text] ?? text);
/** What someone read when they chose, in the language they read it in. */
const wording = (say: (text: string) => string): Record<Purpose, string> => ({ email: say(EMAIL_CONSENT), targeting: say(TARGETING_CONSENT),
  // For these, what they read before turning notifications on is part of what they agreed to.
  episodes: `${say(NOTIFICATIONS_ASK)} ${say(EPISODES_CONSENT)}.`, news: `${say(NOTIFICATIONS_ASK)} ${say(NEWS_CONSENT)}.`,
  offers: say("Send me notifications: {0}.").replace("{0}", say(OFFERS_CONSENT)),
});
const WORDING = { en: wording(inEnglish), ar: wording(inArabic) };

async function consents(c: AppContext, userId: string): Promise<Record<Purpose, boolean>> {
  const { results } = await c.env.MAIN_DB.prepare(
    `SELECT purpose, given FROM marketing_consents
     WHERE id IN (SELECT MAX(id) FROM marketing_consents WHERE user_id = ? GROUP BY purpose)`,
  ).bind(userId).all<{ purpose: Purpose; given: number }>();
  const given = (purpose: Purpose) => results.some((row) => row.purpose === purpose && row.given === 1);
  return { email: given("email"), targeting: given("targeting"), episodes: given("episodes"), news: given("news"), offers: given("offers") };
}

function recordConsent(c: AppContext, userId: string, purpose: Purpose, given: boolean, language: unknown) {
  return c.env.MAIN_DB.prepare("INSERT INTO marketing_consents (user_id, purpose, given, wording, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(userId, purpose, given ? 1 : 0, WORDING[language === "ar" ? "ar" : "en"][purpose], Date.now());
}

function yesOrNo(value: unknown): boolean {
  if (typeof value !== "boolean") fail(400, "That request was not understood.");
  return value;
}

export const account = new Hono<AppEnv>()
  .get("/me", async (c) => {
    const listener = c.get("listener");
    if (!listener) return c.json(null);
    if (listener.ready) await wasHere(c.env, listener.id, Date.now());
    const [choice, reply, news, updates, settings, goals, membership, comeBack, kids, live] = await Promise.all([
      consents(c, listener.id),
      c.env.MAIN_DB.prepare("SELECT EXISTS (SELECT 1 FROM conversations WHERE user_id = ?1 AND unread = 1) OR EXISTS (SELECT 1 FROM voice_people WHERE user_id = ?1 AND seen_at IS NULL) AS unread").bind(listener.id).first<{ unread: number }>(),
      listener.isAdmin && listener.ready ? ownerNews(c.env, listener.id) : null,
      listener.ready ? countUnread(c.env, listener.id) : 0,
      c.env.MAIN_DB.prepare("SELECT muted, home_layout, tour_from, check_ins, keep_searches, good_time_since FROM profiles WHERE user_id = ?").bind(listener.id).first<{ muted: number; home_layout: string | null; tour_from: number | null; check_ins: number; keep_searches: number; good_time_since: number | null }>(),
      c.env.MAIN_DB.prepare("SELECT id, message FROM goals WHERE user_id = ? ORDER BY created_at").bind(listener.id).all<Goal>(),
      membershipOf(c.env.MAIN_DB, listener.id),
      listener.ready ? comeBackFor(c.env, listener) : null,
      kidsFor(c.env, listener),
      liveFor(c.env, listener),
    ]);
    const me: Me = {
      email: listener.email, isAdmin: listener.isAdmin, ready: listener.ready, name: listener.name,
      emailConsent: choice.email, targetingConsent: choice.targeting, episodesConsent: choice.episodes, newsConsent: choice.news, offersConsent: choice.offers,
      paying: isPaying(listener), levels: brand.tiers.filter(({ id }) => reaches(listener, id)).map(({ id }) => id), access: listener.access, membership, comeBack, kids, live, canBuy: listener.canBuy, trackers: reaches(listener, brand.trackers.tier), font: isPaying(listener) ? listener.font : null,
      home: homeLayout(settings?.home_layout ? JSON.parse(settings.home_layout) : null), tour: settings != null && settings.tour_from !== null && settings.tour_from <= Date.now(), updates, muted: settings?.muted === 1, switches: { checkIns: settings?.check_ins === 1, searches: settings?.keep_searches === 1, goodTime: settings != null && settings.good_time_since !== null }, goals: goals.results, hasReply: reply?.unread === 1, waiting: news ? news.joinedCount + news.questions : 0,
    };
    return c.json(me);
  })
  .post("/me/finish", async (c) => {
    const listener = signedIn(c);
    if (listener.ready) fail(409, "You have already finished signing up.");
    const body = await readJson(c);
    if (body.noticeVersion !== NOTICE_VERSION) fail(409, "This page is out of date. Reload it and try again.");
    const email = yesOrNo(body.emailConsent);
    const targeting = yesOrNo(body.targetingConsent) && brand.features.targeting;
    const now = Date.now();
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare(
        "INSERT INTO profiles (user_id, display_name, signup_source, notice_version, notice_accepted_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).bind(listener.id, text(body.name, "Name", MAX_NAME, false) || null, text(body.source, "Source", 200, false) || null, NOTICE_VERSION, now, now, now),
      recordConsent(c, listener.id, "email", email, body.language),
      recordConsent(c, listener.id, "targeting", targeting, body.language),
      ...(listener.isAdmin ? [] : [welcomeThem(c.env.MAIN_DB, listener.id, now)]),
    ]);
    return c.json({ ok: true });
  })
  .put("/me/consents", async (c) => {
    const listener = signedIn(c);
    const body = await readJson(c);
    const purpose = (Object.keys(WORDING.en) as Purpose[]).find((one) => one === body.purpose);
    if (!purpose || (purpose === "targeting" && !brand.features.targeting)) fail(400, "That request was not understood.");
    const given = yesOrNo(body.given);
    await c.env.MAIN_DB.batch([
      recordConsent(c, listener.id, purpose, given, body.language),
      ...(given ? [] : [stopWaiting(c.env.MAIN_DB, listener.id, purpose)]),
    ]);
    return c.json({ ok: true });
  })
  .put("/me/name", async (c) => {
    const listener = readyListener(c);
    const name = text((await readJson(c)).name, "Name", MAX_NAME, false) || null;
    await c.env.MAIN_DB.prepare("UPDATE profiles SET display_name = ? WHERE user_id = ?").bind(name, listener.id).run();
    return c.json({ ok: true });
  })
  .put("/me/muted", async (c) => {
    const muted = yesOrNo((await readJson(c)).muted);
    await c.env.MAIN_DB.prepare("UPDATE profiles SET muted = ? WHERE user_id = ?").bind(muted ? 1 : 0, readyListener(c).id).run();
    return c.json({ ok: true });
  })
  .put("/me/tour", async (c) => {
    const from = yesOrNo((await readJson(c)).again) ? Date.now() + TOUR_AGAIN_MS : null;
    await c.env.MAIN_DB.prepare("UPDATE profiles SET tour_from = ? WHERE user_id = ?").bind(from, readyListener(c).id).run();
    return c.json({ ok: true });
  })
  .put("/me/home", async (c) => {
    const { order, hidden } = await readJson(c);
    if (!Array.isArray(order) || !Array.isArray(hidden)) fail(400, "That request was not understood.");
    await c.env.MAIN_DB.prepare("UPDATE profiles SET home_layout = ? WHERE user_id = ?").bind(JSON.stringify(homeLayout({ order, hidden })), readyListener(c).id).run();
    return c.json({ ok: true });
  })
  .post("/me/goals", async (c) => {
    const listener = readyListener(c);
    const message = text((await readJson(c)).message, "Your goal", MAX_GOAL);
    const { meta } = await c.env.MAIN_DB.prepare("INSERT INTO goals (id, user_id, message, created_at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM goals WHERE user_id = ?2) < ?5")
      .bind(crypto.randomUUID(), listener.id, message, Date.now(), MAX_GOALS).run();
    if (meta.changes === 0) fail(409, `You have ${MAX_GOALS} goals. Finish or remove one first.`);
    return c.json({ ok: true }, 201);
  })
  .post("/me/goals/:id/reached", async (c) => {
    const [id, user] = [c.req.param("id"), readyListener(c).id];
    // Counted only while the goal is there, so a second tap doesn't count twice.
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE profiles SET goals_reached = goals_reached + 1 WHERE user_id = ?1 AND EXISTS (SELECT 1 FROM goals WHERE id = ?2 AND user_id = ?1)").bind(user, id),
      c.env.MAIN_DB.prepare("DELETE FROM goals WHERE id = ? AND user_id = ?").bind(id, user),
    ]);
    return c.json({ ok: true });
  })
  .delete("/me/goals/:id", async (c) => {
    await c.env.MAIN_DB.prepare("DELETE FROM goals WHERE id = ? AND user_id = ?").bind(c.req.param("id"), readyListener(c).id).run();
    return c.json({ ok: true });
  })
  .get("/me/achievements", async (c) => {
    const { id } = readyListener(c);
    const [heard, finished, goals] = await Promise.all([
      c.env.LISTENING_DB.prepare("SELECT COALESCE(SUM(seconds_listened), 0) AS n FROM play_events WHERE user_id = ?").bind(id).first<{ n: number }>(),
      c.env.LISTENING_DB.prepare("SELECT COUNT(*) AS n FROM playback_progress WHERE user_id = ? AND finished = 1").bind(id).first<{ n: number }>(),
      c.env.MAIN_DB.prepare("SELECT goals_reached AS n FROM profiles WHERE user_id = ?").bind(id).first<{ n: number }>(),
    ]);
    return c.json<Achievements>({ seconds: heard!.n, finished: finished!.n, goals: goals!.n });
  })
  .put("/me/font", async (c) => {
    const listener = readyListener(c);
    const { font } = await readJson(c);
    // The app holds the list of pairings, and ignores an id it doesn't know.
    if (font !== null && !(typeof font === "string" && /^[a-z0-9-]{1,30}$/.test(font))) fail(400, "That request was not understood.");
    if (!isPaying(listener)) fail(403, "Choosing fonts is for members.");
    await c.env.MAIN_DB.prepare("UPDATE profiles SET font = ? WHERE user_id = ?").bind(font, listener.id).run();
    return c.json({ ok: true });
  })
  .delete("/me", async (c) => {
    const listener = signedIn(c);
    await endMemberships(c.env, listener.id);
    await disconnect(c.env, listener.id, Date.now());
    // Listening history goes first: if anything fails, the account still exists and they can try again.
    await c.env.LISTENING_DB.batch(
      ["play_events", "playback_progress", "listener_stats"].map((table) =>
        c.env.LISTENING_DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(listener.id)),
    );
    const voices = await voicesOf(c.env, listener.id);
    await c.env.MAIN_DB.batch([
      ...forgetGiven(c.env.MAIN_DB, listener.email),
      // The reason is still counted. What they wrote goes with them.
      c.env.MAIN_DB.prepare("UPDATE leaving_reasons SET note = '' WHERE user_id = ?").bind(listener.id),
      c.env.MAIN_DB.prepare('DELETE FROM "user" WHERE id = ?').bind(listener.id),
    ]);
    // The nightly run tidies up if this doesn't finish.
    c.executionCtx.waitUntil(clearVoices(c.env, Date.now(), voices));
    return c.json({ ok: true });
  });
