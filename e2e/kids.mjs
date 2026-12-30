// Kids stories in a real browser: the owner adds stories, a parent locks the phone in, and a child can't get out without the code.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { believeClock, launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const sound = `${shots}story.mp3`;
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=8", "-b:a", "128k", sound]);
const server = await startServer(8798);
const browser = await launch();
const problems = [];
const asked = [];

const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Toronto" });
await withoutTour(context);
await believeClock(context);
const page = await context.newPage();
page.setDefaultTimeout(10_000);
page.on("pageerror", (error) => problems.push(error.message));
page.on("console", (message) => message.type() === "error" && !/40[13]|429/.test(message.text()) && problems.push(message.text()));
page.on("request", (request) => asked.push(`${request.method()} ${new URL(request.url()).pathname}`));
// The clock starts in the afternoon, and runs.
await context.clock.install({ time: new Date("2027-01-10T16:00:00-05:00") });

const button = (name, exact = true) => page.getByRole("button", { name, exact });
const shot = (name) => page.screenshot({ path: `${shots}${name}.png` });
const look = async (name) => { await page.waitForTimeout(1500); await shot(name); await readable(page, name); };
const type = async (code) => { for (const digit of code) await button(digit).click(); };
const step = async (name, run) => { await run(); console.log(`✓ ${name}`); };
const api = (path, method, data) => context.request.fetch(`${server.url}/api${path}`, { method, data, headers: { origin: server.url } }).then(async (r) => { assert.ok(r.ok(), `${path}: ${await r.text()}`); return r.json(); });
const NAMES = ["The Lunchbox Swap", "Yusuf and the Windy Kite", "Zaynab's Lemonade Stand"];

