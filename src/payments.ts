import { brand } from "../brand/brand";
import type { MovePrice, MyMembership, Offer, Offers } from "../shared/types";
import { isOpen, isPaying, levelNow, levelOf } from "./access";
import type { Bindings, Listener } from "./env";
import { EPISODE_TABLES, FOR_MEMBERS, IS_LIVE, isFreeNow } from "./episodes";
import { isLiveKey, type Params, stripe, StripeError, VERSION } from "./stripe";
import { DAY_MS, fail } from "./util";

// Stripe says when something was paid, renewed, cancelled or refunded, in no fixed order and sometimes twice.
// So a message from Stripe is only a hint about what to look at. Each function here asks Stripe how that thing stands
// now and copies it, which gives the same result however often and in whatever order it runs.

export interface Setup { live: boolean; webhook_id: string; webhook_secret: string; portal_id: string; testers: string[] }
interface Price { id: string; kind: Offer["kind"]; target_id: string; period: Offer["period"]; amount: number; currency: string; trial_days: number; title: string }

/** Statuses in which a membership is running, so it could still charge someone. */
export const RUNNING = ["trialing", "active", "past_due"];
const DISPUTED = ["needs_response", "under_review", "appeal_needs_response", "appeal_under_review", "lost"];
const EVENTS = [
  "checkout.session.completed", "checkout.session.async_payment_succeeded", "invoice.paid",
  "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "customer.subscription.paused", "customer.subscription.resumed",
  "charge.refunded", "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed",
];
const WEBHOOK_PATH = "/api/stripe/webhook";

/** What a price is for, in words. Takes prices as p. */
export const TITLE = `CASE p.kind WHEN 'episode' THEN (SELECT title FROM episodes WHERE id = p.target_id) WHEN 'show' THEN (SELECT title FROM shows WHERE id = p.target_id) ELSE '' END`;
const PRICE = `SELECT p.id, p.kind, p.target_id, p.period, p.amount, p.currency, p.trial_days, coalesce(${TITLE}, '') AS title FROM prices p`;

const named = (price: Price): Price => (price.kind === "tier" ? { ...price, title: brand.tiers.find(({ id }) => id === price.target_id)?.name ?? "" } : price);

export async function readSetup(db: D1Database): Promise<Setup | null> {
  const row = await db.prepare("SELECT * FROM stripe_setup").first<Omit<Setup, "live" | "testers"> & { live: number; testers: string }>();
  return row && { ...row, live: row.live === 1, testers: JSON.parse(row.testers) as string[] };
}

// ---- What is for sale

/** The membership Stripe is running for someone, whether or not it opens anything just now. */
const runningOf = (env: Bindings, userId: string) =>
  env.MAIN_DB.prepare(
    `SELECT s.id, s.status, s.ends_at, p.period, EXISTS (SELECT 1 FROM paid_tiers t WHERE t.subscription_id = s.id) AS open FROM subscriptions s JOIN prices p ON p.id = s.price_id
     WHERE s.user_id = ? AND s.status IN (SELECT value FROM json_each(?)) ORDER BY s.created_at DESC LIMIT 1`,
  ).bind(userId, JSON.stringify(RUNNING)).first<{ id: string; status: string; ends_at: number | null; period: Offer["period"]; open: number }>();

/**
 * The prices this listener can pay now. Without an episode or a show, every level above the one they have.
 * Someone who already pays for a level can move up if it is paid as often, and if theirs isn't cancelled, late or refunded.
 */
