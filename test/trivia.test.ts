import { describe, expect, it } from "vitest";
import { brand } from "../brand/brand";
import { trivia } from "../brand/trivia";
import { triviaQuestions } from "../brand/triviaQuestions";
import type { AdminTrivia, TriviaAsked, TriviaGame, TriviaInvite, TriviaPage, TriviaResult } from "../shared/types";
import { nightly } from "../src/stats";
import { call, count as countRows, env, OWNER, signIn } from "./helpers";

const send = (path: string, cookie: string | undefined, body: unknown = {}, method = "POST") => call(`/api${path}`, { method, cookie, body });
const read = async <T>(path: string, cookie?: string) => (await call(`/api${path}`, { cookie })).json<T>();
const make = async (path: string, cookie: string, body: unknown = {}) => {
  const response = await send(path, cookie, body);
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json<{ id: string }>()).id;
};
const count = (sql: string) => countRows(env.MAIN_DB, sql);

/** An owner with every starter question approved. */
async function open(): Promise<string> {
  const owner = await signIn(OWNER);
  await make("/admin/trivia/starters", owner).catch(() => {});
  const { questions } = await read<AdminTrivia>("/admin/trivia", owner);
  await send("/admin/trivia/approve", owner, { ids: questions.map(({ id }) => id), approved: true });
  return owner;
}
async function member(owner: string, name: string): Promise<string> {
  const cookie = await signIn(`${name}@example.com`);
  await makeMember(owner, name);
  return cookie;
}
async function makeMember(owner: string, name: string): Promise<void> {
  expect((await send("/admin/access", owner, { emails: [`${name}@example.com`], tier: "member", expiresAt: null, groupIds: [], episodeIds: [] })).status).toBeLessThan(300);
}
/** Enough points to open every level. */
const allLevels = () => env.MAIN_DB.prepare("INSERT INTO trivia_progress (user_id, points) SELECT id, 1000 FROM \"user\" WHERE true ON CONFLICT (user_id) DO UPDATE SET points = 1000").run();
const FAMILIES = { kind: "families", topic: null, level: null, seconds: 0, days: 3, name: "Umm Ada", familyA: "The Bellos", familyB: "The Musas" };
const FRIENDS = { kind: "friends", topic: null, level: null, seconds: 0, days: 1, name: "Ada" };
const right = (question: string) => triviaQuestions.find(({ english }) => english.question === question)!.english.answers[0];

/** Answers the whole round, with this many right. */
async function play(id: string, cookie: string, correct: number): Promise<void> {
  for (let i = 0; ; i++) {
    const asked = await (await send(`/trivia/games/${id}/question`, cookie)).json<TriviaAsked | null>();
    if (!asked) return;
    const at = asked.english.answers.indexOf(right(asked.english.question)!);
    const result = await (await send(`/trivia/games/${id}/answer`, cookie, { number: asked.number, picked: i < correct ? at : (at + 1) % 4 })).json<TriviaResult>();
    expect(result).toMatchObject({ isRight: i < correct, right: at });
  }
}

