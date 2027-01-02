// The dry run: the whole journey as the owner and as a listener, in a real browser, on a phone-sized screen.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { believeClock, launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";
import { startSoniox } from "./soniox.mjs";
import { startWriter } from "./writer.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const recording = `${shots}episode.mp3`;
// Fifteen minutes at 128 kbps is over 10 MB, so the upload has to travel in two parts.
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=900", "-b:a", "128k", recording]);
const short = new URL(".tmp/short.mp3", import.meta.url).pathname;
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=3", "-b:a", "128k", short]);

const pushKey = execFileSync("node", [new URL("../src/make-push-key.mjs", import.meta.url).pathname], { encoding: "utf8" }).trim();
const soniox = await startSoniox(8795);
const writer = await startWriter(8796);
const server = await startServer(8791, { PUSH_KEY: pushKey, SONIOX_API_KEY: "pretend-key", SONIOX_URL: soniox.url, AI_URL: `${writer.url}/ai`, YOUTUBE_API_KEY: "pretend-youtube", YOUTUBE_URL: writer.url });
const browser = await launch();
const problems = [];

async function visitor(name, { tour = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  if (!tour) await withoutTour(context);
  await believeClock(context);
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`${name}: ${error.message}`));
  page.on("console", (message) => { if (message.type() === "error" && !message.text().includes("ERR_INTERNET_DISCONNECTED")) problems.push(`${name}: ${message.text()}`); });
  return page;
}
async function signIn(page, email) {
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Six-digit code").fill(await server.code(email));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
const shot = (page, name) => page.screenshot({ path: `${shots}${name}.png` });
/** Opens one of the folded lines on a page. */
const unfold = (page, title) => page.locator("details.drawer:not([open]) > summary", { hasText: title }).click();
/** A picture of the page in day and night colours, with every word checked against what is behind it. */
async function looks(page, name) {
  const before = await page.evaluate(() => document.documentElement.dataset.mode);
  for (const mode of ["day", "night"]) {
    await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
    await page.waitForTimeout(2000); // The sky takes a moment to change.
    await shot(page, `${name}-${mode}`);
    await readable(page, `${name}-${mode}`);
  }
  await page.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, before);
}
async function step(name, work) {
  await work();
  console.log(`✓ ${name}`);
}