export async function offersFor(env: Bindings, listener: Listener, { episode, show }: { episode?: string; show?: string }): Promise<Offers> {
  const now = Date.now();
  const live = episode ? await env.MAIN_DB.prepare(`SELECT e.show_id, e.is_free, e.paid_from FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND e.id = ?`).bind(now, episode).first<{ show_id: string; is_free: number; paid_from: number | null }>() : null;
  if (episode && !live) fail(404, "That episode isn't here.");
  const showId = live?.show_id ?? show ?? "";
  const open = episode ? await isOpen(env, listener, { id: episode, isFree: isFreeNow(live!) })
    : show ? isPaying(listener) || (await owns(env, listener.id, show)) : levelNow(listener) >= brand.tiers.length;
  if (open || !listener.canBuy) return { open, offers: [] };
  const { results } = await env.MAIN_DB.prepare(
    `${PRICE} WHERE p.ended_at IS NULL AND (p.kind = 'tier' OR (p.kind = 'episode' AND p.target_id = ?1)
       OR (p.kind = 'show' AND p.target_id = ?2 AND EXISTS (SELECT 1 FROM ${EPISODE_TABLES} WHERE e.show_id = ?2 AND ${FOR_MEMBERS.replace("?", "?3")} AND ${IS_LIVE.replace("?", "?3")})))
     ORDER BY p.kind = 'tier', p.kind = 'show', p.amount`,
  ).bind(episode ?? "", showId, now).all<Price>();
  const running = await runningOf(env, listener.id);
  const canMove = running !== null && running.open === 1 && running.ends_at === null && running.status !== "past_due";
  const level = levelNow(listener);
  const levels = results.filter((price) => price.kind === "tier" && levelOf(price.target_id) > level && (!running || (canMove && price.period === running.period)))
    .sort((a, b) => levelOf(a.target_id) - levelOf(b.target_id));
  // Any level opens every episode, so a locked one names only the lowest.
  const offered = [...results.filter(({ kind }) => kind !== "tier"), ...(episode || show ? levels.filter(({ target_id }) => target_id === levels[0]!.target_id) : levels)];
  const hadTrial = await env.MAIN_DB.prepare("SELECT 1 FROM subscriptions WHERE user_id = ?").bind(listener.id).first();
  return {
    open,
    offers: offered.map(named).filter(({ title }) => title).map((price) => ({
      priceId: price.id, kind: price.kind, period: price.period, title: price.title, amount: price.amount, currency: price.currency, trialDays: hadTrial ? 0 : price.trial_days,
      ...(price.kind === "tier" && { tier: price.target_id, isMove: running !== null }),
    })),
  };
}

const owns = async (env: Bindings, userId: string, showId: string) =>
  (await env.MAIN_DB.prepare("SELECT 1 FROM sales s JOIN prices p ON p.id = s.price_id WHERE s.user_id = ? AND s.status = 'paid' AND p.kind = 'show' AND p.target_id = ?").bind(userId, showId).first()) !== null;

const pageOf = ({ kind, target_id }: Price) => (kind === "tier" ? "/upgrade" : `/${kind}/${target_id}`);

async function customerFor(env: Bindings, listener: Listener): Promise<string> {
  const known = () => env.MAIN_DB.prepare("SELECT customer_id FROM payers WHERE user_id = ?").bind(listener.id).first<string>("customer_id");
  const found = await known();
  if (found) return found;
  const { id } = await stripe<{ id: string }>(env, "POST", "customers", { email: listener.email, metadata: { user_id: listener.id } });
  await env.MAIN_DB.prepare("INSERT INTO payers (user_id, customer_id) VALUES (?, ?) ON CONFLICT DO NOTHING").bind(listener.id, id).run();
  return (await known())!;
}

/** Starts a payment on Stripe's own page, and returns its address. */
export async function startCheckout(env: Bindings, listener: Listener, priceId: string): Promise<string> {
  const found = await env.MAIN_DB.prepare(`${PRICE} WHERE p.id = ?`).bind(priceId).first<Price>();
  if (!found) fail(404, "That price has changed. Reload the page and try again.");
  const price = named(found);
  const { open, offers } = await offersFor(env, listener, price.kind === "tier" ? {} : { [price.kind]: price.target_id });
  if (open) fail(409, "This is already open to you.");
  if (price.kind === "tier" && (await runningOf(env, listener.id))) {
    fail(409, "You already have a membership. You can manage it on your You page.");
  }
  const offer = offers.find((one) => one.priceId === priceId) ?? fail(409, "That price has changed. Reload the page and try again.");
  const metadata = { price_id: price.id, user_id: listener.id };
  const session = (customer: string) => stripe<{ url: string }>(env, "POST", "checkout/sessions", {
    mode: price.period === "once" ? "payment" : "subscription",
    customer, client_reference_id: listener.id, metadata,
    line_items: [{ quantity: 1, price_data: {
      currency: price.currency, unit_amount: price.amount, product_data: { name: price.kind === "tier" ? `${brand.name} ${price.title}` : price.title },
      ...(price.period === "once" ? {} : { recurring: { interval: price.period } }),
    } }],
    ...(price.period === "once" ? { payment_intent_data: { metadata } } : { subscription_data: { metadata, trial_period_days: offer.trialDays || undefined } }),
    success_url: `${env.BASE_URL}/bought?session={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.BASE_URL}${pageOf(price)}`,
  } satisfies Params);
  const customer = await customerFor(env, listener);
  try {
    return (await session(customer)).url;
  } catch (error) {
    if (!(error instanceof StripeError && error.code === "resource_missing" && error.param === "customer")) throw error;
    // Someone removed them in Stripe, so they start afresh there.
    await env.MAIN_DB.prepare("DELETE FROM payers WHERE customer_id = ?").bind(customer).run();
    return (await session(await customerFor(env, listener))).url;
  }
}

