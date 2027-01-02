// The Islamic calendar and the date converter, in a real browser, for someone who hasn't signed in.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const server = await startServer(8797);
const browser = await launch();
const problems = [];
let page;
/** A picture of the page in day and night colours, with every word checked against what is behind it. */
async function looks(name) {
  for (const mode of ["day", "night"]) {
    await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
    await page.waitForTimeout(2000); // The sky takes a moment to change.
    await page.screenshot({ path: `${shots}${name}-${mode}.png`, fullPage: true });
    await readable(page, `${name}-${mode}`);
  }
}

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Edmonton" });
  await context.clock.setFixedTime(new Date("2026-12-28T04:30:00Z")); // Still the 27th in Edmonton.
  page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`hijri: ${error.message}`));
  page.on("console", (message) => message.type() === "error" && problems.push(`hijri: ${message.text()}`));
  await page.goto(server.url);
  const card = page.getByRole("button", { name: /18 Rajab 1448 AH Sun, 27 Dec 2026/ });
  await card.waitFor();
  assert.ok((await card.boundingBox()).width < 200, "The widget should stay small");
  await looks("home-hijri");
  const glass = page.getByRole("dialog", { name: "Islamic calendar" });
  const today = page.locator(".month [aria-current=date]");
  await card.click();
  await glass.getByText("First day of Ramadan in 43 days").waitFor();
  assert.equal(await today.textContent(), "1827");
  assert.match(await glass.evaluate((pane) => getComputedStyle(pane, "::backdrop").backdropFilter), /blur/);
  await looks("glass");
  // It goes back to the small widget by its button, the Escape key, or a tap outside.
  for (const close of [() => glass.getByRole("button", { name: "Close" }).click(), () => page.keyboard.press("Escape"), () => page.mouse.click(195, 6)]) {
    await close();
    await glass.waitFor({ state: "hidden" });
    assert.equal(await page.locator("dialog[open]").count(), 0);
    await card.click();
    await glass.waitFor();
  }
  await glass.getByRole("link", { name: "See more" }).click();
  await page.getByRole("heading", { name: "Islamic calendar" }).waitFor();
  await looks("hijri");
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Next month" }).click();
  await page.getByRole("heading", { name: "Ramadan 1448 AH" }).waitFor();
  await page.getByText("February 2027 to March 2027").waitFor();
  await looks( "hijri-ramadan");
  await page.getByRole("button", { name: "Back to today" }).click();
  await page.getByLabel("Today where you live").selectOption({ label: "17 Rajab 1448 AH" });
  assert.equal(await today.textContent(), "1727");
  // Choosing another calculation starts again from that calendar's own dates.
  const methods = page.getByLabel("How the months are worked out");
  await methods.selectOption({ label: "Fixed pattern" });
  await page.getByText("without checking the moon").waitFor();
  assert.equal(await today.textContent(), "1727");
  assert.equal(await page.getByLabel("Today where you live").inputValue(), "0");
  await methods.selectOption({ label: "Southeast Asia (MABIMS)" });
  assert.equal(await today.textContent(), "1827");
  await looks("hijri-method");
  await page.reload();
  assert.equal(await methods.inputValue(), "southeastAsia");
  await page.getByText("Mar 10, 2027").waitFor(); // Eid al-Fitr, a day after Umm al-Qura's.
  await methods.selectOption({ label: "Umm al-Qura, Saudi Arabia" });
  await page.getByLabel("Today where you live").selectOption({ label: "17 Rajab 1448 AH" });
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: /17 Rajab 1448 AH/ }).click();
  await glass.getByText("First day of Ramadan in 44 days").waitFor();

  await page.goto(`${server.url}/daily`);
  await page.getByText("17 Rajab 1448 AH").waitFor();
  await page.getByRole("link", { name: "Date converter" }).click();
  const answer = page.getByRole("status");
  // The change for the local moon is about this month, so it doesn't move other dates.
  await answer.getByText("Sunday, 27 December 2026").waitFor();
  await page.getByLabel(/^Day number/).selectOption("30");
  await page.getByLabel(/^Month/).selectOption({ label: "9. Ramadan" });
  await page.getByLabel("Year (AH)").fill("1447");
  await answer.getByText("Thursday, 19 March 2026").waitFor();
  await looks( "convert");
  await page.getByLabel("Year (AH)").fill("1448"); // Only 29 days that year.
  await answer.getByText("Monday, 8 March 2027").waitFor();
  await page.getByLabel("How the months are worked out").selectOption({ label: "Southeast Asia (MABIMS)" });
  await answer.getByText("Tuesday, 9 March 2027").waitFor(); // It has a 30th by this one.
  await page.getByLabel("How the months are worked out").selectOption({ label: "Umm al-Qura, Saudi Arabia" });
  await page.getByLabel("Year (AH)").fill("12");
  await answer.getByText("Type a year from 1300 to 1600.").waitFor();
  await page.getByRole("button", { name: "Gregorian to Hijri" }).click();
  await page.getByLabel("Date", { exact: true }).fill("1999-12-09");
  await answer.getByText("1 Ramadan 1420 AH").waitFor();
  await looks( "convert-gregorian");

  // Saving dates, up to ten, and seeing them again after reopening the app.
  const saveAs = async (name) => {
    await page.getByRole("button", { name: "Save this date" }).click();
    await page.getByLabel("Whose date is it, or what is it for?").fill(name);
    await page.getByRole("button", { name: "Save", exact: true }).click();
  };
  await page.getByLabel("Date", { exact: true }).fill("2018-01-09"); // 22 Rabi al-Thani 1439.
  await saveAs("Amina's birthday");
  await page.reload();
  const yours = page.locator(".saved-date");
  await yours.getByText("22 Rabi al-Thani 1439 AH").waitFor();
  await yours.getByText("9 Islamic years so far").waitFor();

  // The age quiz.
  await page.getByRole("button", { name: /How old are you in the Islamic calendar/ }).click();
  const quiz = page.getByRole("dialog", { name: "How old are you in the Islamic calendar?" });
  await quiz.getByLabel("Your date of birth").fill("1986-12-27");
  await quiz.getByLabel("How old do you think you are in Islamic years?").fill("40");
  await looks("age-quiz");
  await quiz.getByRole("button", { name: "Show my age" }).click();
  await page.locator(".confetti i").first().waitFor({ state: "attached" });
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${shots}age-confetti.png` });
  await quiz.getByText("You said 40.").waitFor();
  assert.match(await quiz.locator(".age").textContent(), /^41 in the Islamic calendar$/);
  await quiz.getByText("You are about 15 months ahead.").waitFor();
  await page.locator(".confetti").waitFor({ state: "detached" });
  await looks("age-answer");
  await quiz.getByRole("button", { name: "Save my birthday" }).click();
  await quiz.getByText("Saved in your dates").waitFor();
  await quiz.getByRole("button", { name: "Close" }).click();
  await page.getByText("2 of 10 saved.").waitFor();
  await looks("saved-dates");
  for (let i = 3; i <= 10; i++) await saveAs(`Date ${i}`);
  await page.getByText("You have saved 10 dates").waitFor();
  assert.equal(await page.getByRole("button", { name: "Save this date" }).count(), 0);
  for (let i = 3; i <= 10; i++) {
    await page.getByRole("button", { name: `Delete: Date ${i}`, exact: true }).click();
    await page.getByRole("button", { name: "Delete for good" }).click();
  }
  await page.getByText("2 of 10 saved.").waitFor();
  await page.goto(`${server.url}/daily/hijri`);
  await page.getByText(/^My birthday in \d+ days$/).waitFor();

  // The same pages in Arabic, right to left.
  await page.evaluate(() => localStorage.setItem("language", "ar"));
  await page.goto(`${server.url}/daily/hijri`);
  await page.getByRole("heading", { name: "رجب 1448 هـ" }).waitFor();
  await looks("hijri-arabic");
  await page.goto(`${server.url}/daily/convert`);
  await page.getByRole("status").getByText("ديسمبر").waitFor();
  await looks("convert-arabic");
  await page.getByRole("button", { name: /كم عمرك بالتقويم الهجري/ }).click();
  await page.getByLabel("تاريخ ميلادك").fill("1986-12-27");
  await page.getByLabel("كم تظن عمرك بالسنوات الهجرية؟").fill("41");
  await page.getByRole("button", { name: "أظهر الإجابة" }).click();
  await page.getByText("أصبت!").waitFor();
  await page.locator(".confetti").waitFor({ state: "detached" });
  await looks("age-arabic");
  await page.goto(server.url);
  await page.getByRole("button", { name: /18 رجب|17 رجب/ }).click();
  await page.getByText("أول أيام رمضان بعد 44 يومًا").waitFor();
  await looks("glass-arabic");
  await page.keyboard.press("Escape");
  await looks("home-arabic");

  assert.deepEqual(problems, []);
  console.log("The Islamic calendar and the converter work in Chrome.");
} catch (error) {
  await page?.screenshot({ path: `${shots}failed.png` });
  console.error(error, problems);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
}
