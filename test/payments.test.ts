import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { brand } from "../brand/brand";
import { leaving } from "../brand/leaving";
import worker from "../src/index";
import { checkMemberships } from "../src/payments";
import { FakeStripe, signature } from "./fakeStripe";
import { addEpisode, call, count, env, OWNER, PHONE_KEYS, signIn } from "./helpers";

const DAY = 86_400_000;
let shop: FakeStripe;
let owner: string;

const send = (path: string, method: string, cookie: string, body: unknown = {}) => call(`/api${path}`, { method, cookie, body });
const read = async (path: string, cookie: string) => (await call(`/api${path}`, { cookie })).json<any>();
const listen = async (cookie: string | undefined, id: string) => (await call(`/api/audio/${id}`, { cookie })).status;
const price = (kind: string, id: string, amount: number | null, period = "once", trialDays = 0) => send(`/admin/prices/${kind}/${id}`, "PUT", owner, { period, amount, trialDays });

/** Tells the app that something happened, as Stripe would. */
async function tell(type: string, object: Record<string, unknown>, { secret = shop.webhooks[0]!.secret as string, at = Date.now(), live = false } = {}) {
  const raw = JSON.stringify({ type, livemode: live, data: { object } });
  return call("/api/stripe/webhook", { method: "POST", raw, headers: { "stripe-signature": await signature(secret, raw, at), origin: "" } });
}

/** Chooses an offer and goes to Stripe's page. Gives back the checkout's id. */
async function choose(cookie: string, where = "", pick = 0): Promise<string> {
  const { offers } = await read(`/offers${where}`, cookie);
  const reply = await send("/checkout", "POST", cookie, { priceId: offers[pick].priceId });
  expect(reply.status).toBe(200);
  return (await reply.json<{ url: string }>()).url.split("/").at(-1)!;
}
async function buy(cookie: string, where = "", pick = 0) {
  const session = shop.pay(await choose(cookie, where, pick));
  expect((await tell("checkout.session.completed", { id: session.id })).status).toBe(200);
  return session;
}

