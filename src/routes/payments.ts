import { Hono } from "hono";
import { brand } from "../../brand/brand";
import { leaving } from "../../brand/leaving";
import type { AdminPrice, Offer, PaymentsPage, Sale } from "../../shared/types";
import { adminOnly, readyListener } from "../auth";
import type { AppContext, AppEnv } from "../env";
import { billingPage, connect, handleEvent, movePrice, moveUp, offersFor, readSetup, startCheckout, type StripeEvent, syncSession } from "../payments";
import { answerComeBack, leave, readLeaving, saveReason, stay } from "../leaving";
import { isLiveKey, signedByStripe, StripeError } from "../stripe";
import { logged } from "./admin";
import { emailAddress, fail, readJson, text, uuid, whole } from "../util";

const SHOWN = 100;
const MAX_TESTERS = 20;
/** Stripe refuses less than 50 cents. */
const LEAST = 50;
const MOST = 1_000_000;
const LONGEST_NOTE = 2000;
const PERIODS = { episode: ["once"], show: ["once"], tier: ["month", "year"] } as const;

/** Turns a refusal from Stripe into something a listener can act on. The details go to the log. */
async function asking<T>(work: Promise<T>, otherwise = "We couldn't reach the payment page. Nothing was charged. Please try again."): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (!(error instanceof StripeError || (error as Error).name === "TimeoutError")) throw error;
    console.error(error);
    fail(502, otherwise);
  }
}

/** Where Stripe reports payments. Anything it can't finish is answered with an error, so Stripe sends it again. */
export const stripeWebhook = new Hono<AppEnv>().post("/stripe/webhook", async (c) => {
  const body = await c.req.text();
  const setup = await readSetup(c.env.MAIN_DB);
  if (!setup || !(await signedByStripe(setup.webhook_secret, c.req.header("stripe-signature") ?? "", body, Date.now()))) fail(400, "That didn't come from Stripe.");
  const event = JSON.parse(body) as StripeEvent;
  if (event.livemode === setup.live) await handleEvent(c.env, event);
  return c.json({ ok: true });
});

function reasonIn(body: Record<string, unknown>) {
  const reason = body.reason ?? "";
  if (reason !== "" && !leaving.reasons.some(({ id }) => id === reason)) fail(400, "That request was not understood.");
  return { reason: reason as string, note: text(body.note, "What you wrote", LONGEST_NOTE, false) };
}

const kindOf = (value: unknown): Offer["kind"] => (Object.keys(PERIODS) as Offer["kind"][]).find((kind) => kind === value) ?? fail(400, "That request was not understood.");

async function target(c: AppContext, kind: Offer["kind"], id: unknown): Promise<string> {
  if (kind === "tier") return brand.tiers.find((tier) => tier.id === id)?.id ?? fail(404, "That level isn't here.");
  const found = await c.env.MAIN_DB.prepare(`SELECT id FROM ${kind}s WHERE id = ?`).bind(uuid(id, "That")).first<string>("id");
  return found ?? fail(404, `That ${kind} isn't here.`);
}

async function pricesOf(c: AppContext, kind: Offer["kind"], id: string): Promise<AdminPrice[]> {
  const { results } = await c.env.MAIN_DB.prepare("SELECT period, amount, trial_days AS trialDays FROM prices WHERE kind = ? AND target_id = ? AND ended_at IS NULL").bind(kind, id).all<AdminPrice>();
  return PERIODS[kind].map((period) => results.find((one) => one.period === period) ?? { period, amount: null, trialDays: 0 });
}

