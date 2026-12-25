// Many listeners at once, against a throwaway copy on this computer. It shows that nothing breaks or is lost
// under load. It can't show Cloudflare's real speed, so run the same mix against a hosted test copy before launch.
import assert from "node:assert/strict";
import { OWNER, startServer } from "./server.mjs";

const SECONDS = Number(process.env.SECONDS ?? 30);
const AT_ONCE = Number(process.env.AT_ONCE ?? 60);
const ACCOUNTS = 8; // The app allows ten codes a minute from one address, and this script respects that.
const AUDIO_BYTES = 9_000_000;
const DURATION_MS = 600_000;

const server = await startServer(8792);
const send = (path, { method = "GET", cookie = "", body, raw, headers = {} } = {}) => fetch(`${server.url}/api${path}`, {
  method,
  headers: { cookie, ...(method === "GET" ? {} : { origin: server.url }), ...(body ? { "content-type": "application/json" } : {}), ...headers },
  body: body ? JSON.stringify(body) : raw,
});
async function json(path, options) {
  const response = await send(path, options);
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}
async function signUp(email, noticeVersion) {
  await json("/auth/email-otp/send-verification-otp", { method: "POST", body: { email, type: "sign-in" } });
  const reply = await send("/auth/sign-in/email-otp", { method: "POST", body: { email, otp: await server.code(email) } });
  assert.equal(reply.status, 200);
  const cookie = reply.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  await json("/me/finish", { method: "POST", cookie, body: { noticeVersion, emailConsent: false, targetingConsent: false } });
  return cookie;
}

try {
  const { NOTICE_VERSION } = await import("../brand/wording.ts");
  const owner = await signUp(OWNER, NOTICE_VERSION);
  const show = await json("/admin/shows", { method: "POST", cookie: owner, body: { title: "Stress show" } });
  await json(`/admin/shows/${show.id}`, { method: "PUT", cookie: owner, body: { title: show.title, description: "", published: true, isInvocations: false, isAudiobook: false } });
  const episode = await json(`/admin/shows/${show.id}/episodes`, { method: "POST", cookie: owner, body: { title: "Stress episode" } });
  const recording = new Uint8Array(AUDIO_BYTES).fill(1);
  recording.set([0x49, 0x44, 0x33]);
  const uploads = `/admin/episodes/${episode.id}/uploads`;
  const { uploadId } = await json(uploads, { method: "POST", cookie: owner, body: { bytes: AUDIO_BYTES, durationMs: DURATION_MS } });
  const part = await json(`${uploads}/${uploadId}/1`, { method: "PUT", cookie: owner, raw: recording, headers: { "content-type": "application/octet-stream" } });
  await json(`${uploads}/${uploadId}/finish`, { method: "POST", cookie: owner, body: { parts: [part] } });
  await json(`/admin/episodes/${episode.id}`, { method: "PUT", cookie: owner, body: { title: episode.title, number: null, description: "", isFree: true, status: "published", publishAt: null } });
  const cookies = [];
  for (let i = 0; i < ACCOUNTS; i++) cookies.push(await signUp(`listener${i}@example.com`, NOTICE_VERSION));

  const times = {};
  const failures = [];
  let listens = 0;
  async function timed(name, path, options, expected = 200) {
    const start = performance.now();
    const response = await send(path, options);
    const bytes = (await response.arrayBuffer()).byteLength;
    (times[name] ??= []).push(performance.now() - start);
    if (response.status !== expected) failures.push(`${name}: ${response.status}`);
    return bytes;
  }

  const until = Date.now() + SECONDS * 1000;
  await Promise.all(Array.from({ length: AT_ONCE }, async (_, i) => {
    const cookie = cookies[i % ACCOUNTS];
    while (Date.now() < until) {
      const listenId = crypto.randomUUID();
      const report = (positionMs) => timed("report", "/listens", { method: "POST", cookie, body: { listenId, episodeId: episode.id, startMs: 0, positionMs, secondsListened: Math.round(positionMs / 1000) } });
      await timed("home", "/home", { cookie });
      await report(0);
      listens++;
      for (let piece = 0; piece < 3; piece++) {
        const from = piece * 1_000_000;
        const bytes = await timed("audio", `/audio/${episode.id}`, { cookie, headers: { range: `bytes=${from}-${from + 999_999}` } }, 206);
        if (bytes !== 1_000_000) failures.push(`audio: ${bytes} bytes`);
      }
      await report(60_000);
      await timed("library", "/library", { cookie });
      await timed("locked out", `/audio/${episode.id}`, {}, 401);
    }
  }));

  const total = Object.values(times).flat().length;
  console.log(`${AT_ONCE} at once for ${SECONDS} seconds: ${total} requests, ${failures.length} failed.`);
  console.table(Object.fromEntries(Object.entries(times).map(([name, all]) => {
    all.sort((a, b) => a - b);
    const at = (part) => Math.round(all[Math.floor(all.length * part)]);
    return [name, { requests: all.length, "middle ms": at(0.5), "slowest 5% ms": at(0.95), "slowest ms": Math.round(all.at(-1)) }];
  })));
  assert.deepEqual([...new Set(failures)], []);
  const stats = await json("/admin/stats?days=7", { cookie: owner });
  assert.equal(stats.playsToday, listens, "every listen should be counted once");
  console.log(`All ${listens} listens were counted exactly once.`);
} catch (error) {
  console.error(error, server.log().split("\n").filter((line) => /error/i.test(line)).slice(-10).join("\n"));
  process.exitCode = 1;
} finally {
  server.stop();
}
