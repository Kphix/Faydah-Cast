// Trivia in a real browser: the owner approves the questions, then one family plays another.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const server = await startServer(8797);
const browser = await launch();
const problems = [];
const PAGE = "/daily/trivia";

async function person() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Toronto" });
  await withoutTour(context);
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  // The browser notes every refusal itself. The one here is the wrong code that is typed on purpose.
  page.on("console", (message) => message.type() === "error" && !/404/.test(message.text()) && problems.push(message.text()));
  return page;
}
async function signIn(page, email, name) {
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Six-digit code").fill(await server.code(email));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel(/call you/i).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
}
async function looks(page, name) {
  const before = await page.evaluate(() => document.documentElement.dataset.mode);
  for (const mode of ["day", "read", "night"]) {
    await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
    await page.waitForTimeout(2000); // The sky takes a moment to change.
    await page.screenshot({ path: `${shots}${name}-${mode}.png`, fullPage: true });
    await readable(page, `${name}-${mode}`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `${name}-${mode} is ${wide} pixels too wide`);
  }
  await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, before);
}
async function step(name, run) {
  await run();
  console.log(`✓ ${name}`);
}
/** Answers whatever is on screen with the first answer, or the one pick finds, to the end. */
async function play(page, onAnswer, pick = async () => page.locator(".answers button").first()) {
  for (let i = 1; i <= 10; i++) {
    await page.getByText(`Question ${i} of 10`).waitFor();
    await (await pick()).click();
    await page.locator(".answers [data-mark=right]").waitFor();
    await onAnswer?.(i);
    await page.getByRole("button", { name: i === 10 ? "See how I did" : "Next question" }).click();
  }
  await page.getByText(/^You got \d+ of 10$/).waitFor();
}