beforeEach(async () => {
  shop = new FakeStripe();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host !== "stripe.test") throw new Error(`Unexpected request to ${url.host}`);
    const values = init?.body instanceof URLSearchParams ? init.body : url.searchParams;
    const [status, body] = shop.answer(init?.method ?? "GET", url.pathname.slice(4), new Headers(init?.headers).get("authorization"), values);
    return Response.json(body, { status });
  });
  owner = await signIn(OWNER);
  expect((await send("/admin/payments/connect", "POST", owner)).status).toBe(200);
  expect((await send("/admin/payments/testers", "PUT", owner, { emails: ["Ada@example.com", "grace@example.com"] })).status).toBe(200);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("buying an episode", () => {
  it("opens it as soon as Stripe says it is paid, and only for the buyer", async () => {
    const [id, other, ada, grace] = [await addEpisode({ isFree: false }), await addEpisode({ isFree: false }), await signIn("ada@example.com"), await signIn("grace@example.com")];
    await price("episode", id, 500);
    expect(await listen(ada, id)).toBe(402);
    const session = shop.sessions.get(await choose(ada, `?episode=${id}`))!;
    expect(session).toMatchObject({ mode: "payment", amount_total: 500, currency: "cad", kept: { name: "An episode" } });
    // Going to the page, or coming back without paying, opens nothing.
    expect(await (await send("/checkout/done", "POST", ada, { session: session.id })).json()).toMatchObject({ paid: false });
    expect(await listen(ada, id)).toBe(402);
    shop.pay(session.id);
    expect(await (await send("/checkout/done", "POST", ada, { session: session.id })).json()).toEqual({ paid: true, kind: "episode", to: `/episode/${id}` });
    expect([await listen(ada, id), await listen(ada, other), await listen(grace, id), await listen(undefined, id)]).toEqual([200, 402, 402, 401]);
    expect(await read(`/offers?episode=${id}`, ada)).toEqual({ open: true, offers: [] });
    expect((await send("/checkout/done", "POST", grace, { session: session.id })).status).toBe(404);
    // Stripe's own message comes too, perhaps twice, and changes nothing.
    for (let i = 0; i < 2; i++) await tell("checkout.session.completed", { id: session.id });
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM sales")).toBe(1);
    expect(await count(env.MAIN_DB, "SELECT (SELECT COUNT(*) FROM given_access) + (SELECT COUNT(*) FROM grants) AS n")).toBe(0);
  });

  it("locks it again after a full refund or a dispute, but not a partial refund", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("episode", id, 500);
    const { payment_intent: payment } = await buy(ada, `?episode=${id}`);
    shop.refund(payment, 200);
    await tell("charge.refunded", { id: "ch_1", payment_intent: payment });
    expect(await listen(ada, id)).toBe(200);
    expect(await read("/admin/payments", owner)).toMatchObject({ inAll: 300, thisMonth: 300, sales: [{ refunded: 200, status: "paid", who: "ada@example.com" }] });
    shop.disputes.push({ payment_intent: payment, status: "needs_response" });
    await tell("charge.dispute.created", { id: "dp_1", payment_intent: payment });
    expect(await listen(ada, id)).toBe(402);
    shop.disputes[0]!.status = "won";
    await tell("charge.dispute.closed", { id: "dp_1", payment_intent: payment });
    expect(await listen(ada, id)).toBe(200);
    shop.refund(payment);
    await tell("charge.refunded", { id: "ch_1", payment_intent: payment });
    expect(await listen(ada, id)).toBe(402);
    // They can buy it again.
    expect((await read(`/offers?episode=${id}`, ada)).offers).toHaveLength(1);
  });

  it("stays locked when the refund's message arrives before the payment's", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("episode", id, 500);
    const session = shop.pay(await choose(ada, `?episode=${id}`));
    shop.refund(session.payment_intent);
    await tell("charge.refunded", { id: "ch_1", payment_intent: session.payment_intent });
    await tell("checkout.session.completed", { id: session.id });
    expect(await listen(ada, id)).toBe(402);
  });

  it("opens a whole show, with episodes added later", async () => {
    const [id, later, free, ada] = [await addEpisode({ isFree: false }), await addEpisode({ isFree: false }), await addEpisode(), await signIn("ada@example.com")];
    const showOf = async (episode: string) => (await env.MAIN_DB.prepare("SELECT show_id FROM episodes WHERE id = ?").bind(episode).first<string>("show_id"))!;
    const show = await showOf(id);
    await price("show", show, 2000);
    await price("show", await showOf(free), 2000);
    // A show with nothing locked in it isn't sold.
    expect(await read(`/offers?show=${await showOf(free)}`, ada)).toMatchObject({ offers: [] });
    await buy(ada, `?show=${show}`);
    expect([await listen(ada, id), await listen(ada, later)]).toEqual([200, 402]);
    await env.MAIN_DB.prepare("UPDATE episodes SET show_id = ? WHERE id = ?").bind(show, later).run();
    expect(await listen(ada, later)).toBe(200);
    expect(await read(`/offers?show=${show}`, ada)).toEqual({ open: true, offers: [] });
  });

  it("can't be deleted once someone paid, and an old price can't be used", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("episode", id, 500);
    const { offers: [old] } = await read(`/offers?episode=${id}`, ada);
    await price("episode", id, 700);
    expect((await send("/checkout", "POST", ada, { priceId: old.priceId })).status).toBe(409);
    await buy(ada, `?episode=${id}`);
    expect((await send(`/admin/episodes/${id}`, "DELETE", owner)).status).toBe(409);
    expect(await listen(ada, id)).toBe(200);
  });
});

