// The solat and fasting trackers in a real browser, in the afternoon of the third day of a Ramadan. Nothing marked may leave the device.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { believeClock, launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const server = await startServer(8797);
const browser = await launch();
const problems = [];
const sent = [];
const LISTENER = "ada@example.com";

const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Toronto", permissions: ["geolocation"], geolocation: { latitude: 43.6532, longitude: -79.3832 } });
await context.clock.setFixedTime("2027-02-10T16:30:00-05:00");
await withoutTour(context);
await believeClock(context);
const page = await context.newPage();
page.setDefaultTimeout(10_000);
page.on("pageerror", (error) => problems.push(error.message));
page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
page.on("request", (request) => sent.push(`${request.method()} ${request.url()} ${request.postData() ?? ""}`));
const shot = (name) => page.screenshot({ path: `${shots}${name}.png` });
async function looks(name) {
  const before = await page.evaluate(() => document.documentElement.dataset.mode);
  for (const mode of ["day", "night", "read"]) {
    await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
    await page.waitForTimeout(2000); // The sky takes a moment to change.
    await page.screenshot({ path: `${shots}${name}-${mode}.png`, fullPage: true });
    await readable(page, `${name}-${mode}`);
  }
  await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, before);
}
async function step(name, run) {
  await run();
  console.log(`✓ ${name}`);
}
async function signIn(email) {
  await page.goto(`${server.url}/sign-in`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Six-digit code").fill(await server.code(email));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
const open = (text) => page.locator("details.drawer > summary", { hasText: text }).click();
const kept = (email = OWNER) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), `tracker:${email}`);
const tick = (name) => page.getByRole("button", { name: `I prayed ${name}` });
let copy;