// ---- Moving up a level

/** An amount shown longer ago than this is worked out again. */
const MOVE_FRESH_MS = 3600_000;

async function moving(env: Bindings, listener: Listener, priceId: string) {
  const offer = (await offersFor(env, listener, {})).offers.find((one) => one.priceId === priceId && one.isMove) ?? fail(409, "That price has changed. Reload the page and try again.");
  const running = (await runningOf(env, listener.id))!;
  return { offer, id: running.id, isTrial: running.status === "trialing", now: await stripe<Subscription>(env, "GET", `subscriptions/${running.id}`) };
}

/** What moving up would charge today. Nothing changes yet. */
export async function movePrice(env: Bindings, listener: Listener, priceId: string): Promise<MovePrice> {
  const { offer, id, isTrial, now } = await moving(env, listener, priceId);
  const at = Math.floor(Date.now() / 1000);
  if (isTrial) return { amount: 0, currency: offer.currency, at: at * 1000 };
  const item = now.items.data[0]!;
  const preview = await stripe<{ lines: { data: { amount: number; parent: { subscription_item_details?: { proration: boolean } | null; invoice_item_details?: { proration: boolean } | null } | null }[] } }>(env, "POST", "invoices/create_preview", {
    subscription: id,
    subscription_details: {
      items: [{ id: item.id, price_data: { currency: offer.currency, unit_amount: offer.amount, product: item.price.product, recurring: { interval: offer.period } } }],
      proration_behavior: "always_invoice", proration_date: at,
    },
  });
  // The preview can also hold the next ordinary payment, which isn't charged today.
  const today = preview.lines.data.filter(({ parent }) => parent?.subscription_item_details?.proration || parent?.invoice_item_details?.proration);
  return { amount: Math.max(0, today.reduce((sum, { amount }) => sum + amount, 0)), currency: offer.currency, at: at * 1000 };
}

/** Moves someone up at the amount they were shown. If the payment fails, Stripe changes nothing, and neither does this. */
export async function moveUp(env: Bindings, listener: Listener, priceId: string, at: number): Promise<void> {
  if (at > Date.now() || at < Date.now() - MOVE_FRESH_MS) fail(409, "That price has changed. Reload the page and try again.");
  const { offer, id, isTrial, now } = await moving(env, listener, priceId);
  const price = await stripe<{ id: string }>(env, "POST", "prices", {
    currency: offer.currency, unit_amount: offer.amount, recurring: { interval: offer.period }, product_data: { name: `${brand.name} ${offer.title}` },
  });
  const moved = await stripe<Subscription>(env, "POST", `subscriptions/${id}`, {
    items: [{ id: now.items.data[0]!.id, price: price.id }], metadata: { price_id: priceId, user_id: listener.id },
    proration_behavior: "always_invoice", proration_date: isTrial ? undefined : Math.floor(at / 1000), payment_behavior: "error_if_incomplete",
  }).catch((error) => {
    if (!(error instanceof StripeError && error.status === 402)) throw error;
    console.error(error);
    fail(402, "Your card wasn't accepted, so nothing was charged and your membership is as it was. Check your card on your You page, or send us a message.");
  });
  // The level first. Stripe reports the payment too, so it is recorded even if looking at it now fails.
  await syncSubscription(env, id);
  if (moved.latest_invoice) await syncInvoice(env, moved.latest_invoice).catch((error) => console.error("Payment not recorded yet:", error));
}