describe("finding people by how they pay", () => {
  const tier = brand.tiers[0]!.id;
  const found = async (paying: string) => (await read(`/admin/people?paying=${paying}`, owner)).map(({ email }: { email: string }) => email.split("@")[0]).sort();

  it("tells subscriptions, one-time purchases, trials and past payers apart", async () => {
    const [id, ada, grace] = [await addEpisode({ isFree: false }), await signIn("ada@example.com"), await signIn("grace@example.com")];
    await signIn("free@example.com");
    await price("episode", id, 500);
    await price("tier", tier, 1000, "month", 7);
    const everyone = await found("never");
    expect(await found("any")).toEqual([]);
    // A segment saved before there were any ways of paying still works.
    const segment = crypto.randomUUID();
    expect((await send(`/admin/segments/${segment}`, "PUT", owner, { name: "Buyers", filter: { paying: "once" } })).status).toBe(200);
    await env.MAIN_DB.prepare("INSERT INTO segments (id, name, filter, created_at) VALUES (?, 'Old', '{\"level\":\"free\"}', 0)").bind(crypto.randomUUID()).run();

    const { payment_intent: payment } = await buy(ada, `?episode=${id}`);
    const { subscription } = await buy(grace);
    expect([await found("any"), await found("once"), await found("subscription"), await found("trial")]).toEqual([["ada"], ["ada"], [], ["grace"]]);
    expect((await read("/admin/segments", owner)).map(({ name, people }: { name: string; people: number }) => [name, people])).toEqual([["Buyers", 1], ["Old", everyone.length - 1]]);

    shop.subscriptions.get(subscription)!.status = "active";
    await tell("invoice.paid", { id: shop.bill(subscription, 1000).id });
    await tell("customer.subscription.updated", { id: subscription });
    expect([await found("any"), await found("subscription"), await found("trial")]).toEqual([["ada", "grace"], ["grace"], []]);
    const { paying, members } = await read("/admin/members?paying=subscription", owner);
    expect(paying).toEqual({ all: everyone.length, any: 2, subscription: 1, once: 1, trial: 0, past: 0, never: everyone.length - 2 });
    expect(members).toMatchObject([{ email: "grace@example.com", paid: { tier, isTrial: false, period: "month" }, bought: [] }]);
    expect((await read("/admin/members?paying=once", owner)).members).toMatchObject([{ paid: null, bought: ["An episode"] }]);

    shop.refund(payment);
    await tell("charge.refunded", { id: "ch_1", payment_intent: payment });
    expect([await found("once"), await found("past"), await found("any")]).toEqual([[], ["ada"], ["grace"]]);
    expect((await call("/api/admin/people?paying=other", { cookie: owner })).status).toBe(400);
    expect((await call("/api/admin/members", { cookie: ada })).status).toBe(403);
  });
});

describe("membership", () => {
  const tier = brand.tiers[0]!.id;

  it("runs from a free trial, through renewals and a failed card, to its end", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("tier", tier, 1000, "month", 7);
    const { subscription } = await buy(ada);
    expect(await listen(ada, id)).toBe(200);
    expect(await read("/me", ada)).toMatchObject({ paying: true, membership: { tier, isTrial: true, isLate: false, amount: 1000, endsAt: null } });
    expect(await read("/admin/payments", owner)).toMatchObject({ subscribers: 1, trials: 1, inAll: 0, sales: [] });

    const plan = shop.subscriptions.get(subscription)!;
    plan.status = "active";
    const invoice = shop.bill(subscription, 1000);
    await tell("invoice.paid", { id: invoice.id });
    await tell("customer.subscription.updated", { id: subscription });
    expect(await read("/admin/payments", owner)).toMatchObject({ subscribers: 1, trials: 0, inAll: 1000 });

    plan.status = "past_due";
    await tell("customer.subscription.updated", { id: subscription });
    expect(await listen(ada, id)).toBe(200);
    expect((await read("/me", ada)).membership).toMatchObject({ isLate: true });

    Object.assign(plan, { status: "active", cancel_at_period_end: true });
    await tell("customer.subscription.updated", { id: subscription });
    expect(await listen(ada, id)).toBe(200);
    expect((await read("/me", ada)).membership.endsAt).toBeGreaterThan(Date.now());

    plan.status = "canceled";
    await tell("customer.subscription.deleted", { id: subscription });
    expect(await listen(ada, id)).toBe(402);
    expect(await read("/me", ada)).toMatchObject({ paying: false, membership: null });
    // Only the first membership comes with free days.
    expect((await read("/offers", ada)).offers).toMatchObject([{ trialDays: 0 }]);
  });

  it("closes when its latest payment is refunded", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("tier", tier, 1000, "month");
    const session = await buy(ada);
    const payment = shop.invoices.get(session.invoice)!.payments.data[0].payment.payment_intent;
    expect(await listen(ada, id)).toBe(200);
    shop.refund(payment);
    await tell("charge.refunded", { id: "ch_1", payment_intent: payment });
    expect(await listen(ada, id)).toBe(402);
  });

  it("keeps the price someone joined at, and allows one at a time", async () => {
    const ada = await signIn("ada@example.com");
    await price("tier", tier, 1000, "month");
    await price("tier", tier, 10_000, "year");
    const { offers } = await read("/offers", ada);
    expect(offers.map((one: { period: string }) => one.period)).toEqual(["month", "year"]);
    await buy(ada);
    await price("tier", tier, 1500, "month");
    expect((await read("/me", ada)).membership.amount).toBe(1000);
    expect((await send("/checkout", "POST", ada, { priceId: offers[1].priceId })).status).toBe(409);
  });

  it("is noticed as ended even if Stripe's message never came", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("tier", tier, 1000, "month");
    const { subscription } = await buy(ada);
    shop.subscriptions.get(subscription)!.status = "canceled";
    await checkMemberships(env, Date.now());
    expect(await listen(ada, id)).toBe(200); // Not due yet.
    await checkMemberships(env, Date.now() + 31 * DAY);
    expect(await listen(ada, id)).toBe(402);
  });

  it("ends at Stripe when the account is deleted, and the sale stays without the person", async () => {
    const ada = await signIn("ada@example.com");
    await price("tier", tier, 1000, "month");
    const { subscription } = await buy(ada);
    vi.spyOn(console, "error").mockImplementation(() => {});
    shop.isDown = true;
    expect((await send("/me", "DELETE", ada)).status).toBe(502);
    expect(await read("/me", ada)).toMatchObject({ paying: true });
    shop.isDown = false;
    expect((await send("/me", "DELETE", ada)).status).toBe(200);
    expect(shop.subscriptions.get(subscription)!.status).toBe("canceled");
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM payers")).toBe(0);
    expect((await read("/admin/payments", owner)).sales).toMatchObject([{ amount: 1000, userId: null, who: null }]);
    // One paid for after the account was gone is ended too.
    shop.subscriptions.get(subscription)!.status = "active";
    await tell("customer.subscription.updated", { id: subscription });
    expect(shop.subscriptions.get(subscription)!.status).toBe("canceled");
  });
});

