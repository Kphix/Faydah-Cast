// Prayer in a work calendar, in a real browser, with a stand-in for Google and Outlook. No real calendar is ever touched.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { launch, withoutTour } from "./browser.mjs";
import { startCalendars } from "./calendars.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const work = await startCalendars(8795);
const server = await startServer(8796, {
  GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret", GOOGLE_URL: work.url, MICROSOFT_CLIENT_ID: "microsoft-id", MICROSOFT_CLIENT_SECRET: "microsoft-secret", MICROSOFT_URL: work.url,
});
const browser = await launch();
const problems = [];
const PAGE = "/daily/prayer/calendar";

const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Toronto", permissions: ["geolocation"], geolocation: { latitude: 43.6532, longitude: -79.3832 } });
await withoutTour(context);
const page = await context.newPage();
page.on("pageerror", (error) => problems.push(error.message));
page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
const shot = (name) => page.screenshot({ path: `${shots}${name}.png` });
async function looks(name) {
  const before = await page.evaluate(() => document.documentElement.dataset.mode);
  for (const mode of ["day", "night"]) {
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
const upToDate = () => page.getByText(/^Your calendar is up to date/).waitFor();
const ours = () => work.calendars.all();

try {
  await step("someone finds it from their prayer times, and sets it up", async () => {
    await page.goto(`${server.url}/sign-in`);
    await page.getByLabel("Email").fill(OWNER);
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.getByLabel("Six-digit code").fill(await server.code(OWNER));
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("link", { name: "Tools", exact: true }).waitFor();
    await page.goto(`${server.url}/daily/prayer`);
    await page.getByRole("link", { name: /Prayer in my calendar/ }).click();
    await page.getByRole("button", { name: "Use my location" }).click();
    await looks("calendar-start");
    await page.getByRole("button", { name: "Set up my calendar" }).click();
    await page.getByRole("heading", { name: "Move a prayer on one day" }).waitFor();
    await looks("calendar-unconnected");
  });

  await step("a member sees their next prayer block among the tools, and no star", async () => {
    await page.goto(`${server.url}/daily`);
    await page.locator("details.drawer > summary", { hasText: "Qiblah, Prayer in my calendar" }).click();
    await page.getByRole("link", { name: /Prayer in my calendar (Dhuhr|Asr|Jumu)/ }).waitFor();
    assert.equal(await page.getByRole("img", { name: "For members" }).count(), 0);
    await looks("tools-member");
    await page.getByRole("link", { name: /Prayer in my calendar/ }).click();
    await page.getByRole("heading", { name: "Move a prayer on one day" }).waitFor();
  });

  await step("the file downloads", async () => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Get the calendar file" }).click()]);
    assert.equal(file.suggestedFilename(), "prayer.ics");
    assert.match(readFileSync(await file.path(), "utf8"), /SUMMARY:Dhuhr prayer/);
  });

  await step("saying no leads back with an explanation, and saying yes fills the calendar", async () => {
    await page.getByRole("button", { name: "Connect Google Calendar" }).click();
    await page.getByRole("link", { name: "Cancel" }).click();
    await page.getByText("Your calendar wasn't connected.").waitFor();
    await page.getByRole("button", { name: "Connect Google Calendar" }).click();
    await page.getByRole("link", { name: "Allow" }).click();
    await upToDate();
    assert.ok(ours().length >= 54 && ours().every(({ busy, title }) => busy && /^(Dhuhr|Asr) prayer$/.test(title)));
  });

  await step("moving a prayer on one day moves it in the calendar", async () => {
    for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Day after" }).click();
    const slider = page.getByRole("slider", { name: "Move Dhuhr" });
    const before = ours().map(({ startsAt }) => startsAt);
    await slider.focus();
    for (let i = 0; i < 6; i++) await slider.press("ArrowRight");
    await page.getByRole("button", { name: "Back to my usual time" }).waitFor();
    await upToDate();
    await page.waitForTimeout(1500);
    const moved = ours().filter(({ startsAt }) => !before.includes(startsAt));
    assert.equal(moved.length, 1);
    assert.equal(moved[0].endsAt - moved[0].startsAt, 15 * 60_000);
    await page.evaluate(() => scrollTo(0, 0));
    await shot("calendar-move");
    await looks("calendar-connected");
    await page.getByRole("button", { name: "Back to my usual time" }).click();
    await page.getByRole("button", { name: "Back to my usual time" }).waitFor({ state: "detached" });
  });

  await step("a usual time says how it fares through the year", async () => {
    await page.locator("details.drawer > summary", { hasText: "Dhuhr" }).first().click();
    await page.getByRole("checkbox", { name: "As soon as it begins" }).uncheck();
    await page.locator("input[type=time]:visible").fill("13:00");
    await page.getByText(/Dhuhr begins later than this/).first().waitFor();
    await looks("calendar-usual");
    await upToDate();
    await page.waitForTimeout(1500);
    assert.ok(ours().some(({ title, startsAt }) => title === "Dhuhr prayer" && new Date(startsAt).toLocaleTimeString("en-US", { timeZone: "America/Toronto", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ") === "1:00 PM"));
  });

  await step("it can hide the prayer's name", async () => {
    await page.locator("summary", { hasText: "What colleagues see" }).click();
    await page.getByLabel("Only that you're busy").check();
    await page.waitForTimeout(3000);
    assert.deepEqual([...new Set(ours().map(({ title }) => title))], ["Busy"]);
  });

  await step("it reads well in Arabic", async () => {
    await page.evaluate(() => localStorage.setItem("language", "ar"));
    await page.reload();
    await page.getByRole("heading", { name: "نقل صلاة في يوم واحد" }).waitFor();
    await looks("calendar-arabic");
    await page.evaluate(() => localStorage.removeItem("language"));
    await page.reload();
  });

  await step("disconnecting empties the calendar, and stopping forgets the rest", async () => {
    await page.getByRole("button", { name: "Disconnect" }).click();
    await page.getByText(/^Disconnected/).waitFor();
    assert.equal(ours().length, 0);
    await page.getByRole("button", { name: "Connect Outlook" }).click();
    await page.getByRole("link", { name: "Allow" }).click();
    await upToDate();
    assert.ok(ours().length >= 54);
    await page.getByRole("button", { name: "Stop, and delete my place and times" }).click();
    await page.getByText("Your calendar settings are deleted.").waitFor();
    assert.equal(ours().length, 0);
    await page.goto(`${server.url}${PAGE}`);
    await page.getByRole("button", { name: "Set up my calendar" }).waitFor();
  });

  assert.deepEqual(problems, []);
  console.log("The calendar run passed.");
} catch (error) {
  await shot("calendar-failed").catch(() => {});
  console.error(error, problems, server.log().slice(-2000));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
  work.stop();
}
