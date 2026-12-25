import { describe, expect, it } from "vitest";
import type { Achievements, AdminPost, Conversation, Me, OwnNote, PostPage, Shelves, Update } from "../shared/types";
import { call, count as countRows, env, OWNER, signIn } from "./helpers";

const send = (path: string, cookie: string, body: unknown, method = "POST") => call(`/api${path}`, { method, cookie, body });
const read = async <T>(path: string, cookie?: string) => (await call(`/api${path}`, { cookie })).json<T>();
const count = (table: string) => countRows(env.MAIN_DB, `SELECT COUNT(*) AS n FROM ${table}`);
const id = async (response: Response) => (await response.json<{ id: string }>()).id;

describe("a listener's own notes", () => {
  it("keeps notes with comments underneath, for them alone", async () => {
    const [ada, ben, owner] = [await signIn("ada@example.com"), await signIn("ben@example.com"), await signIn(OWNER)];
    const note = await id(await send("/own-notes", ada, { message: "My private words" }));
    const comment = await id(await send(`/own-notes/${note}/comments`, ada, { message: "Later thought" }));
    expect(await read<OwnNote[]>("/own-notes", ada)).toMatchObject([{ id: note, message: "My private words", comments: [{ id: comment, message: "Later thought" }] }]);
    for (const other of [ben, owner]) {
      expect(await read("/own-notes", other)).toEqual([]);
      expect((await send(`/own-notes/${note}`, other, { message: "x" }, "PUT")).status).toBe(404);
      expect((await send(`/own-notes/${note}/comments`, other, { message: "x" })).status).toBe(404);
      expect((await call(`/api/own-comments/${comment}`, { method: "DELETE", cookie: other })).status).toBe(404);
      expect((await call(`/api/own-notes/${note}`, { method: "DELETE", cookie: other })).status).toBe(404);
    }
    expect((await call("/api/own-notes")).status).toBe(401);
    expect((await send("/own-notes", ada, { message: "  " })).status).toBe(400);
    expect((await send(`/own-notes/${note}`, ada, { message: "Changed" }, "PUT")).status).toBe(200);
    expect((await call(`/api/own-notes/${note}`, { method: "DELETE", cookie: ada })).status).toBe(200);
    expect(await count("own_comments")).toBe(0);
  });

  it("goes with their account, and leaves everyone else's", async () => {
    const [ada, ben] = [await signIn("ada@example.com"), await signIn("ben@example.com")];
    for (const cookie of [ada, ben]) await send(`/own-notes/${await id(await send("/own-notes", cookie, { message: "Mine" }))}/comments`, cookie, { message: "More" });
    await call("/api/me", { method: "DELETE", cookie: ada });
    expect([await count("own_notes"), await count("own_comments")]).toEqual([1, 1]);
  });
});

describe("goals", () => {
  it("holds up to five, counts each once, and never shows them to anyone else", async () => {
    const [ada, ben, owner] = [await signIn("ada@example.com"), await signIn("ben@example.com"), await signIn(OWNER)];
    expect((await send("/me/goals", ada, { message: "x".repeat(121) })).status).toBe(400);
    for (let i = 1; i <= 5; i++) expect((await send("/me/goals", ada, { message: `Secret goal ${i}` })).status).toBe(201);
    expect((await send("/me/goals", ada, { message: "One too many" })).status).toBe(409);
    const [first, second] = (await read<Me>("/me", ada)).goals;
    const person = (await env.MAIN_DB.prepare(`SELECT id FROM "user" WHERE email = 'ada@example.com'`).first<{ id: string }>())!;
    for (const path of ["/admin/members", `/admin/members/${person.id}`]) {
      const page = await call(`/api${path}`, { cookie: owner });
      expect(page.status).toBe(200);
      expect(await page.text()).not.toContain("Secret goal");
    }
    await send(`/me/goals/${first!.id}/reached`, ben, {});
    await call(`/api/me/goals/${first!.id}`, { method: "DELETE", cookie: ben });
    expect((await read<Me>("/me", ada)).goals).toHaveLength(5);
    expect((await read<Achievements>("/me/achievements", ben)).goals).toBe(0);
    await send(`/me/goals/${first!.id}/reached`, ada, {});
    await send(`/me/goals/${first!.id}/reached`, ada, {});
    await call(`/api/me/goals/${second!.id}`, { method: "DELETE", cookie: ada });
    expect((await read<Me>("/me", ada)).goals).toHaveLength(3);
    expect(await read<Achievements>("/me/achievements", ada)).toEqual({ seconds: 0, finished: 0, goals: 1 });
    expect((await call("/api/me/achievements")).status).toBe(401);
  });
});

describe("an answer for everyone", () => {
  it("starts as a draft, then shows without any sign of who asked", async () => {
    const [ada, ben, owner] = [await signIn("ada@example.com"), await signIn("ben@example.com"), await signIn(OWNER)];
    expect((await send("/admin/posts", ada, { kind: "answer", title: "Q", body: "A" })).status).toBe(403);
    const post = await id(await send("/admin/posts", owner, { kind: "answer", title: "How do I begin?", body: "Begin small." }));
    expect((await call(`/api/posts/${post}`, { cookie: ben })).status).toBe(404);
    const draft = await read<AdminPost>(`/admin/posts/${post}`, owner);
    expect(draft).toMatchObject({ kind: "answer", body: "Begin small.", publishedAt: null });
    expect((await send(`/admin/posts/${post}`, owner, { title: draft.title, body: draft.body, isFree: true, published: true, notify: false }, "PUT")).status).toBe(200);
    expect(await read<PostPage>(`/posts/${post}`, ben)).toMatchObject({ kind: "answer", title: "How do I begin?", body: "Begin small.", locked: null });
    expect((await read<Update[]>("/updates", ben)).map(({ kind }) => kind)).toEqual(["answer"]);
    expect((await read<Shelves>("/browse")).posts).toHaveLength(1);

    await send(`/posts/${post}/comments`, ben, { message: "Try this tomorrow" });
    expect(await read(`/posts/${post}/comments`, ben)).toMatchObject([{ message: "Try this tomorrow" }]);
    for (const other of [ada, owner]) expect(await read(`/posts/${post}/comments`, other)).toEqual([]);
    expect((await send("/posts/none/comments", ben, { message: "x" })).status).toBe(404);
  });

  it("is only offered for a question whose asker agreed", async () => {
    const [ada, owner] = [await signIn("ada@example.com"), await signIn(OWNER)];
    await send("/messages", ada, { message: "Private" });
    await send("/messages", ada, { message: "For everyone", mayShare: true });
    const [person] = await read<{ userId: string }[]>("/admin/messages", owner);
    expect((await read<Conversation>(`/admin/messages/${person!.userId}`, owner)).messages.map(({ mayShare }) => mayShare)).toEqual([false, true]);
  });
});