try {
  await step("a member finds it in Tools, and marks solat that have begun", async () => {
    await signIn(OWNER);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("link", { name: "Tools", exact: true }).waitFor();
    await page.getByRole("heading", { name: "No episodes yet" }).waitFor();
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await page.getByRole("link", { name: "Solat tracker" }).click();
    await open("Your place");
    await page.getByRole("button", { name: "Use my location" }).click();
    await page.getByText("Your location").first().waitFor();
    for (const name of ["Fajr", "Dhuhr"]) await tick(name).click();
    assert.equal(await tick("Maghrib").isDisabled(), true);
    await page.locator("summary[aria-label^='Asr']").click();
    await page.getByRole("group", { name: "Asr" }).getByRole("button", { name: "To make up" }).click();
    await page.getByText("1 to make up").waitFor();
    await page.getByLabel("Note for this day").fill("Asr slipped past me at work");
    assert.deepEqual((await kept()).solat, { "2027-02-10": { fajr: "prayed", dhuhr: "prayed", asr: "missed" } });
    await page.goto(`${server.url}/daily`);
    await open("Qiblah, Prayer in my calendar, Solat tracker");
    await page.getByRole("link", { name: "Solat tracker 2 of 5 today" }).waitFor();
    await open("Growth");
    await page.getByRole("link", { name: "Fasting tracker Ramadan, and fasts to make up" }).waitFor();
    await looks("tools");
    await page.goto(`${server.url}/daily/solat`);
  });

  await step("full days build a streak, and making one up mends it", async () => {
    for (const day of ["Tuesday, 9 February 2027", "Monday, 8 February 2027", "Sunday, 7 February 2027"]) {
      await page.locator(`.week [aria-label^="${day}"]`).click();
      for (const name of ["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"]) await tick(name).click();
    }
    await page.getByText("3 days in a row").waitFor();
    await page.getByRole("status").filter({ hasText: "tomorrow" }).waitFor();
    await page.getByRole("button", { name: "Close" }).click();
    await page.locator('.week [aria-label^="Wednesday, 10"]').click();
    await open("Solat to make up");
    await page.getByRole("button", { name: /^I made up Asr/ }).click();
    assert.equal((await kept()).solat["2027-02-10"].asr, "madeUp");
    await open("Solat to make up");
    await page.evaluate(() => scrollTo(0, 0));
    await looks("solat");
  });

  await step("menstruation mode records the start, pauses what follows, and keeps the streak", async () => {
    await open("For sisters");
    await page.getByRole("button", { name: "Turn on menstruation mode" }).click();
    await page.getByRole("button", { name: "It started" }).click();
    await page.getByLabel("When it started").fill("2027-02-11T14:00");
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText("That time hasn't come yet.").waitFor();
    await page.getByLabel("When it started").fill("2027-02-10T16:10");
    assert.equal(await page.getByRole("group", { name: "Solat you had already prayed that day" }).count(), 0); // The three before it are marked, and the rest hadn't begun.
    await looks("menses-start");
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText(/^Menses since/).waitFor();
    await page.getByRole("button", { name: "Not now" }).click({ timeout: 500 }).catch(() => {});
    await page.locator('.solat[data-status="paused"]').nth(1).waitFor();
    await context.clock.setFixedTime("2027-02-14T20:00:00-05:00");
    await page.reload();
    await page.getByText("4 days in a row").waitFor();
    await page.getByText("Paused, and kept safe for you.").waitFor();
    assert.equal(await page.locator('.solat[data-status="paused"]').count(), 5);
  });

  await step("it ends, the solat after it open again, and the calendar shows both signs", async () => {
    await page.getByRole("button", { name: "It ended" }).click();
    await page.getByLabel("When it ended").fill("2027-02-14T17:00");
    await page.getByRole("button", { name: "Save" }).click();
    assert.equal(await page.locator('.solat[data-status="paused"]').count(), 1);
    assert.equal(await page.locator('.solat[data-status="partly"]').count(), 2);
    await tick("Maghrib").click();
    await tick("Isha").click();
    await page.getByText("5 days in a row").waitFor();
    await open("Calendar");
    assert.equal(await page.locator(".tracked-month .heart").count(), 1);
    assert.equal(await page.locator(".tracked-month .apple").count(), 1);
    await looks("solat-calendar");
    await page.locator("details.drawer > summary", { hasText: "What you recorded" }).click();
    await page.getByText(/Ended Sun/).waitFor();
  });

  await step("istihadah is recorded without pausing anything", async () => {
    await page.getByRole("button", { name: "It started" }).click();
    await page.getByRole("button", { name: "Istihadah" }).click();
    await page.getByLabel("When it started").fill("2027-02-14T18:30");
    assert.deepEqual(await page.getByRole("group", { name: "Solat you had already prayed that day" }).getByRole("checkbox").evaluateAll((boxes) => boxes.map((box) => box.parentElement.textContent)), ["Fajr", "Dhuhr", "Asr"]);
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText(/^Istihadah since/).waitFor();
    assert.equal(await page.locator('.solat[data-status="paused"]').count(), 1);
  });

  await step("the fasting tracker pauses for the same days, and counts what they mark", async () => {
    await page.goto(`${server.url}/daily/fasting`);
    await page.getByRole("heading", { name: "Ramadan 1448" }).waitFor();
    assert.equal(await page.locator('.fast[data-status="paused"]').count(), 5);
    for (const day of ["Day 1,", "Day 2,"]) {
      await page.locator(`.fast[aria-label^="${day}"]`).click();
      await page.getByRole("button", { name: "Fasted", exact: true }).click();
    }
    await page.locator('.fast[aria-label^="Day 4,"]').click();
    await page.getByText(/^Your menses were during this day/).waitFor();
    await page.getByRole("button", { name: "To make up", exact: true }).click();
    await page.getByText(/^2 of (29|30) days fasted/).waitFor();
    await open("Fasts to make up");
    await page.getByLabel("Fasts you still owe from before").fill("3");
    await page.getByLabel("Fasts you still owe from before").blur();
    await page.getByRole("button", { name: "I made one up" }).click();
    await page.getByText("3 to make up").waitFor();
    if (await page.getByRole("button", { name: "Close" }).count()) await page.getByRole("button", { name: "Close" }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await looks("fasting");
  });

  await step("a copy is saved, everything is deleted, and the copy brings it back", async () => {
    const before = await kept();
    await open("Keep it safe");
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a copy" }).click()]);
    copy = await file.path();
    assert.deepEqual(JSON.parse(readFileSync(copy, "utf8")), before);
    await page.getByRole("button", { name: "Delete everything here" }).click();
    await page.getByRole("button", { name: "Delete for good" }).click();
    assert.equal(await kept(), null);
    await page.getByLabel("Bring back a copy").setInputFiles({ name: "other.json", mimeType: "application/json", buffer: Buffer.from("{}") });
    await page.getByText("That file isn't a copy of your trackers.").waitFor();
    await page.getByLabel("Bring back a copy").setInputFiles(copy);
    await page.getByText("Your copy is back.").waitFor();
    assert.deepEqual(await kept(), before);
  });

  await step("it reads well in Arabic", async () => {
    await page.evaluate(() => localStorage.setItem("language", "ar"));
    for (const [path, title] of [["solat", "متابعة الصلاة"], ["fasting", "متابعة الصيام"]]) {
      await page.goto(`${server.url}/daily/${path}`);
      await page.getByRole("heading", { name: title }).waitFor();
      await looks(`${path}-arabic`);
    }
    await page.evaluate(() => localStorage.removeItem("language"));
    await page.goto(server.url);
  });

  await step("someone else on the same device sees none of it, and can't mark without membership", async () => {
    await context.clearCookies();
    await signIn(LISTENER);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("link", { name: "Tools", exact: true }).waitFor();
    await page.getByRole("heading", { name: "No episodes yet" }).waitFor();
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await page.getByRole("link", { name: "Tasbih" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Solat tracker" }).count(), 0);
    assert.equal(await page.getByText("Fasting tracker").count(), 0);
    await page.goto(`${server.url}/daily/solat`);
    await page.getByText("This is for members.").waitFor();
    assert.equal(await page.locator(".solat").count(), 0);
    // Someone whose membership ended can read, but not mark.
    await page.evaluate(([from, to]) => localStorage.setItem(to, localStorage.getItem(from)), [`tracker:${OWNER}`, `tracker:${LISTENER}`]);
    await page.reload();
    await page.getByText("You can still see what you marked").waitFor();
    await page.goto(`${server.url}/daily`);
    await page.getByRole("link", { name: "Solat tracker" }).first().waitFor();
    await page.goto(`${server.url}/daily/solat`);
    assert.equal(await tick("Fajr").isDisabled(), true);
    await page.goto(`${server.url}/account`);
    await page.getByRole("button", { name: "Delete account" }).click();
    await page.getByRole("button", { name: "Delete my account" }).click();
    await page.getByRole("link", { name: "Sign in" }).first().waitFor();
    assert.equal(await kept(LISTENER), null);
    assert.notEqual(await kept(), null);
  });

  assert.deepEqual(sent.filter((request) => /menses|istihadah|madeUp|spells|prayed|fasted|slipped/i.test(decodeURIComponent(request))), []);
  assert.deepEqual(problems, []);
  console.log("The tracker run passed.");
} catch (error) {
  await shot("tracker-failed").catch(() => {});
  console.error(error, problems, server.log().slice(-2000));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
}