describe("moving up a level", () => {
  const [lower, upper] = [brand.tiers[0]!.id, brand.tiers[1]!.id];
  const NOON = Date.UTC(2027, 0, 20, 12);
  /** Someone who pays for the lower level, halfway through their month. */
  const halfway = async (trialDays = 0) => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    const ada = await signIn("ada@example.com");
    await price("tier", lower, 1000, "month", trialDays);
    await price("tier", upper, 3000, "month");
    await price("tier", upper, 30_000, "year");
    const { subscription } = await buy(ada);
    vi.setSystemTime(NOON + (trialDays ? 1 : 15) * DAY);
    return { ada, subscription: subscription as string };
  };
  const offered = async (cookie: string, where = "") => (await read(`/offers${where}`, cookie)).offers.map(({ tier, period, isMove }: { tier: string; period: string; isMove: boolean }) => [tier, period, isMove]);
  const quote = async (cookie: string) => {
    const { offers: [offer] } = await read("/offers", cookie);
    const reply = await send("/membership/move/price", "POST", cookie, { priceId: offer.priceId });
    return { priceId: offer.priceId, ...(await reply.json<{ amount: number; at: number }>()) };
  };

  it("sells each level, and names only the lowest on a locked episode", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("tier", lower, 1000, "month");
    expect(await offered(ada)).toEqual([[lower, "month", false]]); // A level without a price isn't offered.
    await price("tier", upper, 900, "month");
    expect(await offered(ada)).toEqual([[lower, "month", false], [upper, "month", false]]);
    expect(await offered(ada, `?episode=${id}`)).toEqual([[lower, "month", false]]);
    await buy(ada, "", 1);
    expect(await listen(ada, id)).toBe(200);
    expect(await read("/me", ada)).toMatchObject({ paying: true, levels: [lower, upper], membership: { tier: upper } });
    expect(await read("/offers", ada)).toEqual({ open: true, offers: [] });
  });

  it("charges the difference it showed, and opens the level at once", async () => {
    const { ada, subscription } = await halfway();
    expect(await read("/me", ada)).toMatchObject({ levels: [lower] });
    expect(await offered(ada)).toEqual([[upper, "month", true]]); // Theirs is monthly.
    const today = await quote(ada);
    expect(today.amount).toBe(1000);
    expect(await read("/me", ada)).toMatchObject({ levels: [lower] });
    vi.setSystemTime(NOON + 15 * DAY + 20 * 60_000);
    expect((await send("/membership/move", "POST", ada, today)).status).toBe(200);
    expect(await read("/me", ada)).toMatchObject({ levels: [lower, upper], membership: { tier: upper, amount: 3000, endsAt: null } });
    expect(shop.subscriptions.size).toBe(1);
    expect((await read("/admin/payments", owner)).sales).toMatchObject([{ amount: 1000, title: "Premium" }, { amount: 1000, title: "Member" }]);
    expect((await read("/admin/members?level=" + upper, owner)).members).toMatchObject([{ email: "ada@example.com", paid: { tier: upper } }]);
    // Again, or Stripe's own message late, changes nothing.
    expect((await send("/membership/move", "POST", ada, today)).status).toBe(409);
    await tell("customer.subscription.updated", { id: subscription });
    expect((await read("/me", ada)).membership.tier).toBe(upper);
    await tell("invoice.paid", { id: shop.bill(subscription, 3000).id });
    expect((await read("/admin/payments", owner)).sales).toHaveLength(3);
  });

  it("changes nothing when the card is refused, Stripe is down, or the amount is old", async () => {
    const { ada } = await halfway();
    const today = await quote(ada);
    vi.spyOn(console, "error").mockImplementation(() => {});
    shop.refusesCards = true;
    expect((await send("/membership/move", "POST", ada, today)).status).toBe(402);
    shop.refusesCards = false;
    shop.isDown = true;
    expect((await send("/membership/move", "POST", ada, today)).status).toBe(502);
    shop.isDown = false;
    for (const at of [today.at - 2 * 3_600_000, today.at + 3_600_000]) expect((await send("/membership/move", "POST", ada, { ...today, at })).status).toBe(409);
    expect(await read("/me", ada)).toMatchObject({ levels: [lower], membership: { tier: lower, amount: 1000 } });
    expect((await read("/admin/payments", owner)).sales).toHaveLength(1);
  });

  it("is free during a trial, which carries on", async () => {
    const { ada, subscription } = await halfway(7);
    const today = await quote(ada);
    expect(today.amount).toBe(0);
    expect((await send("/membership/move", "POST", ada, today)).status).toBe(200);
    expect(await read("/me", ada)).toMatchObject({ levels: [lower, upper], membership: { tier: upper, amount: 3000, isTrial: true, nextAt: shop.subscriptions.get(subscription)!.trial_end * 1000 } });
  });

  it("isn't offered when a membership is cancelled, late or refunded, or to someone who doesn't pay", async () => {
    const { ada, subscription } = await halfway();
    const today = await quote(ada);
    await send("/membership/cancel", "POST", ada);
    expect(await offered(ada)).toEqual([]);
    expect((await send("/membership/move", "POST", ada, today)).status).toBe(409);
    await send("/membership/keep", "POST", ada);
    expect(await offered(ada)).toHaveLength(1);
    shop.subscriptions.get(subscription)!.status = "past_due";
    await tell("customer.subscription.updated", { id: subscription });
    expect(await offered(ada)).toEqual([]);
    shop.subscriptions.get(subscription)!.status = "active";
    await tell("customer.subscription.updated", { id: subscription });
    const payment = shop.invoices.get(shop.subscriptions.get(subscription)!.latest_invoice)!.payments.data[0].payment.payment_intent;
    shop.refund(payment);
    await tell("charge.refunded", { id: "ch_1", payment_intent: payment });
    expect(await offered(ada)).toEqual([]);
    expect((await send("/membership/move", "POST", await signIn("grace@example.com"), today)).status).toBe(409);
  });

  it("lets someone who was given the lower level buy the higher one", async () => {
    const ada = await signIn("ada@example.com");
    await price("tier", lower, 1000, "month");
    await price("tier", upper, 3000, "month");
    await send("/admin/access", "POST", owner, { emails: ["ada@example.com"], tier: lower, groupIds: [], episodeIds: [], expiresAt: null });
    expect(await offered(ada)).toEqual([[upper, "month", false]]);
    await buy(ada);
    expect(await read("/me", ada)).toMatchObject({ levels: [lower, upper] });
  });
});

