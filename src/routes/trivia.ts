import { Hono } from "hono";
import { brand } from "../../brand/brand";
import { trivia as words } from "../../brand/trivia";
import { triviaQuestions } from "../../brand/triviaQuestions";
import type { AdminTrivia, TriviaAsked, TriviaGame, TriviaInvite, TriviaKind, TriviaPage, TriviaResult, TriviaSide, TriviaWords } from "../../shared/types";
import { reaches } from "../access";
import { adminOnly, readyListener } from "../auth";
import type { AppContext, AppEnv, Listener } from "../env";
import { DAY_MS, fail, readJson, text, uuid } from "../util";
import { logged } from "./admin";

/** A topic with fewer questions than this can't be played by itself. */
const FEWEST = 5;
/** Starter questions are saved this many at a time, so no one request to the database is too big. */
const AT_ONCE = 100;
const [MAX_QUESTIONS, MAX_PLAYERS, MAX_OPEN] = [2000, 60, 20];
const MAX_NAME = 30;
const [LIMITS, LENGTHS] = [[0, 30, 60], [1, 3, 7]];
/** An answer sent just in time can arrive a little late. */
const GRACE_MS = 3000;
/** No letters or numbers that are easily mixed up, because codes are read out loud. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

/** A question as it was when the game began. order says which answer is shown in each place, and 0 is the right one. */
interface Kept { id: string; topic?: string; level?: string; order: number[]; english: TriviaWords; arabic: TriviaWords | null }
interface GameRow {
  id: string; kind: TriviaKind; topic: string | null; level: string | null; code: string | null; questions: string; seconds: number;
  family_a: string | null; family_b: string | null; created_by: string | null; ends_at: number | null;
}
interface PlayerRow { id: string; game_id: string; user_id: string; name: string; side: TriviaSide | null; removed: number; answered: number; correct: number; is_free: number; asked_at: number | null; points: number; run: number }

const starters = new Set(triviaQuestions.map(({ id }) => id));
const isOpen = (listener: Listener) => reaches(listener, brand.trivia.tier);
/** How many more challenges someone can play without being a member, or null for a member. */
async function freeLeft(c: AppContext, listener: Listener): Promise<number | null> {
  if (isOpen(listener)) return null;
  const row = await c.env.MAIN_DB.prepare("SELECT trivia_free_used AS used FROM profiles WHERE user_id = ?").bind(listener.id).first<{ used: number }>();
  return Math.max(0, brand.trivia.freeGames - row!.used);
}
const familiesOf = (game: Pick<GameRow, "family_a" | "family_b">): [string, string] | null => (game.family_a !== null && game.family_b !== null ? [game.family_a, game.family_b] : null);
const hasEnded = (game: Pick<GameRow, "ends_at">, now: number) => game.ends_at !== null && game.ends_at <= now;

/** Stars for a finished round. */
const starsFor = (correct: number, total: number) => (words.rewards.on ? words.rewards.stars.filter((share) => correct / total >= share).length : 0);
const pointsOf = async (c: AppContext, userId: string) => (await c.env.MAIN_DB.prepare("SELECT points FROM trivia_progress WHERE user_id = ?").bind(userId).first<{ points: number }>())?.points ?? 0;

/** Someone who can play rounds of their own and start challenges. */
function member(c: AppContext): Listener {
  const listener = readyListener(c);
  return isOpen(listener) ? listener : fail(402, "Trivia is for members.");
}

/** Below 2^32, and even across every number up to it. */
function pick(below: number): number {
  const most = Math.floor(2 ** 32 / below) * below;
  for (;;) {
    const [number] = crypto.getRandomValues(new Uint32Array(1));
    if (number! < most) return number! % below;
  }
}