describe("trivia questions", () => {
  it("come with sources, in both languages, on topics that exist", () => {
    expect(new Set(triviaQuestions.map(({ id }) => id)).size).toBe(triviaQuestions.length);
    for (const { topic, level, english, arabic } of triviaQuestions) {
      expect(trivia.levels.map(({ id }) => id)).toContain(level);
      expect(trivia.topics.map(({ id }) => id)).toContain(topic);
      for (const words of [english, arabic]) {
        expect(new Set(words.answers).size).toBe(4);
        expect(words.source && words.explanation).toBeTruthy();
      }
      expect(arabic.question).toMatch(/[\u0600-\u06ff]/);
    }
  });

  it("are only asked once the owner approves them, and only the owner sees them", async () => {
    const owner = await signIn(OWNER);
    const ada = await member(owner, "ada");
    await make("/admin/trivia/starters", owner);
    await send("/admin/trivia/starters", owner);
    expect(await count("SELECT COUNT(*) AS n FROM trivia_questions")).toBe(triviaQuestions.length);
    expect((await send("/trivia/rounds", ada, { topic: null, level: null })).status).toBe(409);
    expect(await read<TriviaPage>("/trivia", ada)).toMatchObject({ open: true, ready: [] });
    for (const [path, method] of [["/admin/trivia", "GET"], ["/admin/trivia/starters", "POST"], ["/admin/trivia/questions", "POST"], ["/admin/trivia/approve", "POST"], ["/admin/trivia/board/x", "PUT"]] as const) {
      expect((await call(`/api${path}`, { method, cookie: ada, body: method === "GET" ? undefined : {} })).status).toBe(403);
    }
    const { questions } = await read<AdminTrivia>("/admin/trivia", owner);
    await send("/admin/trivia/approve", owner, { ids: questions.filter(({ topic }) => topic === "quran").map(({ id }) => id), approved: true });
    const { ready } = await read<TriviaPage>("/trivia", ada);
    expect(new Set(ready.map((one) => one.topic))).toEqual(new Set([null, "quran"]));
    expect(ready).toContainEqual({ topic: "quran", level: "easy" });
    expect(ready).not.toContainEqual({ topic: "quran", level: "hard" });
    await allLevels();
    expect((await send("/trivia/rounds", ada, { topic: "quran", level: "hard" })).status).toBe(409);
    await make("/trivia/rounds", ada, { topic: "quran", level: null });
    expect((await send("/trivia/rounds", ada, { topic: "seerah", level: null })).status).toBe(409);
  });

  it("can be added, changed and deleted without changing a round someone is playing", async () => {
    const owner = await open();
    const words = triviaQuestions[0]!.english;
    expect((await send("/admin/trivia/questions", owner, { topic: "quran", level: "easy", english: { ...words, answers: ["a", "A", "b", "c"] }, arabic: null })).status).toBe(400);
    expect((await send("/admin/trivia/questions", owner, { topic: "quran", level: "easy", english: { ...words, source: " " }, arabic: null })).status).toBe(400);
    const id = await make("/admin/trivia/questions", owner, { topic: "quran", level: "easy", english: { ...words, question: "Mine?" }, arabic: null });
    expect((await read<AdminTrivia>("/admin/trivia", owner)).questions.find((one) => one.id === id)).toMatchObject({ approved: false, arabic: null });
    expect((await send(`/admin/trivia/questions/${id}`, owner, { topic: "seerah", level: "hard", english: { ...words, question: "Changed?" }, arabic: null }, "PUT")).status).toBe(200);
    const round = await make("/trivia/rounds", owner, { topic: "quran", level: null });
    for (const question of (await read<AdminTrivia>("/admin/trivia", owner)).questions.filter(({ topic }) => topic === "quran")) await call(`/api/admin/trivia/questions/${question.id}`, { method: "DELETE", cookie: owner });
    await play(round, owner, 10);
    expect((await read<TriviaGame>(`/trivia/games/${round}`, owner)).mine).toMatchObject({ answered: 10, correct: 10 });
  });
});