const [owner, guest] = [await person(), await person()];
let code;
try {
  await step("the owner adds the starter questions and approves them", async () => {
    await owner.goto(`${server.url}/sign-in`);
    await signIn(owner, OWNER, "Kareem");
    await owner.getByRole("link", { name: "Tools", exact: true }).click();
    await owner.locator("details.drawer > summary", { hasText: "Growth" }).click();
    await owner.getByRole("link", { name: /^Trivia/ }).click();
    await owner.getByText("The questions are being prepared.").waitFor();
    await owner.getByRole("link", { name: "Approve questions" }).click();
    await owner.getByRole("button", { name: "Add starter questions" }).click();
    await owner.getByRole("button", { name: "Approve these 20" }).waitFor({ timeout: 20_000 });
    await looks(owner, "trivia-manage");
    await owner.getByRole("button", { name: "Edit", exact: true }).first().click();
    await owner.getByLabel("Right answer").first().waitFor();
    await looks(owner, "trivia-edit");
    await owner.getByLabel("Question", { exact: true }).first().fill("How many surahs are there?");
    await owner.getByRole("button", { name: "Save and approve" }).click();
    await owner.getByRole("button", { name: "Approved 1" }).waitFor();
    await owner.getByRole("button", { name: "Edit", exact: true }).first().click();
    await owner.getByRole("button", { name: "Save question" }).click();
    await owner.getByRole("button", { name: "Approve these 20" }).click();
    await owner.getByRole("button", { name: "Yes, I've checked these 20" }).click();
    await owner.getByRole("button", { name: "Approved 21" }).waitFor();
    // The rest in one go, as clicking through 25 pages adds nothing.
    await owner.evaluate(async () => {
      const { questions } = await (await fetch("/api/admin/trivia")).json();
      const reply = await fetch("/api/admin/trivia/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: questions.map(({ id }) => id), approved: true }) });
      if (!reply.ok) throw new Error(await reply.text());
    });
  });

  await step("a round alone, from start to finish", async () => {
    await owner.goto(`${server.url}${PAGE}`);
    await owner.getByRole("heading", { name: "Play a round" }).waitFor();
    await owner.getByText("Show me on the board").click();
    await owner.getByLabel("Name to show").fill("Kareem");
    await owner.getByRole("button", { name: "Show me", exact: true }).click();
    await owner.getByRole("button", { name: "Take my name off the board" }).waitFor();
    await owner.getByRole("button", { name: "Hadith" }).click();
    await owner.getByRole("button", { name: "Hard", exact: true }).click();
    await owner.getByText("This level opens at 300 points. You have 0.").waitFor();
    assert.ok(await owner.getByRole("button", { name: "Start", exact: true }).isDisabled());
    await owner.getByRole("button", { name: "Easy", exact: true }).click();
    await looks(owner, "trivia-home");
    const { questions } = await owner.evaluate(async () => (await fetch("/api/admin/trivia")).json());
    const answers = new Map(questions.map(({ english }) => [english.question, english.answers[0]]));
    await owner.getByRole("button", { name: "Start", exact: true }).click();
    await play(owner, (i) => i === 3 && looks(owner, "trivia-answer"), async () => owner.locator(".answers button", { hasText: answers.get(await owner.locator(".quiz h2").innerText()) }).first());
    await owner.getByRole("img", { name: "3 stars of 3" }).waitFor();
    await owner.getByText("You have a new title: Dune").waitFor();
    await owner.getByText("A good place to stop for today.").waitFor();
    await looks(owner, "trivia-round");
    await owner.goto(`${server.url}${PAGE}`);
    await owner.locator("summary", { hasText: "Your shields" }).click();
    await owner.getByText("Gold. Complete").waitFor();
    await looks(owner, "trivia-shields");
  });

  await step("one family invites another", async () => {
    await owner.goto(`${server.url}${PAGE}`);
    await owner.getByRole("link", { name: "Start a challenge" }).click();
    await owner.getByLabel("Your family's name").fill("The Bellos");
    await owner.getByLabel("The other family's name").fill("The Musas");
    await looks(owner, "trivia-new");
    await owner.getByRole("button", { name: "Make the invite code" }).click();
    code = await owner.locator(".invite-code").innerText();
    assert.match(code, /^[A-Z0-9]{6}$/);
  });

  await step("someone new opens the invite, signs up and lands back on it", async () => {
    await guest.goto(`${server.url}${PAGE}/join/${code}`);
    await signIn(guest, "maryam@example.com", "Maryam");
    await guest.getByRole("heading", { name: "The Bellos against The Musas" }).waitFor();
    assert.ok(await guest.getByRole("button", { name: "Join", exact: true }).isDisabled());
    await guest.getByRole("button", { name: "The Musas" }).click();
    await guest.getByText("You have 3 free games left.").waitFor();
    await looks(guest, "trivia-join");
    await guest.getByRole("button", { name: "Join", exact: true }).click();
    await guest.getByRole("button", { name: "Play my round" }).click();
    await guest.getByText(/\d+ seconds left/).waitFor();
    await looks(guest, "trivia-question");
    await play(guest);
    await guest.getByText("You have 2 free games left.").waitFor();
    await looks(guest, "trivia-guest");
  });

  await step("a wrong code explains itself, and lets them type another", async () => {
    await guest.goto(`${server.url}${PAGE}/join/ZZZZZZ`);
    await guest.getByText("No challenge has that code.").waitFor();
    await guest.getByLabel("Invite code").fill(` ${code.slice(0, 3).toLowerCase()} ${code.slice(3)}`);
    await guest.getByRole("button", { name: "Join with a code" }).click();
    await guest.getByText(/^You got \d+ of 10$/).waitFor();
  });

  await step("someone who can't join yet still finds their challenge among the tools", async () => {
    await guest.goto(`${server.url}/daily`);
    await guest.locator("details.drawer > summary", { hasText: "Growth" }).click();
    await guest.getByRole("link", { name: /^Trivia/ }).click();
    await guest.getByRole("link", { name: /The Bellos against The Musas/ }).waitFor();
  });

  await step("the scores arrive by themselves, and ending it shows the winner", async () => {
    await owner.getByText("Maryam").waitFor({ timeout: 20_000 });
    await owner.getByRole("button", { name: "Play my round" }).click();
    await play(owner);
    await owner.getByText(/^(Ahead so far: |Level so far)/).waitFor();
    await looks(owner, "trivia-families");
    await owner.getByRole("button", { name: "End it now" }).click();
    await owner.getByRole("button", { name: "End and show the winner" }).click();
    await owner.getByText(/^(Winner: |It's a draw)/).waitFor();
    await looks(owner, "trivia-winner");
    await owner.goto(`${server.url}${PAGE}`);
    await owner.getByRole("heading", { name: "Community board" }).waitFor();
    await looks(owner, "trivia-home");
  });

  await step("running out of time counts as an answer", async () => {
    await owner.goto(`${server.url}${PAGE}/new`);
    await owner.getByRole("button", { name: "Friends" }).click();
    await owner.getByRole("button", { name: "Make the invite code" }).click();
    await owner.getByRole("button", { name: "Play my round" }).click();
    await owner.getByText("The time ran out.").waitFor({ timeout: 40_000 });
  });

  await step("it reads well in Arabic", async () => {
    await owner.evaluate(() => localStorage.setItem("language", "ar"));
    await owner.goto(`${server.url}${PAGE}`);
    await owner.getByRole("heading", { name: "لوحة المجتمع" }).waitFor();
    await looks(owner, "trivia-home-arabic");
    await owner.getByRole("button", { name: "ابدأ", exact: true }).click();
    await owner.locator(".answers button").first().click();
    await owner.locator(".answers [data-mark=right]").waitFor();
    await looks(owner, "trivia-answer-arabic");
  });

  assert.deepEqual(problems, []);
  console.log("The trivia run passed.");
} catch (error) {
  await owner.screenshot({ path: `${shots}trivia-failed-owner.png` }).catch(() => {});
  await guest.screenshot({ path: `${shots}trivia-failed-guest.png` }).catch(() => {});
  console.error(error, problems, server.log().slice(-2000));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
}