function mixed(count: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = pick(i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[pick(CODE_LETTERS.length)]).join("");

function readTopic(value: unknown): string | null {
  return value === null || value === undefined ? null : words.topics.find(({ id }) => id === value)?.id ?? fail(400, "Choose a topic.");
}

function readLevel(value: unknown): string | null {
  return value === null || value === undefined ? null : words.levels.find(({ id }) => id === value)?.id ?? fail(400, "Choose a level.");
}

/** Questions for a new game. Those this person hasn't seen come first, then the ones they saw longest ago. */
async function draw(c: AppContext, userId: string, topic: string | null, level: string | null): Promise<string> {
  const { results } = await c.env.MAIN_DB.prepare(
    `SELECT id, topic, level, english, arabic FROM trivia_questions q WHERE approved = 1 AND (?1 IS NULL OR topic = ?1) AND (?4 IS NULL OR level = ?4)
     ORDER BY (SELECT MAX(answered_at) FROM trivia_answers a WHERE a.user_id = ?2 AND a.question_id = q.id), RANDOM() LIMIT ?3`,
  ).bind(topic, userId, brand.trivia.round, level).all<{ id: string; topic: string; level: string; english: string; arabic: string | null }>();
  if (results.length < FEWEST) fail(409, "There aren't enough questions yet. Look again soon.");
  return JSON.stringify(mixed(results.length).map((at): Kept => {
    const row = results[at]!;
    const english = JSON.parse(row.english) as TriviaWords;
    return { id: row.id, topic: row.topic, level: row.level, order: mixed(english.answers.length), english, arabic: row.arabic ? JSON.parse(row.arabic) as TriviaWords : null };
  }));
}

/** The game in the address and this person's place in it. To everyone else it doesn't exist. */
async function seat(c: AppContext): Promise<{ listener: Listener; game: GameRow; player: PlayerRow; questions: Kept[] }> {
  const listener = readyListener(c);
  const [found, mine] = await c.env.MAIN_DB.batch([
    c.env.MAIN_DB.prepare("SELECT * FROM trivia_games WHERE id = ?").bind(c.req.param("id")),
    c.env.MAIN_DB.prepare("SELECT * FROM trivia_players WHERE game_id = ? AND user_id = ? AND removed = 0").bind(c.req.param("id"), listener.id),
  ]);
  const [game, player] = [found!.results[0] as GameRow | undefined, mine!.results[0] as PlayerRow | undefined];
  if (!game || !player) fail(404, "That game isn't here.");
  if (game.kind === "solo" && !isOpen(listener)) fail(402, "Trivia is for members.");
  return { listener, game, player, questions: JSON.parse(game.questions) as Kept[] };
}

async function invited(c: AppContext): Promise<GameRow> {
  const code = (c.req.param("code") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const game = await c.env.MAIN_DB.prepare("SELECT * FROM trivia_games WHERE code = ?").bind(code).first<GameRow>();
  if (!game) fail(404, "No challenge has that code. Check it and try again.");
  return game;
}

const NO_FREE_LEFT = "You've played your free games. Join to keep playing.";
const playerName = (value: unknown) => text(value, "Name", MAX_NAME);
const readSide = (value: unknown): TriviaSide => (value === "a" || value === "b" ? value : fail(400, "Choose a family."));

const join = (c: AppContext, gameId: string, userId: string, name: string, side: TriviaSide | null) =>
  c.env.MAIN_DB.prepare("INSERT INTO trivia_players (id, game_id, user_id, name, side, joined_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM trivia_players WHERE game_id = ?2 AND removed = 0) < ?7 ON CONFLICT (game_id, user_id) DO NOTHING")
    .bind(crypto.randomUUID(), gameId, userId, name, side, Date.now(), MAX_PLAYERS);

function whyOf(kept: Kept, picked: number | null, isLast: boolean): TriviaResult {
  const why = ({ explanation, source }: TriviaWords) => ({ explanation, source });
  const right = kept.order.indexOf(0);
  return { isRight: picked === right, right, picked, english: why(kept.english), arabic: kept.arabic && why(kept.arabic), isLast };
}

/** Monday, 00:00 UTC. */
function weekStart(now: number): number {
  const today = Math.floor(now / DAY_MS);
  return (today - ((today + 3) % 7)) * DAY_MS;
}

function readWords(value: unknown): TriviaWords {
  if (typeof value !== "object" || value === null) fail(400, "That request was not understood.");
  const { question, answers, explanation, source } = value as Record<string, unknown>;
  if (!Array.isArray(answers) || answers.length !== 4) fail(400, "Each question needs four answers.");
  const read = { question: text(question, "Question", 300), answers: answers.map((one) => text(one, "Answer", 120)), explanation: text(explanation, "Explanation", 600), source: text(source, "Source", 200) };
  if (new Set(read.answers.map((one) => one.toLowerCase())).size !== 4) fail(400, "Two answers are the same.");
  return read;
}
const readQuestion = (body: Record<string, unknown>) => ({
  topic: readTopic(body.topic) ?? fail(400, "Choose a topic."), level: readLevel(body.level) ?? fail(400, "Choose a level."),
  english: JSON.stringify(readWords(body.english)), arabic: body.arabic === null ? null : JSON.stringify(readWords(body.arabic)),
});

export const trivia = new Hono<AppEnv>()
  .get("/trivia", async (c) => {
    const listener = readyListener(c);
    const now = Date.now();
    const week = weekStart(now);
    const db = c.env.MAIN_DB;
    const [topics, challenges, board, mine, progress, learned] = await db.batch([
      db.prepare("SELECT topic, level, COUNT(*) AS n FROM trivia_questions WHERE approved = 1 GROUP BY topic, level"),
      db.prepare(
        `SELECT g.id, g.kind, g.family_a, g.family_b, g.ends_at, p.answered >= json_array_length(g.questions) AS done,
           (SELECT COUNT(*) FROM trivia_players o WHERE o.game_id = g.id AND o.removed = 0) AS players
         FROM trivia_players p JOIN trivia_games g ON g.id = p.game_id
         WHERE p.user_id = ? AND p.removed = 0 AND g.kind <> 'solo' ORDER BY g.ends_at DESC LIMIT 10`,
      ).bind(listener.id),
      // Each question counts once, so answering an easy one again and again doesn't help.
      db.prepare(
        `SELECT b.user_id, b.name, COUNT(DISTINCT a.question_id) AS correct, RANK() OVER (ORDER BY COUNT(DISTINCT a.question_id) DESC) AS rank
         FROM trivia_answers a JOIN trivia_board b ON b.user_id = a.user_id WHERE a.is_right = 1 AND a.answered_at >= ? AND b.hidden = 0
         GROUP BY b.user_id ORDER BY rank, b.name LIMIT 20`,
      ).bind(week),
      db.prepare("SELECT (SELECT COUNT(DISTINCT question_id) FROM trivia_answers WHERE is_right = 1 AND user_id = ?1 AND answered_at >= ?2) AS correct, (SELECT name FROM trivia_board WHERE user_id = ?1) AS name, (SELECT hidden FROM trivia_board WHERE user_id = ?1) AS hidden").bind(listener.id, week),
      db.prepare("SELECT points, stars FROM trivia_progress WHERE user_id = ?").bind(listener.id),
      db.prepare("SELECT topic, COUNT(*) AS count FROM trivia_learned WHERE user_id = ? GROUP BY topic").bind(listener.id),
    ]);
    const counts = topics!.results as { topic: string; level: string; n: number }[];
    const enough = (topic: string | null, level: string | null) => counts.reduce((sum, one) => sum + ((topic ?? one.topic) === one.topic && (level ?? one.level) === one.level ? one.n : 0), 0) >= FEWEST;
    const me = mine!.results[0] as { correct: number; name: string | null; hidden: number | null };
    return c.json<TriviaPage>({
      open: isOpen(listener), freeLeft: await freeLeft(c, listener),
      ready: [null, ...words.topics.map(({ id }) => id)].flatMap((topic) => [null, ...words.levels.map(({ id }) => id)].filter((level) => enough(topic, level)).map((level) => ({ topic, level }))),
      challenges: (challenges!.results as (GameRow & { done: number; players: number })[]).map((row) => ({ id: row.id, kind: row.kind, families: familiesOf(row), endsAt: row.ends_at!, isDone: row.done === 1, players: row.players })),
      board: isOpen(listener) ? (board!.results as { user_id: string; name: string; correct: number; rank: number }[]).map(({ user_id, ...row }) => ({ rank: row.rank, name: row.name, correct: row.correct, isMe: user_id === listener.id })) : [],
      mine: { correct: me.correct, name: me.name, hidden: me.hidden === 1 },
      progress: { points: 0, stars: 0, ...(progress!.results[0] as { points: number; stars: number } | undefined), learned: learned!.results as TriviaPage["progress"]["learned"] },
    });
  })
  /** Carries on with a round they left, if there is one on the same topic and level. */
  .post("/trivia/rounds", async (c) => {
    const listener = member(c);
    const body = await readJson(c);
    const [topic, level] = [readTopic(body.topic), readLevel(body.level)];
    const left = await c.env.MAIN_DB.prepare(
      "SELECT g.id FROM trivia_players p JOIN trivia_games g ON g.id = p.game_id WHERE p.user_id = ? AND g.kind = 'solo' AND g.topic IS ? AND g.level IS ? AND p.answered < json_array_length(g.questions) LIMIT 1",
    ).bind(listener.id, topic, level).first<{ id: string }>();
    if (left) return c.json({ id: left.id });
    const needed = words.rewards.on && level !== null ? words.rewards.opens[level] ?? 0 : 0;
    if (needed > 0 && (await pointsOf(c, listener.id)) < needed) fail(403, `This level opens at ${needed} points.`);
    const id = crypto.randomUUID();
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO trivia_games (id, kind, topic, level, questions, created_by, created_at) VALUES (?, 'solo', ?, ?, ?, ?, ?)").bind(id, topic, level, await draw(c, listener.id, topic, level), listener.id, Date.now()),
      join(c, id, listener.id, "", null),
    ]);
    return c.json({ id }, 201);
  })
  .post("/trivia/challenges", async (c) => {
    const listener = member(c);
    const body = await readJson(c);
    const kind = body.kind === "friends" || body.kind === "families" ? body.kind : fail(400, "Choose who is playing.");
    const seconds = LIMITS.find((one) => one === body.seconds) ?? fail(400, "Choose a time for each question.");
    const days = LENGTHS.find((one) => one === body.days) ?? fail(400, "Choose how long it stays open.");
    const [topic, level] = [readTopic(body.topic), readLevel(body.level)];
    const name = playerName(body.name);
    const [first, second] = kind === "families" ? [text(body.familyA, "Your family's name", MAX_NAME), text(body.familyB, "The other family's name", MAX_NAME)] : [null, null];
    if (first !== null && first.toLowerCase() === second!.toLowerCase()) fail(400, "Give each family its own name.");
    const [id, now] = [crypto.randomUUID(), Date.now()];
    const open = await c.env.MAIN_DB.prepare("SELECT COUNT(*) AS n FROM trivia_games WHERE created_by = ? AND kind <> 'solo' AND ends_at > ?").bind(listener.id, now).first<{ n: number }>();
    if (open!.n >= MAX_OPEN) fail(409, `You have ${MAX_OPEN} challenges open. End one first.`);
    const questions = await draw(c, listener.id, topic, level);
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO trivia_games (id, kind, topic, level, code, questions, seconds, family_a, family_b, created_by, created_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, kind, topic, level, newCode(), questions, seconds, first, second, listener.id, now, now + days * DAY_MS),
      join(c, id, listener.id, name, kind === "families" ? "a" : null),
    ]);
    return c.json({ id }, 201);
  })
  .get("/trivia/join/:code", async (c) => {
    const listener = readyListener(c);
    const game = await invited(c);
    const row = await c.env.MAIN_DB.prepare(
      "SELECT (SELECT name FROM trivia_players WHERE game_id = ?1 AND user_id = ?2 AND removed = 0) AS host, EXISTS (SELECT 1 FROM trivia_players WHERE game_id = ?1 AND user_id = ?3 AND removed = 0) AS joined",
    ).bind(game.id, game.created_by, listener.id).first<{ host: string | null; joined: number }>();
    return c.json<TriviaInvite>({ id: game.id, kind: game.kind, host: row!.host, families: familiesOf(game), endsAt: game.ends_at!, total: (JSON.parse(game.questions) as Kept[]).length, seconds: game.seconds, joined: row!.joined === 1 });
  })
  .post("/trivia/join/:code", async (c) => {
    const listener = readyListener(c);
    const game = await invited(c);
    if (hasEnded(game, Date.now())) fail(409, "This challenge has ended.");
    if ((await freeLeft(c, listener)) === 0) fail(402, NO_FREE_LEFT);
    const body = await readJson(c);
    const [{ meta }, now] = await Promise.all([
      join(c, game.id, listener.id, playerName(body.name), game.kind === "families" ? readSide(body.side) : null).run(),
      c.env.MAIN_DB.prepare("SELECT removed FROM trivia_players WHERE game_id = ? AND user_id = ?").bind(game.id, listener.id).first<{ removed: number }>(),
    ]);
    if (meta.changes === 0 && now?.removed === 1) fail(403, "Whoever started this challenge took you out of it.");
    if (meta.changes === 0 && !now) fail(409, "This challenge is full.");
    return c.json({ id: game.id });
  })
  .get("/trivia/games/:id", async (c) => {
    const { game, player, listener, questions } = await seat(c);
    const [now, free] = [Date.now(), await freeLeft(c, listener)];
    const ended = hasEnded(game, now);
    const total = questions.length;
    const { results } = await c.env.MAIN_DB.prepare("SELECT * FROM trivia_players WHERE game_id = ? AND removed = 0 ORDER BY correct DESC, answered DESC, name").bind(game.id).all<PlayerRow>();
    // Before it ends, only finished rounds count. After that, so does as far as each person got.
    const counts = (one: PlayerRow) => one.answered >= total || (ended && one.answered > 0);
    const average = (side: TriviaSide) => {
      const rounds = results.filter((one) => one.side === side && counts(one));
      return rounds.length ? rounds.reduce((sum, { correct }) => sum + correct, 0) / rounds.length : null;
    };
    const place = (one: PlayerRow) => (counts(one) ? one.correct : -1);
    return c.json<TriviaGame>({
      id: game.id, kind: game.kind, topic: game.topic, level: game.level, code: game.code, seconds: game.seconds, total, families: familiesOf(game), endsAt: game.ends_at, ended,
      isHost: game.kind !== "solo" && game.created_by === listener.id, mine: { answered: player.answered, correct: player.correct, points: player.points, stars: player.answered >= total ? starsFor(player.correct, total) : 0 },
      points: await pointsOf(c, listener.id),
      freeLeft: free, locked: free === 0 && player.is_free === 0,
      players: game.kind === "solo" ? [] : results.sort((a, b) => place(b) - place(a)).map((one) => ({ id: one.id, name: one.name, side: one.side, isMe: one.id === player.id, isDone: one.answered >= total, answered: one.answered, correct: counts(one) ? one.correct : null })),
      averages: game.kind === "families" ? { a: average("a"), b: average("b") } : null,
    });
  })
  /** Shows the question they are on. The clock starts the first time, so leaving and coming back doesn't give more time. */
  .post("/trivia/games/:id/question", async (c) => {
    const { listener, game, player, questions } = await seat(c);
    const now = Date.now();
    if (hasEnded(game, now)) fail(409, "This challenge has ended.");
    const kept = questions[player.answered];
    if (!kept) return c.json(null);
    if (!isOpen(listener) && player.is_free === 0) {
      // The game and the count change together, so opening two at once can't make one free game into two.
      const [, spent] = await c.env.MAIN_DB.batch([
        c.env.MAIN_DB.prepare("UPDATE profiles SET trivia_free_used = trivia_free_used + 1 WHERE user_id = ?1 AND trivia_free_used < ?2 AND EXISTS (SELECT 1 FROM trivia_players WHERE id = ?3 AND is_free = 0)").bind(listener.id, brand.trivia.freeGames, player.id),
        c.env.MAIN_DB.prepare("UPDATE trivia_players SET is_free = 1 WHERE id = ? AND (is_free = 1 OR changes() = 1)").bind(player.id),
      ]);
      if (spent!.meta.changes === 0) fail(402, NO_FREE_LEFT);
    }
    await c.env.MAIN_DB.prepare("UPDATE trivia_players SET asked_at = ? WHERE id = ? AND answered = ? AND asked_at IS NULL").bind(now, player.id, player.answered).run();
    const shown = ({ question, answers }: TriviaWords) => ({ question, answers: kept.order.map((at) => answers[at]!) });
    return c.json<TriviaAsked>({
      number: player.answered, english: shown(kept.english), arabic: kept.arabic && shown(kept.arabic),
      msLeft: game.seconds ? Math.max(0, (player.asked_at ?? now) + game.seconds * 1000 - now) : null,
    });
  })
  .post("/trivia/games/:id/answer", async (c) => {
    const { game, player, listener, questions } = await seat(c);
    const { number, picked: sent } = await readJson(c);
    const kept = typeof number === "number" ? questions[number] : undefined;
    if (!kept || (sent !== null && !(typeof sent === "number" && kept.order[sent] !== undefined))) fail(400, "That request was not understood.");
    const isLast = number === questions.length - 1;
    const db = c.env.MAIN_DB;
    const already = () => db.prepare("SELECT picked FROM trivia_answers WHERE player_id = ? AND number = ?").bind(player.id, number).first<{ picked: number | null }>();
    // Sent twice, such as after a lost connection. The first one stands.
    if ((number as number) < player.answered) return c.json(whyOf(kept, (await already())!.picked, isLast));
    const now = Date.now();
    if (number !== player.answered || player.asked_at === null) fail(409, "That isn't the question you're on.");
    if (hasEnded(game, now)) fail(409, "This challenge has ended.");
    const isLate = game.seconds > 0 && now > player.asked_at + game.seconds * 1000 + GRACE_MS;
    const picked = isLate ? null : sent as number | null;
    const result = whyOf(kept, picked, isLast);
    const run = result.isRight ? player.run + 1 : 0;
    const topic = kept.topic ?? game.topic;
    const { rewards } = words;
    if (rewards.on && result.isRight) {
      const known = await db.prepare("SELECT 1 FROM trivia_learned WHERE user_id = ? AND question_id = ?").bind(listener.id, kept.id).first();
      result.earned = { points: known ? rewards.again : rewards.points[kept.level ?? ""] ?? rewards.points.easy!, extra: rewards.inARow.find(({ count }) => count === run)?.points ?? 0, run };
    }
    const points = result.earned ? result.earned.points + result.earned.extra : 0;
    const stars = isLast ? starsFor(player.correct + (result.isRight ? 1 : 0), questions.length) : 0;
    const [saved] = await db.batch([
      db.prepare("INSERT INTO trivia_answers (player_id, number, user_id, question_id, picked, is_right, answered_at) SELECT id, ?2, ?3, ?4, ?5, ?6, ?7 FROM trivia_players WHERE id = ?1 AND answered = ?2 ON CONFLICT DO NOTHING")
        .bind(player.id, number, listener.id, kept.id, picked, result.isRight ? 1 : 0, now),
      // Only when the answer above was saved, so sending it twice doesn't pay twice.
      db.prepare("INSERT INTO trivia_progress (user_id, points, stars) SELECT ?1, ?2, ?3 WHERE changes() = 1 AND ?2 + ?3 > 0 ON CONFLICT (user_id) DO UPDATE SET points = points + excluded.points, stars = stars + excluded.stars").bind(listener.id, points, stars),
      db.prepare("INSERT INTO trivia_learned (user_id, question_id, topic) SELECT user_id, question_id, ?3 FROM trivia_answers WHERE player_id = ?1 AND number = ?2 AND is_right = 1 AND ?3 IS NOT NULL ON CONFLICT DO NOTHING").bind(player.id, number, topic),
      db.prepare("UPDATE trivia_players SET answered = answered + 1, correct = correct + ?, points = points + ?, run = ?, asked_at = NULL WHERE id = ? AND answered = ?").bind(result.isRight ? 1 : 0, points, run, player.id, number),
    ]);
    return c.json(saved!.meta.changes ? result : whyOf(kept, (await already())!.picked, isLast));
  })
  .post("/trivia/games/:id/end", async (c) => {
    const { meta } = await c.env.MAIN_DB.prepare("UPDATE trivia_games SET ends_at = MIN(ends_at, ?) WHERE id = ? AND created_by = ? AND kind <> 'solo'").bind(Date.now(), c.req.param("id"), readyListener(c).id).run();
    if (meta.changes === 0) fail(404, "That game isn't here.");
    return c.json({ ok: true });
  })
  /** Whoever started a challenge can take out someone who shouldn't be in it. */
  .delete("/trivia/games/:id/players/:player", async (c) => {
    const { meta } = await c.env.MAIN_DB.prepare("UPDATE trivia_players SET removed = 1 WHERE id = ?1 AND game_id = ?2 AND user_id <> ?3 AND EXISTS (SELECT 1 FROM trivia_games WHERE id = ?2 AND created_by = ?3)")
      .bind(c.req.param("player"), c.req.param("id"), readyListener(c).id).run();
    if (meta.changes === 0) fail(404, "That person isn't here.");
    return c.json({ ok: true });
  })
  .put("/trivia/board", async (c) => {
    const { name } = await readJson(c);
    // Anyone can come off the board, but only those who can play can go on it. A name the owner took off stays off.
    await (name === null
      ? c.env.MAIN_DB.prepare("DELETE FROM trivia_board WHERE user_id = ? AND hidden = 0").bind(readyListener(c).id)
      : c.env.MAIN_DB.prepare("INSERT INTO trivia_board (user_id, name) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET name = excluded.name WHERE hidden = 0").bind(member(c).id, playerName(name))).run();
    return c.json({ ok: true });
  })

  .get("/admin/trivia", adminOnly, async (c) => {
    const [questions, board] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("SELECT id, topic, level, english, arabic, starter, approved FROM trivia_questions ORDER BY approved, created_at DESC, rowid"),
      c.env.MAIN_DB.prepare("SELECT user_id AS userId, name, hidden FROM trivia_board ORDER BY hidden, name LIMIT 500"),
    ]);
    const rows = questions!.results as { id: string; topic: string; level: string; english: string; arabic: string | null; starter: string | null; approved: number }[];
    return c.json<AdminTrivia>({
      questions: rows.map((row) => ({ id: row.id, topic: row.topic, level: row.level, english: JSON.parse(row.english) as TriviaWords, arabic: row.arabic ? JSON.parse(row.arabic) as TriviaWords : null, approved: row.approved === 1 })),
      startersLeft: triviaQuestions.length - rows.filter(({ starter }) => starters.has(starter ?? "")).length,
      board: (board!.results as { userId: string; name: string; hidden: number }[]).map((row) => ({ ...row, hidden: row.hidden === 1 })),
    });
  })
  .post("/admin/trivia/starters", adminOnly, async (c) => {
    const add = c.env.MAIN_DB.prepare(
      `INSERT INTO trivia_questions (id, topic, level, english, arabic, starter, created_at)
       SELECT value ->> 'key', value ->> 'topic', value ->> 'level', value -> 'english', value -> 'arabic', value ->> 'id', ? FROM json_each(?) WHERE true ON CONFLICT (starter) DO NOTHING`,
    );
    const now = Date.now();
    const parts = Array.from({ length: Math.ceil(triviaQuestions.length / AT_ONCE) }, (_, i) => triviaQuestions.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
    await c.env.MAIN_DB.batch([
      ...parts.map((part) => add.bind(now, JSON.stringify(part.map((one) => ({ ...one, key: crypto.randomUUID() }))))),
      logged(c, "Added starter trivia questions", "trivia"),
    ]);
    return c.json({ ok: true }, 201);
  })
  .post("/admin/trivia/questions", adminOnly, async (c) => {
    const { topic, level, english, arabic } = readQuestion(await readJson(c));
    const id = crypto.randomUUID();
    const [added] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("INSERT INTO trivia_questions (id, topic, level, english, arabic, created_at) SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM trivia_questions) < ?").bind(id, topic, level, english, arabic, Date.now(), MAX_QUESTIONS),
      logged(c, "Added trivia question", id),
    ]);
    if (added!.meta.changes === 0) fail(409, `You have ${MAX_QUESTIONS.toLocaleString("en")} questions. Delete some to add more.`);
    return c.json({ id }, 201);
  })
  .put("/admin/trivia/questions/:id", adminOnly, async (c) => {
    const id = uuid(c.req.param("id"), "Question");
    const { topic, level, english, arabic } = readQuestion(await readJson(c));
    const [saved] = await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE trivia_questions SET topic = ?, level = ?, english = ?, arabic = ? WHERE id = ?").bind(topic, level, english, arabic, id),
      logged(c, "Saved trivia question", id),
    ]);
    if (saved!.meta.changes === 0) fail(404, "That question isn't here.");
    return c.json({ ok: true });
  })
  /** Approves questions, or stops asking them. The app sends the ones that were on the owner's screen, so nothing unseen is approved. */
  .post("/admin/trivia/approve", adminOnly, async (c) => {
    const { ids, approved } = await readJson(c);
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_QUESTIONS || typeof approved !== "boolean") fail(400, "That request was not understood.");
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE trivia_questions SET approved = ? WHERE id IN (SELECT value FROM json_each(?))").bind(approved ? 1 : 0, JSON.stringify(ids.map((id) => uuid(id, "Question")))),
      logged(c, approved ? "Approved trivia questions" : "Stopped asking trivia questions", ids.length === 1 ? String(ids[0]) : `${ids.length} questions`),
    ]);
    return c.json({ ok: true });
  })
  .delete("/admin/trivia/questions/:id", adminOnly, async (c) => {
    const id = uuid(c.req.param("id"), "Question");
    await c.env.MAIN_DB.batch([c.env.MAIN_DB.prepare("DELETE FROM trivia_questions WHERE id = ?").bind(id), logged(c, "Deleted trivia question", id)]);
    return c.json({ ok: true });
  })
  .put("/admin/trivia/board/:id", adminOnly, async (c) => {
    const { hidden } = await readJson(c);
    if (typeof hidden !== "boolean") fail(400, "That request was not understood.");
    const id = c.req.param("id");
    await c.env.MAIN_DB.batch([
      c.env.MAIN_DB.prepare("UPDATE trivia_board SET hidden = ? WHERE user_id = ?").bind(hidden ? 1 : 0, id),
      logged(c, hidden ? "Took a name off the trivia board" : "Put a name back on the trivia board", id),
    ]);
    return c.json({ ok: true });
  });
