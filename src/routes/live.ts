import { Hono } from "hono";
import { brand } from "../../brand/brand";
import type { LiveClass, LiveClassSummary, LiveHome, LiveMessage, LivePageData, MyLiveMessage } from "../../shared/types";
import { announceLive, reachLive, sendAnnouncements } from "../announcements";
import { adminOnly, readyListener } from "../auth";
import type { AppContext, AppEnv, Bindings } from "../env";
import { canJoin, claimSorting, endClass, liveFor, seesLive, SORT_LOST_MS } from "../live";
import { publicKey } from "../push";
import { fail, readJson, text, uuid } from "../util";
import { logged } from "./admin";

const LONGEST_TITLE = 80;
/** In one class, from one person. */
const MOST_MESSAGES = 20;
const GAP_MS = 3_000;

const room = (env: Bindings, id: string) => env.LIVE_ROOMS.get(env.LIVE_ROOMS.idFromName(id));
const idOf = (c: AppContext) => uuid(c.req.param("id"), "Class");

interface ClassRow { id: string; title: string; status: "live" | "ended"; started_at: number; ended_at: number | null; most_listening: number; sorting: LiveClass["sorting"]; sorting_problem: string | null; sorting_at: number | null; messages: number }
const CLASS = "SELECT c.*, (SELECT COUNT(*) FROM live_messages WHERE class_id = c.id AND hidden_at IS NULL) AS messages FROM live_classes c";
const toSummary = (row: ClassRow): LiveClassSummary => ({ id: row.id, title: row.title, startedAt: row.started_at, endedAt: row.ended_at, messages: row.messages, mostListening: row.most_listening });

const findClass = async (c: AppContext): Promise<ClassRow> => (await c.env.MAIN_DB.prepare(`${CLASS} WHERE c.id = ?`).bind(idOf(c)).first<ClassRow>()) ?? fail(404, "That class isn't here any more.");

/** The class someone wants to join, once everything that could stop them has been checked. */
async function joined(c: AppContext) {
  const listener = readyListener(c);
  if (!canJoin(listener)) fail(seesLive(listener) ? 402 : 404, seesLive(listener) ? "This live class isn't part of your membership." : "There's no live class right now.");
  const now = await liveFor(c.env, listener);
  if (now?.id !== idOf(c)) fail(410, "This class has ended.");
  return { listener, id: now.id };
}

/** Opens a line that stays open. Another website could ask for one with the visitor's cookie, so where it comes from is checked. */
function openLine(c: AppContext, id: string, as: Record<string, string>): Promise<Response> {
  if (c.req.header("upgrade")?.toLowerCase() !== "websocket") fail(426, "That request was not understood.");
  if (c.req.header("origin") !== new URL(c.env.BASE_URL).origin) fail(403, "That request came from another site.");
  return room(c.env, id).fetch(`https://room/?${new URLSearchParams(as)}`, { headers: { upgrade: "websocket" } }) as unknown as Promise<Response>;
}