/** Stripe's own page for changing a card and seeing receipts. It can cancel there too. */
export async function billingPage(env: Bindings, listener: Listener): Promise<string> {
  const setup = await readSetup(env.MAIN_DB);
  const customer = await env.MAIN_DB.prepare("SELECT customer_id FROM payers WHERE user_id = ?").bind(listener.id).first<string>("customer_id");
  if (!setup || !customer) fail(404, "You haven't bought anything yet.");
  return (await stripe<{ url: string }>(env, "POST", "billing_portal/sessions", { customer, configuration: setup.portal_id, return_url: `${env.BASE_URL}/account` })).url;
}

export async function membershipOf(db: D1Database, userId: string): Promise<MyMembership | null> {
  const row = await db.prepare(
    `SELECT p.target_id AS tier, p.amount, p.currency, p.period, s.status, s.trial_ends_at, s.period_ends_at, s.ends_at FROM subscriptions s JOIN prices p ON p.id = s.price_id
     WHERE s.user_id = ? AND s.status IN (SELECT value FROM json_each(?)) ORDER BY s.created_at DESC LIMIT 1`,
  ).bind(userId, JSON.stringify(RUNNING)).first<{ tier: string; amount: number; currency: string; period: "month" | "year"; status: string; trial_ends_at: number | null; period_ends_at: number | null; ends_at: number | null }>();
  return row && {
    tier: row.tier, amount: row.amount, currency: row.currency, period: row.period, isTrial: row.status === "trialing", isLate: row.status === "past_due",
    nextAt: row.status === "trialing" ? row.trial_ends_at : row.period_ends_at, endsAt: row.ends_at,
  };
}

// ---- Copying from Stripe

interface Session { id: string; mode: string; payment_status: string; client_reference_id: string | null; metadata: Record<string, string> | null; amount_total: number; currency: string; payment_intent: string | null; subscription: string | null; invoice: string | null }
interface Subscription {
  id: string; status: string; metadata: Record<string, string>; created: number; trial_end: number | null; cancel_at: number | null; cancel_at_period_end: boolean;
  canceled_at: number | null; cancellation_details: { reason: string | null } | null;
  latest_invoice: string | null; items: { data: { id: string; current_period_end: number; price: { product: string } }[] };
}
interface Invoice {
  id: string; status: string; amount_paid: number; currency: string;
  parent: { subscription_details: { subscription: string; metadata: Record<string, string> | null } | null } | null;
  payments?: { data: { status: string; payment: { payment_intent?: string | null } }[] };
}

/** How one payment stands: how much was given back, and whether the buyer's bank is taking it back. */
async function paymentNow(env: Bindings, id: string) {
  const [payment, disputes] = await Promise.all([
    stripe<{ latest_charge: { refunded: boolean; amount_refunded: number } | null }>(env, "GET", `payment_intents/${id}`, { expand: ["latest_charge"] }),
    stripe<{ data: { status: string }[] }>(env, "GET", "disputes", { payment_intent: id, limit: 10 }),
  ]);
  const charge = payment.latest_charge;
  return {
    refunded: charge?.amount_refunded ?? 0,
    status: disputes.data.some(({ status }) => DISPUTED.includes(status)) ? "disputed" : charge?.refunded ? "refunded" : "paid",
  };
}

async function recordSale(env: Bindings, sale: { id: string; metadata: Record<string, string> | null; amount: number; currency: string; payment: string | null }): Promise<void> {
  const price = await env.MAIN_DB.prepare(`${PRICE} WHERE p.id = ?`).bind(sale.metadata?.price_id ?? "").first<Price>();
  // The same Stripe account can sell other things. Those aren't ours to record.
  if (!price) return;
  const { refunded, status } = sale.payment ? await paymentNow(env, sale.payment) : { refunded: 0, status: "paid" };
  await env.MAIN_DB.prepare(
    `INSERT INTO sales (id, user_id, price_id, title, amount, refunded, currency, status, payment_intent, paid_at)
     VALUES (?1, (SELECT "id" FROM "user" WHERE "id" = ?2), ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) ON CONFLICT (id) DO UPDATE SET refunded = ?6, status = ?8`,
  ).bind(sale.id, sale.metadata?.user_id ?? "", price.id, named(price).title, sale.amount, refunded, sale.currency, status, sale.payment, Date.now()).run();
}

