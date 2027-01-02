// The page that shows people how to install the app, as the phones that will open it. Nobody is signed in.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { startServer } from "./server.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const safari = (version) => `${IPHONE} Version/${version} Mobile/15E148 Safari/604.1`;
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36";
const LINES = "Tap the three lines beside the address, then tap Share";
const server = await startServer(8799);
const browser = await launch();
const problems = [];

async function open(userAgent, { width = 390, before } = {}) {
  const isMobile = userAgent !== undefined;
  const context = await browser.newContext({ userAgent, viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile, hasTouch: isMobile, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  if (before) await page.addInitScript(before);
  await page.goto(`${server.url}/install`);
  await page.getByRole("heading", { name: "Put Faydah Cast on your phone" }).waitFor();
  return page;
}
const first = (page) => page.locator(".walk li strong").first().textContent();

try {
  // Safari keeps Share in a different place in each of these.
  for (const [agent, expected] of [
    [safari("27.1"), LINES],
    [safari("26.0"), "Tap the three dots beside the address, then tap Share"],
    [safari("18.5"), "Tap the Share button at the bottom of Safari"],
    [`${IPHONE} CriOS/150.0.0.0 Mobile/15E148 Safari/604.1`, "Tap the Share button beside the address"],
  ]) {
    const page = await open(agent);
    assert.equal(await first(page), expected);
    assert.equal(await page.getByRole("heading", { name: /^First, open/ }).count(), 0);
    await page.context().close();
  }

  const iphone = await open(safari("27.1"), { width: 320 });
  assert.ok(await iphone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Nothing should stick out sideways");
  await iphone.setViewportSize({ width: 390, height: 844 });
  for (const mode of ["day", "night"]) {
    await iphone.evaluate((mode) => { document.documentElement.dataset.mode = mode; }, mode);
    await iphone.waitForTimeout(2000); // The sky takes a moment to change.
    await iphone.screenshot({ path: `${shots}install-iphone-${mode}.png`, fullPage: true });
    await readable(iphone, `install-${mode}`);
  }
  await iphone.getByRole("button", { name: "Android" }).click();
  assert.equal(await first(iphone), "Open this page in Chrome");
  await iphone.getByRole("button", { name: "العربية" }).click();
  await iphone.getByRole("heading", { name: "ضع Faydah Cast على هاتفك" }).waitFor();
  await iphone.screenshot({ path: `${shots}install-arabic.png`, fullPage: true });

  // Inside another app nothing can be installed, so they are sent to the right browser first.
  const inside = await open(`${IPHONE} Mobile/15E148 Instagram 400.0.0.0`);
  await inside.getByRole("heading", { name: "First, open this page in Safari" }).waitFor();
  await inside.getByRole("button", { name: "Copy the link" }).click();
  await inside.getByText("Link copied").waitFor();
  assert.equal(await inside.evaluate(() => navigator.clipboard.readText()), `${server.url}/install`);
  await inside.screenshot({ path: `${shots}install-inside.png` });

  // Android offers one button when Chrome says it can, and the steps stay below it.
  const android = await open(ANDROID);
  await android.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => { window.asked = true; return { outcome: "accepted" }; };
    window.dispatchEvent(event);
  });
  await android.getByRole("button", { name: "Install Faydah Cast" }).waitFor();
  assert.equal(await first(android), "Tap the three dots beside the address");
  await android.waitForTimeout(1500);
  await android.screenshot({ path: `${shots}install-android.png`, fullPage: true });
  await android.getByRole("button", { name: "Install Faydah Cast" }).click();
  assert.equal(await android.evaluate(() => window.asked), true);
  await android.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await android.getByText("It's on its way to your phone").waitFor();

  // Opened from its own icon, there is nothing left to do.
  const installed = await open(safari("27.1"), { before: () => Object.defineProperty(navigator, "standalone", { value: true }) });
  await installed.getByText("You're already using the installed app.").waitFor();
  assert.equal(await installed.locator(".walk").count(), 0);

  const computer = await open(undefined, { width: 1100 });
  await computer.getByText("Are you on a computer?").waitFor();
  await computer.screenshot({ path: `${shots}install-computer.png` });
  assert.deepEqual(problems, []);
  console.log("✓ The install page shows each phone its own steps");
} finally {
  await browser.close();
  server.stop();
}
