import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { handleAuth, limitCodes, loadListener } from "./auth";
import type { AppEnv, Bindings } from "./env";
import { calendar } from "./routes/calendar";
import { prayerAlerts } from "./routes/prayerAlerts";
import { deeds } from "./routes/deeds";
import { syncCalendars } from "./calendars";
import { sendPrayerAlerts } from "./prayerAlerts";
import { account } from "./routes/account";
import { admin } from "./routes/admin";
import { announcements } from "./routes/announcements";
import { members } from "./routes/members";
import { messages } from "./routes/messages";
import { voice } from "./routes/voice";
import { groups } from "./routes/groups";
import { audio } from "./routes/audio";
import { catalogue } from "./routes/catalogue";
import { feedback } from "./routes/feedback";
import { payments, stripeWebhook } from "./routes/payments";
import { invite } from "./routes/invite";
import { kids } from "./routes/kids";
import { listening } from "./routes/listening";
import { ownNotes } from "./routes/ownNotes";
import { ownReminders } from "./routes/ownReminders";
import { posts } from "./routes/posts";
import { reflections } from "./routes/reflections";
import { reminders } from "./routes/reminders";
import { search } from "./routes/search";
import { searches } from "./routes/searches";
import { weekly } from "./routes/weekly";
import { topics } from "./routes/topics";
import { trivia } from "./routes/trivia";
import { transcripts } from "./routes/transcripts";
import { postDrafts } from "./routes/drafts";
import { chapters } from "./routes/chapters";
import { sendOwnerAlerts } from "./alerts";
import { sendAnnouncements } from "./announcements";
import { sendDaily } from "./daily";
import { sendOwnReminders } from "./ownReminders";
import { sendDeeds } from "./deeds";
import { sendDueReminders } from "./reminders";
import { episodePage } from "./preview";
import { nightly } from "./stats";
import { runTranscripts } from "./transcripts";
import { runDrafts } from "./drafts";
import { runChapters } from "./chapters";
import { inviteBack } from "./leaving";
import { remindAway } from "./updates";
import { offsetsFrom, type ServerClock } from "../shared/clock";
import { sendWeekly } from "./weekly";
import { fail, timeZone } from "./util";
import { brand } from "../brand/brand";

/** Must match the nightly entry under "crons" in wrangler.jsonc. The other entry sends reminders and notifications. */
const NIGHTLY = "10 8 * * *";

export const app = new Hono<AppEnv>().basePath("/api");

// Stripe has no Origin or sign-in. Its signature is checked instead.
app.route("/", stripeWebhook);

app.use(async (c, next) => {
  // Browsers send Origin with every change, so another website can't act as a signed-in listener.
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== new URL(c.env.BASE_URL).origin) {
    fail(403, "That request came from another site.");
  }
  await next();
  if (!c.res.headers.has("cache-control")) c.header("cache-control", "private, no-store");
  c.header("x-content-type-options", "nosniff");
});

// The only sign-in routes that exist. Everything else the library offers stays closed.
app.post("/auth/email-otp/send-verification-otp", limitCodes, handleAuth);
app.post("/auth/sign-in/email-otp", handleAuth);
app.post("/auth/sign-out", handleAuth);

// Phones check their clock here, signed in or not.
app.get("/clock", (c) => {
  const asked = c.req.query("zone") ?? "";
  if (asked !== "UTC" && timeZone(asked) === "UTC") fail(400, "We don't know that time zone.");
  const now = Date.now();
  return c.json<ServerClock>({ now, ...offsetsFrom(now, asked) });
});

app.use(loadListener);
app.route("/", catalogue);
app.route("/", audio);
app.route("/", account);
app.route("/", listening);
app.route("/", kids);
app.route("/", reminders);
app.route("/", feedback);
app.route("/", topics);
app.route("/", invite);
app.route("/", payments);
app.route("/", reflections);
app.route("/", announcements);
app.route("/", members);
app.route("/", groups);
app.route("/", messages);
app.route("/", voice);
app.route("/", search);
app.route("/", searches);
if (brand.features.weekly) app.route("/", weekly);
app.route("/", posts);
app.route("/", ownNotes);
if (brand.features.adhkar || brand.features.prayerPoints) app.route("/", ownReminders);
app.route("/", transcripts);
app.route("/", postDrafts);
app.route("/", chapters);
if (brand.features.prayerCalendar && brand.features.prayerTimes) app.route("/", calendar);
if (brand.features.trivia) app.route("/", trivia);
if (brand.features.prayerAlerts && brand.features.prayerTimes) app.route("/", prayerAlerts);
if (brand.features.deeds) app.route("/", deeds);
app.route("/admin", admin);

app.notFound((c) => c.json({ message: "That page isn't here." }, 404));
app.onError((error, c) => {
  if (error instanceof HTTPException) return c.json({ message: error.message }, error.status);
  console.error(error);
  return c.json({ message: "Something went wrong on our side. Please try again." }, 500);
});

/** Shares out how many phones one run may reach. What people asked for by the clock goes first, up to half. */
async function sendToMany(env: Bindings, now: number): Promise<void> {
  const most = Number(env.NOTIFICATIONS_PER_RUN);
  // A prayer begins at the same minute for everyone nearby, and can't wait, so its alerts may use the whole run.
  let left = most - await sendPrayerAlerts(env, now, most).catch((error) => {
    console.error(error);
    return 0;
  });
  for (const send of [sendDaily, sendOwnReminders, sendDeeds, inviteBack, remindAway, sendWeekly]) {
    left -= await send(env, now, Math.max(0, left - Math.floor(most / 2))).catch((error) => {
      console.error(error);
      return 0;
    });
  }
  await sendAnnouncements(env, now, left);
}

export default {
  fetch(request, env, context) {
    const [, episodeId] = /^\/episode\/([\w-]+)$/.exec(new URL(request.url).pathname) ?? [];
    return episodeId && ["GET", "HEAD"].includes(request.method) ? episodePage(request, env, episodeId) : app.fetch(request, env, context);
  },
  async scheduled(controller, env) {
    if (controller.cron === NIGHTLY) await nightly(env, controller.scheduledTime);
    else {
      const results = await Promise.allSettled([sendDueReminders(env, controller.scheduledTime), sendToMany(env, controller.scheduledTime), sendOwnerAlerts(env, controller.scheduledTime), runTranscripts(env, controller.scheduledTime), runDrafts(env, controller.scheduledTime), runChapters(env, controller.scheduledTime), syncCalendars(env, controller.scheduledTime)]);
      for (const result of results) if (result.status === "rejected") console.error(result.reason);
    }
  },
} satisfies ExportedHandler<Bindings>;
