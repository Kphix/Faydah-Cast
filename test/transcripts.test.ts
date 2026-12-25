import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TranscriptState } from "../shared/types";
import { type Line, linesFrom, lineText, reached, retime, wordsFrom } from "../shared/words";
import { queueTranscript, runTranscripts } from "../src/transcripts";
import { addEpisode, AUDIO, call, env, OWNER, signIn } from "./helpers";

const TOKENS = [
  { text: "Beau", start_ms: 300, end_ms: 420 }, { text: "tiful", start_ms: 420, end_ms: 540 }, { text: " patience", start_ms: 600, end_ms: 900 }, { text: ".", start_ms: 900, end_ms: 910 },
  { text: " الحمد", start_ms: 2000, end_ms: 2400 }, { text: " لله", start_ms: 2450, end_ms: 2800 },
];
const LINES: Line[] = [[["Beautiful", 300, 540], ["patience.", 600, 910]], [["الحمد", 2000, 2400], ["لله", 2450, 2800]]];

/** Stands in for Soniox. */
let status = "queued";
let refuse = 0;
let asked: { method: string; path: string; key: string | null; body: any }[] = [];
beforeEach(async () => {
  for (const { key } of (await env.MEDIA.list({ prefix: "transcripts/" })).objects) await env.MEDIA.delete(key);
  [status, refuse, asked] = ["queued", 0, []];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
    const { method, url, headers } = new Request(input as RequestInfo, options as RequestInit);
    const path = new URL(url).pathname;
    expect(new URL(url).origin).toBe("https://api.soniox.com");
    asked.push({ method, path, key: headers.get("authorization"), body: options?.body ? JSON.parse(options.body as string) : null });
    if (refuse) return Response.json({ message: "no" }, { status: refuse });
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (path.endsWith("/transcript")) return Response.json({ id: "job", text: "", tokens: TOKENS });
    return Response.json({ id: "job", status }, { status: method === "POST" ? 201 : 200 });
  });
});
afterEach(() => vi.restoreAllMocks());

const audioFileOf = async (id: string) => (await env.MAIN_DB.prepare("SELECT audio_file_id AS a FROM episodes WHERE id = ?").bind(id).first<{ a: string }>())!.a;
const queue = async (id: string) => void await env.MAIN_DB.batch(queueTranscript(env, await audioFileOf(id)));
const state = async (id: string, cookie: string) => (await call(`/api/admin/episodes/${id}/transcript`, { cookie })).json<TranscriptState>();
const files = async () => (await env.MEDIA.list({ prefix: "transcripts/" })).objects.length;

/** An episode whose words have come back from Soniox. */
async function transcribed(options: Parameters<typeof addEpisode>[0] = {}) {
  const id = await addEpisode(options);
  await queue(id);
  await runTranscripts(env, Date.now());
  status = "completed";
  await runTranscripts(env, Date.now());
  return id;
}
const publish = async (id: string, cookie: string, lines = LINES, on = true) =>
  call(`/api/admin/episodes/${id}/transcript`, { method: "PUT", cookie, body: { version: (await state(id, cookie)).version, lines, publish: on } });

test("pieces become words, and words become lines", () => {
  expect(linesFrom(wordsFrom(TOKENS))).toEqual(LINES);
  const long = Array.from({ length: 60 }, (_, i): [string, number, number] => ["word", i * 300, i * 300 + 250]);
  const lines = linesFrom(long);
  expect(lines.flat()).toEqual(long);
  expect(Math.max(...lines.map((line) => lineText(line).length))).toBeLessThanOrEqual(84);
});

test("corrected words keep the timing of the ones around them", () => {
  const line: Line = [["the", 0, 100], ["far", 200, 300], ["jar", 300, 400], ["prayer", 500, 900]];
  expect(retime(line, "the Fajr prayer")).toEqual([["the", 0, 100], ["Fajr", 200, 400], ["prayer", 500, 900]]);
  expect(retime(line, "the far far prayer")).toEqual([["the", 0, 100], ["far", 200, 300], ["far", 300, 400], ["prayer", 500, 900]]);
  expect(retime(line, "the far jar morning prayer")).toEqual([...line.slice(0, 3), ["morning", 400, 500], line[3]]);
  expect(retime(line, "the far jar prayer today").slice(0, 4)).toEqual(line);
  expect(retime(line, "Now the far jar prayer").slice(1)).toEqual(line);
  expect(retime(line, "  ")).toEqual([]);
  expect([-1, 0, 250, 9999].map((now) => reached(line, (word) => word[1], now))).toEqual([-1, 0, 1, 3]);
});

test("a recording is sent once, collected, and removed from Soniox", async () => {
  const owner = await signIn(OWNER);
  const id = await addEpisode();
  await queue(id);
  await Promise.all([runTranscripts(env, Date.now()), runTranscripts(env, Date.now())]);
  const sent = asked.filter(({ method }) => method === "POST");
  expect(sent).toHaveLength(1);
  expect(sent[0]!.key).toBe("Bearer a-test-key");
  expect(sent[0]!.body).toMatchObject({ model: "stt-async-v6", language_hints: ["en", "ar"] });
  expect(await state(id, owner)).toMatchObject({ status: "working", version: null, isLive: false });

  // Soniox can fetch the recording without signing in, but only while it is working on it.
  const address = new URL(sent[0]!.body.audio_url as string).pathname;
  expect(new Uint8Array(await (await call(address)).arrayBuffer())).toEqual(AUDIO);
  expect((await call(`${address}0`)).status).toBe(404);

  status = "completed";
  await runTranscripts(env, Date.now());
  expect(await state(id, owner)).toMatchObject({ status: "done", isLive: false, hasChanges: true });
  expect((await call(address)).status).toBe(404);
  expect(asked.at(-1)).toMatchObject({ method: "DELETE", path: "/v1/transcriptions/job" });
  expect((await (await call(`/api/admin/episodes/${id}/transcript/draft`, { cookie: owner })).json<{ tokens: unknown }>()).tokens).toEqual(TOKENS);
});