export async function syncSession(env: Bindings, id: string): Promise<Session> {
  const session = await stripe<Session>(env, "GET", `checkout/sessions/${id}`);
  if (session.mode === "subscription") {
    if (session.invoice) await syncInvoice(env, session.invoice);
    if (session.subscription) await syncSubscription(env, session.subscription);
  } else if (session.payment_status === "paid") {
    await recordSale(env, { id: session.id, metadata: session.metadata, amount: session.amount_total, currency: session.currency, payment: session.payment_intent });
  }
  return session;
}

async function syncInvoice(env: Bindings, id: string): Promise<void> {
  const invoice = await stripe<Invoice>(env, "GET", `invoices/${id}`, { expand: ["payments"] });
  const from = invoice.parent?.subscription_details;
  if (!from) return;
  // A free trial starts with an invoice for nothing, which isn't a sale.
  if (invoice.status === "paid" && invoice.amount_paid > 0) {
    const payment = invoice.payments?.data.find(({ status }) => status === "paid")?.payment.payment_intent ?? null;
    await recordSale(env, { id: invoice.id, metadata: from.metadata, amount: invoice.amount_paid, currency: invoice.currency, payment });
  }
}

export async function syncSubscription(env: Bindings, id: string): Promise<void> {
  const now = await stripe<Subscription>(env, "GET", `subscriptions/${id}`);
  const { price_id, user_id } = now.metadata;
  const known = await env.MAIN_DB.prepare('SELECT (SELECT 1 FROM prices WHERE id = ?) AS price, (SELECT 1 FROM "user" WHERE "id" = ?) AS person').bind(price_id ?? "", user_id ?? "").first<{ price: number | null; person: number | null }>();
  if (!known!.price) return;
  // They deleted their account while paying. Nobody would be left to cancel it.
  if (!known!.person && RUNNING.includes(now.status)) return cancelNow(env, id);
  const at = (seconds: number | null | undefined) => (seconds ? seconds * 1000 : null);
  const periodEnd = at(now.items.data[0]?.current_period_end);
  await env.MAIN_DB.prepare(
    `INSERT INTO subscriptions (id, user_id, price_id, status, trial_ends_at, period_ends_at, ends_at, latest_invoice, created_at, cancelled_at)
     VALUES (?1, (SELECT "id" FROM "user" WHERE "id" = ?2), ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
     ON CONFLICT (id) DO UPDATE SET price_id = ?3, status = ?4, trial_ends_at = ?5, period_ends_at = ?6, ends_at = ?7, latest_invoice = ?8, cancelled_at = ?10,
       come_back_told_at = iif(cancelled_at IS ?10, come_back_told_at, NULL), come_back_answered_at = iif(cancelled_at IS ?10, come_back_answered_at, NULL)`,
  ).bind(id, user_id!, price_id!, now.status, at(now.trial_end), periodEnd, at(now.cancel_at) ?? (now.cancel_at_period_end ? periodEnd : null), now.latest_invoice, now.created * 1000,
    // Only when someone chose it. One that ended because a card kept failing wasn't cancelled by anyone.
    now.cancellation_details?.reason === "cancellation_requested" ? at(now.canceled_at) : null).run();
}

async function syncPayment(env: Bindings, id: string | null): Promise<void> {
  // One that isn't recorded yet needs nothing here, because recording it looks at refunds too.
  if (!id || !(await env.MAIN_DB.prepare("SELECT 1 FROM sales WHERE payment_intent = ?").bind(id).first())) return;
  const { refunded, status } = await paymentNow(env, id);
  await env.MAIN_DB.prepare("UPDATE sales SET refunded = ?, status = ? WHERE payment_intent = ?").bind(refunded, status, id).run();
}

export interface StripeEvent { type: string; livemode: boolean; data: { object: { id: string; payment_intent?: string | null; parent?: Invoice["parent"] } } }

export async function handleEvent(env: Bindings, { type, data: { object } }: StripeEvent): Promise<void> {
  if (type.startsWith("checkout.session.")) await syncSession(env, object.id);
  else if (type.startsWith("customer.subscription.")) await syncSubscription(env, object.id);
  else if (type === "invoice.paid") await syncInvoice(env, object.id);
  else if (type === "charge.refunded" || type.startsWith("charge.dispute.")) await syncPayment(env, object.payment_intent ?? null);
}