describe("a round alone", () => {
  it("is for members, carries on where they left it, and never sends the answer early", async () => {
    const owner = await open();
    const [ada, ben] = [await member(owner, "ada"), await signIn("ben@example.com")];
    expect((await send("/trivia/rounds", undefined, { topic: null, level: null })).status).toBe(401);
    expect((await send("/trivia/rounds", ben, { topic: null, level: null })).status).toBe(402);
    const id = await make("/trivia/rounds", ada, { topic: null, level: null });
    expect(await (await send("/trivia/rounds", ada, { topic: null, level: null })).json()).toEqual({ id });
    expect((await send(`/trivia/games/${id}/question`, ben)).status).toBe(404);
    expect((await send(`/trivia/games/${id}/answer`, ada, { number: 0, picked: 0 })).status).toBe(409);
    const asked = await (await send(`/trivia/games/${id}/question`, ada)).json<TriviaAsked>();
    expect(Object.keys(asked).sort()).toEqual(["arabic", "english", "msLeft", "number"]);
    expect(Object.keys(asked.english).sort()).toEqual(["answers", "question"]);
    expect(await (await call(`/api/trivia/games/${id}`, { cookie: ada })).text()).not.toContain(asked.english.question);
    expect((await send(`/trivia/games/${id}/answer`, ada, { number: 0, picked: 4 })).status).toBe(400);
    expect((await send(`/trivia/games/${id}/answer`, ada, { number: 1, picked: 0 })).status).toBe(409);
    await play(id, ada, 7);
    expect((await read<TriviaGame>(`/trivia/games/${id}`, ada)).mine).toMatchObject({ answered: 10, correct: 7 });
  });

  it("keeps the first answer when two arrive", async () => {
    const owner = await open();
    const id = await make("/trivia/rounds", owner, { topic: null, level: null });
    const asked = await (await send(`/trivia/games/${id}/question`, owner)).json<TriviaAsked>();
    const at = asked.english.answers.indexOf(right(asked.english.question)!);
    const replies = await Promise.all([0, 1, 2, 3].map((picked) => send(`/trivia/games/${id}/answer`, owner, { number: 0, picked }).then((reply) => reply.json<TriviaResult>())));
    expect(new Set(replies.map(({ picked }) => picked)).size).toBe(1);
    expect(await read<TriviaGame>(`/trivia/games/${id}`, owner)).toMatchObject({ mine: { answered: 1, correct: replies[0]!.picked === at ? 1 : 0 } });
  });

  it("asks what they haven't seen before what they have", async () => {
    const owner = await open();
    for (let i = 0; i < 5; i++) await play(await make("/trivia/rounds", owner, { topic: null, level: null }), owner, 10);
    expect(await count("SELECT COUNT(DISTINCT question_id) AS n FROM trivia_answers")).toBe(50);
  });
});

describe("levels", () => {
  it("are kept to in a round, and every topic made for the library has all three", async () => {
    const owner = await open();
    await allLevels();
    const id = await make("/trivia/rounds", owner, { topic: "fiqh", level: "hard" });
    await play(id, owner, 10);
    expect(await read<TriviaGame>(`/trivia/games/${id}`, owner)).toMatchObject({ topic: "fiqh", level: "hard", mine: { answered: 10 } });
    expect(await count("SELECT COUNT(*) AS n FROM trivia_answers a JOIN trivia_questions q ON q.id = a.question_id WHERE q.topic = 'fiqh' AND q.level = 'hard'")).toBe(10);
    expect((await send("/trivia/rounds", owner, { topic: null, level: "impossible" })).status).toBe(400);
    const { ready } = await read<TriviaPage>("/trivia", owner);
    for (const topic of ["history", "events", "places", "fiqh", "hadith", "tajwid", "character", "closer", "names"])
      for (const { id: level } of trivia.levels) expect(ready).toContainEqual({ topic, level });
  });
});

