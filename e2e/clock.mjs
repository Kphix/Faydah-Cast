// Prayer times on phones with a wrong clock, in a real browser. Alberta stopped changing its clocks in 2026. Denver still
// follows Alberta's old rules, so a browser set to Denver stands in for an Alberta phone without updates.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const HOUR = 3_600_000;
const NOON = Date.parse("2027-01-06T17:00:00Z"); // 11 AM in Alberta, on a winter Wednesday.
const server = await startServer(8806);
const browser = await launch();
const problems = [];
let page;
async function step(name, run) {
  await run();
  console.log(`✓ ${name}`);
}

/** A phone in Edmonton. `true` time runs on from `start`, and the phone's clock is `ahead` of it. */
async function phone(timezoneId, { start = NOON, ahead = 0, storageState } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId, storageState, permissions: ["geolocation", "notifications"], geolocation: { latitude: 53.5461, longitude: -113.4938 } });
  const state = { start, began: Date.now(), online: true };
  await withoutTour(context);
  await context.addInitScript(() => {
    window.notes = 0;
    const play = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...when) { window.notes++; return play.apply(this, when); };
  });
  await context.route("**/api/clock?*", async (route) => {
    if (!state.online) return route.abort();
    const answer = await route.fetch({ url: route.request().url().replace(/zone=.*/, "zone=America%2FEdmonton") });
    await route.fulfill({ response: answer, json: { ...(await answer.json()), zone: timezoneId, now: state.start + Date.now() - state.began } });
  });
  page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && !/ERR_FAILED/.test(message.text()) && problems.push(message.text()));
  /** Moves the true time, and the phone's with it. */
  const setTime = async (at) => { Object.assign(state, { start: at, began: Date.now() }); await page.clock.setSystemTime(at + ahead); };
  await setTime(start);
  return { context, setTime, state };
}
const place = () => page.getByRole("button", { name: "Use my location" }).click();
const dhuhr = async () => (await page.locator(".prayers div", { hasText: "Dhuhr" }).locator("dd").textContent()).replace(/\s/g, " ");
const note = () => page.getByRole("note").filter({ hasText: "look out of date" });
const card = () => page.getByRole("status").filter({ hasText: "It's time for" });

try {
  let right;
  await step("a phone that is up to date shows the times, and no warning", async () => {
    const { context } = await phone("America/Edmonton");
    await page.goto(`${server.url}/daily/prayer`);
    const answered = page.waitForResponse("**/api/clock?*");
    await place();
    await answered;
    right = await dhuhr();
    assert.match(right, /^1:4\d PM$/);
    await page.waitForTimeout(500);
    assert.equal(await note().count(), 0);
    await context.close();
  });

  await step("the time zone isn't sent before someone uses prayer times", async () => {
    const { context } = await phone("America/Edmonton");
    let asked = 0;
    page.on("request", (request) => { if (request.url().includes("/api/clock")) asked++; });
    await page.goto(`${server.url}/daily/prayer`);
    await page.getByRole("button", { name: "Use my location" }).waitFor();
    await page.waitForTimeout(500);
    assert.equal(asked, 0);
    await context.close();
  });

  for (const [name, ahead, clock] of [["a phone without updates", 0, "11:00 AM"], ["one whose clock was moved forward by hand", HOUR, "11:00 AM"]]) {
    await step(`${name} shows the right times and says its clock is wrong`, async () => {
      const { context, state } = await phone("America/Denver", { ahead });
      await page.goto(`${server.url}/daily/prayer`);
      await place();
      await note().waitFor();
      assert.equal(await dhuhr(), right);
      assert.ok((await note().textContent()).replace(/\s/g, " ").includes(`The right time is ${clock}`));
      assert.match(await page.locator(".next-prayer").textContent(), /Dhuhr in 2 hr 4\d min/);
      if (!ahead) {
        for (const mode of ["day", "night"]) {
          await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
          await page.waitForTimeout(2000);
          await page.screenshot({ path: `${shots}clock-${mode}.png` });
          await readable(page, `clock-${mode}`);
        }
      }
      // Without a connection it still knows.
      state.online = false;
      await page.reload();
      await note().waitFor();
      assert.equal(await dhuhr(), right);
      await page.evaluate(() => localStorage.setItem("language", "ar"));
      await page.reload();
      await page.getByRole("note").filter({ hasText: "ساعة" }).waitFor();
      await context.close();
    });
  }

  await step("on a clock moved by hand, the alert waits for the prayer and then sounds", async () => {
    const { context, setTime } = await phone("America/Denver", { ahead: HOUR });
    await page.goto(`${server.url}/sign-in`);
    await page.getByLabel("Email").fill(OWNER);
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.getByLabel("Six-digit code").fill(await server.code(OWNER));
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("link", { name: "Tools", exact: true }).waitFor();
    await page.goto(`${server.url}/daily/prayer`);
    await place();
    await note().waitFor();
    await page.locator("details.drawer", { hasText: "Adhan alerts" }).locator("summary").click();
    const saved = page.waitForResponse((one) => one.url().endsWith("/prayer-alerts") && one.request().method() === "PUT");
    await page.getByLabel("Every prayer").selectOption("Beep");
    await saved;
    const [, hour, minute] = /(\d+):(\d+)/.exec(right);
    const begins = Date.UTC(2027, 0, 6, Number(hour) + 12 + 6, Number(minute));
    const comeTo = async (at) => {
      await setTime(at);
      await page.reload();
      await page.locator("main h1").click(); // Phones allow sound after a tap.
    };
    await comeTo(begins - HOUR - 3000); // The phone's own clock now reaches the prayer, an hour early.
    await page.waitForTimeout(6000);
    assert.equal(await card().count(), 0);
    assert.equal(await page.evaluate(() => window.notes), 0);
    await comeTo(begins - 3000);
    await card().getByText("It's time for Dhuhr").waitFor({ timeout: 10_000 });
    assert.equal(await page.evaluate(() => window.notes), 3);
    assert.equal((await card().locator(".closes").textContent()).replace(/\s/g, " "), right);
    await context.close();
  });

  assert.deepEqual(problems, []);
  console.log("The clock run passed.");
} catch (error) {
  await page?.screenshot({ path: `${shots}clock-failed.png` }).catch(() => {});
  console.error(error, problems, server.log().slice(-1500));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
}