export const live = new Hono<AppEnv>()
  .get("/live", async (c) => {
    const listener = readyListener(c);
    const now = await liveFor(c.env, listener);
    const mine = now?.open ? await c.env.MAIN_DB.prepare("SELECT id, message, answered_at IS NOT NULL AS answered FROM live_messages WHERE class_id = ? AND user_id = ? ORDER BY id").bind(now.id, listener.id).all<Omit<MyLiveMessage, "answered"> & { answered: number }>() : null;
    return c.json<LivePageData>({ live: now, mine: mine?.results.map((row) => ({ ...row, answered: row.answered === 1 })) ?? [] });
  })
  /** The sound: one MP3 that only ends when the class does. */
  .get("/live/:id/sound", async (c) => {
    const { id } = await joined(c);
    return room(c.env, id).fetch("https://room/?as=ear") as unknown as Promise<Response>;
  })
  .get("/live/:id/line", async (c) => {
    const { id, listener } = await joined(c);
    return openLine(c, id, { as: "listener", user: listener.id });
  })
  .post("/live/:id/messages", async (c) => {
    const { id, listener } = await joined(c);
    const message = text((await readJson(c)).message, "Your message", brand.live.longestMessage);
    const now = Date.now();
    const before = (await c.env.MAIN_DB.prepare(
      "SELECT COUNT(*) AS n, MAX(created_at) AS latest, (SELECT blocked_at FROM conversations WHERE user_id = ?2) AS blocked_at FROM live_messages WHERE class_id = ?1 AND user_id = ?2",
    ).bind(id, listener.id).first<{ n: number; latest: number | null; blocked_at: number | null }>())!;
    if (before.blocked_at !== null) fail(403, "You can't send messages here any more.");
    if (before.n >= MOST_MESSAGES) fail(429, "You've sent a lot of messages in this class. Please leave room for others.");
    if (now - (before.latest ?? 0) < GAP_MS) fail(429, "That was quick. Wait a moment, then send it again.");
    const row = await c.env.MAIN_DB.prepare("INSERT INTO live_messages (class_id, user_id, message, created_at) VALUES (?, ?, ?, ?) RETURNING id").bind(id, listener.id, message, now).first<{ id: number }>();
    c.executionCtx.waitUntil(room(c.env, id).changed());
    return c.json<MyLiveMessage>({ id: row!.id, message, answered: false }, 201);
  })

  .use("/admin/live/*", adminOnly)
  .get("/admin/live", adminOnly, async (c) => {
    const { results } = await c.env.MAIN_DB.prepare(`${CLASS} ORDER BY c.started_at DESC LIMIT 100`).all<ClassRow>();
    return c.json<LiveHome>({ classes: results.map(toSummary), canNotify: brand.features.liveClasses && publicKey(c.env) !== null, reachable: brand.features.liveClasses ? await reachLive(c.env, Date.now()) : 0 });
  })
  .post("/admin/live", adminOnly, async (c) => {
    const body = await readJson(c);
    const title = text(body.title, "Class title", LONGEST_TITLE);
    const [id, now] = [crypto.randomUUID(), Date.now()];
    const notify = body.notify === true && brand.features.liveClasses && publicKey(c.env) !== null;
    const { meta } = await c.env.MAIN_DB.prepare("INSERT INTO live_classes (id, title, started_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(id, title, now).run();
    if (meta.changes === 0) fail(409, "A class is already on. End it before you start another.");
    await room(c.env, id).expect(id);
    await c.env.MAIN_DB.batch([logged(c, "Started a live class", id), ...(notify ? [announceLive(c.env.MAIN_DB, id, title, now)] : [])]);
    if (notify) c.executionCtx.waitUntil(sendAnnouncements(c.env, now));
    return c.json({ id }, 201);
  })
  .get("/admin/live/:id", async (c) => {
    const row = await findClass(c);
    const [groups, messages] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("SELECT id, kind, heading FROM live_groups WHERE class_id = ? ORDER BY position").bind(row.id),
      c.env.MAIN_DB.prepare(
        "SELECT m.id, m.message, m.created_at, m.answered_at, m.hidden_at, m.group_id, p.display_name AS name FROM live_messages m LEFT JOIN profiles p ON p.user_id = m.user_id WHERE m.class_id = ? ORDER BY m.id",
      ).bind(row.id),
    ]);
    const all = (messages!.results as { id: number; message: string; created_at: number; answered_at: number | null; hidden_at: number | null; group_id: string | null; name: string | null }[])
      .map((one) => ({ group: one.group_id, hidden: one.hidden_at !== null, message: { id: one.id, name: one.name, message: one.message, createdAt: one.created_at, answered: one.answered_at !== null } satisfies LiveMessage }));
    const shown = (group: string | null) => all.filter((one) => !one.hidden && one.group === group).map((one) => one.message);
    const lost = row.sorting === "working" && Date.now() - row.sorting_at! > SORT_LOST_MS;
    return c.json<LiveClass>({
      ...toSummary(row), sorting: lost ? "failed" : row.sorting, problem: lost ? "Sorting was interrupted. Try again." : row.sorting_problem,
      groups: (groups!.results as Pick<LiveClass["groups"][number], "id" | "kind" | "heading">[]).map((group) => ({ ...group, messages: shown(group.id) })).filter((group) => group.messages.length > 0),
      unsorted: shown(null), hidden: all.filter((one) => one.hidden).map((one) => one.message),
    });
  })
  .get("/admin/live/:id/line", async (c) => {
    const row = await findClass(c);
    if (row.status !== "live") fail(410, "This class has ended.");
    return openLine(c, row.id, { as: "host" });
  })
  .post("/admin/live/:id/end", async (c) => {
    const row = await findClass(c);
    const now = Date.now();
    if (await endClass(c.env, row.id, now)) {
      await room(c.env, row.id).end(row.id);
      await logged(c, "Ended a live class", row.id).run();
      // Sorted straight away, so it is ready when they look. Typed messages that were already sorted aren't asked about again.
      const fresh = await c.env.MAIN_DB.prepare("SELECT 1 FROM live_messages WHERE class_id = ? AND hidden_at IS NULL AND group_id IS NULL").bind(row.id).first();
      if (fresh && (await claimSorting(c.env, row.id, now))) await room(c.env, row.id).sort(row.id, now);
    }
    return c.json({ ok: true });
  })
  .post("/admin/live/:id/sort", async (c) => {
    const { id } = await findClass(c);
    const now = Date.now();
    if (!(await claimSorting(c.env, id, now))) fail(409, "There's nothing to sort yet, or it's already being sorted.");
    await room(c.env, id).sort(id, now);
    return c.json({ ok: true });
  })
  /** Marks some messages as answered, or hides them, and the other way round. */
  .post("/admin/live/:id/mark", async (c) => {
    const { id } = await findClass(c);
    const { ids, as, on } = await readJson(c);
    if (!Array.isArray(ids) || ids.length > 1000 || !ids.every(Number.isInteger) || typeof on !== "boolean" || (as !== "answered" && as !== "hidden")) fail(400, "That request was not understood.");
    const { results } = await c.env.MAIN_DB.prepare(`UPDATE live_messages SET ${as}_at = ? WHERE class_id = ? AND id IN (SELECT value FROM json_each(?)) RETURNING id, user_id`)
      .bind(on ? Date.now() : null, id, JSON.stringify(ids)).all<{ id: number; user_id: string }>();
    if (as === "answered") {
      const people = new Map<string, number[]>();
      for (const row of results) people.set(row.user_id, [...(people.get(row.user_id) ?? []), row.id]);
      await room(c.env, id).answered([...people].map(([user, ids]) => ({ user, ids })), on);
    }
    return c.json({ ok: true });
  })
  .delete("/admin/live/:id", async (c) => {
    const row = await findClass(c);
    if (row.status === "live") fail(409, "End the class before you delete it.");
    await c.env.MAIN_DB.batch([c.env.MAIN_DB.prepare("DELETE FROM live_classes WHERE id = ?").bind(row.id), logged(c, `Deleted live class: ${row.title}`, row.id)]);
    return c.json({ ok: true });
  });