describe("a challenge", () => {
  it("scores each family by its average, so a bigger one has no head start", async () => {
    const owner = await open();
    const ada = await member(owner, "ada");
    const id = await make("/trivia/challenges", ada, FAMILIES);
    const { code } = await read<TriviaGame>(`/trivia/games/${id}`, ada);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    const [ben, cat, dan] = [await signIn("ben@example.com"), await signIn("cat@example.com"), await signIn("dan@example.com")];
    expect((await call(`/api/trivia/games/${id}`, { cookie: ben })).status).toBe(404);
    expect((await call(`/api/trivia/join/${code}`)).status).toBe(401);
    expect((await call("/api/trivia/join/ZZZZZZ", { cookie: ben })).status).toBe(404);
    // Typed in small letters with a space, as people do.
    const invite = await read<TriviaInvite>(`/trivia/join/${code!.toLowerCase().replace(/^(...)/, "$1%20")}`, ben);
    expect(invite).toMatchObject({ id, host: "Umm Ada", families: ["The Bellos", "The Musas"], total: 10, joined: false });
    expect((await send(`/trivia/join/${code}`, ben, { name: "Ben" })).status).toBe(400);
    for (const [cookie, side] of [[ben, "b"], [cat, "b"], [dan, "a"]] as const) expect((await send(`/trivia/join/${code}`, cookie, { name: "Player", side })).status).toBe(200);
    await play(id, ada, 8);
    await play(id, ben, 9);
    await play(id, cat, 6);
    const game = await read<TriviaGame>(`/trivia/games/${id}`, ben);
    expect(game).toMatchObject({ averages: { a: 8, b: 7.5 }, isHost: false, ended: false });
    expect(game.players.map(({ correct }) => correct)).toEqual([9, 8, 6, null]);
    expect(JSON.stringify(game)).not.toContain("@example.com");
    expect((await send(`/trivia/games/${id}/end`, ben)).status).toBe(404);
    expect((await send(`/trivia/games/${id}/end`, ada)).status).toBe(200);
    expect((await send(`/trivia/games/${id}/question`, dan)).status).toBe(409);
    expect((await send(`/trivia/join/${code}`, await signIn("eve@example.com"), { name: "Eve", side: "a" })).status).toBe(409);
  });

  it("gives an invited person three free games, then asks them to join", async () => {
    const owner = await open();
    const ben = await signIn("ben@example.com");
    const games: { id: string; code: string | null }[] = [];
    for (let i = 0; i < 5; i++) {
      const id = await make("/trivia/challenges", owner, FRIENDS);
      games.push({ id, code: (await read<TriviaGame>(`/trivia/games/${id}`, owner)).code });
    }
    for (const { code } of games.slice(0, 4)) expect((await send(`/trivia/join/${code}`, ben, { name: "Ben" })).status).toBe(200);
    expect((await read<TriviaPage>("/trivia", ben)).freeLeft).toBe(brand.trivia.freeGames);
    // Opening one twice at the same moment uses one free game, not two.
    await Promise.all([1, 2].map(() => send(`/trivia/games/${games[0]!.id}/question`, ben)));
    expect((await read<TriviaPage>("/trivia", ben)).freeLeft).toBe(2);
    for (const { id } of games.slice(0, 3)) await play(id, ben, 5);
    expect(await read<TriviaPage>("/trivia", ben)).toMatchObject({ open: false, freeLeft: 0 });
    expect((await send(`/trivia/games/${games[3]!.id}/question`, ben)).status).toBe(402);
    expect((await send(`/trivia/join/${games[4]!.code}`, ben, { name: "Ben" })).status).toBe(402);
    expect((await send("/trivia/challenges", ben, FRIENDS)).status).toBe(402);
    expect(await read<TriviaGame>(`/trivia/games/${games[0]!.id}`, ben)).toMatchObject({ mine: { answered: 10, correct: 5 }, locked: false });
    expect(await read<TriviaGame>(`/trivia/games/${games[3]!.id}`, ben)).toMatchObject({ locked: true });
    // Clearing old games doesn't give them back.
    await env.MAIN_DB.prepare("UPDATE trivia_games SET ends_at = ?").bind(Date.now() - 91 * 86_400_000).run();
    await nightly(env, Date.now());
    expect(await count("SELECT COUNT(*) AS n FROM trivia_games")).toBe(0);
    expect((await read<TriviaPage>("/trivia", ben)).freeLeft).toBe(0);
    await makeMember(owner, "ben");
    expect(await read<TriviaPage>("/trivia", ben)).toMatchObject({ open: true, freeLeft: null });
  });

  it("keeps out someone the host removed, and nobody else can remove", async () => {
    const owner = await open();
    const [ben, cat] = [await signIn("ben@example.com"), await signIn("cat@example.com")];
    const id = await make("/trivia/challenges", owner, FRIENDS);
    const { code, players } = await read<TriviaGame>(`/trivia/games/${id}`, owner);
    for (const cookie of [ben, cat]) await send(`/trivia/join/${code}`, cookie, { name: cookie === ben ? "Ben" : "Cat" });
    const { players: all } = await read<TriviaGame>(`/trivia/games/${id}`, owner);
    const remove = (cookie: string, player: string) => call(`/api/trivia/games/${id}/players/${player}`, { method: "DELETE", cookie });
    const cats = all.find(({ name }) => name === "Cat")!.id;
    expect((await remove(ben, cats)).status).toBe(404);
    expect((await remove(owner, players[0]!.id)).status).toBe(404);
    expect((await remove(owner, cats)).status).toBe(200);
    expect((await call(`/api/trivia/games/${id}`, { cookie: cat })).status).toBe(404);
    expect((await send(`/trivia/join/${code}`, cat, { name: "Cat" })).status).toBe(403);
  });

  it("counts an answer after the time as wrong, and doesn't restart the clock", async () => {
    const owner = await open();
    const id = await make("/trivia/challenges", owner, { ...FRIENDS, seconds: 30 });
    await send(`/trivia/games/${id}/question`, owner);
    await env.MAIN_DB.prepare("UPDATE trivia_players SET asked_at = asked_at - 40000").run();
    const asked = await (await send(`/trivia/games/${id}/question`, owner)).json<TriviaAsked>();
    expect(asked.msLeft).toBe(0);
    const at = asked.english.answers.indexOf(right(asked.english.question)!);
    expect(await (await send(`/trivia/games/${id}/answer`, owner, { number: 0, picked: at })).json()).toMatchObject({ isRight: false, picked: null });
  });

  it("goes with the account of whoever leaves, and stays for everyone else", async () => {
    const owner = await open();
    const [ada, ben] = [await member(owner, "ada"), await signIn("ben@example.com")];
    const id = await make("/trivia/challenges", ada, FRIENDS);
    await send(`/trivia/join/${(await read<TriviaGame>(`/trivia/games/${id}`, ada)).code}`, ben, { name: "Ben" });
    await play(id, ada, 3);
    await call("/api/me", { method: "DELETE", cookie: ada });
    expect(await count("SELECT COUNT(*) AS n FROM trivia_answers")).toBe(0);
    expect((await read<TriviaGame>(`/trivia/games/${id}`, ben)).players.map(({ name }) => name)).toEqual(["Ben"]);
  });
});