export const payments = new Hono<AppEnv>()
  .get("/offers", async (c) => {
    const listener = readyListener(c);
    const one = (name: string) => (c.req.query(name) === undefined ? undefined : uuid(c.req.query(name), "That"));
    return c.json(await offersFor(c.env, listener, { episode: one("episode"), show: one("show") }));
  })
  .post("/checkout", async (c) => {
    const listener = readyListener(c);
    return c.json({ url: await asking(startCheckout(c.env, listener, uuid((await readJson(c)).priceId, "Price"))) });
  })
  /** Asked when someone comes back from paying, so what they bought opens even if Stripe's own message is late. */
  .post("/checkout/done", async (c) => {
    const listener = readyListener(c);
    const { session: id } = await readJson(c);
    if (typeof id !== "string" || !/^cs_\w{1,200}$/.test(id)) fail(400, "That request was not understood.");
    const session = await asking(syncSession(c.env, id));
    if (session.client_reference_id !== listener.id) fail(404, "That payment isn't here.");
    const price = await c.env.MAIN_DB.prepare("SELECT kind, target_id FROM prices WHERE id = ?").bind(session.metadata?.price_id ?? "").first<{ kind: Offer["kind"]; target_id: string }>();
    if (!price) fail(404, "That payment isn't here.");
    // Some ways to pay take days to clear. Until then nothing opens.
    return c.json({ paid: session.payment_status !== "unpaid", kind: price.kind, to: price.kind === "tier" ? "/" : `/${price.kind}/${price.target_id}`, tier: price.kind === "tier" ? price.target_id : undefined });
  })
  .post("/billing", async (c) => c.json({ url: await asking(billingPage(c.env, readyListener(c))) }))
  /** What moving up a level costs today, asked before anyone agrees to it. */
  .post("/membership/move/price", async (c) => {
    const listener = readyListener(c);
    return c.json(await asking(movePrice(c.env, listener, uuid((await readJson(c)).priceId, "Price"))));
  })
  .post("/membership/move", async (c) => {
    const listener = readyListener(c);
    const body = await readJson(c);
    await asking(moveUp(c.env, listener, uuid(body.priceId, "Price"), whole(body.at, "Time", 0, Number.MAX_SAFE_INTEGER)), "We couldn't change your membership just now. Please try again.");
    return c.json({ ok: true });
  })
  /** Cancels straight away, whether or not they say why. */
  .post("/membership/cancel", async (c) => {
    const listener = readyListener(c);
    const said = reasonIn(await readJson(c));
    const isNew = await asking(leave(c.env, listener), "We couldn't cancel just now, so your membership is still running. Please try again.");
    if (isNew) await saveReason(c.env, listener, { ...said, cancelled: true });
    return c.json({ ok: true });
  })
  /** Someone thought about leaving, told us why, and stayed. */
  .post("/membership/concern", async (c) => {
    const listener = readyListener(c);
    await saveReason(c.env, listener, { ...reasonIn(await readJson(c)), cancelled: false });
    return c.json({ ok: true });
  })
  .post("/membership/keep", async (c) => {
    await asking(stay(c.env, readyListener(c)), "We couldn't change your membership just now. Please try again.");
    return c.json({ ok: true });
  })
  .post("/membership/come-back/answered", async (c) => {
    await answerComeBack(c.env, readyListener(c).id);
    return c.json({ ok: true });
  })

  .get("/admin/payments", adminOnly, async (c) => {
    const db = c.env.MAIN_DB;
    const setup = await readSetup(db);
    const month = new Date();
    const [counts, money, sales] = await db.batch([
      db.prepare("SELECT COUNT(*) AS subscribers, COUNT(CASE WHEN trial THEN 1 END) AS trials FROM paid_tiers WHERE user_id IS NOT NULL"),
      db.prepare("SELECT coalesce(SUM(amount - refunded), 0) AS inAll, coalesce(SUM(CASE WHEN paid_at >= ? THEN amount - refunded END), 0) AS thisMonth FROM sales WHERE status <> 'disputed'").bind(Date.UTC(month.getUTCFullYear(), month.getUTCMonth())),
      db.prepare(
        `SELECT s.id, s.title, p.period, s.amount, s.refunded, s.currency, s.status, s.paid_at AS paidAt, s.user_id AS userId, coalesce(f.display_name, u."email") AS who
         FROM sales s JOIN prices p ON p.id = s.price_id LEFT JOIN "user" u ON u."id" = s.user_id LEFT JOIN profiles f ON f.user_id = s.user_id ORDER BY s.paid_at DESC LIMIT ${SHOWN}`,
      ),
    ]);
    const left = await readLeaving(db);
    const key = !c.env.STRIPE_SECRET_KEY ? "none" : isLiveKey(c.env) ? "live" : "test";
    return c.json<PaymentsPage>({
      key, connected: setup !== null && key !== "none" && setup.live === (key === "live"), testers: setup?.testers ?? [], currency: brand.payments.currency,
      ...(counts!.results[0] as { subscribers: number; trials: number }), ...(money!.results[0] as { inAll: number; thisMonth: number }), sales: sales!.results as Sale[], leaving: left,
    });
  })
  .post("/admin/payments/connect", adminOnly, async (c) => {
    await connect(c.env).catch((error) => {
      if (!(error instanceof StripeError)) throw error;
      console.error(error);
      fail(502, error.status === 401 ? "Stripe didn't accept that key. Copy it again and save it in Cloudflare." : "Stripe refused to connect. Check that you saved the whole secret key, then try again.");
    });
    return c.json({ ok: true });
  })
  .put("/admin/payments/testers", adminOnly, async (c) => {
    const { emails } = await readJson(c);
    if (!Array.isArray(emails) || emails.length > MAX_TESTERS) fail(400, `Name at most ${MAX_TESTERS} testers.`);
    const { meta } = await c.env.MAIN_DB.prepare("UPDATE stripe_setup SET testers = ?").bind(JSON.stringify([...new Set((emails as unknown[]).map(emailAddress))])).run();
    if (meta.changes === 0) fail(409, "Connect Stripe first.");
    return c.json({ ok: true });
  })
  .get("/admin/prices/:kind/:id", adminOnly, async (c) => {
    const kind = kindOf(c.req.param("kind"));
    return c.json(await pricesOf(c, kind, await target(c, kind, c.req.param("id"))));
  })
  /** Sets, changes or withdraws one price. People already paying keep theirs. */
  .put("/admin/prices/:kind/:id", adminOnly, async (c) => {
    const kind = kindOf(c.req.param("kind"));
    const id = await target(c, kind, c.req.param("id"));
    const body = await readJson(c);
    const period = PERIODS[kind].find((one) => one === body.period) ?? fail(400, "That request was not understood.");
    const amount = body.amount === null ? null : whole(body.amount, "Price", LEAST, MOST);
    const trialDays = kind === "tier" ? whole(body.trialDays ?? 0, "Free days", 0, 90) : 0;
    const same = (await pricesOf(c, kind, id)).some((one) => one.period === period && one.amount === amount && one.trialDays === (amount === null ? one.trialDays : trialDays));
    if (!same) {
      await c.env.MAIN_DB.batch([
        c.env.MAIN_DB.prepare("UPDATE prices SET ended_at = ? WHERE kind = ? AND target_id = ? AND period = ? AND ended_at IS NULL").bind(Date.now(), kind, id, period),
        ...(amount === null ? [] : [c.env.MAIN_DB.prepare("INSERT INTO prices (id, kind, target_id, period, amount, currency, trial_days, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(crypto.randomUUID(), kind, id, period, amount, brand.payments.currency, trialDays, Date.now())]),
        logged(c, amount === null ? `Removed price (${period})` : `Set price (${period}): ${amount} ${brand.payments.currency}${trialDays ? `, ${trialDays} days free` : ""}`, id),
      ]);
    }
    return c.json(await pricesOf(c, kind, id));
  });
