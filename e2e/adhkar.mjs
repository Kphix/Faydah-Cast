// Someone's own adhkar, prayer points and reminders in a real browser: typed, recorded, added as files, kept on the device, and never sent.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const [sound, long, picture] = [`${shots}dhikr.mp3`, `${shots}dhikr-long.mp3`, `${shots}dhikr.png`];
const tone = (path, seconds) => execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=330:duration=${seconds}`, "-b:a", "32k", path]);
tone(sound, 4);
tone(long, 11 * 60);
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=0xcdb166:s=2400x1200", "-frames:v", "1", picture]);

const server = await startServer(8798);
const browser = await launch();
const problems = [];
const sent = [];

async function person() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Toronto" });
  await withoutTour(context);
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  page.on("request", (request) => sent.push(`${request.method()} ${request.url()} ${request.postData() ?? ""}`));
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
/** Opens the Tools tab with one of its sections unfolded. */
async function tools(page, title = "Remembrance") {
  await page.goto(`${server.url}/daily`);
  const shut = page.locator("details.drawer:not([open]) > summary", { hasText: title });
  if (await shut.count()) await shut.click();
}
const row = (page, name) => page.locator("a.row", { hasText: name });
const card = (page, name) => page.locator(".own-note", { hasText: name });

const [owner, guest] = [await person(), await person()];
try {
  await signIn(owner, OWNER);
  await signIn(guest, "guest@example.com");

  await step("the tools show that a reminder can be set, and each reminder shows its time before anything is tapped", async () => {
    await owner.goto(`${server.url}/daily`);
    await owner.getByText("None set yet. Tap to set one.").waitFor();
    await tools(owner);
    for (const name of ["Tasbih", "My adhkar", "Prayer points"]) await row(owner, name).getByText("Set a reminder").waitFor();
    await tools(owner, "Prayer times, Qiblah");
    await row(owner, "Prayer times").getByText("Set an alert").waitFor();
    await looks(owner, "adhkar-unset");
    await owner.goto(`${server.url}/daily/reminders`);
    assert.equal(await owner.getByLabel("Time for Morning adhkar").inputValue(), "07:00");
    assert.equal(await owner.getByLabel("Morning adhkar", { exact: true }).isChecked(), false);
    assert.equal(await owner.getByLabel("Time for Rewind | Relax | Relief").inputValue(), "16:30");
    assert.equal(await owner.getByLabel("Rewind | Relax | Relief", { exact: true }).isChecked(), false);
    // Choosing a time switches it on, there and on the tool.
    await owner.getByLabel("Time for Tasbih").fill("21:15");
    await owner.locator(".daily-reminder[data-on]", { hasText: "Tasbih" }).waitFor();
    assert.ok(await owner.getByLabel("Tasbih", { exact: true }).isChecked());
    await looks(owner, "adhkar-reminders");
    await tools(owner);
    await row(owner, "Tasbih").getByText("9:15 PM").waitFor();
    await owner.goto(`${server.url}/daily/tasbih`);
    assert.equal(await owner.getByLabel("Time for Tasbih").inputValue(), "21:15");
    await owner.getByRole("button", { name: "9:15 PM" }).waitFor();
    await looks(owner, "adhkar-tasbih");
  });

  await step("a dhikr is typed, with a sound, a picture and a reminder", async () => {
    await tools(owner);
    await owner.getByRole("link", { name: "My adhkar" }).click();
    await owner.getByText("Nothing here yet").waitFor();
    await owner.getByRole("button", { name: "Add a dhikr" }).click();
    await owner.getByLabel("Name").fill("Before sleep");
    await owner.getByLabel("Words (optional)").fill("سبحان الله\nWhisper-quiet words");
    await owner.getByLabel("Sound file").setInputFiles(long);
    await owner.getByText("That sound is too long.").waitFor();
    await owner.getByLabel("Sound file").setInputFiles(sound);
    await owner.getByLabel("Picture", { exact: true }).setInputFiles(picture);
    await owner.getByRole("img", { name: "Your picture" }).waitFor();
    await owner.getByLabel("Time of the reminder").fill("22:30");
    await owner.getByRole("button", { name: "Friday" }).click();
    await looks(owner, "adhkar-form");
    await owner.getByRole("button", { name: "Save", exact: true }).click();
    await card(owner, "Before sleep").getByRole("button", { name: /^10:30 PM, Sun, Mon, Tue, Wed, Thu, Sat\./ }).waitFor();
  });

  await step("a dhikr is recorded, listened to, and plays back after opening the app again", async () => {
    await owner.getByRole("button", { name: "Add a dhikr" }).click();
    await owner.getByLabel("Name").fill("In my own voice");
    await owner.getByRole("button", { name: "Record", exact: true }).click();
    await owner.getByRole("button", { name: "Start recording" }).click();
    await owner.getByText("Recording. Tap to stop.").waitFor();
    await owner.waitForTimeout(2000);
    await owner.getByRole("button", { name: "Stop recording" }).click();
    await owner.getByRole("button", { name: "Use this recording" }).click();
    await owner.getByLabel("Your recording").waitFor();
    await owner.getByRole("button", { name: "Save", exact: true }).click();
    await owner.getByRole("button", { name: "Add a dhikr" }).waitFor();
    await owner.reload();
    await owner.getByLabel("In my own voice", { exact: true }).waitFor();
    const played = await owner.locator("audio[aria-label='In my own voice']").evaluate(async (audio) => {
      await audio.play();
      await new Promise((resolve) => setTimeout(resolve, 700));
      const at = audio.currentTime;
      audio.pause();
      return [at, audio.duration];
    });
    assert.ok(played[0] > 0.2 && played[1] > 1.5, `It didn't play: ${played}`);
    assert.deepEqual(await owner.getByRole("img", { name: "Before sleep" }).evaluate((image) => image.decode().then(() => [image.naturalWidth, image.naturalHeight])), [1800, 900]);
    await looks(owner, "adhkar");
  });

  await step("the reminder on one is set, changed and removed from its own bell", async () => {
    const mine = card(owner, "In my own voice");
    await mine.getByRole("button", { name: /^Set a reminder/ }).click();
    await owner.getByLabel("Time of the reminder").filter({ visible: true }).fill("05:45");
    await owner.waitForTimeout(300);
    await owner.screenshot({ path: `${shots}adhkar-sheet.png` });
    await owner.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).click();
    await mine.getByRole("button", { name: /^5:45 AM, Every day/ }).click();
    await owner.getByRole("button", { name: "Remove reminder" }).filter({ visible: true }).click();
    await mine.getByRole("button", { name: /^Set a reminder/ }).waitFor();
  });

  await step("an edit keeps what wasn't changed, and drops what was removed", async () => {
    await owner.getByRole("button", { name: "Edit: Before sleep" }).click();
    await owner.getByLabel("Name").fill("Before I sleep");
    await owner.getByRole("button", { name: "Remove the sound" }).click();
    await owner.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).click();
    await owner.getByRole("heading", { name: "Before I sleep" }).waitFor();
    await owner.reload();
    const mine = card(owner, "Before I sleep");
    await mine.getByRole("img").waitFor();
    assert.equal(await mine.locator("audio").count(), 0);
    await mine.getByText("Whisper-quiet words").waitFor();
  });

  await step("prayer points are written, each with its own reminder", async () => {
    await tools(owner);
    await owner.getByRole("link", { name: "Prayer points" }).click();
    await owner.getByText("No prayer points yet").waitFor();
    const add = async (words, time) => {
      await owner.getByRole("button", { name: "Add a prayer point" }).click();
      await owner.getByLabel("What would you like to ask for?").fill(words);
      if (time) await owner.getByLabel("Time of the reminder").fill(time);
      else await looks(owner, "points-form");
      await owner.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).click();
      await owner.getByRole("button", { name: "Add a prayer point" }).waitFor();
    };
    await add("Good health for my parents", "04:50");
    await add("Ease in my new work", null);
    await card(owner, "Good health").getByRole("button", { name: /^4:50 AM, Every day/ }).waitFor();
    await card(owner, "Ease in my new work").getByRole("button", { name: /^Set a reminder/ }).waitFor();
    await owner.getByRole("button", { name: /^Edit: Ease/ }).click();
    await owner.getByLabel("Your prayer point").fill("Ease in my new job");
    await owner.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).click();
    await card(owner, "Ease in my new job").waitFor();
    await looks(owner, "points");
    // A notification opens the page at the one it was about.
    const id = await card(owner, "Good health").getAttribute("id");
    await owner.goto(`${server.url}/daily/prayer-points?at=${id}`);
    await owner.locator(".own-note[aria-current]", { hasText: "Good health" }).waitFor();
    await tools(owner);
    await row(owner, "Prayer points").getByText("4:50 AM").waitFor();
    await row(owner, "My adhkar").getByText("10:30 PM").waitFor();
    // Today's reminders has them too, without a prayer point's words.
    await tools(owner, "Today's reminders");
    await owner.locator("li.row", { hasText: "Prayer points" }).getByText("4:50 AM").waitFor();
    assert.equal(await owner.getByText("Good health").count(), 0);
    await looks(owner, "adhkar-daily");
  });

  await step("what someone keeps is never sent, apart from the name on a reminder", async () => {
    const said = sent.join("\n");
    for (const secret of ["Whisper-quiet", "سبحان", "In my own voice.mp3", "audio/mpeg"]) assert.ok(!said.includes(secret), `${secret} left the device`);
    assert.ok(said.includes("Before sleep"));
    assert.deepEqual(sent.filter((one) => /^(PUT|POST) /.test(one) && !/\/api\/((own-reminders|prayer-points|daily-reminders|auth|me)\b|weekly \{\}$)/.test(one)), []); // Home asks for the weekly message with nothing in it.
  });

  await step("a reminder for a dhikr that isn't on this device can still be removed", async () => {
    const other = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: { cookies: await owner.context().cookies(), origins: [] } });
    const page = await other.newPage();
    await page.goto(`${server.url}/daily/adhkar`);
    await page.getByRole("heading", { name: "Not on this device" }).waitFor();
    await page.getByRole("button", { name: /^10:30 PM/ }).click();
    await page.getByRole("button", { name: "Remove reminder" }).filter({ visible: true }).click();
    await page.getByRole("heading", { name: "Not on this device" }).waitFor({ state: "detached" });
    await other.close();
  });

  await step("someone who isn't a member is told who it is for, and doesn't see it among the tools", async () => {
    await tools(guest);
    await row(guest, "Tasbih").waitFor();
    assert.equal(await guest.getByRole("link", { name: "My adhkar" }).count(), 0);
    for (const page of ["adhkar", "prayer-points"]) {
      await guest.goto(`${server.url}/daily/${page}`);
      await guest.getByText("This is for members.").waitFor();
      assert.equal(await guest.getByRole("button", { name: /^Add/ }).count(), 0);
    }
  });

  await step("both pages read well in Arabic", async () => {
    await owner.evaluate(() => localStorage.setItem("language", "ar"));
    for (const [page, title] of [["adhkar", "أذكاري"], ["prayer-points", "حاجات الدعاء"]]) {
      await owner.goto(`${server.url}/daily/${page}`);
      await owner.getByRole("heading", { name: title }).waitFor();
      await looks(owner, `arabic-${page}`);
    }
    await owner.goto(`${server.url}/daily`);
    await owner.getByRole("heading", { name: "الأدوات" }).waitFor();
    await looks(owner, "arabic-daily");
    await owner.evaluate(() => localStorage.setItem("language", "en"));
  });

  await step("deleting one, and then the account, clears them from the device", async () => {
    await owner.goto(`${server.url}/daily/adhkar`);
    await owner.getByRole("button", { name: "Delete: In my own voice" }).click();
    await owner.getByRole("button", { name: "Delete for good" }).click();
    await card(owner, "In my own voice").waitFor({ state: "detached" });
    const left = () => owner.evaluate(() => new Promise((resolve) => {
      const asked = indexedDB.open("adhkar");
      asked.onsuccess = () => {
        const work = asked.result.transaction(["items", "files"]);
        const counts = ["items", "files"].map((name) => work.objectStore(name).count());
        work.oncomplete = () => { asked.result.close(); resolve(counts.map(({ result }) => result)); };
      };
    }));
    assert.deepEqual(await left(), [1, 1]);
    await owner.goto(`${server.url}/account`);
    await owner.getByRole("button", { name: "Delete account" }).click();
    await owner.getByRole("button", { name: "Delete my account" }).click();
    await owner.getByRole("link", { name: "Start listening" }).waitFor();
    assert.deepEqual(await left(), [0, 0]);
  });

  assert.deepEqual(problems, []);
  console.log("Adhkar and prayer points passed.");
} catch (error) {
  await owner.screenshot({ path: `${shots}adhkar-failed.png` });
  console.error(error, problems, server.log().slice(-1500));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
}