describe("the community board", () => {
  it("shows only those who chose a name, counts each question once, and lets the owner take a name off", async () => {
    const owner = await open();
    const [ada, ben] = [await member(owner, "ada"), await signIn("ben@example.com")];
    await play(await make("/trivia/rounds", ada, { topic: "quran", level: null }), ada, 10);
    await play(await make("/trivia/rounds", ada, { topic: "quran", level: null }), ada, 10);
    expect(await read<TriviaPage>("/trivia", ada)).toMatchObject({ board: [], mine: { correct: 10, name: null } });
    expect((await send("/trivia/board", ben, { name: "Ben" }, "PUT")).status).toBe(402);
    await send("/trivia/board", ada, { name: "Ada" }, "PUT");
    expect((await read<TriviaPage>("/trivia", owner)).board).toEqual([{ rank: 1, name: "Ada", correct: 10, isMe: false }]);
    const [entry] = (await read<AdminTrivia>("/admin/trivia", owner)).board;
    await send(`/admin/trivia/board/${entry!.userId}`, owner, { hidden: true }, "PUT");
    // Leaving and coming back, or changing the name, doesn't undo that.
    await send("/trivia/board", ada, { name: null }, "PUT");
    await send("/trivia/board", ada, { name: "Ada again" }, "PUT");
    expect((await read<TriviaPage>("/trivia", ada))).toMatchObject({ board: [], mine: { name: "Ada", hidden: true } });
  });
});