try {
  const owner = await visitor("owner");
  let episodeUrl = "";

  await step("owner signs up and opens Manage", async () => {
    await owner.goto(`${server.url}/admin`);
    await signIn(owner, OWNER);
    await owner.getByRole("heading", { name: "Before you listen" }).waitFor();
    assert.deepEqual(await owner.getByRole("checkbox").evaluateAll((boxes) => boxes.map((box) => box.checked)), [false, false]);
    await shot(owner, "welcome");
    await owner.getByRole("button", { name: "Continue" }).click();
    await owner.getByRole("heading", { name: "Dashboard" }).waitFor();
  });

  await step("owner creates a show with a cover", async () => {
    await owner.getByRole("link", { name: "Shows and episodes" }).click();
    await owner.getByLabel("New show title").fill("Morning reflections");
    await owner.getByRole("button", { name: "Create show" }).click();
    await owner.getByLabel("Description").fill("Short talks to start the day.");
    await owner.getByLabel("Cover picture").setInputFiles(new URL("../web/public/icons/icon-512.png", import.meta.url).pathname);
    await owner.getByRole("button", { name: "Use this picture" }).click();
    await owner.getByText("Cover saved.").waitFor();
    await owner.getByLabel("Listeners can see this show").check();
    await owner.getByRole("button", { name: "Save show" }).click();
    await owner.getByText("Saved.", { exact: true }).waitFor();
    assert.equal(await owner.getByLabel("Description").inputValue(), "Short talks to start the day.");
  });

  await step("owner names a topic", async () => {
    const show = owner.url();
    await owner.goto(`${server.url}/admin/topics`);
    await owner.getByLabel("New topic").fill("Gratitude");
    await owner.getByRole("button", { name: "Add topic" }).click();
    await owner.getByRole("button", { name: "Remove Gratitude" }).waitFor();
    await owner.goto(show);
  });

  await step("owner uploads and publishes an episode", async () => {
    await owner.getByLabel("New episode title").fill("Starting with gratitude");
    await owner.getByRole("button", { name: "Create episode" }).click();
    assert.ok(await owner.getByRole("button", { name: "Publish" }).isDisabled());
    await unfold(owner, "More options");
    await owner.getByLabel("Description").fill("Three small habits.\nNone take more than a minute.");
    await owner.getByRole("button", { name: "Gratitude" }).click();
    await owner.getByLabel(/^Audio/).setInputFiles(recording);
    // A wide picture, red then green then blue. Filling the frame keeps the green middle.
    const wide = `${shots}wide.png`;
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=red:s=400x400", "-f", "lavfi", "-i", "color=lime:s=400x400", "-f", "lavfi", "-i", "color=blue:s=400x400", "-filter_complex", "hstack=inputs=3", "-frames:v", "1", wide]);
    const colours = () => owner.evaluate(async () => {
      const image = await createImageBitmap(await (await fetch(document.querySelector(".cover-field img").src)).blob());
      const pen = new OffscreenCanvas(image.width, image.height).getContext("2d");
      pen.drawImage(image, 0, 0);
      const at = (part) => { const [red, green, blue] = pen.getImageData(image.width * part, image.height / 2, 1, 1).data; return red > 180 ? "red" : green > 180 ? "green" : blue > 180 ? "blue" : "?"; };
      return [image.width, image.height, at(0.05), at(0.5), at(0.95)];
    });
    const saved = () => Promise.all([owner.waitForResponse((response) => response.url().endsWith("/picture") && response.ok()), owner.getByRole("button", { name: "Use this picture" }).click()]).then(() => owner.waitForTimeout(500));
    await owner.getByLabel("Episode picture").setInputFiles(wide);
    await shot(owner, "crop");
    await saved();
    assert.deepEqual(await colours(), [1400, 1400, "green", "green", "green"]);

    await owner.getByLabel("Episode picture").setInputFiles(wide);
    await owner.getByRole("button", { name: "Show it all" }).click();
    await owner.waitForTimeout(300);
    await shot(owner, "crop-all");
    await saved();
    assert.deepEqual(await colours(), [1400, 1400, "red", "green", "blue"]);

    // Dragged to the right as far as it goes, the red end fills the frame. Then a real picture replaces it.
    await owner.getByLabel("Episode picture").setInputFiles(wide);
    await owner.locator(".cropper canvas").waitFor();
    const frame = await owner.locator(".cropper canvas").boundingBox();
    await owner.mouse.move(frame.x + 10, frame.y + 100);
    await owner.mouse.down();
    await owner.mouse.move(frame.x + frame.width - 5, frame.y + 100, { steps: 5 });
    await owner.mouse.move(frame.x + frame.width + 100, frame.y + 100, { steps: 5 });
    await owner.mouse.up();
    await saved();
    assert.equal((await colours())[2], "red");
    await owner.getByRole("button", { name: "Adjust the picture" }).click();
    await owner.getByRole("button", { name: "Cancel" }).click();
    await owner.getByLabel("Episode picture").setInputFiles(new URL("../web/public/icons/icon-192.png", import.meta.url).pathname);
    await saved();
    await owner.getByText("15 min, 14.4 MB").waitFor();
    await shot(owner, "admin-episode");
    await owner.getByRole("button", { name: "Publish" }).click();
    await owner.getByText(/^Saved\. Live since/).waitFor();
    episodeUrl = owner.url().replace("/admin/episode/", "/episode/");
  });

  await step("the words come back, and the owner corrects and approves them", async () => {
    const minute = () => fetch(`${server.url}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`).then((ran) => assert.equal(ran.status, 200));
    await owner.getByText(/Soniox is writing down the words/).waitFor();
    await minute();
    for (let i = 0; i < 100 && !soniox.seen.bytes; i++) await owner.waitForTimeout(100);
    assert.equal(soniox.seen.bytes, statSync(recording).size);
    assert.equal(soniox.seen.asked.context.general[2].value, "Starting with gratitude");
    await minute();
    assert.equal(soniox.seen.deleted, 1);
    await owner.reload();
    await owner.getByText(/ready for you to check/).waitFor();
    // The owner finds them from the listening page too.
    await owner.goto(episodeUrl);
    await owner.getByText(/ready for you to check/).waitFor();
    await shot(owner, "words-ready");
    // And from the show's list in Manage.
    await owner.goto(`${server.url}/admin/shows`);
    await owner.locator("summary", { hasText: "Morning reflections" }).click();
    await owner.getByRole("listitem").getByRole("link", { name: "Check the words" }).waitFor();
    await shot(owner, "words-ready-list");
    await owner.getByRole("link", { name: "Check the words" }).click();
    const first = owner.getByLabel("Words at 0:00");
    assert.equal(await first.inputValue(), "This is line 1 about gratitude every morning.");
    assert.equal(await owner.getByRole("textbox").count(), 180);
    await first.fill("Bismillah. This is line 1 about gratitude every morning.");
    await owner.getByLabel("Words at 0:10").fill("");
    await owner.getByRole("button", { name: "Play from 0:25" }).click();
    await owner.waitForFunction(() => document.querySelector(".fix [aria-current] textarea")?.value.includes("الحمد"));
    await owner.evaluate(() => document.querySelector("audio").pause());
    await shot(owner, "check-words");
    await looks(owner, "check-words");
    await owner.getByRole("button", { name: "Save for later" }).click();
    await owner.getByText("Saved. Listeners don't see these changes yet.").waitFor();
    assert.equal((await (await fetch(episodeUrl.replace("/episode/", "/api/episodes/"))).json()).hasWords, false);
    await owner.reload();
    assert.equal(await owner.getByLabel("Words at 0:00").inputValue(), "Bismillah. This is line 1 about gratitude every morning.");
    assert.equal(await owner.getByRole("textbox").count(), 179);
    await owner.getByRole("button", { name: "Approve and show" }).click();
    await owner.getByText("Listeners can now see these words.").waitFor();
    await owner.goto(episodeUrl.replace("/episode/", "/admin/episode/"));
    await owner.getByText("Listeners can see the captions.").waitFor();
  });

  await step("the owner gets a title, summary and post from the words, corrects them and uses them", async () => {
    await owner.getByRole("button", { name: "Write a draft" }).click();
    await owner.getByText(/The AI is reading the words/).waitFor();
    assert.equal((await fetch(`${server.url}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`)).status, 200);
    assert.match(writer.seen.asked.messages[1].content, /Bismillah\. This is line 1 about gratitude/);
    // The owner can find it from the dashboard, the show's list, the listening page and the top of the episode's own page.
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("heading", { name: "Titles and posts to check" }).waitFor();
    // Every show opens to its episodes, right on the dashboard.
    assert.equal(await owner.getByRole("link", { name: "Read the drafted title and post" }).isVisible(), false);
    await owner.locator("summary", { hasText: "Morning reflections" }).click();
    await owner.getByRole("listitem").getByRole("link", { name: "Read the drafted title and post" }).waitFor();
    await owner.locator("summary", { hasText: "Morning reflections" }).scrollIntoViewIfNeeded();
    await shot(owner, "draft-dashboard");
    await owner.goto(`${server.url}/admin/shows`);
    await owner.locator("summary", { hasText: "Morning reflections" }).click();
    await owner.getByRole("link", { name: "Read the drafted title and post" }).waitFor();
    await shot(owner, "draft-list");
    await owner.getByRole("link", { name: "Edit show" }).click();
    await owner.getByRole("listitem").getByRole("link", { name: "Read the drafted title and post" }).waitFor();
    await owner.waitForTimeout(800);
    await shot(owner, "show-page");
    await owner.goto(episodeUrl);
    await owner.getByRole("link", { name: "Open the draft" }).waitFor();
    await owner.goto(episodeUrl.replace("/episode/", "/admin/episode/"));
    await owner.getByRole("link", { name: "Read the draft" }).waitFor();
    await shot(owner, "draft-episode");
    await owner.getByRole("link", { name: "Read the draft" }).click();
    await owner.getByRole("button", { name: /#gratitude/ }).waitFor();
    assert.equal(await owner.getByRole("button", { name: /#/, pressed: true }).count(), 5);
    await owner.getByText("1.2M views").waitFor();
    // Nothing changes for listeners until the owner uses it.
    assert.equal((await (await fetch(episodeUrl.replace("/episode/", "/api/episodes/"))).json()).summary, "");
    await owner.getByLabel("Title").fill("Starting with gratitude");
    await owner.getByLabel("Description").fill("Three small habits. None take more than a minute.");
    await owner.getByRole("button", { name: /#morning/ }).click();
    await owner.getByText(/You have chosen 6/).waitFor();
    await owner.getByRole("button", { name: /#morning/ }).click();
    await shot(owner, "post");
    await looks(owner, "post");
    await owner.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await owner.getByRole("button", { name: "Copy the post" }).click();
    await owner.getByText("Copied").waitFor();
    const post = await owner.evaluate(() => navigator.clipboard.readText());
    assert.match(post, /^Starting with gratitude\n\nThree small habits/);
    assert.ok(post.includes(episodeUrl) && post.includes("#gratitude") && !post.includes("#morning"));
    await owner.getByRole("button", { name: "Use on the episode" }).click();
    await owner.getByText(/^Saved on the episode/).waitFor();
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("heading", { name: "Dashboard" }).waitFor();
    assert.equal(await owner.getByText("Titles and posts to check").count(), 0);
  });

  await step("the owner drafts chapters, corrects them and approves them", async () => {
    await owner.goto(episodeUrl.replace("/episode/", "/admin/episode/"));
    await owner.getByRole("button", { name: "Draft the chapters" }).click();
    await owner.getByText(/finding the chapters/).waitFor();
    assert.equal((await fetch(`${server.url}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`)).status, 200);
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("heading", { name: "Chapters to check" }).waitFor();
    await owner.goto(episodeUrl);
    await owner.getByRole("link", { name: "Check the chapters" }).click();
    await owner.getByLabel("Start of chapter 3").waitFor();
    assert.deepEqual(await owner.getByLabel(/^Start of chapter/).evaluateAll((boxes) => boxes.map((box) => box.value)), ["0:00", "5:00", "10:00"]);
    await owner.getByLabel("Name of chapter 1").fill("Bismillah and welcome");
    await owner.getByRole("button", { name: "Play from 5:00" }).click();
    await owner.waitForFunction(() => document.querySelector("audio").currentTime > 300);
    await owner.evaluate(() => { const audio = document.querySelector("audio"); audio.pause(); audio.currentTime = 450; });
    // It goes in where the audio is, between the two around it.
    await owner.getByRole("button", { name: "Add a chapter at 7:30" }).click();
    // The new box is ready to type in, without a tap.
    await owner.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Name of chapter 3");
    await owner.keyboard.type("A story");
    assert.equal(await owner.getByLabel("Name of chapter 3").inputValue(), "A story");
    await owner.getByLabel("Start of chapter 3").fill("half past");
    await owner.getByRole("button", { name: "Approve and show" }).click();
    await owner.getByText(/isn't a time/).waitFor();
    await owner.getByLabel("Start of chapter 3").fill("8:00");
    await shot(owner, "chapters-edit");
    await looks(owner, "chapters-edit");
    await owner.getByRole("button", { name: "Save for later" }).click();
    await owner.getByText("Saved. Listeners don't see these changes yet.").waitFor();
    assert.equal((await (await fetch(episodeUrl.replace("/episode/", "/api/episodes/"))).json()).hasChapters, false);
    await owner.getByRole("button", { name: "Approve and show" }).click();
    await owner.getByText("Listeners can now see these chapters.").waitFor();
  });

  const listener = await visitor("listener");
  await step("a visitor can read about the episode but must sign up to play it", async () => {
    await listener.goto(server.url);
    await listener.getByRole("heading", { name: "Latest" }).waitFor();
    await shot(listener, "home-visitor");
    await looks(listener, "home-visitor");
    // What WhatsApp and other apps read when someone shares the link.
    const shared = await (await fetch(episodeUrl)).text();
    assert.match(shared, /<title>Starting with gratitude · /);
    assert.match(shared, /property="og:description" content="Three short habits that help you begin the day with thanks."/);
    assert.match(shared, /property="og:image" content="[^"]+\/api\/pictures\//);
    await listener.goto(`${episodeUrl}?from=newsletter`);
    await listener.getByRole("button", { name: "Join free" }).waitFor();
    await shot(listener, "shared-page");
    await listener.getByRole("button", { name: "Play", exact: true }).click();
    await listener.getByRole("heading", { name: "Sign in to listen" }).waitFor();
    await shot(listener, "sign-in");
    await signIn(listener, "ada@example.com");
    await listener.getByLabel(/What should we call you/).fill("Ada");
    await listener.getByRole("button", { name: "Gratitude" }).click();
    await shot(listener, "join");
    await listener.getByLabel(/Email me about new episodes/).check();
    await listener.getByRole("button", { name: "Continue" }).click();
    await listener.waitForURL(episodeUrl);
  });

  await step("the listener shares an episode", async () => {
    assert.equal(await listener.getByRole("button", { name: "Join free" }).count(), 0);
    await listener.evaluate(() => { navigator.share = async (what) => { window.shared = what; }; });
    await listener.getByRole("button", { name: "Share" }).click();
    const what = await listener.evaluate(() => window.shared);
    assert.equal(what.url, `${episodeUrl}?from=share`);
    assert.match(what.text, /Starting with gratitude[^]+begin the day with thanks/);
  });

  await step("Play on a notification opens the episode and starts it", async () => {
    await listener.goto(`${episodeUrl}?play=1`);
    await listener.getByRole("article").getByRole("button", { name: "Pause" }).waitFor();
    assert.equal(listener.url(), episodeUrl);
    await listener.getByRole("article").getByRole("button", { name: "Pause" }).click();
    await listener.goto(episodeUrl);
  });

  const position = () => listener.evaluate(() => navigator.mediaSession.metadata?.title).then(() => listener.getByRole("slider", { name: "Position" }).evaluate((slider) => Number(slider.value)));
  await step("the listener plays, skips, changes speed and saves", async () => {
    await listener.getByRole("button", { name: "Save for later" }).click();
    await listener.getByRole("button", { name: "Saved for later" }).waitFor();
    await listener.getByRole("article").getByRole("button", { name: "Play", exact: true }).click();
    await listener.getByRole("article").getByRole("button", { name: "Pause" }).waitFor();
    await shot(listener, "episode");
    await listener.getByRole("button", { name: /^Open player/ }).click();
    for (let i = 0; i < 4; i++) await listener.getByRole("button", { name: "Forward 30 seconds" }).click();
    await listener.waitForTimeout(1500);
    assert.ok((await position()) >= 120);
    await listener.getByRole("button", { name: /^Speed 1 times/ }).click();
    await listener.getByRole("button", { name: /^Speed 1.25 times/ }).waitFor();
    await shot(listener, "player");
    await looks(listener, "player");
    assert.equal(await listener.evaluate(() => navigator.mediaSession.metadata?.title), "Starting with gratitude");
    assert.match(await listener.evaluate(() => navigator.mediaSession.metadata?.artwork[0]?.src), /\/api\/pictures\//);
    await listener.getByRole("dialog").getByRole("button", { name: "Pause" }).click();
  });

  await step("captions follow the voice, and a tap on a line jumps to it", async () => {
    const sheet = listener.getByRole("dialog", { name: "Now playing" });
    const speaking = () => listener.evaluate(() => ({ at: document.querySelector(".player-sheet .track input").valueAsNumber, word: document.querySelector(".captions .now")?.textContent.trim(), line: document.querySelector(".captions").textContent.trim() }));
    await sheet.getByRole("button", { name: "Transcript" }).click();
    // The start, the middle and the end. The line's number says where the voice is.
    for (const line of [2, 91, 178]) {
      await sheet.getByLabel("Search the words").fill(`line ${line} `);
      await sheet.getByRole("listitem").getByRole("button").first().click();
      await listener.waitForTimeout(300);
      const now = await speaking();
      assert.ok(now.line.includes(`line ${line} `), JSON.stringify(now));
      assert.equal(now.at, (line - 1) * 5);
      assert.equal(now.word, "This");
    }
    await sheet.getByLabel("Search the words").fill("PATIENCE");
    await sheet.getByText("60 lines").waitFor();
    await sheet.getByLabel("Search the words").fill("العالمين");
    await sheet.getByText("30 lines").waitFor();
    await sheet.getByRole("listitem").getByRole("button").nth(4).click();
    await sheet.getByLabel("Search the words").fill("");
    await listener.waitForTimeout(600);
    assert.equal(await sheet.locator("[aria-current]").evaluate((row) => { const [list, own] = [row.parentElement.getBoundingClientRect(), row.getBoundingClientRect()]; return own.top >= list.top && own.bottom <= list.bottom; }), true);
    await shot(listener, "captions-arabic");
    await sheet.getByRole("listitem").getByRole("button").nth(23).click();
    // While it plays, the word being said moves by itself.
    await sheet.getByRole("button", { name: "Play", exact: true }).click();
    const words = new Set();
    for (let i = 0; i < 12; i++) { words.add((await speaking()).word); await listener.waitForTimeout(150); }
    assert.ok(words.size >= 3, [...words].join());
    await sheet.getByRole("button", { name: "Pause" }).click();
    await looks(listener, "captions");
    await sheet.getByRole("button", { name: "Transcript" }).click();
    await shot(listener, "captions");
    await sheet.getByRole("button", { name: "Captions" }).click();
    assert.equal(await sheet.locator(".captions").count(), 0);
    await sheet.getByRole("button", { name: "Captions" }).click();
  });

  await step("a tap on a chapter jumps to it, in the player and on the episode's page", async () => {
    const sheet = listener.getByRole("dialog", { name: "Now playing" });
    const at = () => sheet.locator(".track input").evaluate((slider) => slider.valueAsNumber);
    await sheet.getByRole("button", { name: "Chapters" }).click();
    assert.deepEqual(await sheet.locator(".chapter-list li").allTextContents(), ["0:00Bismillah and welcome", "5:00Why gratitude matters", "8:00A story", "10:00Three habits for the morning"]);
    await sheet.getByRole("button", { name: /A story/ }).click();
    assert.equal(await at(), 480);
    assert.equal(await sheet.locator(".chapter-now").textContent(), "A story");
    assert.match(await sheet.locator(".chapter-list [aria-current]").textContent(), /A story/);
    await shot(listener, "chapters");
    await looks(listener, "chapters");
    // The other list takes its place, so the player never fills up.
    await sheet.getByRole("button", { name: "Transcript" }).click();
    assert.equal(await sheet.locator(".chapter-list").count(), 0);
    await sheet.getByRole("button", { name: "Transcript" }).click();
    await sheet.getByRole("button", { name: "Close player" }).click();
    await listener.goto(episodeUrl);
    await unfold(listener, "Chapters");
    await shot(listener, "chapters-page");
    await listener.getByRole("button", { name: /Why gratitude matters/ }).click();
    await listener.getByRole("button", { name: /^Open player/ }).click();
    await listener.waitForFunction(() => document.querySelector(".player-sheet .track input").valueAsNumber >= 300);
    assert.ok(await at() < 330);
    // Back to where the captions left off, which is the place kept later.
    await sheet.getByRole("button", { name: "Transcript" }).click();
    await sheet.getByRole("listitem").getByRole("button").nth(23).click();
    await sheet.getByRole("button", { name: "Transcript" }).click();
    await sheet.getByRole("button", { name: "Pause" }).click();
  });

  await step("the listener favourites, and sets a time to listen", async () => {
    const sheet = listener.getByRole("dialog", { name: "Now playing" });
    await sheet.getByRole("button", { name: "Favourite" }).click();
    assert.equal(await sheet.getByRole("button", { name: "Reflect", exact: true }).count(), 0); // Not until payments.
    await sheet.getByRole("button", { name: "Close player" }).click();
    await listener.getByRole("button", { name: "Favourited" }).waitFor();
    await listener.getByRole("button", { name: "Set a time", exact: true }).click();
    const times = listener.getByRole("dialog", { name: "Set a time to listen" });
    await times.getByRole("button", { name: "On my way to work" }).click();
    assert.equal(await times.getByLabel("Time").inputValue(), "08:00");
    await looks(listener, "set-time");
    await times.getByRole("button", { name: "Set this time" }).click();
    await times.getByText(/We'll email you/).waitFor();
    await times.getByRole("button", { name: "Done" }).click();
    await listener.getByRole("button", { name: /^(Today|\w{3}), 8:00 AM$/ }).click();
    // The same one, on chosen days instead.
    assert.equal(await times.getByRole("button", { name: "On my way to work" }).getAttribute("aria-pressed"), "true");
    await times.getByRole("button", { name: "Choose days" }).click();
    assert.ok(await times.getByRole("button", { name: "Set this time" }).isDisabled());
    await times.getByRole("button", { name: "Monday", exact: true }).click();
    await times.getByRole("button", { name: "Thursday" }).click();
    await times.getByLabel("Time").fill("07:30");
    await looks(listener, "set-days");
    await times.getByRole("button", { name: "Set this time" }).click();
    await times.getByText("Mon, Thu at 7:30 AM").waitFor();
    await times.getByText("It will be waiting at the top of your home page.").waitFor();
    await looks(listener, "time-set");
    await times.getByRole("button", { name: "Done" }).click();
    await listener.getByRole("link", { name: "Home", exact: true }).click();
    await listener.getByRole("heading", { name: "Next on your listening plan" }).waitFor();
    await listener.getByRole("button", { name: /, 7:30 AM: Starting with gratitude/ }).first().waitFor();
    await looks(listener, "home-plan");
    await listener.getByRole("link", { name: "Library" }).click();
    await listener.getByRole("button", { name: "Change the time for Starting with gratitude" }).waitFor();
    await shot(listener, "library");
    await looks(listener, "library");
  });

  await step("the owner tries reflections while it plays", async () => {
    await owner.goto(episodeUrl);
    await owner.getByRole("article").getByRole("button", { name: "Play", exact: true }).click();
    await owner.getByRole("article").getByRole("button", { name: "Pause" }).waitFor();
    await owner.getByRole("button", { name: /^Open player/ }).click();
    const sheet = owner.getByRole("dialog", { name: "Now playing" });
    await sheet.getByRole("button", { name: "Reflect", exact: true }).click();
    await sheet.getByRole("button", { name: "Quote what was said" }).click();
    assert.match(await sheet.getByLabel("Your reflection").inputValue(), /^“(Bismillah\. )?This is line/);
    await sheet.getByLabel("Your reflection").fill("Gratitude first, then the day.");
    await shot(owner, "reflect");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await sheet.getByLabel("Your reflection").waitFor({ state: "detached" });
    await sheet.getByRole("button", { name: "1 reflection" }).waitFor();
    await sheet.getByRole("button", { name: "Pause" }).waitFor(); // Writing never stopped the audio.
    await sheet.getByRole("button", { name: "Pause" }).click();
    await sheet.getByRole("button", { name: "Close player" }).click();
    await owner.getByRole("link", { name: "Home" }).click();
    await owner.getByRole("navigation", { name: "Main page" }).getByRole("link", { name: "Reflections" }).click();
    const page = owner.getByRole("main");
    await page.getByLabel("Search your reflections").fill("nothing like this");
    await page.getByText("Nothing matches that.").waitFor();
    await page.getByLabel("Search your reflections").fill("GRATITUDE FIRST");
    await page.getByText("Gratitude first, then the day.").waitFor();
    await shot(owner, "reflections");
    // Tapping the time plays that moment, and the player keeps the episode's list folded until asked.
    await page.getByRole("button", { name: /^Play from/ }).click();
    await owner.getByRole("button", { name: /^Open player/ }).click();
    await sheet.getByRole("button", { name: "Pause" }).waitFor();
    assert.equal(await sheet.getByText("Gratitude first, then the day.").count(), 0);
    await sheet.getByRole("button", { name: "1 reflection" }).click();
    await sheet.getByText("Gratitude first, then the day.").waitFor();
    await owner.waitForTimeout(300);
    await shot(owner, "reflections-in-player");
    await sheet.getByRole("button", { name: "Pause" }).click();
    await sheet.getByRole("button", { name: "Close player" }).click();
  });

  await step("the listener sends feedback", async () => {
    await listener.goto(`${server.url}/feedback`);
    await listener.getByRole("textbox").fill("More like this, please.");
    await listener.getByRole("button", { name: "Send" }).click();
    await listener.getByRole("heading", { name: "Thank you" }).waitFor();
  });

  await step("the place is kept after closing the app", async () => {
    await listener.waitForTimeout(500);
    await listener.goto(server.url);
    await listener.getByRole("heading", { name: "Keep listening" }).waitFor();
    await listener.getByText("Assalamu Alaykoum, Ada").waitFor();
    await shot(listener, "home-listener");
    assert.deepEqual(await listener.getByRole("navigation", { name: "Main", exact: true }).getByRole("link").allTextContents(), ["Home", "Library", "Tools", "You"]);
    assert.equal(await listener.getByRole("navigation", { name: "Main page" }).count(), 0); // No tab for reflections.
    await listener.getByRole("button", { name: "Play Starting with gratitude" }).first().click();
    await listener.getByRole("button", { name: /^Open player/ }).click();
    await listener.waitForTimeout(1500);
    const at = await position();
    assert.ok(at >= 120 && at < 135, `resumed at ${at} seconds`);
    await listener.getByRole("dialog").getByRole("button", { name: "Pause" }).click();
    await listener.getByRole("button", { name: "Close player" }).click();
  });

  await step("the library, account and privacy pages open", async () => {
    await listener.getByRole("link", { name: "Library" }).click();
    await listener.getByRole("heading", { name: "Last listened" }).waitFor();
    await listener.getByRole("link", { name: "You", exact: true }).click();
    await looks(listener, "you-folded");
    await unfold(listener, "Emails and privacy");
    assert.ok(await listener.getByLabel(/Email me about new episodes/).isChecked());
    await shot(listener, "account");
    await looks(listener, "you");
    await listener.getByRole("link", { name: "Privacy notice" }).click();
    await listener.getByRole("heading", { name: "What we collect" }).waitFor();
  });

  await step("a listener can't open the owner's pages", async () => {
    await listener.goto(`${server.url}/admin/stats`);
    await listener.getByRole("heading", { name: "That page isn't here" }).waitFor();
  });

  await step("the app opens without a connection", async () => {
    await listener.evaluate(() => navigator.serviceWorker.ready);
    await listener.reload();
    await listener.context().setOffline(true);
    await listener.goto(server.url);
    await listener.getByText("You seem to be offline").waitFor();
    await listener.context().setOffline(false);
  });

  await step("the owner adds a dhikr, and the listener repeats it its usual number of times", async () => {
    await owner.goto(`${server.url}/admin/shows`);
    await owner.getByLabel("New show title").fill("Daily Adhkar");
    await owner.getByRole("button", { name: "Create show" }).click();
    await owner.getByLabel("Listeners can see this show").check();
    await owner.getByLabel(/Put this show in the Dhikr tab/).check();
    await owner.getByRole("button", { name: "Save show" }).click();
    await owner.getByText("Saved.", { exact: true }).waitFor();
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("link", { name: "Add an episode" }).click();
    await owner.getByRole("combobox", { name: /^Show/ }).selectOption("Daily Adhkar");
    await owner.getByLabel("Episode title").fill("Subhan Allah");
    await owner.getByRole("button", { name: "Next" }).click();
    await unfold(owner, "More options");
    await owner.getByLabel("Usual count").fill("4");
    await owner.getByLabel(/^Audio/).setInputFiles(short);
    await owner.getByText("Audio uploaded.").waitFor();
    await owner.getByRole("button", { name: "Publish" }).click();
    await owner.getByText(/^Saved\. Live since/).waitFor();

    await listener.goto(server.url);
    await listener.getByRole("navigation", { name: "Main page" }).getByRole("link", { name: "Dhikr" }).click();
    await listener.getByRole("heading", { name: "Daily Adhkar" }).waitFor();
    await shot(listener, "dhikr");
    let fetched = 0;
    listener.context().on("request", (request) => { if (request.serviceWorker() && request.url().includes("/api/audio/")) fetched += 1; });
    await listener.getByRole("button", { name: "Play Subhan Allah" }).click();
    await listener.getByRole("button", { name: /^Open player/ }).click();
    const sheet = listener.getByRole("dialog", { name: "Now playing" });
    await sheet.getByRole("button", { name: "Repeat: 2 of 4" }).waitFor();
    const before = fetched;
    await sheet.getByRole("button", { name: "Repeat: 4 of 4" }).waitFor();
    await shot(listener, "repeating");
    await sheet.getByRole("button", { name: "Play again" }).waitFor();
    assert.equal(fetched, before, "each round after the first should come from the phone");
    console.log(`  audio requests in all: ${fetched}`);
    await sheet.getByRole("button", { name: /^Repeat/ }).click();
    await shot(listener, "repeat-choices");
    await sheet.getByLabel("Your own number").fill("2");
    await sheet.getByRole("button", { name: "Set", exact: true }).click();
    await sheet.getByRole("button", { name: "Play again" }).click();
    await sheet.getByRole("button", { name: "Repeat: 2 of 2" }).waitFor();
    await sheet.getByRole("button", { name: "Play again" }).waitFor();
    await sheet.getByRole("button", { name: "Stop" }).click();
    assert.equal(await listener.evaluate(() => caches.has("repeats-v1")), false);
  });

  await step("the owner sees the listen, live and after the nightly job", async () => {
    await owner.getByRole("link", { name: /^Manage/ }).click();
    await owner.getByRole("link", { name: "Read feedback" }).click();
    await owner.getByText("More like this, please.").waitFor();
    await owner.goto(`${server.url}/admin/shows`);
    await owner.getByRole("button", { name: "Preview upgrade pop-up" }).click();
    await looks(owner, "upgrade");
    await owner.getByRole("button", { name: "Not now" }).click();
    await owner.getByRole("link", { name: "Listening", exact: true }).click();
    await owner.getByText("Plays today", { exact: true }).waitFor();
    assert.equal(await owner.locator(".figures dd").first().textContent(), "7");
    // Run the nightly job as if it were tomorrow, so today's listening is included.
    const tomorrow = Date.now() + 86_400_000;
    const ran = await fetch(`${server.url}/cdn-cgi/handler/scheduled?cron=10+8+*+*+*&time=${tomorrow}`);
    assert.equal(await ran.text(), "ok");
    await owner.reload();
    await owner.getByText("Agreed to emails", { exact: true }).waitFor();
    await owner.getByRole("rowheader", { name: /Starting with gratitude/ }).waitFor();
    await shot(owner, "stats");
  });

  await step("modes are offered but never switched, and members choose fonts", async () => {
    // Nine at night in Edmonton, on a phone set to light.
    const night = new Date("2026-12-26T04:00:00Z");
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: "light", timezoneId: "America/Edmonton", storageState: await owner.context().storageState() });
    const page = await context.newPage();
    page.on("pageerror", (error) => problems.push(String(error)));
    page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
    const fonts = [];
    page.on("request", (request) => request.url().endsWith(".woff2") && fonts.push(request.url()));
    await page.clock.setFixedTime(night);
    const mode = () => page.evaluate(() => document.documentElement.dataset.mode);
    const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const light = "rgb(213, 216, 205)";

    // Everyone starts with the brand's own look. Following the phone is a choice.
    await page.goto(server.url);
    assert.equal(await mode(), "night");
    await page.evaluate(() => localStorage.setItem("mode", "device"));
    await page.goto(server.url);
    await page.getByText("Night is here. Try night mode?").waitFor();
    assert.equal(await mode(), "day");
    assert.equal(await ground(), light);
    await shot(page, "mode-offer");
    await page.getByRole("button", { name: "Not now" }).click();
    await page.reload();
    await page.getByRole("navigation", { name: "Main page" }).waitFor();
    assert.equal(await page.getByText("Night is here. Try night mode?").count(), 0);

    await page.getByRole("link", { name: "Reflections", exact: true }).click();
    await page.getByText("Try reading mode").waitFor();
    assert.equal(await mode(), "day");
    await page.getByRole("button", { name: "Switch" }).click();
    assert.equal(await mode(), "read");
    assert.equal(await ground(), "rgb(242, 223, 187)");
    assert.equal(await page.locator("h1").evaluate((heading) => getComputedStyle(heading.ownerDocument.body).fontSize), "18.5px");
    await page.waitForTimeout(500); // The colours fade across.
    await readable(page, "reading");
    await shot(page, "reading");

    assert.ok(fonts.length > 0 && fonts.every((url) => /rubik|figtree|oxanium/.test(url)), fonts.join());
    await page.getByRole("link", { name: "Your look" }).click();
    await page.getByRole("button", { name: "Baloo and Nunito" }).click();
    await page.locator('button[aria-pressed="true"]', { hasText: "Baloo and Nunito" }).waitFor();
    await page.waitForFunction(() => document.fonts.check('16px "Baloo Bhaijaan 2 Variable"') && document.fonts.check('16px "Nunito Variable"'));
    await shot(page, "look");
    await page.waitForTimeout(1500);
    await readable(page, "look");
    await page.reload();
    await page.locator('button[aria-pressed="true"]', { hasText: "Baloo and Nunito" }).waitFor();
    assert.equal(await mode(), "read");
    assert.ok(fonts.some((url) => /baloo/.test(url)) && fonts.some((url) => /nunito/.test(url)), fonts.join());
    await page.evaluate(() => { document.querySelector("h1").textContent = "فيضة"; });
    await page.waitForFunction(() => [...document.fonts].some((font) => font.family.includes("Amiri") && font.status === "loaded"));

    await page.getByRole("checkbox", { name: /Moving background/ }).uncheck();
    await page.reload();
    assert.ok(!(await page.getByRole("checkbox", { name: /Moving background/ }).isChecked()));
    await page.getByRole("checkbox", { name: /Moving background/ }).check();

    await page.getByRole("button", { name: /Automatic/ }).click();
    assert.equal(await mode(), "night");
    assert.equal(await ground(), "rgb(40, 50, 43)");
    assert.equal(await page.locator('meta[name="theme-color"]').first().getAttribute("content"), "rgb(40, 50, 43)");
    await shot(page, "look-night");
    await page.clock.setFixedTime(new Date("2026-12-26T19:00:00Z"));
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.mode === "day");
    assert.equal(await ground(), light);
    await page.getByRole("button", { name: "Standard" }).click();
    await page.waitForFunction(() => !document.documentElement.style.getPropertyValue("--body"));
    await context.close();
  });

  await step("the owner gives the listener access by email, then removes it", async () => {
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("link", { name: "Access", exact: true }).click();
    const give = async (find, until) => {
      await owner.goto(`${server.url}/admin/access`);
      await owner.getByRole("link", { name: "Give access" }).click();
      await owner.getByLabel("Find by name, email or tag").fill(find);
      await owner.getByRole("button", { name: /^Add new@/ }).or(owner.locator(".ticks").getByRole("checkbox")).first().click();
      await owner.getByText("1 chosen").waitFor();
      await owner.getByLabel("Whole level").selectOption("member");
      if (until) await owner.getByLabel("Last day").fill(until);
      await shot(owner, "access-give");
      await owner.getByRole("button", { name: "Continue" }).click();
      await owner.getByText("Give access to 1 person?").waitFor();
      await owner.getByRole("button", { name: "Give access" }).click();
      await owner.getByRole("heading", { name: "Access you've given" }).waitFor();
    };
    await give("new@example.com");
    await owner.getByText("Hasn't joined yet").waitFor();
    await listener.goto(`${server.url}/account`);
    const email = await listener.locator("main strong").first().textContent();
    assert.equal(await listener.getByRole("heading", { name: "Fonts" }).count(), 0);
    await give(email, "2030-01-31");
    await owner.getByText(/until .*2030/).waitFor();
    await shot(owner, "access");
    await listener.reload();
    await listener.getByText(/given Member access until .*2030/).waitFor();
    await listener.getByRole("heading", { name: "Fonts" }).waitFor();
    await shot(listener, "access-listener");
    await owner.getByRole("button", { name: "Remove Ada" }).click();
    await owner.getByRole("button", { name: "Remove access" }).click();
    await owner.getByText("no longer has this access").waitFor();
    await listener.reload();
    await listener.getByRole("heading", { name: "Your look" }).waitFor();
    assert.equal(await listener.getByRole("heading", { name: "Fonts" }).count(), 0);
  });

  await step("a listener turns on notifications, and the owner writes one for later", async () => {
    // This browser can't reach a real delivery company, so it is given a made-up address that nothing is ever sent to.
    await listener.addInitScript(() => {
      const keys = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
      const phone = { endpoint: "https://fcm.googleapis.com/e2e", toJSON: () => ({ endpoint: phone.endpoint, keys }), unsubscribe: async () => true };
      let current = null;
      PushManager.prototype.getSubscription = async () => current;
      PushManager.prototype.subscribe = async () => (current = phone);
      let permission = localStorage.getItem("e2e-permission") ?? "default";
      Object.defineProperty(Notification, "permission", { get: () => permission });
      Notification.requestPermission = async () => { localStorage.setItem("e2e-permission", "granted"); return (permission = "granted"); };
    });
    await listener.goto(server.url);
    const offer = listener.getByLabel("Notifications", { exact: true });
    const lookOffer = listener.getByLabel("Suggestion");
    await offer.or(lookOffer).first().waitFor();
    if (await lookOffer.count()) await lookOffer.getByRole("button", { name: "Not now" }).click();
    await offer.getByRole("link", { name: "See how it works" }).click();
    await listener.getByRole("button", { name: "Turn on notifications" }).waitFor();
    await shot(listener, "notifications-ask");
    await listener.getByRole("button", { name: "Turn on notifications" }).click();
    await listener.getByText("Tell me about").waitFor();
    await listener.waitForFunction(() => [...document.querySelectorAll("fieldset input")].map((box) => box.checked).join() === "true,true,false,false");
    await shot(listener, "notifications-on");
    await listener.getByText("Nothing comes between 10 PM and 6 AM your time").waitFor();

    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("link", { name: "Send a notification" }).click();
    await owner.getByLabel("Title").fill("New: Starting with gratitude");
    await owner.getByRole("textbox", { name: "Message" }).fill("Three small habits for your morning.");
    await owner.getByLabel("A tap opens").selectOption({ label: "Starting with gratitude" });
    await owner.getByLabel("When").selectOption("later");
    await owner.getByLabel("Date and time").fill("2027-06-01T09:00");
    await owner.getByRole("button", { name: "Continue" }).click();
    await owner.getByText("It would reach 1 person today").waitFor();
    await shot(owner, "notification-compose");
    await owner.getByRole("button", { name: "Schedule it" }).click();
    await owner.getByText(/^Goes out/).waitFor();
    await owner.getByRole("button", { name: "Stop New: Starting with gratitude" }).click();
    await owner.getByText("Stopped before it was sent").waitFor();
  });

  await step("a notification shows with the app closed, and opens the right page when tapped", async () => {
    const context = await browser.newContext();
    await context.grantPermissions(["notifications"], { origin: server.url });
    const page = await context.newPage();
    await page.goto(server.url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    const cdp = await context.newCDPSession(page);
    const registered = new Promise((resolve) => cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId)));
    await cdp.send("ServiceWorker.enable");
    const notice = { web_push: 8030, notification: { title: "Assalamu alaikum", body: "A new series starts today.", navigate: `${episodeUrl}?n=abc` } };
    await cdp.send("ServiceWorker.deliverPushMessage", { origin: server.url, registrationId: await registered, data: JSON.stringify(notice) });
    const shown = await page.evaluate(async () => {
      const worker = await navigator.serviceWorker.ready;
      for (let tries = 0; tries < 100; tries++) {
        const [first] = await worker.getNotifications();
        if (first) return { title: first.title, body: first.body, data: first.data };
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    });
    assert.deepEqual(shown, { title: notice.notification.title, body: notice.notification.body, data: notice.notification.navigate });
    const counted = page.waitForRequest(/\/api\/opened\/abc$/);
    await page.goto(notice.notification.navigate);
    await counted;
    assert.equal(page.url(), episodeUrl);
    await context.close();
  });

  await step("a listener asks a question, and the owner replies in the app", async () => {
    await listener.goto(server.url);
    await listener.getByRole("link", { name: "Ask a question" }).click();
    await listener.getByLabel("Your question").fill("When is the next episode?");
    await listener.getByLabel(/^My question can help others/).check();
    await listener.getByRole("button", { name: "Send" }).click();
    await listener.getByText("When is the next episode?").waitFor();
    await owner.goto(`${server.url}/admin`);
    await owner.getByText("1 question needs a reply").waitFor();
    await shot(owner, "owner-new");
    await owner.getByText("1 question needs a reply").click();
    await owner.getByText("Needs a reply", { exact: true }).waitFor();
    await owner.getByRole("link", { name: "Ada" }).click();
    await owner.getByRole("button", { name: /coming soon/ }).click();
    await shot(owner, "owner-reply");
    await owner.getByRole("button", { name: "Send reply" }).click();
    await owner.getByText(/^From you ·/).waitFor();
    await listener.goto(server.url);
    await listener.getByRole("link", { name: "Open it" }).click();
    await listener.getByText(/coming soon/).waitFor();
    await shot(listener, "listener-reply");
    await listener.getByRole("link", { name: "Home" }).click();
    await listener.getByRole("link", { name: "Ask a question" }).waitFor();
  });

  await step("the owner records a voice message, listens back and sends it", async () => {
    const record = async (area) => {
      await area.getByRole("button", { name: "Start recording" }).click();
      await area.getByText("Recording. Tap to stop.").waitFor();
      await owner.waitForTimeout(2500);
    };
    const stop = async (area) => {
      await area.getByRole("button", { name: "Stop recording" }).click();
      await area.getByText("Listen before you send").waitFor();
    };
    await owner.goto(`${server.url}/admin/voice`);
    await owner.getByRole("heading", { name: "Voice messages" }).waitFor();
    const many = owner.locator(".recorder").nth(1);
    await owner.getByRole("checkbox", { name: /Ada/ }).check();
    await record(many);
    await shot(owner, "voice-recording");
    await stop(many);
    await many.getByRole("button", { name: "Delete" }).click();
    await record(many);
    await stop(many);
    await many.getByRole("button", { name: "Record again" }).click();
    await many.getByText("Recording. Tap to stop.").waitFor();
    await owner.waitForTimeout(2500);
    await stop(many);
    await many.locator("audio").evaluate((sound) => sound.play());
    await many.scrollIntoViewIfNeeded();
    await shot(owner, "voice-ready");
    await many.getByRole("button", { name: "Send to 1 person" }).click();
    await owner.getByText("Sent to 1 person.").waitFor();
    const welcome = owner.locator(".recorder").first();
    await record(welcome);
    await stop(welcome);
    await welcome.getByRole("button", { name: "Use as welcome" }).click();
    await owner.getByLabel("Send it to new listeners").waitFor();

    await listener.goto(server.url);
    await listener.getByRole("link", { name: "Open it" }).click();
    await listener.getByRole("heading", { name: "For you" }).waitFor();
    const sound = listener.locator(".voice audio").first();
    await sound.evaluate((one) => one.play());
    await listener.waitForFunction(() => document.querySelector(".voice audio").currentTime > 0.3);
    await shot(listener, "voice-listener");
    await owner.reload();
    await owner.getByText(/1 person · 1 played it/).waitFor();
  });

  await step("the owner finds a listener in the members list", async () => {
    await listener.goto(`${server.url}/account`);
    const email = await listener.locator("main strong").first().textContent();
    await owner.goto(`${server.url}/admin`);
    await owner.getByText("Finished most").waitFor();
    await shot(owner, "dashboard");
    await looks(owner, "dashboard");
    await owner.getByRole("link", { name: "Members", exact: true }).click();
    await owner.getByLabel("Find by name, email or tag").fill(email.toUpperCase());
    await owner.getByText("1 person", { exact: true }).waitFor();
    await owner.getByText(/Last listened/).waitFor();
    await shot(owner, "members");
    await looks(owner, "members");
  });

  await step("a free episode says when it becomes one for members, and suits a mood", async () => {
    await owner.goto(episodeUrl.replace("/episode/", "/admin/episode/"));
    await owner.getByLabel("Who can play it").selectOption("turns");
    await owner.getByRole("button", { name: "Save changes" }).click();
    await owner.getByText("Choose the last free day first.").waitFor();
    const day = new Date(Date.now() + 3 * 86_400_000);
    const typed = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    await owner.getByLabel(/^Last free day/).fill(typed);
    await unfold(owner, "More options");
    await owner.getByRole("button", { name: "Need calm" }).click();
    await looks(owner, "turns-paid");
    await owner.getByRole("button", { name: "Save changes" }).click();
    await owner.getByText(/^Saved.*Free until/).waitFor();
    await owner.reload();
    assert.equal(await owner.getByLabel(/^Last free day/).inputValue(), typed);

    await listener.goto(episodeUrl);
    await listener.getByText(`${day.getDate()} ${day.toLocaleDateString("en", { month: "long" })} ${day.getFullYear()}. After that, it's for members.`).waitFor();
    await looks(listener, "free-until");
    await listener.goto(server.url);
    const calm = listener.getByRole("button", { name: "Need calm" });
    await calm.click();
    await listener.getByText("Chosen because you said: Need calm").waitFor();
    assert.equal(await listener.getByRole("button", { name: "Grateful" }).count(), 0);
    await looks(listener, "moods");
    await calm.click();
    assert.equal(await listener.getByText("Chosen because you said").count(), 0);
  });

  await step("a listener arranges their home page, and it stays that way", async () => {
    const headings = () => listener.getByRole("main").getByRole("heading", { level: 2 }).allTextContents();
    await listener.getByRole("heading", { name: "Latest" }).waitFor();
    assert.ok((await headings()).indexOf("Shows") > (await headings()).indexOf("Latest"));
    await listener.getByRole("link", { name: "Arrange this page" }).click();
    await listener.getByRole("button", { name: "Move Shows up" }).click();
    await listener.getByRole("button", { name: "Hide Your journey" }).click();
    await listener.getByRole("button", { name: "Show Your journey" }).waitFor();
    await looks(listener, "arrange");
    await listener.waitForLoadState("networkidle");
    await listener.goto(server.url);
    await listener.getByRole("heading", { name: "Latest" }).waitFor();
    assert.ok((await headings()).indexOf("Shows") < (await headings()).indexOf("Latest"));
    assert.ok(!(await headings()).includes("Your journey"));
    // Today's Islamic date opens over the page, and closes again.
    await listener.evaluate(() => scrollTo(0, 0));
    await listener.getByRole("button", { name: / AH/ }).click();
    await listener.getByRole("dialog", { name: "Islamic calendar" }).waitFor();
    await looks(listener, "home-glass");
    await listener.keyboard.press("Escape");
    await listener.goto(`${server.url}/arrange`);
    await listener.getByRole("button", { name: "Hide Islamic date" }).waitFor();
    const reset = listener.getByRole("button", { name: "Put it back as it was" });
    await reset.click();
    await reset.waitFor({ state: "detached" });
    await listener.waitForLoadState("networkidle");
  });

  await step("the owner tags someone, and the tag opens a members' episode", async () => {
    const title = "Starting with gratitude";
    await owner.goto(episodeUrl.replace("/episode/", "/admin/episode/"));
    await owner.getByLabel("Who can play it").selectOption("members");
    await owner.getByRole("button", { name: "Save changes" }).click();
    await owner.getByText(/^Saved/).waitFor();
    const allowed = () => listener.evaluate((address) => fetch(address).then(async (response) => { await response.body?.cancel(); return response.status; }), episodeUrl.replace("/episode/", "/api/audio/"));
    assert.equal(await allowed(), 402);

    await owner.goto(`${server.url}/admin/groups/new`);
    await owner.getByLabel("Name").fill("Gratitude course");
    await owner.getByLabel(title).check();
    await owner.getByRole("button", { name: "Save" }).click();
    await owner.getByRole("link", { name: "Gratitude course" }).waitFor();

    await owner.goto(`${server.url}/admin/tags/new`);
    await owner.getByLabel("Name", { exact: true }).or(owner.getByLabel("NameOnly you see this.")).first().fill("Students");
    await owner.getByLabel("Find by name, email or tag").fill("ada");
    await owner.getByRole("checkbox", { name: /Ada/ }).check();
    await owner.getByLabel(/Gratitude course/).check();
    await shot(owner, "tag");
    await owner.getByRole("button", { name: "Continue" }).click();
    await owner.getByText("It opens 1 group for them").waitFor();
    await owner.getByRole("button", { name: "Save tag" }).click();
    await owner.getByText(/1 person · opens Gratitude course/).waitFor();
    assert.equal(await allowed(), 200);
    await listener.goto(server.url);
    await listener.getByRole("heading", { name: "Opened for you" }).waitFor();

    // Members' episodes have the desert behind them, and their buttons turn to sand.
    const isDesert = () => listener.evaluate(() => document.documentElement.hasAttribute("data-storm"));
    assert.equal(await isDesert(), false);
    await listener.getByRole("link", { name: title }).first().click();
    await listener.waitForFunction(() => document.documentElement.hasAttribute("data-storm"));
    await looks(listener, "desert-episode");
    await listener.getByRole("button", { name: "Play", exact: true }).click();
    await listener.waitForTimeout(500);
    await shot(listener, "sand");
    await listener.getByRole("button", { name: /^Open player/ }).click();
    await looks(listener, "desert-player");
    await listener.getByRole("dialog").getByRole("button", { name: "Pause" }).click();
    await listener.getByRole("button", { name: "Close player" }).click();
    await listener.getByRole("link", { name: "Home", exact: true }).click();
    await listener.waitForFunction(() => !document.documentElement.hasAttribute("data-storm"));
    await looks(listener, "home");

    await owner.goto(`${server.url}/admin/segments/new`);
    await owner.getByLabel("Name").fill("Active this month");
    await owner.getByLabel("Listening", { exact: true }).selectOption("active");
    await owner.getByText(/right now/).waitFor();
    await shot(owner, "segment");
    await owner.getByRole("button", { name: "Save", exact: true }).click();
    await owner.getByRole("link", { name: "Active this month" }).waitFor();

    await owner.goto(`${server.url}/admin/members`);
    await owner.getByRole("link", { name: "Ada" }).click();
    await owner.getByRole("button", { name: "Students", pressed: true }).waitFor();
    await shot(owner, "member");
    await owner.getByRole("button", { name: "Students" }).click();
    await owner.getByRole("button", { name: "Students", pressed: false }).waitFor();
    assert.equal(await allowed(), 402);
    problems.splice(0, problems.length, ...problems.filter((line) => !line.includes("402")));
  });

  await step("the listener tags an episode, then finds it by words and by tag", async () => {
    await listener.goto(episodeUrl);
    await listener.getByRole("button", { name: "Add a tag" }).click();
    await listener.getByLabel("Your own tag").fill("Morning walk");
    await listener.getByRole("button", { name: "Add", exact: true }).click();
    await listener.getByRole("button", { name: "Remove tag Morning walk" }).waitFor();
    await shot(listener, "own-tags");
    await listener.goto(server.url);
    await listener.getByRole("link", { name: "Search" }).click();
    const main = listener.getByRole("main");
    await main.getByRole("searchbox").fill("zebra");
    await main.getByRole("heading", { name: "We don't have that yet" }).waitFor();
    await main.getByRole("searchbox").fill("GRATITUDE");
    await main.getByRole("link", { name: "Starting with gratitude" }).waitFor();
    await shot(listener, "search");
    await listener.goto(`${server.url}/library`);
    await main.getByRole("heading", { name: "Last listened" }).waitFor();
    await main.getByRole("button", { name: "Morning walk" }).click();
    await main.getByRole("heading", { name: "Episodes" }).waitFor();
    assert.equal(await main.getByRole("heading", { name: "Last listened" }).count(), 0);
    await shot(listener, "library-tag");
  });

  await step("the Tools tab folds, keeps pins, counts beads, and gives prayer times and the qibla", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: "America/Edmonton", permissions: ["geolocation", "camera", "accelerometer", "gyroscope", "magnetometer"], geolocation: { latitude: 53.5461, longitude: -113.4938 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => problems.push(`daily: ${error.message}`));
    page.on("console", (message) => message.type() === "error" && problems.push(`daily: ${message.text()}`));
    const sent = [];
    page.on("request", (request) => sent.push(request.url() + (request.postData() ?? "")));
    await page.goto(server.url);
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await page.getByRole("link", { name: "Tasbih" }).click();
    await page.getByLabel("Your own number").fill("5");
    await page.getByRole("button", { name: "Set", exact: true }).click();
    const beads = page.getByRole("button", { name: "Count SubhanAllah" });
    for (let i = 0; i < 3; i++) await beads.click();
    await page.getByText("3 of 5").waitFor();
    await page.waitForTimeout(400);
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, "tasbih");
    for (let i = 0; i < 2; i++) await beads.click();
    await page.getByText("1 round complete").waitFor();
    await page.getByRole("button", { name: "Undo one" }).click();
    await page.reload();
    await page.getByText("4 of 5").waitFor();

    await page.goto(`${server.url}/daily/prayer`);
    await page.getByLabel(/nearest large city/).fill("ibad");
    await page.getByRole("button", { name: "Ibadan, Nigeria" }).click();
    await page.getByRole("button", { name: "Change place" }).click();
    await page.getByRole("button", { name: "Use my location" }).click();
    await page.getByText("Your location").waitFor();
    await page.getByText("Fajr").first().waitFor();
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, "prayer");
    await looks(page, "prayer");
    await page.getByRole("link", { name: "Tools", exact: true }).first().click();
    await page.getByText(/^Next prayer/).waitFor();
    await looks(page, "tools");
    // A section left open stays open next time, and one that was shut stays shut.
    await unfold(page, "Remembrance");
    await page.getByText("Count with beads").waitFor();
    await page.locator("details.drawer[open] > summary", { hasText: "Next prayer" }).click();
    await page.getByRole("button", { name: "Change what is pinned" }).click();
    const pinSheet = page.getByRole("dialog", { name: "Pinned" });
    assert.ok(await pinSheet.getByLabel("Prayer times").isDisabled()); // Four are pinned already.
    await pinSheet.getByLabel("Date converter").uncheck();
    await pinSheet.getByLabel("Prayer times").check();
    await looks(page, "tools-pin");
    await pinSheet.getByRole("button", { name: "Done" }).click();
    await page.reload();
    await page.getByText("Count with beads").waitFor();
    assert.equal(await page.locator(".strip").count(), 0);
    assert.deepEqual(await page.locator(".pins a").allTextContents(), ["Prayer times", "Qiblah", "Tasbih", "Islamic calendar"]);
    assert.equal(await page.getByRole("img", { name: "For members" }).count(), 0); // Nobody can join yet.
    await page.locator(".pins").getByRole("link", { name: "Prayer times" }).click();
    await page.getByRole("heading", { name: "Prayer times", level: 1 }).waitFor();

    await page.goto(`${server.url}/daily/qibla`);
    await page.getByText("from north, towards the north-east").waitFor();
    await page.getByRole("button", { name: "Use the compass" }).click();
    // A real compass reports many times a second.
    const face = (degrees) => page.evaluate((alpha) => {
      clearInterval(window.turning);
      window.turning = setInterval(() => window.dispatchEvent(Object.assign(new Event("deviceorientationabsolute"), { absolute: true, alpha })), 50);
    }, 360 - degrees);
    await face(300);
    await page.getByText("Turn right").waitFor();
    await face(12); // Edmonton's qibla is about 26 degrees from true north, and its compasses read about 14 too few.
    await page.getByText("You are facing the Qiblah").waitFor();
    await shot(page, "qibla");
    await page.evaluate(() => { clearInterval(window.turning); window.turning = 0; });

    await page.getByRole("button", { name: "See it through your camera" }).click();
    const camera = page.getByRole("dialog", { name: "Qiblah" });
    const hold = (bearing, beta) => page.evaluate(({ alpha, beta }) => {
      clearInterval(window.turning);
      window.turning = setInterval(() => window.dispatchEvent(Object.assign(new Event("deviceorientationabsolute"), { absolute: true, alpha, beta, gamma: 0 })), 16);
    }, { alpha: (360 - bearing) % 360, beta });
    await hold(12, 5);
    await camera.getByText("Hold your phone up in front of you").waitFor();
    await hold(345, 80);
    await camera.getByText("Turn right").waitFor();
    await page.waitForTimeout(1000);
    await shot(page, "qibla-camera-turn");
    await hold(40, 95);
    await camera.getByText("Turn left").waitFor();
    await hold(12, 76);
    await camera.getByText("You are facing the Qiblah").waitFor();
    await page.waitForTimeout(1000);
    await shot(page, "qibla-camera");
    await readable(page, "qibla-camera");
    assert.equal(await camera.locator("video").evaluate((video) => video.videoWidth > 0 && !video.paused), true);
    await page.evaluate(() => { window.track = document.querySelector("dialog.sight video").srcObject.getTracks()[0]; });
    await camera.getByRole("button", { name: "Close the camera" }).click();
    await camera.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => window.track.readyState), "ended", "The camera must go off when it is closed");
    // Someone who says no to the camera still has the compass.
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("No", "NotAllowedError")); });
    await page.getByRole("button", { name: "See it through your camera" }).click();
    await page.getByText("The camera wasn't allowed.").waitFor();
    assert.deepEqual(sent.filter((what) => /53\.5|113\.4/.test(what)), [], "The place must never leave the device");
    await context.close();
  });

  await step("owner shares a note and a PDF, and the listener reads both", async () => {
    // A two-page book, made by the browser itself.
    const book = `${shots}book.pdf`;
    const maker = await browser.newPage();
    await maker.setContent('<div dir="rtl" lang="ar" style="font-size:48px;text-align:center;break-after:page">أذكار الصباح<br>سبحان الله وبحمده</div><div style="font-size:40px">Page two</div>');
    await maker.pdf({ path: book });
    await maker.close();

    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("link", { name: "Share something" }).click();
    await owner.getByLabel(/^PDF:/).check();
    await owner.getByLabel("Title").fill("Morning supplications");
    await owner.getByRole("button", { name: "Next" }).click();
    await owner.getByLabel(/^PDF file/).setInputFiles(book);
    await owner.getByText("with its first page as the cover").waitFor();
    await owner.getByRole("textbox", { name: "About it" }).fill("Two pages to keep with you.");
    await shot(owner, "share-pdf");
    await owner.getByRole("button", { name: "Publish" }).click();
    await owner.getByText("Published.").waitFor();
    await owner.goto(`${server.url}/admin/posts`);
    await owner.getByLabel(/^Note:/).check();
    await owner.getByLabel("Title").fill("Before Friday's class");
    await owner.getByRole("button", { name: "Next" }).click();
    await owner.getByLabel("Message").fill("Please bring a notebook.\n\nWe start on time.");
    await owner.getByRole("button", { name: "Publish" }).click();
    await owner.getByText("Published.").waitFor();

    await listener.goto(server.url);
    await listener.getByRole("link", { name: /What's new, \d+ unread/ }).click();
    await listener.getByRole("link", { name: "Before Friday's class" }).waitFor();
    await shot(listener, "updates");
    await listener.getByRole("link", { name: "Before Friday's class" }).click();
    await listener.getByText("Please bring a notebook.").waitFor();
    await listener.goto(`${server.url}/library`);
    await listener.getByRole("link", { name: "Books", exact: true }).click();
    await listener.getByRole("link", { name: "Morning supplications" }).waitFor();
    await listener.waitForTimeout(400);
    await shot(listener, "books");
    await listener.getByRole("link", { name: "Morning supplications" }).click();
    await listener.getByRole("button", { name: "Read" }).click();
    await listener.getByText("Page 1 of 2").waitFor();
    await listener.locator(".paper canvas").waitFor();
    // The page really has ink on it, so its letters were drawn.
    const ink = () => listener.locator(".paper canvas").evaluate((canvas) => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some((value, i) => i % 4 === 0 && value < 80));
    assert.ok(await ink());
    await shot(listener, "reader");
    await listener.getByRole("button", { name: "Next" }).click();
    await listener.getByText("Page 2 of 2").waitFor();
    const [download] = await Promise.all([listener.waitForEvent("download"), listener.getByRole("link", { name: "Download" }).click()]);
    assert.equal(download.suggestedFilename(), "Morning supplications.pdf");
    await listener.goto(server.url);
    await listener.getByRole("link", { name: "What's new", exact: true }).waitFor();
  });

  await step("listener opens a show from the Library, and sets a daily reminder", async () => {
    await listener.goto(`${server.url}/library/shows`);
    await listener.locator("summary", { hasText: "Morning reflections" }).click();
    await listener.locator(".drawer .episode").first().waitFor();
    await shot(listener, "drawer");
    await listener.goto(`${server.url}/daily`);
    await unfold(listener, "Today's reminders");
    await listener.getByRole("link", { name: "Set a reminder" }).click();
    await listener.getByLabel("Morning adhkar", { exact: true }).check();
    await listener.getByLabel("Time for Morning adhkar").fill("06:15");
    await listener.waitForTimeout(500);
    await listener.reload();
    assert.equal(await listener.getByLabel("Time for Morning adhkar").inputValue(), "06:15");
    await shot(listener, "daily-reminders");
    await listener.goto(`${server.url}/daily`);
    await listener.locator("li.row", { hasText: "Morning adhkar" }).getByText("6:15 AM").waitFor();
    await listener.getByRole("link", { name: "See all reminders" }).waitFor();
    await listener.goto(`${server.url}/account`);
    await unfold(listener, "Mute and vibrate");
    await listener.getByLabel("Mute all notifications").check();
    await listener.reload();
    await unfold(listener, "Mute and vibrate");
    assert.ok(await listener.getByLabel("Mute all notifications").isChecked());
    await listener.getByLabel("Mute all notifications").scrollIntoViewIfNeeded();
    await shot(listener, "settings");
  });

  await step("a member plans good deeds, ticks them off and marks a day they forgot", async () => {
    await owner.goto(`${server.url}/daily`);
    await unfold(owner, "Growth");
    await owner.locator(".rows").getByRole("link", { name: /^Good deeds/ }).click(); // It is pinned too.
    await owner.getByText("Nothing planned yet").waitFor();
    const add = async (work) => {
      await owner.getByRole("button", { name: "Add a good deed" }).click();
      await work();
      await owner.getByRole("button", { name: "Save", exact: true }).click();
      await owner.getByRole("button", { name: "Add a good deed" }).waitFor();
    };
    await add(async () => {
      await owner.getByRole("button", { name: "Call family" }).click();
      await owner.getByLabel("How often").selectOption("Every day");
      await owner.getByLabel("Time of the reminder").fill("18:30");
      await owner.getByLabel("Note (optional)").fill("Ask about the garden");
      await looks(owner, "deeds-form");
    });
    await add(async () => {
      await owner.getByLabel("What would you like to do?").fill("Visit Uncle Yusuf in hospital");
      await owner.getByLabel("Remind me").uncheck();
    });
    await add(async () => {
      await owner.getByLabel("What would you like to do?").fill("Give sadaqah after Jumu'ah");
      await owner.getByLabel("How often").selectOption("Some days of the week");
      for (const day of await owner.getByRole("group", { name: "Days of the week" }).getByRole("button", { pressed: true }).all()) await day.click();
      assert.ok(await owner.getByRole("button", { name: "Save", exact: true }).isDisabled());
      await owner.getByRole("button", { name: "Friday" }).click();
      await owner.getByRole("button", { name: "Thursday" }).click();
    });
    await owner.getByRole("button", { name: "Done today: Visit Uncle Yusuf in hospital" }).click();
    await owner.getByRole("heading", { name: "Completed" }).waitFor();
    await unfold(owner, "Call family");
    const days = owner.getByRole("group", { name: "The last 7 days" }).filter({ visible: true }).getByRole("button");
    assert.equal(await days.count(), 7);
    for (const at of [3, 5]) {
      await days.nth(at).click();
      await owner.waitForFunction((at) => document.querySelectorAll("details[open] .weekdays button")[at].getAttribute("aria-pressed") === "true", at);
    }
    await owner.getByText(/^Times done: 2/).waitFor();
    assert.equal(await owner.locator(".figures dd").first().innerText(), "3");
    await owner.getByRole("button", { name: "Close" }).click();
    await looks(owner, "deeds");
    await owner.screenshot({ path: `${shots}deeds-all.png`, fullPage: true });
    await owner.reload();
    await owner.getByRole("button", { name: "Done today: Visit Uncle Yusuf in hospital", pressed: true }).waitFor();
    await owner.goto(`${server.url}/daily`);
    await owner.getByRole("link", { name: /^Good deeds Today: 1 of [23] done/ }).getByText("2 reminders").waitFor();
    await unfold(owner, "Today's reminders");
    await owner.locator("li.row", { hasText: "Call family" }).getByText("6:30 PM").waitFor();
    await shot(owner, "daily-deeds");
    // A free listener is told who it is for, and nothing more.
    await listener.goto(`${server.url}/daily/deeds`);
    await listener.getByText("This is for members.").waitFor();
    assert.equal(await listener.getByRole("button", { name: "Add a good deed" }).count(), 0);
  });

  await step("owner answers a question for everyone, without naming who asked", async () => {
    await owner.goto(`${server.url}/admin/messages`);
    await owner.locator(".episode .name").first().click();
    await owner.getByText("Answer it for everyone").click();
    await owner.getByLabel("The question, in your own words").fill("How do I begin a daily habit?");
    await owner.getByRole("button", { name: "Next" }).click();
    await owner.getByRole("textbox", { name: "Your answer", exact: true }).fill("Begin small, and keep to it.");
    await shot(owner, "share-answer");
    await owner.getByRole("checkbox", { name: /Send a notification/ }).uncheck();
    await owner.getByRole("button", { name: "Publish" }).click();
    await owner.getByText("Published.").waitFor();
    await listener.goto(`${server.url}/library/answers`);
    await listener.getByRole("link", { name: "How do I begin a daily habit?" }).click();
    await listener.getByText("Begin small, and keep to it.").waitFor();
    await shot(listener, "answer");
  });

  await step("Back returns to the page before, and never leaves the app", async () => {
    await listener.goto(`${server.url}/account`);
    await listener.getByRole("link", { name: "Send feedback" }).click();
    await listener.getByRole("heading", { name: "Send feedback" }).waitFor();
    await listener.getByRole("link", { name: "Back", exact: true }).click();
    await listener.getByRole("heading", { name: "You", exact: true }).waitFor();
    // Opened straight from a notification, there is nothing to go back to.
    await listener.goto(episodeUrl);
    await listener.getByRole("link", { name: "Back", exact: true }).click();
    await listener.waitForURL(`${server.url}/`);
    assert.equal(await listener.getByRole("link", { name: "Back", exact: true }).count(), 0);
  });

  await step("the listener's goal floats, moves, shrinks to a seed and is reached", async () => {
    await listener.goto(server.url);
    await listener.getByRole("button", { name: "Set yourself a goal" }).click();
    await listener.getByLabel("New goal").fill("Listen every morning this week");
    await listener.getByRole("button", { name: "Save goal" }).click();
    const goal = listener.getByRole("region", { name: "Your goals" });
    await goal.getByText("Listen every morning this week").waitFor();
    await looks(listener, "goal-open");
    await goal.getByRole("button", { name: "Shrink your goals" }).click();
    const seed = goal.getByRole("button", { name: /^Open your goal/ });
    const clear = async () => {
      const [box, tabs, bar] = [await seed.boundingBox(), await listener.getByRole("navigation", { name: "Main", exact: true }).boundingBox(), await listener.locator(".player-bar").count() ? await listener.locator(".player-bar").boundingBox() : null];
      assert.ok(box.x >= 0 && box.y >= 0 && box.y + box.height <= Math.min(tabs.y, bar?.y ?? Infinity), "the seed covers the tabs or the player");
      return box;
    };
    const before = await clear();
    await listener.mouse.move(before.x + 28, before.y + 28);
    await listener.mouse.down();
    await listener.mouse.move(120, 200, { steps: 6 });
    await listener.mouse.up();
    const after = await clear();
    assert.ok(Math.abs(after.x + 28 - 120) < 3 && Math.abs(after.y + 28 - 200) < 3, `dragged to ${after.x}, ${after.y}`);
    // Dropped far below the screen, it stops above the tabs.
    await listener.mouse.move(120, 200);
    await listener.mouse.down();
    await listener.mouse.move(120, 2000, { steps: 6 });
    await listener.mouse.up();
    await clear();
    await seed.focus();
    const low = await clear();
    await listener.keyboard.press("ArrowUp");
    assert.ok((await clear()).y < low.y);
    await listener.goto(`${server.url}/library`);
    await seed.waitFor();
    await listener.waitForTimeout(300);
    await shot(listener, "goal-seed");
    // Four days later it opens by itself.
    await listener.evaluate(() => localStorage.setItem("goal", JSON.stringify({ ...JSON.parse(localStorage.getItem("goal")), seenAt: Date.now() - 4 * 86400000 })));
    await listener.reload();
    await goal.getByRole("button", { name: /^I did it/ }).click();
    await listener.locator(".cheer").last().getByText("One more good thing in your day.").or(listener.locator(".cheer").last().getByText(/You did it again|Small and steady/)).waitFor();
    await listener.waitForTimeout(400);
    await shot(listener, "cheer");
    await goal.waitFor({ state: "detached" });
    await listener.goto(server.url);
    await listener.getByText("Goals reached").waitFor();
    await listener.getByRole("heading", { name: "Your journey" }).scrollIntoViewIfNeeded();
    await shot(listener, "journey");
  });

  await step("the listener writes a note and comments on it", async () => {
    await listener.goto(`${server.url}/library`);
    await listener.getByRole("link", { name: "My notes" }).click();
    await listener.getByLabel("New note").fill("Ask about the second lesson.");
    await listener.getByRole("button", { name: "Save note" }).click();
    await listener.getByRole("button", { name: "Comment to yourself" }).click();
    await listener.getByLabel("A comment to yourself").fill("It was answered on Friday.");
    await listener.getByRole("button", { name: "Add comment" }).click();
    await listener.locator(".own-comments").getByText("It was answered on Friday.").waitFor();
    await shot(listener, "my-notes");
  });

  await step("the owner starts a new show while adding an episode, and lets listeners see it", async () => {
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("link", { name: "Add an episode" }).click();
    await owner.getByRole("combobox", { name: /^Show/ }).selectOption({ label: "+ New show" });
    await owner.getByLabel("New show title").fill("Friday class");
    await owner.getByLabel("Episode title").fill("First class");
    await shot(owner, "new-show");
    await owner.getByRole("button", { name: "Next" }).click();
    await owner.getByText("This show is hidden").waitFor();
    await shot(owner, "hidden-show");
    await owner.getByRole("button", { name: "Let listeners see the show" }).click();
    await owner.getByText("This show is hidden").waitFor({ state: "detached" });
    await owner.getByRole("link", { name: "Friday class" }).click();
    assert.equal(await owner.getByLabel("Listeners can see this show").isChecked(), true);
  });

  await step("the owner deletes an episode, then its empty show", async () => {
    await owner.goto(`${server.url}/admin/shows`);
    await owner.getByLabel("New show title").fill("A mistake");
    await owner.getByRole("button", { name: "Create show" }).click();
    await owner.getByLabel("New episode title").fill("Wrong recording");
    await owner.getByRole("button", { name: "Create episode" }).click();
    await owner.getByRole("heading", { name: "Edit episode" }).waitFor();
    await owner.getByRole("button", { name: "Delete", exact: true }).click();
    await shot(owner, "delete-episode");
    await owner.getByRole("button", { name: "Delete it" }).click();
    await owner.getByRole("heading", { name: "A mistake" }).waitFor();
    await owner.getByRole("button", { name: "Delete", exact: true }).click();
    await owner.getByRole("button", { name: "Delete it" }).click();
    await owner.getByLabel("New show title").waitFor();
    assert.equal(await owner.getByText("A mistake").count(), 0);
  });

  await step("anyone can choose Arabic, and every listener page is then in Arabic from right to left", async () => {
    await listener.goto(`${server.url}/account`);
    await listener.getByRole("heading", { name: "You", exact: true }).waitFor();
    await listener.getByRole("button", { name: "العربية" }).click();
    await listener.getByRole("heading", { name: "حسابي" }).waitFor();
    const visitor = await listener.context().browser().newPage();
    await visitor.goto(`${server.url}/sign-in`);
    await visitor.getByRole("button", { name: "العربية" }).click();
    await visitor.waitForFunction(() => document.documentElement.dir === "rtl");
    await visitor.getByRole("button", { name: "English" }).waitFor();
    await visitor.waitForTimeout(700);
    await visitor.screenshot({ path: new URL("./.tmp/arabic-sign-in.png", import.meta.url).pathname });
    await visitor.close();

    await owner.goto(`${server.url}/account`);
    await owner.getByRole("button", { name: "العربية" }).click();
    await owner.getByRole("heading", { name: "حسابي" }).waitFor();
    await owner.getByRole("link", { name: "الإدارة" }).click();
    await owner.getByRole("heading", { name: "Dashboard" }).waitFor();
    assert.equal(await owner.evaluate(() => document.documentElement.dir), "");
    await owner.getByRole("link", { name: "Home", exact: true }).click();
    await owner.getByText("السلام عليكم").waitFor();
    await owner.goto(`${server.url}/account`);
    await owner.getByRole("button", { name: "English" }).click();
    await owner.getByRole("heading", { name: "You", exact: true }).waitFor();

    // The listener has something on every page, so they show whether any wording was missed.
    const post = await listener.evaluate(() => fetch("/api/updates").then((answer) => answer.json()).then((all) => all.find((one) => one.kind !== "episode").id));
    const places = ["/", "/invocations", "/reflections", "/updates", "/search", "/look", "/library", "/library/shows", "/library/books", "/library/notes", "/library/answers", "/library/my-notes",
      "/daily", "/daily/tasbih", "/daily/prayer", "/daily/qibla", "/daily/hijri", "/daily/convert", "/daily/deeds", "/account", "/notifications", "/messages", "/feedback", "/privacy", "/nowhere", `/post/${post}`];
    const missed = [];
    const look = async (page, name) => {
      await page.waitForTimeout(700);
      const { dir, extra, words } = await page.evaluate(() => {
        for (const closed of document.querySelectorAll("main details:not([open])")) { closed.removeAttribute("name"); closed.open = true; }
        const words = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) if (walk.currentNode.parentElement.checkVisibility()) words.push(walk.currentNode.data);
        for (const each of document.querySelectorAll("[aria-label], [placeholder], [title]")) words.push(...["aria-label", "placeholder", "title"].map((one) => each.getAttribute(one) ?? ""));
        return { dir: document.documentElement.dir, extra: document.documentElement.scrollWidth - innerWidth, words };
      });
      assert.equal(dir, "rtl", name);
      assert.ok(extra <= 0, `${name} is ${extra} pixels too wide`);
      missed.push(...words.map((text) => text.trim()).filter((text) => /[a-z]{2}/i.test(text)).map((text) => `${name}: ${text}`));
      await shot(page, `arabic-${name.replace(/^\/|\/$/g, "").replace(/\//g, "-") || "home"}`);
    };
    for (const place of places) {
      await listener.goto(server.url + place);
      await listener.locator("main h1, main h2").first().waitFor();
      await look(listener, place.startsWith("/post") ? "/post" : place);
    }
    await listener.evaluate(() => localStorage.removeItem("language"));
    // The owner can open everything, including the words and chapters of a members' episode.
    await owner.evaluate(() => localStorage.setItem("language", "ar"));
    await owner.goto(`${server.url}/daily/deeds`);
    await owner.locator("main h2").first().waitFor();
    const written = missed.length;
    await look(owner, "deeds");
    // What they typed themselves stays as they typed it.
    missed.splice(written, Infinity, ...missed.slice(written).filter((text) => !/Yusuf|Jumu'ah|Call family|garden/.test(text)));
    await owner.getByRole("button", { name: "إضافة عمل خير" }).click();
    await look(owner, "deeds-form");
    missed.splice(written, Infinity, ...missed.slice(written).filter((text) => !/Yusuf|Jumu'ah|Call family|garden/.test(text)));
    await owner.goto(episodeUrl);
    await owner.getByRole("button", { name: "تشغيل", exact: true }).first().waitFor();
    await look(owner, "episode");
    await owner.getByRole("button", { name: "تشغيل", exact: true }).first().click();
    await owner.getByRole("button", { name: /^فتح المشغّل/ }).click();
    await owner.getByRole("button", { name: "إيقاف مؤقت" }).last().waitFor();
    await owner.waitForTimeout(2500); // The sand from the tap has settled.
    await look(owner, "player");
    await readable(owner, "arabic-player");
    await owner.getByRole("button", { name: "إيقاف", exact: true }).click();
    await owner.evaluate(() => localStorage.removeItem("language"));
    console.log([...new Set(missed)].join("\n"));
  });

  await step("someone new is shown around, and can find the walkthrough again", async () => {
    const newcomer = await visitor("newcomer", { tour: true });
    const card = newcomer.getByRole("dialog", { name: "Walkthrough" });
    const title = (name) => card.getByRole("heading", { name, exact: true }).waitFor();
    const press = (name) => card.getByRole("button", { name }).click();
    await newcomer.goto(`${server.url}/sign-in`);
    await signIn(newcomer, "newcomer@example.com");
    await newcomer.getByRole("button", { name: "Continue" }).click();
    await title("Welcome! Shall we show you around?");
    await looks(newcomer, "tour-offer");
    await press("Remind me later");
    await title("We'll ask you again tomorrow");
    await shot(newcomer, "tour-later");
    await press("Got it");
    await newcomer.reload();
    await newcomer.getByRole("heading", { name: "Latest" }).waitFor();
    assert.equal(await card.count(), 0);

    await newcomer.getByRole("navigation", { name: "Main", exact: true }).getByRole("link", { name: "You" }).click();
    await newcomer.getByRole("link", { name: /^Show me around/ }).click();
    await title("Home");
    const seen = [];
    while (await card.getByRole("button", { name: "Next" }).count()) {
      const name = await card.getByRole("heading").innerText();
      seen.push(name);
      // The card and the button it points at are both on the screen, and neither covers the other.
      const [step, ring] = await Promise.all([card.locator(".step").boundingBox(), card.locator(".ring").count().then((n) => (n ? card.locator(".ring").boundingBox() : null))]);
      assert.ok(step.y >= 0 && step.y + step.height <= 844, `${name}: card off the screen`);
      if (ring) assert.ok(ring.y > -10 && ring.y + ring.height < 855 && (step.y >= ring.y + ring.height || step.y + step.height <= ring.y), `${name}: card over its button`);
      assert.equal(ring === null, name === "The player", name);
      await shot(newcomer, `tour-${seen.length}`);
      if (seen.length <= 3) await looks(newcomer, `tour-step-${seen.length}`);
      await press("Next");
      await newcomer.waitForTimeout(100);
    }
    assert.deepEqual(seen, ["Home", "Listening", "Choose when to listen", "The player", "Quick buttons", "Library", "Tools", "You"]);
    await title("It's here when you need it");
    await shot(newcomer, "tour-end");
    await press("Got it");
    await newcomer.goto(`${server.url}/tour`);
    await press("Hide");
    await title("It's here when you need it");
    await press("Got it");
    assert.equal(await card.count(), 0);

    await newcomer.evaluate(() => localStorage.setItem("language", "ar"));
    await newcomer.goto(`${server.url}/tour`);
    await newcomer.getByRole("heading", { name: "الرئيسية" }).waitFor();
    // Arabic lines are taller, and this is about the smallest phone people use.
    await newcomer.setViewportSize({ width: 360, height: 640 });
    for (let i = 1; i <= seen.length; i++) {
      await newcomer.waitForTimeout(200);
      const step = await newcomer.locator(".tour .step").boundingBox();
      assert.ok(step.y >= 0 && step.y + step.height <= 640, `Arabic step ${i} is off the screen`);
      assert.doesNotMatch(await newcomer.getByRole("dialog").innerText(), /[a-z]{2}/i);
      await shot(newcomer, `tour-arabic-${i}`);
      await newcomer.getByRole("button", { name: "التالي" }).click();
    }
    await newcomer.context().close();
  });

  await step("the listener deletes their account", async () => {
    await listener.goto(`${server.url}/account`);
    await listener.getByRole("button", { name: "Delete account" }).click();
    await listener.getByRole("button", { name: "Delete my account" }).click();
    await listener.getByRole("link", { name: "Start listening" }).waitFor();
  });

  assert.deepEqual(problems, []);
  console.log("The dry run passed.");
} catch (error) {
  console.error(error, problems, server.log().slice(-2000));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
  soniox.stop();
  writer.stop();
}
