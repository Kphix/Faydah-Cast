// Buying, membership and refunds in a real browser, with a stand-in for Stripe. No real payment is ever made.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { launch, withoutTour } from "./browser.mjs";
import { readable } from "./readable.mjs";
import { OWNER, startServer } from "./server.mjs";
import { startStripe } from "./stripe.mjs";

const shots = new URL("./.tmp/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
const recording = `${shots}paid.mp3`;
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=60", "-b:a", "128k", recording]);
const stripe = await startStripe(8797, "http://localhost:8798");
const server = await startServer(8798, { STRIPE_SECRET_KEY: stripe.shop.key, STRIPE_URL: stripe.url });
const browser = await launch();
const problems = [];

async function visitor(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await withoutTour(context);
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

  await step("the owner has a members' episode", async () => {
    await owner.goto(`${server.url}/admin`);
    await signIn(owner, OWNER);
    await owner.getByRole("button", { name: "Continue" }).click();
    await owner.getByRole("heading", { name: "Dashboard" }).waitFor();
    const id = await owner.evaluate(async (audio) => {
      const send = async (path, method, body, headers = { "content-type": "application/json" }) => {
        const reply = await fetch(`/api/admin${path}`, { method, headers, body: body instanceof Uint8Array ? body : JSON.stringify(body) });
        if (!reply.ok) throw new Error(`${path}: ${await reply.text()}`);
        return reply.json();
      };
      const bytes = Uint8Array.from(atob(audio), (one) => one.charCodeAt(0));
      const show = await send("/shows", "POST", { title: "Morning reflections" });
      await send(`/shows/${show.id}`, "PUT", { title: show.title, description: "", published: true, isInvocations: false, isAudiobook: false });
      const { id } = await send(`/shows/${show.id}/episodes`, "POST", { title: "Starting with gratitude" });
      const { uploadId } = await send(`/episodes/${id}/uploads`, "POST", { bytes: bytes.length, durationMs: 60_000 });
      const part = await send(`/episodes/${id}/uploads/${uploadId}/1`, "PUT", bytes, { "content-type": "application/octet-stream" });
      await send(`/episodes/${id}/uploads/${uploadId}/finish`, "POST", { parts: [part] });
      await send(`/episodes/${id}`, "PUT", { title: "Starting with gratitude", number: null, description: "", isFree: false, status: "published", publishAt: null });
      return id;
    }, readFileSync(recording).toString("base64"));
    episodeUrl = `${server.url}/episode/${id}`;
  });

  await step("the owner connects payments, and sets prices", async () => {
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("link", { name: "Payments", exact: true }).click();
    await owner.getByRole("button", { name: "Connect Stripe" }).click();
    await owner.getByRole("heading", { name: "Test mode" }).waitFor();
    await owner.getByLabel("Testers' emails").fill("buyer@example.com, member@example.com, climber@example.com");
    await owner.getByRole("button", { name: "Save testers" }).click();
    await owner.getByText("Saved.").waitFor();
    const premium = owner.getByRole("region", { name: "Premium" });
    await premium.getByText("Nothing in the app is only for Premium yet").waitFor();
    await premium.getByLabel("Price a month (CAD)").fill("25");
    await premium.getByRole("button", { name: "Save price" }).first().click();
    await premium.getByText("Saved.").waitFor();
    await looks(owner, "level-prices");
    await owner.getByLabel("Price a month (CAD)").first().fill("10");
    await owner.getByLabel("Free days to try it").first().fill("7");
    await owner.getByRole("button", { name: "Save price" }).first().click();
    await owner.getByText("Saved.").nth(2).waitFor();
    await owner.goto(episodeUrl.replace("/episode/", "/admin/episode/"));
    await unfold(owner, "Price for this episode");
    await owner.getByLabel("Price (CAD)").fill("5");
    await owner.getByRole("button", { name: "Save price" }).click();
    await owner.getByText("Saved.").waitFor();
    await looks(owner, "episode-price");
  });

  const paying = [];
  await step("someone buys an episode, and it plays straight away", async () => {
    const buyer = await visitor("buyer");
    paying.push(buyer);
    await buyer.goto(`${server.url}/sign-in`);
    await signIn(buyer, "buyer@example.com");
    await buyer.getByRole("button", { name: "Continue" }).click();
    await buyer.getByRole("heading", { level: 1 }).first().waitFor();
    await buyer.goto(episodeUrl);
    await buyer.getByText("This episode is for members").waitFor();
    assert.equal(await buyer.getByRole("main").getByRole("button", { name: "Play", exact: true }).count(), 0);
    await buyer.getByText("send it back within 3 working days").waitFor();
    await looks(buyer, "locked");
    await buyer.evaluate(() => localStorage.setItem("language", "ar"));
    await buyer.reload();
    await buyer.getByText("هذه الحلقة للأعضاء").waitFor();
    await shot(buyer, "locked-arabic");
    await buyer.evaluate(() => localStorage.removeItem("language"));
    await buyer.reload();
    await buyer.getByRole("button", { name: "Buy", exact: true }).click();
    await buyer.getByRole("link", { name: "Pay" }).click();
    await buyer.getByText("It's yours now.").waitFor();
    await shot(buyer, "bought");
    await buyer.getByRole("button", { name: "Listen now" }).click();
    await buyer.getByRole("main").getByRole("button", { name: "Play", exact: true }).first().click();
    await buyer.getByRole("article").getByRole("button", { name: "Pause" }).waitFor();
  });

  await step("a refund locks it again, even while it plays", async () => {
    const [buyer] = paying;
    const [payment] = [...stripe.shop.payments.keys()];
    stripe.shop.refund(payment);
    await stripe.tell("charge.refunded", { id: "ch_1", payment_intent: payment });
    const id = episodeUrl.split("/").at(-1);
    assert.equal((await buyer.request.get(`${server.url}/api/audio/${id}`)).status(), 402);
    await buyer.goto(episodeUrl);
    await buyer.getByRole("button", { name: "Buy", exact: true }).waitFor();
  });

  await step("someone taps a members' tool, and is shown what it does and how to join", async () => {
    const free = await visitor("member");
    paying.push(free);
    await free.goto(`${server.url}/sign-in`);
    await signIn(free, "member@example.com");
    await free.getByRole("button", { name: "Continue" }).click();
    await free.getByRole("link", { name: "Tools", exact: true }).click();
    await unfold(free, "Qiblah, Prayer in my calendar");
    await free.getByText("This star means a tool is for members.").waitFor();
    await looks(free, "tools-free");
    await free.getByRole("button", { name: /Prayer in my calendar/ }).click();
    const preview = free.getByRole("dialog", { name: "Prayer in my calendar" });
    await preview.getByText("12:45 PM").waitFor();
    await looks(free, "tools-preview");
    await preview.getByRole("button", { name: "Not now" }).click();
    await preview.waitFor({ state: "detached" });
    await unfold(free, "Remembrance");
    for (const [name, sample] of [["My adhkar", "Before sleep"], ["Prayer points", "Good health for my parents"]]) {
      await free.getByRole("button", { name: new RegExp(name) }).click();
      const sheet = free.getByRole("dialog", { name });
      await sheet.getByText(sample).waitFor();
      await looks(free, `tools-preview-${name.replace(" ", "-").toLowerCase()}`);
      await sheet.getByRole("button", { name: "Not now" }).click();
      await sheet.waitFor({ state: "detached" });
    }
    await free.getByRole("button", { name: /Solat tracker/ }).click();
    const tracker = free.getByRole("dialog", { name: "Solat tracker" });
    await tracker.getByText("Not yet").waitFor();
    await looks(free, "tools-preview-solat");
    await tracker.getByRole("button", { name: "Not now" }).click();
    await tracker.waitFor({ state: "detached" });
    await unfold(free, "Growth");
    await free.getByRole("button", { name: /^Trivia/ }).click();
    await looks(free, "tools-preview-trivia");
    await free.getByRole("button", { name: "I have a code from a friend" }).click();
    await free.getByLabel("Invite code").waitFor();
    await free.goto(`${server.url}/daily`);
    await free.evaluate(() => localStorage.setItem("language", "ar"));
    await free.reload();
    await free.getByRole("button", { name: /احجز وقتًا للصلاة في العمل/ }).click();
    await looks(free, "tools-preview-arabic");
    await free.evaluate(() => localStorage.removeItem("language"));
    await free.reload();
    await free.getByRole("button", { name: /Prayer in my calendar/ }).click();
    await free.getByRole("button", { name: "See membership" }).click();
    await free.waitForURL(/\/upgrade$/);
  });

  await step("someone tries membership free, then manages it", async () => {
    const member = paying[1];
    await member.goto(`${server.url}/account`);
    await member.getByRole("link", { name: /^Membership/ }).click();
    await member.getByText("Free for 7 days, then").waitFor();
    await looks(member, "upgrade");
    await member.getByRole("region", { name: "Premium" }).getByText("Everything in Member").waitFor();
    await member.getByRole("button", { name: "Try it free" }).click();
    await member.getByRole("link", { name: "Pay" }).click();
    await member.getByText("You're a member now.").waitFor();
    await member.goto(episodeUrl);
    await member.getByRole("main").getByRole("button", { name: "Play", exact: true }).first().waitFor();
    await member.goto(`${server.url}/account`);
    await member.getByText(/^Free until/).waitFor();
    await looks(member, "membership");
    await member.getByRole("button", { name: "Card and receipts" }).click();
    await member.getByRole("link", { name: "Back", exact: true }).click();
    await member.getByText(/^Free until/).waitFor();
  });

  await step("the member shares a concern and stays, then cancels, and changes their mind", async () => {
    const member = paying[1];
    await member.getByRole("link", { name: "Cancel membership" }).click();
    await member.getByLabel("I'm not finding what I want").check();
    await member.getByText("What would you like to hear?").waitFor();
    await member.getByLabel("Is there anything that would make it better for you?").fill("More episodes about patience, please.");
    await looks(member, "cancel");
    await member.evaluate(() => scrollTo(0, 0));
    await shot(member, "cancel-top");
    await member.getByRole("button", { name: "Keep my membership" }).click();
    await member.getByText("We'll read what you told us.").waitFor();
    await member.goto(`${server.url}/cancel`);
    await member.getByLabel("It costs too much").check();
    await member.getByRole("button", { name: "Cancel membership" }).click();
    await member.getByRole("heading", { name: "Your membership is cancelled" }).waitFor();
    await looks(member, "cancelled");
    await member.goto(`${server.url}/account`);
    await member.getByText(/^Cancelled\. It stays open until/).waitFor();
    // A few days pass, as far as the page knows.
    const endsAt = await member.evaluate(async () => (await (await fetch("/api/me")).json()).membership.endsAt);
    await member.route("**/api/me", async (route) => { const reply = await route.fetch(); await route.fulfill({ response: reply, json: { ...(await reply.json()), comeBack: { endsAt, titles: [] } } }); });
    await member.goto(`${server.url}/`);
    await member.getByRole("heading", { name: /^Your membership ends on/ }).waitFor();
    await looks(member, "come-back");
    await member.evaluate(() => localStorage.setItem("language", "ar"));
    await member.reload();
    await member.getByRole("heading", { name: /^تنتهي عضويتك/ }).waitFor();
    await shot(member, "come-back-arabic");
    await member.evaluate(() => localStorage.removeItem("language"));
    await member.unroute("**/api/me");
    await member.goto(`${server.url}/account`);
    await member.getByRole("button", { name: "Keep my membership" }).click();
    await member.getByText(/^Free until/).waitFor();
  });

  await step("the owner sees the sales", async () => {
    await owner.goto(`${server.url}/admin/payments`);
    await owner.getByText("refunded, so it is locked").waitFor();
    await owner.getByText("Trying it free").waitFor();
    await owner.getByText("More episodes about patience, please.").waitFor();
    await owner.getByText("1 person cancelled and came back.").waitFor();
    await looks(owner, "payments");
    await owner.getByRole("heading", { name: "Why members leave" }).scrollIntoViewIfNeeded();
    await owner.evaluate(() => scrollBy(0, 500));
    await shot(owner, "why-leave");
  });

  await step("the owner finds people by how they pay", async () => {
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("link", { name: "Segments" }).waitFor();
    await looks(owner, "manage");
    await owner.getByRole("link", { name: "Members", exact: true }).click();
    await owner.getByRole("button", { name: /^On a free trial 1/ }).click();
    await owner.getByText("1 person", { exact: true }).waitFor();
    await owner.getByText("member@example.com").first().waitFor();
    await owner.getByRole("button", { name: /^Paid before, not now 1/ }).click();
    await owner.getByText("buyer@example.com").first().waitFor();
    await owner.getByRole("button", { name: /^Everyone 3/ }).click();
    await owner.getByText("3 people", { exact: true }).waitFor();
    await looks(owner, "paying");
    await owner.evaluate(() => { document.documentElement.dataset.mode = "read"; });
    await owner.waitForTimeout(500);
    await readable(owner, "paying-read");
    await owner.goto(`${server.url}/admin`);
    await owner.getByRole("link", { name: "Segments" }).waitFor();
    await owner.evaluate(() => { document.documentElement.dataset.mode = "read"; });
    await owner.waitForTimeout(500);
    await shot(owner, "manage-read");
    await readable(owner, "manage-read");
  });

  await step("deleting the account ends the membership", async () => {
    const member = paying[1];
    await member.getByRole("button", { name: "Delete account" }).click();
    await member.getByText("Your membership ends straight away too").waitFor();
    await member.getByRole("button", { name: "Delete my account" }).click();
    await member.getByRole("link", { name: "Start listening" }).waitFor();
    assert.deepEqual([...stripe.shop.subscriptions.values()].map(({ status }) => status), ["canceled"]);
  });

  await step("a member moves up to Premium, after seeing what it costs today", async () => {
    const member = await visitor("climber");
    await member.goto(`${server.url}/sign-in`);
    await signIn(member, "climber@example.com");
    await member.getByRole("button", { name: "Continue" }).click();
    await member.getByRole("heading", { level: 1 }).first().waitFor();
    await member.goto(`${server.url}/upgrade`);
    await member.getByRole("button", { name: "Try it free" }).click();
    await member.getByRole("link", { name: "Pay" }).click();
    await member.getByText("You're a member now.").waitFor();
    await member.goto(`${server.url}/account`);
    await member.getByRole("heading", { name: "Move up to Premium" }).waitFor();
    await member.getByRole("button", { name: "See what you'd pay today" }).click();
    await member.getByText("You pay nothing today.").waitFor();
    await member.getByRole("button", { name: "Not now" }).click();
    // The free days end, and the first month is paid.
    const plan = [...stripe.shop.subscriptions.values()].at(-1);
    plan.status = "active";
    await stripe.tell("invoice.paid", { id: stripe.shop.bill(plan.id, 1000).id });
    await stripe.tell("customer.subscription.updated", { id: plan.id });
    await member.reload();
    await member.getByRole("button", { name: "See what you'd pay today" }).click();
    await member.getByText(/You pay CA?\$1[45]\.\d\d today/).waitFor();
    await member.getByRole("heading", { name: "Move up to Premium" }).scrollIntoViewIfNeeded();
    await looks(member, "move-up");
    await member.evaluate(() => localStorage.setItem("language", "ar"));
    await member.reload();
    await member.getByRole("button", { name: "اعرف ما ستدفعه اليوم" }).click();
    await member.getByRole("button", { name: "انتقل الآن" }).scrollIntoViewIfNeeded();
    await looks(member, "move-up-arabic");
    await member.evaluate(() => localStorage.removeItem("language"));
    await member.reload();
    await member.getByRole("button", { name: "See what you'd pay today" }).click();
    await member.getByRole("button", { name: "Move up now" }).click();
    await member.getByText("Everything in Premium is open to you now.").waitFor();
    assert.equal(await member.getByRole("heading", { name: "Move up to Premium" }).count(), 0);
    await looks(member, "premium");
  });

  assert.deepEqual(problems, []);
  console.log("The payments run passed.");
} catch (error) {
  for (const [i, page] of browser.contexts().flatMap((context) => context.pages()).entries()) await shot(page, `failed-${i}`).catch(() => {});
  console.error(error, problems, server.log().slice(-2000));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
  stripe.stop();
}
