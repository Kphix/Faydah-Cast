// Adhan alerts in a real browser: choosing them, an open app sounding on the minute, and what a notification does.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { believeClock, launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const server = await startServer(8798);
const browser = await launch();
const problems = [];
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Toronto", permissions: ["geolocation", "notifications"], geolocation: { latitude: 43.6532, longitude: -79.3832 } });
await withoutTour(context);
await believeClock(context);
// Counts the notes instead of listening for them.
await context.addInitScript(() => {
  window.notes = 0;
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...when) { window.notes++; return start.apply(this, when); };
});
const page = await context.newPage();
page.on("pageerror", (error) => problems.push(error.message));
page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
async function step(name, run) {
  await run();
  console.log(`✓ ${name}`);
}
async function looks(name) {
  for (const mode of ["day", "night"]) {
    await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
    await page.waitForTimeout(2000); // The sky takes a moment to change.
    await page.screenshot({ path: `${shots}${name}-${mode}.png`, fullPage: true });
    await readable(page, `${name}-${mode}`);
  }
}
const drawer = () => page.locator("details.drawer", { hasText: "Adhan alerts" });
const card = () => page.getByRole("status").filter({ hasText: "It's time for" });
/** Puts the page's clock just before a moment, and lets time run on. */
async function comeTo(at) {
  await page.clock.setSystemTime(at - 3000);
  await page.reload();
  await page.locator("main h1").waitFor();
  await page.locator("main h1").click(); // Phones allow sound after a tap.
}

try {
  let next;
  await step("a member chooses their alerts, and hears each choice", async () => {
    await page.goto(`${server.url}/sign-in`);
    await page.getByLabel("Email").fill(OWNER);
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.getByLabel("Six-digit code").fill(await server.code(OWNER));
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("link", { name: "Tools", exact: true }).waitFor();
    await page.goto(`${server.url}/daily/prayer`);
    await page.getByRole("button", { name: "Use my location" }).click();
    await drawer().locator("summary").click();
    await looks("alerts-off");
    const saved = page.waitForResponse((one) => one.url().endsWith("/prayer-alerts") && one.request().method() === "PUT");
    await page.getByLabel("Every prayer").selectOption("Beep");
    assert.equal((await (await saved).json()).alerts.latitude, 43.7);
    assert.equal(await page.evaluate(() => window.notes), 3);
    await page.locator(".alert-row", { hasText: "Asr" }).locator("select").selectOption("Muted");
    await page.getByLabel("Every prayer").locator("option:checked", { hasText: "Different for each" }).waitFor({ state: "attached" });
    await looks("alerts-on");
    next = await page.evaluate(() => {
      const times = [...document.querySelectorAll(".prayers dd")].map((one) => one.textContent);
      const [, time, half] = /([\d:]+)\s?([AP]M)/.exec(times[2]);
      return new Date(`${new Date().toDateString()} ${time} ${half}`).getTime();
    });
  });

  await step("an open app sounds as the prayer begins, once, and says which", async () => {
    await comeTo(next);
    await card().getByText("It's time for Dhuhr").waitFor({ timeout: 10_000 });
    assert.equal(await page.evaluate(() => window.notes), 3);
    await page.screenshot({ path: `${shots}alerts-card.png` });
    await page.evaluate((at) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { arrived: true, prayer: `/daily/prayer?alert=dhuhr&at=${at}` } })), next);
    await card().getByRole("button", { name: "Close" }).click();
    assert.equal(await page.evaluate(() => window.notes), 3);
    assert.equal(await card().count(), 0);
  });

  await step("the notification is silent while the app is in front, and a tap shows the prayer", async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    const cdp = await context.newCDPSession(page);
    const registered = new Promise((resolve) => cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId)));
    await cdp.send("ServiceWorker.enable");
    const registrationId = await registered;
    const deliver = async (more) => {
      const notification = { title: "It's time for Asr", body: "2:30 PM", navigate: `${server.url}/daily/prayer?alert=asr&at=${next + 60_000}`, tag: "prayer", silent: false, ring: "adhan", ...more };
      await cdp.send("ServiceWorker.deliverPushMessage", { origin: server.url, registrationId, data: JSON.stringify({ web_push: 8030, notification }) });
      return page.evaluate(async (title) => {
        const worker = await navigator.serviceWorker.ready;
        for (let tries = 0; tries < 100; tries++) {
          const all = await worker.getNotifications();
          if (all.some((one) => one.title === title)) return all.map(({ title, silent, tag, actions }) => ({ title, silent, tag, actions: actions.map(({ action }) => action) }));
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }, notification.title);
    };
    assert.deepEqual(await deliver({}), [{ title: "It's time for Asr", silent: true, tag: "prayer", actions: ["play", "open"] }]);
    // The next one takes its place.
    assert.deepEqual((await deliver({ title: "It's time for Maghrib", ring: "beep" })).map(({ title }) => title), ["It's time for Maghrib"]);
    await page.goto(`${server.url}/daily/prayer?alert=maghrib&at=${await page.evaluate(() => Date.now())}`);
    await card().getByText("It's time for Maghrib").waitFor();
    assert.equal(new URL(page.url()).search, "");
  });

  await step("the adhan plays by itself on the minute, and stops when asked", async () => {
    await card().getByRole("button", { name: "Close" }).click();
    await drawer().locator("summary").click();
    await page.getByLabel("Every prayer").selectOption("Adhan");
    await page.getByText("Fajr gets a beep for now").waitFor();
    await looks("alerts-adhan");
    await page.evaluate(() => document.querySelector("main details[open]").scrollIntoView());
    await page.screenshot({ path: `${shots}alerts-choices.png` });
    await page.getByRole("button", { name: "Stop the sound" }).click();
    await page.waitForTimeout(500);
    await comeTo(next);
    await card().getByText("It's time for Dhuhr").waitFor({ timeout: 10_000 });
    await card().getByRole("button", { name: "Stop", exact: true }).click();
    await card().getByRole("button", { name: "Play the adhan" }).waitFor();
    assert.equal(await page.evaluate(() => window.notes), 0, "the adhan shouldn't come with a beep");
    await page.screenshot({ path: `${shots}alerts-adhan-card.png` });
    // From the notification's own button.
    await page.goto(`${server.url}/daily/prayer?play=1&alert=dhuhr&at=${await page.evaluate(() => Date.now())}`);
    await card().getByRole("button", { name: "Play the adhan" }).click();
    await card().getByRole("button", { name: "Stop", exact: true }).waitFor();
  });

  await step("turning every alert off deletes them", async () => {
    await card().getByRole("button", { name: "Close" }).click();
    await drawer().locator("summary").click();
    await page.getByLabel("Every prayer").selectOption("Off");
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => fetch("/api/prayer-alerts").then((one) => one.json())), { open: true, alerts: null });
    assert.equal(await page.evaluate(() => localStorage.getItem("prayer-alerts")), null);
  });

  await step("it reads well in Arabic", async () => {
    await page.evaluate(() => localStorage.setItem("language", "ar"));
    await page.reload();
    await page.locator("details.drawer", { hasText: "تنبيهات الأذان" }).locator("summary").click();
    await looks("alerts-arabic");
  });

  assert.deepEqual(problems, []);
  console.log("The alerts run passed.");
} catch (error) {
  await page.screenshot({ path: `${shots}alerts-failed.png` }).catch(() => {});
  console.error(error, problems, server.log().slice(-1500));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
}