describe("points, stars and shields", () => {
  const progress = async (cookie: string) => (await read<TriviaPage>("/trivia", cookie)).progress;

  it("come from right answers, with extra for several in a row", async () => {
    const owner = await open();
    const id = await make("/trivia/rounds", owner, { topic: "fiqh", level: "easy" });
    await play(id, owner, 7);
    // Seven new easy questions, and the extra at three and at five in a row.
    const points = 7 * 10 + 5 + 10;
    expect(await read<TriviaGame>(`/trivia/games/${id}`, owner)).toMatchObject({ points, mine: { points, stars: 2 } });
    expect(await progress(owner)).toEqual({ points, stars: 2, learned: [{ topic: "fiqh", count: 7 }] });
  });

  it("are paid once, however often an answer is sent, and less for a question they know", async () => {
    const owner = await open();
    const id = await make("/trivia/rounds", owner, { topic: "fiqh", level: "easy" });
    const asked = await (await send(`/trivia/games/${id}/question`, owner)).json<TriviaAsked>();
    const answer = { number: 0, picked: asked.english.answers.indexOf(right(asked.english.question)!) };
    await Promise.all([1, 2, 3].map(() => send(`/trivia/games/${id}/answer`, owner, answer)));
    await send(`/trivia/games/${id}/answer`, owner, answer);
    expect(await progress(owner)).toEqual({ points: 10, stars: 0, learned: [{ topic: "fiqh", count: 1 }] });
    await env.MAIN_DB.prepare("INSERT OR IGNORE INTO trivia_learned SELECT p.user_id, q.id, q.topic FROM trivia_players p, trivia_questions q").run();
    const next = await (await send(`/trivia/games/${id}/question`, owner)).json<TriviaAsked>();
    expect(await (await send(`/trivia/games/${id}/answer`, owner, { number: 1, picked: next.english.answers.indexOf(right(next.english.question)!) })).json<TriviaResult>()).toMatchObject({ earned: { points: 2, extra: 0, run: 2 } });
    expect((await progress(owner)).points).toBe(12);
  });

  it("open the harder levels, while challenges and mixed rounds are always open", async () => {
    const owner = await open();
    expect((await send("/trivia/rounds", owner, { topic: null, level: "medium" })).status).toBe(403);
    await make("/trivia/rounds", owner, { topic: null, level: null });
    await make("/trivia/challenges", owner, { ...FRIENDS, level: "hard" });
    await play(await make("/trivia/rounds", owner, { topic: null, level: "easy" }), owner, 10);
    await make("/trivia/rounds", owner, { topic: null, level: "medium" });
    expect((await send("/trivia/rounds", owner, { topic: null, level: "hard" })).status).toBe(403);
  });

  it("stay when old rounds are cleared, and go with the account", async () => {
    const owner = await open();
    const ada = await member(owner, "ada");
    await play(await make("/trivia/rounds", ada, { topic: "fiqh", level: "easy" }), ada, 10);
    await env.MAIN_DB.prepare("UPDATE trivia_games SET created_at = 0").run();
    await nightly(env, Date.now());
    expect(await count("SELECT COUNT(*) AS n FROM trivia_games")).toBe(0);
    expect(await progress(ada)).toMatchObject({ stars: 3, learned: [{ topic: "fiqh", count: 10 }] });
    await env.MAIN_DB.prepare("DELETE FROM \"user\" WHERE email = 'ada@example.com'").run();
    expect(await count("SELECT (SELECT COUNT(*) FROM trivia_progress) + (SELECT COUNT(*) FROM trivia_learned) AS n")).toBe(0);
  });
});