describe("leaving a membership", () => {
  const tier = brand.tiers[0]!.id;
  const NOON = Date.UTC(2027, 0, 20, 12);
  const later = (days: number) => vi.setSystemTime(NOON + days * DAY);
  const member = async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOON });
    const ada = await signIn("ada@example.com");
    await price("tier", tier, 1000, "month");
    return { ada, subscription: (await buy(ada)).subscription as string };
  };

  it("is one request, needs no reason, and keeps what was paid for", async () => {
    const [id, { ada, subscription }] = [await addEpisode({ isFree: false }), await member()];
    expect((await send("/membership/cancel", "POST", ada)).status).toBe(200);
    expect(shop.subscriptions.get(subscription)).toMatchObject({ status: "active", cancel_at_period_end: true });
    expect((await read("/me", ada)).membership.endsAt).toBe(shop.subscriptions.get(subscription)!.cancel_at * 1000);
    expect(await listen(ada, id)).toBe(200);
    // Again changes nothing, and isn't counted twice.
    expect((await send("/membership/cancel", "POST", ada, { reason: "price" })).status).toBe(200);
    expect((await read("/admin/payments", owner)).leaving).toMatchObject({ reasons: [{ reason: "", cancelled: 1, stayed: 0 }], cameBack: 0 });

    expect((await send("/membership/keep", "POST", ada)).status).toBe(200);
    expect((await read("/me", ada)).membership.endsAt).toBeNull();
    expect((await read("/admin/payments", owner)).leaving.cameBack).toBe(1);
  });

  it("can be taken back when Stripe holds a date instead", async () => {
    const { ada, subscription } = await member();
    Object.assign(shop.subscriptions.get(subscription)!, { cancel_at: Math.floor(NOON / 1000) + 86_400, canceled_at: Math.floor(NOON / 1000), cancellation_details: { reason: "cancellation_requested" } });
    await tell("customer.subscription.updated", { id: subscription });
    expect((await read("/me", ada)).membership.endsAt).toBe(NOON + DAY);
    await send("/membership/keep", "POST", ada);
    expect((await read("/me", ada)).membership.endsAt).toBeNull();
  });

  it("tells the owner why, including from people who stayed", async () => {
    const { ada } = await member();
    await send("/membership/concern", "POST", ada, { reason: "content", note: " More on patience " });
    await send("/membership/concern", "POST", ada, {});
    await send("/membership/cancel", "POST", ada, { reason: "price", note: "Too much for me" });
    const { leaving: why } = await read("/admin/payments", owner);
    expect(why.reasons).toHaveLength(2);
    expect(why.answers).toMatchObject([{ reason: "price", note: "Too much for me", cancelled: true }, { reason: "content", note: "More on patience", cancelled: false }]);
    expect((await call("/api/admin/payments", { cookie: ada })).status).toBe(403);
    expect((await send("/membership/cancel", "POST", ada, { reason: "made up" })).status).toBe(400);

    await send("/me", "DELETE", ada);
    expect((await read("/admin/payments", owner)).leaving.answers).toMatchObject([{ reason: "price", note: "", userId: null, who: null }, { reason: "content", note: "" }]);
  });

  it("says so when Stripe can't be reached, and records nothing", async () => {
    const { ada } = await member();
    vi.spyOn(console, "error").mockImplementation(() => {});
    shop.isDown = true;
    const reply = await send("/membership/cancel", "POST", ada, { reason: "price" });
    expect([reply.status, (await reply.json<{ message: string }>()).message]).toEqual([502, "We couldn't cancel just now, so your membership is still running. Please try again."]);
    shop.isDown = false;
    expect((await read("/me", ada)).membership.endsAt).toBeNull();
    expect((await read("/admin/payments", owner)).leaving.reasons).toEqual([]);
    expect((await send("/membership/cancel", "POST", await signIn("grace@example.com"))).status).toBe(404);
  });

  it("invites them once a few days later, to keep it or to come back", async () => {
    const { ada, subscription } = await member();
    const comeBack = async () => (await read("/me", ada)).comeBack;
    await send("/membership/cancel", "POST", ada);
    later(leaving.comeBackAfterDays - 0.1);
    expect(await comeBack()).toBeNull();
    later(leaving.comeBackAfterDays);
    expect(await comeBack()).toEqual({ endsAt: shop.subscriptions.get(subscription)!.cancel_at * 1000, titles: [] });
    // Once it has ended, it names only what really came out since.
    shop.subscriptions.get(subscription)!.status = "canceled";
    await tell("customer.subscription.deleted", { id: subscription });
    expect(await comeBack()).toEqual({ endsAt: null, titles: [] });
    await addEpisode({ isFree: false, publishAt: NOON + DAY });
    expect(await comeBack()).toEqual({ endsAt: null, titles: ["An episode"] });
    await send("/membership/come-back/answered", "POST", ada);
    expect(await comeBack()).toBeNull();
  });

  it("doesn't invite someone who came back, was refunded, or whose card failed", async () => {
    const { ada, subscription } = await member();
    const comeBack = async () => (await read("/me", ada)).comeBack;
    const plan = shop.subscriptions.get(subscription)!;
    await send("/membership/cancel", "POST", ada);
    later(4);
    expect(await comeBack()).not.toBeNull();
    const payment = shop.invoices.get(plan.latest_invoice)!.payments.data[0].payment.payment_intent;
    shop.refund(payment);
    await tell("charge.refunded", { id: "ch_1", payment_intent: payment });
    expect(await comeBack()).toBeNull();
    shop.refund(payment, 0);
    await tell("charge.refunded", { id: "ch_1", payment_intent: payment });
    expect(await comeBack()).not.toBeNull();
    await send("/membership/keep", "POST", ada);
    expect(await comeBack()).toBeNull();
    Object.assign(plan, { status: "canceled", canceled_at: Math.floor(NOON / 1000), cancellation_details: { reason: "payment_failed" } });
    await tell("customer.subscription.deleted", { id: subscription });
    expect(await comeBack()).toBeNull();
  });

  it("notifies only those who agreed to offers, once, and tells the owner someone left", async () => {
    const { ada } = await member();
    const reached: string[] = [];
    const toStripe = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith("https://fcm.")) return toStripe(input, init);
      reached.push(url.split("/").at(-1)!);
      return new Response(null, { status: 201 });
    });
    const run = (days: number) => worker.scheduled({ cron: "* * * * *", scheduledTime: NOON + days * DAY, noRetry() {} } as ScheduledController, env);
    for (const [name, cookie] of [["ada", ada], ["owner", owner]] as const) await send("/phones", "POST", cookie, { endpoint: `https://fcm.googleapis.com/${name}`, ...PHONE_KEYS, timeZone: "UTC" });
    await read("/admin/news", owner);
    await env.MAIN_DB.prepare("UPDATE owner_alerts SET signups = 0, sales_told_at = ?").bind(NOON).run();
    vi.setSystemTime(NOON + 1000);
    await send("/membership/cancel", "POST", ada);
    await run(0.01);
    expect(reached).toEqual(["owner"]);
    await run(3.1);
    expect(reached).toEqual(["owner"]);
    await send("/me/consents", "PUT", ada, { purpose: "offers", given: true });
    await run(3.1);
    await run(3.2);
    expect(reached).toEqual(["owner", "ada"]);
  });
});

