// Finding a tool by describing it, asking for a new one, questions, the weekly message and its switches, in a real browser.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const server = await startServer(8803);
const browser = await launch();
const problems = [];
const sql = (command) => execFileSync("npx", ["wrangler", "d1", "execute", "MAIN_DB", "--local", "--persist-to", server.folder, "--json", "--command", command], { encoding: "utf8" });
async function step(name, run) {
  await run();
  console.log(`✓ ${name}`);
}
async function visitor(options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Regina", ...options });
  await withoutTour(context);
  context.setDefaultTimeout(8000);
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  return page;
}
async function signIn(page, email) {
  await page.goto(`${server.url}/sign-in`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Six-digit code").fill(await server.code(email));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("link", { name: "Tools", exact: true }).waitFor();
}
async function looks(page, name) {
  for (const mode of ["day", "night"]) {
    await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
    await page.waitForTimeout(1000); // The sky takes a moment to change.
    await page.screenshot({ path: `${shots}${name}-${mode}.png`, fullPage: true });
    await readable(page, `${name}-${mode}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: wider than the screen`);
  }
}
const box = (page) => page.getByRole("main").getByRole("searchbox", { name: "What are you looking for?" });
const counted = (page, run) => Promise.all([page.waitForResponse((one) => one.url().endsWith("/api/searches")), run()]).then(([response]) => response.request().postDataJSON());

try {
  const [owner, ada, guest] = await Promise.all([visitor(), visitor(), visitor({ locale: "ar" })]);
  await signIn(owner, OWNER);
  await signIn(ada, "ada@example.com");

  await step("someone describes a tool, finds it, pins it and opens it", async () => {
    await ada.goto(`${server.url}/daily`);
    await looks(ada, "find-box");
    assert.ok((await ada.getByRole("button", { name: "Which way to face" }).boundingBox()).height >= 40);
    assert.deepEqual(await counted(ada, () => box(ada).fill("where do I count my dhikr")), { query: "where do I count my dhikr", best: "tasbih", step: "searched", language: "en" });
    await ada.getByText("This is the one, we think").waitFor();
    await looks(ada, "find-one");
    await ada.getByText("Pinned in Tools").waitFor(); // It starts out pinned.
    assert.equal((await counted(ada, () => ada.getByRole("button", { name: "Open it" }).click())).step, "opened");
    await ada.waitForURL("**/daily/tasbih");
    await ada.goto(`${server.url}/daily`);
    await ada.getByRole("button", { name: "Which way to face" }).click();
    await ada.locator(".found").getByRole("heading", { name: "Qiblah" }).waitFor();
    await box(ada).fill("what time is maghrib");
    await ada.getByRole("button", { name: "Pin it" }).click();
    await ada.getByText("Pinned in Tools").waitFor();
  });

  await step("something that isn't here can be asked for, without a name", async () => {
    await box(ada).fill("a mosque near me");
    await ada.getByRole("heading", { name: "We don't have that yet" }).waitFor();
    await ada.getByRole("heading", { name: "These may help for now" }).waitFor();
    await looks(ada, "find-ask");
    await ada.getByRole("button", { name: "Ask for this" }).click();
    await ada.getByText("Your request is with us.").waitFor();
  });

  await step("Home's search button finds tools too, and works before signing in", async () => {
    await ada.goto(`${server.url}/search`);
    await box(ada).fill("masjid");
    await ada.getByRole("heading", { name: "We don't have that yet" }).waitFor();
    await box(ada).fill("tasbih");
    await ada.getByRole("button", { name: "Open it" }).waitFor();
    await ada.waitForTimeout(500);
    await looks(ada, "find-search");
    const sent = [];
    guest.on("request", (request) => request.url().endsWith("/api/searches") && sent.push(request));
    await guest.goto(`${server.url}/daily`);
    await guest.evaluate(() => localStorage.setItem("language", "ar"));
    await guest.reload();
    await guest.getByRole("main").getByRole("searchbox").fill("أين القبلة");
    await guest.locator(".found").first().waitFor();
    await looks(guest, "find-arabic");
    await guest.waitForTimeout(3500);
    assert.equal(sent.length, 0);
  });

  await step("the owner sees what people look for, renames a tool and asks a question", async () => {
    await owner.evaluate(async () => {
      const count = (query, best, step) => fetch("/api/searches", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, best, step, language: "en" }) });
      for (let i = 0; i < 9; i++) await count("masjid near me", "", "searched");
      for (let i = 0; i < 4; i++) await count("zakat", "", "searched");
      for (let i = 0; i < 7; i++) await count("count my dhikr", "tasbih", i < 2 ? "both" : "searched");
      for (let i = 0; i < 14; i++) await count("when is maghrib", "prayer", "both");
    });
    await owner.goto(`${server.url}/admin/searches`);
    await owner.getByRole("heading", { name: "Not here yet" }).waitFor();
    await owner.getByText("a mosque near me", { exact: true }).waitFor(); // Asked for by Ada.
    await looks(owner, "manage-searches");
    await owner.getByRole("button", { name: "Rename it" }).click();
    await owner.getByLabel("New name", { exact: true }).fill("Dhikr counter");
    await owner.getByRole("button", { name: "Save" }).click();
    await owner.getByText("Saved. People see the new name").waitFor();
    await owner.getByRole("button", { name: "Ask people" }).click();
    await owner.getByLabel("Choice 3").fill("Under Prayer");
    await looks(owner, "manage-ask");
    await owner.getByRole("button", { name: "Put it on Home" }).click();
    await owner.getByText("0 answers").waitFor();
    await looks(owner, "manage-questions");
    await ada.goto(`${server.url}/daily`);
    await ada.waitForFunction(() => localStorage.getItem("tool-names")?.includes("Dhikr counter"));
    await ada.reload();
    await box(ada).fill("count my dhikr");
    await ada.locator(".found").getByRole("heading", { name: "Dhikr counter" }).waitFor();
  });

  await step("the weekly message comes to Home: a question, thanks, then a check-in", async () => {
    await ada.goto(server.url);
    await ada.locator("main h1").waitFor();
    assert.equal(await ada.locator(".weekly").count(), 0); // Ada has only just joined.
    sql("UPDATE profiles SET created_at = created_at - 864000000");
    await ada.reload();
    await ada.getByRole("button", { name: "On Home" }).click();
    await looks(ada, "weekly-question");
    await ada.locator(".weekly").getByRole("button", { name: "Send" }).click();
    await ada.getByText("We'll tell you in What's new").waitFor();
    sql("UPDATE weekly_messages SET sent_at = sent_at - 691200000");
    await ada.reload();
    await ada.getByRole("heading", { name: "We're grateful for you" }).waitFor();
    await looks(ada, "weekly-thanks");
    await ada.locator(".weekly").getByRole("button", { name: "Close" }).click();
    await ada.locator(".weekly").waitFor({ state: "detached" });
    sql("UPDATE weekly_messages SET sent_at = sent_at - 691200000");
    await ada.reload();
    await ada.getByRole("button", { name: "4 of 5. It's good" }).click();
    await ada.getByLabel("What would you like differently?").fill("Larger words");
    await looks(ada, "weekly-rating");
    await ada.locator(".weekly").getByRole("button", { name: "Send" }).click();
    await ada.getByText("We read every one of these.").waitFor();
  });

  await step("the results become You said, we did, which reaches Home", async () => {
    sql(`UPDATE polls SET votes = '[4,11,3]'`);
    await owner.goto(`${server.url}/admin/polls`);
    await looks(owner, "manage-results");
    await owner.getByRole("button", { name: "Tell people what you did" }).click();
    await owner.getByRole("textbox", { name: "Title" }).fill("The tasbih is easier to find");
    await owner.getByLabel(/button opens/).selectOption({ label: "Dhikr counter" });
    await looks(owner, "manage-news");
    await owner.getByRole("button", { name: /^Publish/ }).click();
    await owner.waitForTimeout(800);
    sql("UPDATE weekly_messages SET sent_at = sent_at - 691200000");
    await ada.reload();
    await ada.locator(".weekly").getByRole("heading", { name: "The tasbih is easier to find" }).waitFor();
    await looks(ada, "weekly-news");
    await ada.getByRole("button", { name: "See what changed" }).click();
    await ada.getByRole("link", { name: "Take me there" }).waitFor();
    await looks(ada, "news-results");
    await ada.getByRole("link", { name: "Take me there" }).click();
    await ada.waitForURL("**/daily/tasbih");
  });

  await step("the owner changes the order and the words", async () => {
    sql("INSERT INTO ratings SELECT strftime('%Y-%m', 'now'), 5, 6");
    await owner.goto(`${server.url}/admin/touch`);
    await owner.getByText("4.9 of 5, from 7 ratings").waitFor();
    await owner.getByRole("button", { name: "Move We're grateful for you up" }).click();
    await owner.getByLabel("The thank-you's title").fill("Thank you, truly");
    await owner.getByRole("button", { name: "Save" }).click();
    await owner.getByText("Saved.").waitFor();
    await owner.getByRole("button", { name: "The thank-you" }).click();
    await owner.getByRole("heading", { name: "Thank you, truly" }).waitFor();
    await looks(owner, "manage-touch");
    await owner.reload();
    assert.match(await owner.locator(".arrange li").nth(1).textContent(), /grateful/);
  });

  await step("one page holds every switch, and each works with one tap", async () => {
    await ada.goto(`${server.url}/account`);
    await ada.getByRole("link", { name: /Messages from us/ }).click();
    const good = ada.getByRole("switch", { name: /Pick a good time for me/ });
    await good.waitFor();
    assert.equal(await good.isChecked(), false);
    assert.equal(await ada.getByRole("switch", { name: /Check-ins and questions/ }).isChecked(), true);
    await looks(ada, "switches");
    await good.click();
    await ada.getByRole("switch", { name: /Help improve the app/ }).click();
    await ada.waitForTimeout(500);
    await ada.reload();
    await ada.waitForFunction(() => document.querySelectorAll("[role=switch]").length === 4);
    assert.equal(await good.isChecked(), true);
    const sent = [];
    ada.on("request", (request) => request.url().endsWith("/api/searches") && sent.push(request));
    await ada.goto(`${server.url}/daily`);
    await box(ada).fill("zakat");
    await ada.waitForTimeout(3500);
    assert.equal(sent.length, 0);
    assert.equal(await ada.getByText("We keep the words people search").count(), 0);
  });
  assert.deepEqual(problems, []);
  console.log("Finding tools and messages from us work in the browser.");
} catch (error) {
  for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: `${shots}finding-failed-${page.url().split("/").slice(3).join("-") || "home"}.png` }).catch(() => {});
  console.error(server.log().slice(-1500), problems);
  throw error;
} finally {
  await browser.close();
  server.stop();
}