/** Looks again at memberships that should have renewed or ended by now, in case a message from Stripe never arrived. */
export async function checkMemberships(env: Bindings, now: number): Promise<void> {
  const setup = await readSetup(env.MAIN_DB);
  if (!env.STRIPE_SECRET_KEY || !setup || setup.live !== isLiveKey(env)) return;
  const { results } = await env.MAIN_DB.prepare("SELECT id FROM subscriptions WHERE status IN (SELECT value FROM json_each(?)) AND (period_ends_at < ?2 OR trial_ends_at < ?2 AND status = 'trialing' OR status = 'past_due') ORDER BY period_ends_at LIMIT 100")
    .bind(JSON.stringify(RUNNING), now - DAY_MS / 24).all<{ id: string }>();
  for (const { id } of results) await syncSubscription(env, id).catch((error) => console.error("Membership not checked:", error));
}

// ---- Ending and connecting

async function cancelNow(env: Bindings, id: string): Promise<void> {
  await stripe(env, "DELETE", `subscriptions/${id}`).catch((error) => {
    // Already gone at Stripe, which is what was wanted.
    if (!(error instanceof StripeError && error.status === 404)) throw error;
  });
}

/** For someone deleting their account, so they are never charged again. If Stripe can't be reached, nothing is deleted. */
export async function endMemberships(env: Bindings, userId: string): Promise<void> {
  const { results } = await env.MAIN_DB.prepare("SELECT id FROM subscriptions WHERE user_id = ? AND status NOT IN ('canceled', 'incomplete_expired')").bind(userId).all<{ id: string }>();
  for (const { id } of results) {
    await cancelNow(env, id).catch((error) => {
      console.error(error);
      fail(502, "We couldn't end your membership just now, so your account is still here. Please try again.");
    });
    await env.MAIN_DB.prepare("UPDATE subscriptions SET status = 'canceled' WHERE id = ?").bind(id).run();
  }
}

/** Tells Stripe where to send news of payments, and sets up the page where people manage their membership. */
export async function connect(env: Bindings): Promise<void> {
  if (!env.STRIPE_SECRET_KEY) fail(409, "Save your Stripe key in Cloudflare first.");
  const live = isLiveKey(env);
  if (live && !brand.payments.live) fail(409, "This is a key for real payments, and the app is still in test mode. Use the key that starts with sk_test_.");
  const before = await readSetup(env.MAIN_DB);
  if (before?.live && !live) fail(409, "Real payments have already been taken, so the app can't go back to test mode.");
  const url = `${env.BASE_URL}${WEBHOOK_PATH}`;
  // The signing secret is only shown once, so an earlier connection to this same address is replaced.
  const existing = await stripe<{ data: { id: string; url: string }[] }>(env, "GET", "webhook_endpoints", { limit: 100 });
  const webhook = await stripe<{ id: string; secret: string }>(env, "POST", "webhook_endpoints", { url, enabled_events: EVENTS, api_version: VERSION, description: brand.name });
  const portal = await stripe<{ id: string }>(env, "POST", "billing_portal/configurations", {
    business_profile: { privacy_policy_url: `${env.BASE_URL}/privacy` },
    features: { invoice_history: { enabled: true }, payment_method_update: { enabled: true }, subscription_cancel: { enabled: true, mode: "at_period_end" } },
  });
  await env.MAIN_DB.batch([
    // Test purchases were never real, so none of them carry over to real payments.
    ...(before && !before.live && live ? ["sales", "subscriptions", "payers"].map((table) => env.MAIN_DB.prepare(`DELETE FROM ${table}`)) : []),
    env.MAIN_DB.prepare(
      `INSERT INTO stripe_setup (id, live, webhook_id, webhook_secret, portal_id, connected_at) VALUES (1, ?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (id) DO UPDATE SET live = ?1, webhook_id = ?2, webhook_secret = ?3, portal_id = ?4, connected_at = ?5`,
    ).bind(live ? 1 : 0, webhook.id, webhook.secret, portal.id, Date.now()),
  ]);
  for (const old of existing.data.filter((one) => one.url === url)) await stripe(env, "DELETE", `webhook_endpoints/${old.id}`).catch((error) => console.error("Old connection not removed:", error));
}
