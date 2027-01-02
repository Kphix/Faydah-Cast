// Many people in one live class, on this computer only. Everyone should get the same sound, soon after it was sent, and be counted.
// Listeners share one sign-in here. It can't show Cloudflare's real speed or phones on weak signals.
import assert from "node:assert/strict";
import { OWNER, startServer } from "./server.mjs";

const PEOPLE = Number(process.env.PEOPLE ?? 300);
const SECONDS = Number(process.env.FOR_SECONDS ?? 15);
const PIECE = 2_000; // A quarter of a second at 64 kbps.
const { NOTICE_VERSION } = await import("../brand/wording.ts");
const server = await startServer(8812);
const send = (path, { method = "GET", cookie = "", body } = {}) => fetch(`${server.url}/api${path}`, { method, headers: { cookie, origin: server.url, ...(body ? { "content-type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
try {
  await send("/auth/email-otp/send-verification-otp", { method: "POST", body: { email: OWNER, type: "sign-in" } });
  const signedIn = await send("/auth/sign-in/email-otp", { method: "POST", body: { email: OWNER, otp: await server.code(OWNER) } });
  const cookie = signedIn.headers.getSetCookie().map((one) => one.split(";")[0]).join("; ");
  await send("/me/finish", { method: "POST", cookie, body: { noticeVersion: NOTICE_VERSION, emailConsent: false, targetingConsent: false } });
  const { id } = await (await send("/admin/live", { method: "POST", cookie, body: { title: "Stress" } })).json();
  const open = (path) => new Promise((resolve, reject) => {
    const socket = new WebSocket(`${server.url.replace("http", "ws")}/api${path}`, { headers: { cookie, origin: server.url } });
    socket.onopen = () => resolve(socket);
    socket.onerror = reject;
  });
  const host = await open(`/admin/live/${id}/line`);
  let counted = 0;
  host.onmessage = ({ data }) => { const message = JSON.parse(data); if (message.type === "listening") counted = Math.max(counted, message.listening); };

  console.log("The class is on.");
  const delays = [];
  const heard = Array.from({ length: PEOPLE }, () => 0);
  const ears = [];
  for (let i = 0; i < PEOPLE; i += 25) ears.push(...await Promise.all(Array.from({ length: Math.min(25, PEOPLE - i) }, () => send(`/live/${id}/sound`, { cookie }))));
  assert.ok(ears.every((one) => one.status === 200));
  const done = ears.map(async (response, i) => {
    let held = Buffer.alloc(0);
    for await (const part of response.body) {
      held = Buffer.concat([held, part]);
      for (; held.length >= PIECE; held = held.subarray(PIECE)) {
        delays.push(Date.now() - Number(held.readBigUInt64LE(0)));
        heard[i]++;
      }
    }
  });
  const pieces = SECONDS * 4;
  for (let i = 0; i < pieces; i++) {
    const piece = Buffer.alloc(PIECE);
    piece.writeBigUInt64LE(BigInt(Date.now()));
    host.send(piece);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await new Promise((resolve) => setTimeout(resolve, 2500));
  await send(`/admin/live/${id}/end`, { method: "POST", cookie, body: {} });
  await Promise.all(done);
  delays.sort((a, b) => a - b);
  console.log(`${PEOPLE} people, ${counted} counted. Pieces missed: ${heard.reduce((sum, n) => sum + pieces - n, 0)}. Delay: half within ${delays[delays.length >> 1]} ms, 99% within ${delays[Math.floor(delays.length * 0.99)]} ms.`);
  assert.ok(heard.every((n) => n === pieces));
  assert.equal(counted, PEOPLE);
} finally {
  if (process.env.LOG) console.log(server.log().split('\n').filter((line) => !/GET/.test(line)).slice(-15).join('\n'));
  server.stop();
}