try {
  await step("the owner marks stories for children in Manage", async () => {
    await page.goto(`${server.url}/sign-in`);
    await page.getByLabel("Email").fill(OWNER);
    await button("Email me a code").click();
    await page.getByLabel("Six-digit code").fill(await server.code(OWNER));
    await button("Sign in").click();
    await button("Continue").click();
    await page.getByRole("heading", { name: "No episodes yet" }).waitFor();
    const show = await api("/admin/shows", "POST", { title: "Little Stories" });
    await api(`/admin/shows/${show.id}`, "PUT", { title: "Little Stories", description: "", published: true, isInvocations: false, isAudiobook: false });
    for (const [i, title] of [...NAMES, "A Longer Adventure"].entries()) {
      const { id } = await api(`/admin/shows/${show.id}/episodes`, "POST", { title });
      await page.goto(`${server.url}/admin/episode/${id}`);
      const box = page.getByLabel("This is for children");
      assert.equal(await box.isChecked(), i > 0, "a show of children's stories keeps its next one for children");
      await box.check();
      await page.getByLabel("Age group").selectOption(i === 3 ? "9-12" : "5-8");
      await page.getByLabel("First question to talk about").fill("What would you have done at lunch?");
      await page.getByLabel("Second question").fill("Who could you share with tomorrow?");
      await page.locator("input[type=file]").first().setInputFiles(sound);
      await page.getByText("Audio uploaded.").waitFor();
      if (i === 0) await page.screenshot({ path: `${shots}kids-manage.png`, fullPage: true });
      await button("Publish").click();
      await page.getByText("Saved.", { exact: false }).waitFor();
    }
    await page.reload();
    await page.getByText("Played 0 times in the last 30 days.").waitFor();
  });

  // Words, as if the owner had approved them.
  const words = { lines: [["Yusuf", "opened", "his", "blue", "lunchbox"].map((word, i) => [word, i * 700, i * 700 + 600]), ["and", "it", "was", "full"].map((word, i) => [word, 4000 + i * 700, 4600 + i * 700])] };
  await page.route("**/api/kids", async (route) => {
    const answer = await route.fetch();
    const body = await answer.json();
    await route.fulfill({ response: answer, json: { ...body, stories: body.stories.map((story) => ({ ...story, hasWords: true })) } });
  });
  await page.route("**/words?*", (route) => route.fulfill({ json: words }));

  await step("Home has a card, and the stories are nowhere else", async () => {
    await page.goto(server.url);
    await page.getByRole("heading", { name: "Kids stories" }).waitFor();
    assert.equal(await page.getByText("Little Stories").count(), 0);
    assert.equal(await page.getByText(NAMES[0]).count(), 0);
    for (const mode of ["day", "night", "read"]) {
      await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
      await page.waitForTimeout(2000);
      await look(`kids-home-${mode}`);
    }
    await page.reload();
  });

  await step("a parent chooses a code and goes in", async () => {
    await button("Open for my child").click();
    await type("2580");
    await look("kids-code");
    await button("Use this code").click();
    await page.getByRole("heading", { name: "Story time" }).waitFor();
    assert.equal(await page.locator("nav").count(), 0);
    await look("kids-shelf");
    await button("Ages 9 to 12").click();
    await page.getByText("A Longer Adventure").waitFor();
    await button("Ages 5 to 8").click();
  });

  await step("no address, and no closing and opening, leads out", async () => {
    for (const address of ["/", "/admin", "/account", "/upgrade"]) {
      await page.goto(`${server.url}${address}`);
      await page.getByRole("heading", { name: "Story time" }).waitFor();
      assert.equal(await page.locator("nav").count(), 0);
    }
    const other = await context.newPage();
    await other.goto(`${server.url}/library`);
    await other.getByRole("heading", { name: "Story time" }).waitFor();
    await other.close();
  });

  await step("a story plays with its words, then stops with two questions", async () => {
    await button(NAMES[1], false).click();
    await button("Pause").waitFor();
    await page.locator(".kids-words .now").first().waitFor();
    await look("kids-story");
    await button("Hide the words").click();
    assert.equal(await page.locator(".kids-words").count(), 0);
    await button("Show the words").click();
    await page.getByRole("heading", { name: "Talk about it together" }).waitFor({ timeout: 20_000 });
    await look("kids-talk");
    await button("Choose another story").click();
    await page.getByRole("heading", { name: "Story time" }).waitFor();
  });

  await step("its place is kept, and the phone's Back only goes to the stories", async () => {
    await button(NAMES[0], false).click();
    await button("Pause").waitFor();
    await page.waitForFunction(() => Number(document.querySelector("[role=progressbar]").getAttribute("aria-valuenow")) > 75);
    await page.goBack();
    await page.getByRole("heading", { name: "Story time" }).waitFor();
    assert.ok(Object.values(await page.evaluate(() => JSON.parse(localStorage.getItem("kids-places"))))[0] > 5);
  });

  await step("bedtime plays two stories and goes quiet", async () => {
    await button("Bedtime, sound only").click();
    await button("2 stories").click();
    await look("kids-bedtime");
    const first = await page.getByRole("heading", { level: 1 }).textContent();
    await button("Play").click();
    await page.waitForFunction((first) => document.querySelector("h1").textContent !== first, first, { timeout: 20_000 });
    await page.getByText("This is the last one.").waitFor();
    await button("Play").waitFor({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    await button("Play").waitFor();
    await button("Stories").click();
  });

  await step("a wrong code keeps the child in, and the right one lets the parent out", async () => {
    await button("Grown-ups").click();
    await type("1111");
    await page.getByText("That code isn't right. Try again.").waitFor();
    await look("kids-leave");
    await type("2580");
    await page.getByRole("navigation", { name: "Main" }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("kids")), null);
    assert.equal(asked.some((one) => /\/listens|\/invite/.test(one) && one.startsWith("POST")), false, "nothing a child plays reaches the listening history");
  });

  await step("a forgotten code is replaced with one from the parent's email", async () => {
    await button("Open for my child").click();
    await button("Grown-ups").click();
    await button("I forgot my code").click();
    await button("Email me a code").click();
    await page.getByLabel("Six-digit code").fill(await server.code(OWNER));
    await button("Continue").click();
    await page.getByRole("heading", { name: "Choose a new code" }).waitFor();
    await type("1470");
    await button("Use this code").click();
    await page.getByRole("navigation", { name: "Main" }).waitFor();
  });

  await step("the parent's settings are under You", async () => {
    await page.goto(`${server.url}/account`);
    await page.getByRole("link", { name: "Kids stories" }).click();
    await page.getByLabel("Age groups to show").selectOption("9-12");
    await page.locator("summary", { hasText: "Lock the whole phone" }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}kids-settings.png`, fullPage: true });
    await readable(page, "kids-settings");
    await button("Change your code").click();
    await type("1470");
    await page.getByRole("heading", { name: "Choose a new code" }).waitFor();
    await type("3690");
    await button("Use this code").click();
    await page.getByText("Your new code is saved.").waitFor();
  });

  await step("in the evening it opens at bedtime, silent until someone taps play", async () => {
    await context.clock.setSystemTime(new Date("2027-01-10T20:30:00-05:00"));
    await page.goto(server.url);
    await button("Open for my child").click();
    await page.getByRole("heading", { name: "A Longer Adventure" }).waitFor();
    await button("Play").waitFor();
  });

  await step("in Arabic it reads from the right", async () => {
    await page.evaluate(() => { localStorage.setItem("language", "ar"); });
    await page.goto(`${server.url}/?language=ar`);
    await page.waitForTimeout(800);
    await shot("kids-arabic");
  });

  assert.deepEqual(problems, []);
  console.log("Kids stories: every step worked.");
} catch (error) {
  await shot("kids-failed");
  console.error(problems, server.log().slice(-1500));
  throw error;
} finally {
  await browser.close();
  server.stop();
}