describe("who can use payments", () => {
  it("sells only to testers in test mode, and never to the owner", async () => {
    const [id, alan, ada] = [await addEpisode({ isFree: false }), await signIn("alan@example.com"), await signIn("ada@example.com")];
    await price("episode", id, 500);
    const { offers: [offer] } = await read(`/offers?episode=${id}`, ada);
    expect(await read(`/offers?episode=${id}`, alan)).toEqual({ open: false, offers: [] });
    expect((await send("/checkout", "POST", alan, { priceId: offer.priceId })).status).toBe(409);
    expect((await send("/checkout", "POST", owner, { priceId: offer.priceId })).status).toBe(409);
    expect([(await read("/me", alan)).canBuy, (await read("/me", ada)).canBuy, (await read("/me", owner)).canBuy]).toEqual([false, true, false]);
    expect((await call("/api/offers")).status).toBe(401);
  });

  it("believes only what Stripe signed, just now, for this mode", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("episode", id, 500);
    const session = shop.pay(await choose(ada, `?episode=${id}`));
    const paid = { id: session.id };
    expect((await tell("checkout.session.completed", paid, { secret: "whsec_wrong" })).status).toBe(400);
    expect((await tell("checkout.session.completed", paid, { at: Date.now() - 10 * 60_000 })).status).toBe(400);
    expect((await call("/api/stripe/webhook", { method: "POST", raw: "{}" })).status).toBe(400);
    expect((await tell("checkout.session.completed", paid, { live: true })).status).toBe(200);
    expect(await listen(ada, id)).toBe(402);
    expect((await tell("checkout.session.completed", paid)).status).toBe(200);
    expect(await listen(ada, id)).toBe(200);
  });

  it("asks Stripe to send a message again when it couldn't look", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("episode", id, 500);
    const session = shop.pay(await choose(ada, `?episode=${id}`));
    vi.spyOn(console, "error").mockImplementation(() => {});
    shop.isDown = true;
    expect((await tell("checkout.session.completed", { id: session.id })).status).toBeGreaterThanOrEqual(500);
    shop.isDown = false;
    await tell("checkout.session.completed", { id: session.id });
    expect(await listen(ada, id)).toBe(200);
  });

  it("ignores other things sold on the same Stripe account", async () => {
    shop.sessions.set("cs_other", { id: "cs_other", mode: "payment", payment_status: "paid", client_reference_id: null, metadata: {}, amount_total: 9900, currency: "cad", payment_intent: null });
    expect((await tell("checkout.session.completed", { id: "cs_other" })).status).toBe(200);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM sales")).toBe(0);
  });

  it("starts someone afresh if they were removed in Stripe", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    await price("episode", id, 500);
    await choose(ada, `?episode=${id}`);
    shop.customers.clear();
    await choose(ada, `?episode=${id}`);
    expect(await (await send("/billing", "POST", ada)).json()).toMatchObject({ url: expect.stringContaining([...shop.customers.keys()][0]!) });
  });

  it("keeps prices, sales and the connection for the owner alone, and refuses strange prices", async () => {
    const [id, ada] = [await addEpisode({ isFree: false }), await signIn("ada@example.com")];
    for (const [path, method] of [["/admin/payments", "GET"], ["/admin/payments/connect", "POST"], ["/admin/payments/testers", "PUT"], [`/admin/prices/episode/${id}`, "GET"], [`/admin/prices/episode/${id}`, "PUT"]] as const) {
      expect((await call(`/api${path}`, { method, cookie: ada, ...(method === "GET" ? {} : { body: {} }) })).status, path).toBe(403);
    }
    for (const amount of [0, 49, 1.5, -500, "500"]) expect((await price("episode", id, amount as number)).status).toBe(400);
    expect((await price("episode", id, 500, "month")).status).toBe(400);
    expect((await price("episode", crypto.randomUUID(), 500)).status).toBe(404);
    expect(await (await price("episode", id, 500)).json()).toEqual([{ period: "once", amount: 500, trialDays: 0 }]);
    expect(await (await price("episode", id, null)).json()).toEqual([{ period: "once", amount: null, trialDays: 0 }]);
  });

  it("replaces its own old connection, and refuses real payments until they are switched on", async () => {
    shop.webhooks.push({ id: "we_theirs", url: "https://elsewhere.example/hook" });
    await send("/admin/payments/connect", "POST", owner);
    expect(shop.webhooks.map(({ url }) => url)).toEqual(["https://elsewhere.example/hook", "http://localhost:8787/api/stripe/webhook"]);
    expect((await read("/admin/payments", owner)).testers).toEqual(["ada@example.com", "grace@example.com"]);
    const bindings = env as { STRIPE_SECRET_KEY: string };
    const before = bindings.STRIPE_SECRET_KEY;
    bindings.STRIPE_SECRET_KEY = "sk_live_pretend";
    try {
      expect((await send("/admin/payments/connect", "POST", owner)).status).toBe(409);
      expect((await read("/me", await signIn("ada@example.com"))).canBuy).toBe(false);
    } finally {
      bindings.STRIPE_SECRET_KEY = before;
    }
  });
});
