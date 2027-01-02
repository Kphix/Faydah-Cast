// A live class between two devices in a real browser: the microphone, the sound at the other end, typing, sorting, a dropped connection and the end.
// The made-up microphone beeps, and a stand-in does the AI's sorting. Both devices are the owner's, so this works before listeners can see live classes.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const ai = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  const lines = JSON.parse(body).messages[1].content.match(/^\d+\. .*$/gm);
  const find = (words) => lines.flatMap((line, i) => (words.test(line) ? [i + 1] : []));
  const groups = [
    { kind: "question", heading: "How do I stay patient when something keeps hurting?", messages: find(/patien|sabr/i) },
    { kind: "question", heading: "", messages: find(/book/i) },
    { kind: "comment", heading: "", messages: find(/mother/i) },
    { kind: "greeting", heading: "Greetings", messages: find(/salam|khayran/i) },
  ];
  response.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ groups }) } }] }));
}).listen(8811);
const server = await startServer(8810, { AI_URL: "http://localhost:8811" });
const browser = await launch();
const problems = [];
async function step(name, run) {
  await run();
  console.log(`✓ ${name}`);
}
async function device(options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, ...options });
  await withoutTour(context);
  context.setDefaultTimeout(8000);
  await context.addInitScript(() => {
    window.sounds = [];
    window.lines = [];
    const Line = window.WebSocket;
    window.WebSocket = class extends Line { constructor(...given) { super(...given); window.lines.push(this); } };
    const Real = window.Audio;
    window.Audio = function (...given) { const made = new Real(...given); window.sounds.push(made); return made; };
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && !/ERR_INTERNET_DISCONNECTED|WebSocket/.test(message.text()) && problems.push(message.text()));
  return page;
}
async function signIn(page) {
  await page.goto(`${server.url}/sign-in`);
  await page.getByLabel("Email").fill(OWNER);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Six-digit code").fill(await server.code(OWNER));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
  const more = page.getByRole("button", { name: "Continue" });
  const tools = page.getByRole("link", { name: "Tools", exact: true });
  await more.or(tools).first().waitFor();
  if (await more.isVisible()) await more.click();
  await tools.waitFor();
}
async function looks(page, name) {
  for (const mode of ["day", "night"]) {
    await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${shots}${name}-${mode}.png`, fullPage: true });
    await readable(page, `${name}-${mode}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: wider than the screen`);
  }
}
const playing = (page) => page.evaluate(async () => {
  const sound = window.sounds.find((one) => one.src.includes("/sound"));
  const from = sound?.currentTime ?? 0;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return sound ? { moved: sound.currentTime - from, behind: sound.buffered.length ? sound.buffered.end(sound.buffered.length - 1) - sound.currentTime : null } : null;
});

try {
  const [host, ear] = [await device({ permissions: ["microphone"] }), await device()];
  await signIn(host);
  await signIn(ear);

  await step("the owner checks the microphone and goes live", async () => {
    await host.goto(`${server.url}/admin/live`);
    await host.getByLabel("Class title").fill("Patience when it hurts");
    await host.getByRole("button", { name: "Check my microphone" }).click();
    await host.waitForFunction(() => parseFloat(document.querySelector(".mic-level span")?.style.width) > 5);
    await looks(host, "live-start");
    await host.getByRole("button", { name: "Go live" }).click();
    await host.getByRole("button", { name: "Mute", exact: true }).waitFor();
  });

  await step("a listener joins from Home with one tap, and hears it", async () => {
    await ear.goto(server.url);
    await ear.getByRole("button", { name: /Patience when it hurts/ }).waitFor();
    await looks(ear, "live-card");
    await ear.getByRole("button", { name: /Patience when it hurts/ }).click();
    await ear.getByText("You're listening live").waitFor();
    const { moved, behind } = await playing(ear);
    console.log(`  ${moved.toFixed(1)}s played in 1.5s, ${behind.toFixed(1)}s waiting to be heard`);
    assert.ok(moved > 1);
    // What arrives really is the microphone's beeps, and not silence.
    const loudest = await ear.evaluate(async () => {
      const reader = (await fetch(window.sounds.find((one) => one.src.includes("/sound")).src)).body.getReader();
      const parts = [];
      for (const until = Date.now() + 3000; Date.now() < until;) parts.push((await reader.read()).value);
      await reader.cancel();
      const sound = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await new Blob(parts).arrayBuffer());
      return sound.getChannelData(0).reduce((most, one) => Math.max(most, Math.abs(one)), 0);
    });
    assert.ok(loudest > 0.05, `loudest: ${loudest}`);
    await host.getByText("1 person listening").waitFor();
    await looks(ear, "live-listening");
  });

  await step("muting is shown to listeners, and the sound carries on afterwards", async () => {
    await host.getByRole("button", { name: "Mute", exact: true }).click();
    await ear.getByText("The teacher has paused the sound.").waitFor();
    assert.ok((await playing(ear)).moved > 1, "silence keeps the sound going");
    await host.getByRole("button", { name: "Unmute" }).click();
    await ear.getByText("You're listening live").waitFor();
  });

  await step("the class goes on while both look around the app", async () => {
    await ear.getByRole("link", { name: "Library", exact: true }).click();
    await ear.getByText("You're listening live").waitFor();
    assert.ok((await playing(ear)).moved > 1);
    await ear.screenshot({ path: `${shots}live-bar.png` });
    await ear.getByRole("button", { name: /listening live/ }).click();
    await host.getByRole("link", { name: "Library", exact: true }).click();
    await host.getByRole("button", { name: /You're live/ }).click();
    await host.getByRole("button", { name: "Mute", exact: true }).waitFor();
  });

  await step("what a listener types reaches the owner, who sorts and answers it", async () => {
    const say = (message) => ear.evaluate(async (message) => {
      const { live } = await (await fetch("/api/live")).json();
      return (await fetch(`/api/live/${live.id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message }) })).status;
    }, message);
    await ear.getByLabel("Type a question or comment").fill("How do I stay patient with family?");
    await ear.getByRole("button", { name: "Send" }).click();
    await ear.getByText("Sent to the teacher").waitFor();
    await host.getByText("How do I stay patient with family?").waitFor();
    for (const message of ["Assalamu alaikum from Edmonton", "What does sabr look like when it keeps hurting?", "Please make du'a for my mother, she is in hospital", "Which book are you reading from?", "Jazakallahu khayran"]) {
      await ear.waitForTimeout(3100);
      assert.equal(await say(message), 201);
    }
    await host.getByText("Jazakallahu khayran").waitFor();
    await host.getByRole("button", { name: "Sort them for me" }).click();
    await host.getByText("How do I stay patient when something keeps hurting?").waitFor();
    await looks(host, "live-sorted");
    await host.locator(".live-message", { hasText: "keeps hurting?" }).getByRole("button", { name: "Mark as answered" }).click();
    await ear.locator(".thread li", { hasText: "patient with family" }).getByText("Answered").waitFor();
    await host.getByText("Answered (1)").waitFor();
  });

  await step("a dropped connection comes back by itself, for the owner and for a listener", async () => {
    await host.evaluate(() => window.lines.at(-1).close());
    await host.getByText("1 person listening").waitFor();
    await host.waitForFunction(() => window.lines.length === 2 && window.lines[1].readyState === 1);
    assert.ok((await playing(ear)).moved > 1, "the sound went on through the owner's short drop");
    // A signal that dies without a word.
    await host.evaluate(() => { const line = window.lines.at(-1); line.send = () => {}; });
    await host.waitForFunction(() => window.lines.length === 3 && window.lines[2].readyState === 1, null, { timeout: 20_000 });
    await ear.getByText("You're listening live").waitFor();
    await ear.evaluate(() => { const sound = window.sounds.find((one) => one.src.includes("/sound")); sound.dispatchEvent(new Event("error")); });
    await ear.getByText("You're listening live").waitFor();
    assert.ok((await playing(ear)).moved > 1);
  });

  await step("the class ends for everyone, and the questions stay for the owner", async () => {
    await host.getByRole("button", { name: "End the class" }).click();
    await host.getByRole("button", { name: "Yes, end it" }).click();
    await ear.getByText("The class has ended").waitFor();
    await host.getByText("Delete this class").waitFor();
    await host.getByText("Which book are you reading from?").waitFor();
    await looks(host, "live-after");
    await ear.goto(`${server.url}/live`);
    await ear.getByText("No live class right now").waitFor();
  });
  assert.deepEqual(problems, []);
  console.log("Everything passed.");
} catch (error) {
  console.error(server.log().slice(-1500));
  throw error;
} finally {
  await browser.close();
  server.stop();
  ai.close();
}