test("listeners see words only after the owner approves them", async () => {
  const owner = await signIn(OWNER);
  const listener = await signIn("someone@example.com");
  const id = await transcribed();
  const words = () => call(`/api/episodes/${id}/words`, { cookie: listener });
  const hasWords = async () => (await (await call(`/api/episodes/${id}`)).json<{ hasWords: boolean }>()).hasWords;
  expect((await words()).status).toBe(404);
  expect(await hasWords()).toBe(false);

  expect((await publish(id, owner, LINES, false)).status).toBe(200);
  expect((await words()).status).toBe(404);
  expect((await publish(id, owner)).status).toBe(200);
  expect(await (await words()).json()).toEqual({ lines: LINES });
  expect(await hasWords()).toBe(true);
  expect((await call(`/api/episodes/${id}/words`)).status).toBe(401);

  // A later correction waits for approval too, and no old copies pile up.
  await publish(id, owner, LINES.slice(1), false);
  expect(await state(id, owner)).toMatchObject({ isLive: true, hasChanges: true });
  expect(await (await words()).json()).toEqual({ lines: LINES });
  expect(await files()).toBe(2);
  await publish(id, owner, LINES.slice(1));
  expect(await files()).toBe(1);

  expect((await call(`/api/admin/episodes/${id}/transcript/live`, { method: "DELETE", cookie: owner })).status).toBe(200);
  expect((await words()).status).toBe(404);
  expect(await state(id, owner)).toMatchObject({ status: "done", isLive: false });
});

test("a members' transcript is as closed as its audio", async () => {
  const owner = await signIn(OWNER);
  const listener = await signIn("someone@example.com");
  const id = await transcribed({ isFree: false });
  await publish(id, owner);
  const refused = await call(`/api/episodes/${id}/words`, { cookie: listener });
  expect(refused.status).toBe(402);
  expect(await refused.text()).not.toContain("patience");
  await call("/api/admin/access", { method: "POST", cookie: owner, body: { emails: ["someone@example.com"], tier: null, groupIds: [], episodeIds: [id], expiresAt: null } });
  expect((await call(`/api/episodes/${id}/words`, { cookie: listener })).status).toBe(200);
  await env.MAIN_DB.prepare("UPDATE episodes SET status = 'draft' WHERE id = ?").bind(id).run();
  expect((await call(`/api/episodes/${id}/words`, { cookie: listener })).status).toBe(404);
});

test("only the owner can read, change or ask for a transcript", async () => {
  const listener = await signIn("someone@example.com");
  const id = await transcribed();
  for (const [path, method] of [["", "GET"], ["/draft", "GET"], ["", "POST"], ["", "PUT"], ["/live", "DELETE"]] as const) {
    for (const [cookie, code] of [[listener, 403], [undefined, 401]] as const) {
      expect((await call(`/api/admin/episodes/${id}/transcript${path}`, { method, cookie })).status, `${method} ${path}`).toBe(code);
    }
  }
});

test("an old page can't overwrite newer corrections, and nonsense is refused", async () => {
  const owner = await signIn(OWNER);
  const id = await transcribed();
  const { version } = await state(id, owner);
  await publish(id, owner, LINES, false);
  const put = (body: unknown) => call(`/api/admin/episodes/${id}/transcript`, { method: "PUT", cookie: owner, body });
  expect((await put({ version, lines: LINES, publish: false })).status).toBe(409);
  const now = (await state(id, owner)).version;
  for (const lines of [null, [[]], [[["a", -1, 2]]], [[["a", 1]]], [[[5, 1, 2]]], "x"]) expect((await put({ version: now, lines, publish: false })).status).toBe(400);
  expect((await put({ version: now, lines: [], publish: true })).status).toBe(400);
});

test("problems at Soniox are explained, and can be tried again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const owner = await signIn(OWNER);
  const id = await addEpisode();
  await queue(id);
  refuse = 503;
  await runTranscripts(env, Date.now());
  expect((await state(id, owner)).status).toBe("working");
  refuse = 402;
  await runTranscripts(env, Date.now());
  expect(await state(id, owner)).toMatchObject({ status: "failed", problem: expect.stringContaining("credit") });
  refuse = 0;
  expect((await call(`/api/admin/episodes/${id}/transcript`, { method: "POST", cookie: owner })).status).toBe(200);
  await runTranscripts(env, Date.now());
  status = "error";
  await runTranscripts(env, Date.now());
  expect((await state(id, owner)).status).toBe("failed");
});

test("deleting an episode deletes its words", async () => {
  const owner = await signIn(OWNER);
  const id = await transcribed();
  await publish(id, owner);
  await publish(id, owner, LINES.slice(1), false);
  expect(await files()).toBe(2);
  expect((await call(`/api/admin/episodes/${id}`, { method: "DELETE", cookie: owner })).status).toBe(200);
  expect(await files()).toBe(0);
  expect((await env.MAIN_DB.prepare("SELECT COUNT(*) AS n FROM transcripts").first<{ n: number }>())!.n).toBe(0);
});
