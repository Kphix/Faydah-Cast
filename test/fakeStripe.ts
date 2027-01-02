/** Stands in for Stripe in the tests: it keeps payments in memory and answers the few requests the app makes. */
type Thing = Record<string, any>;

export class FakeStripe {
  readonly key = "sk_test_pretend";
  customers = new Map<string, Thing>();
  sessions = new Map<string, Thing>();
  subscriptions = new Map<string, Thing>();
  invoices = new Map<string, Thing>();
  payments = new Map<string, Thing>();
  disputes: Thing[] = [];
  webhooks: Thing[] = [];
  /** Everything asked, as "POST customers". */
  asked: string[] = [];
  /** Set to make every request fail, as when Stripe can't be reached. */
  isDown = false;
  /** Set to refuse the card whenever a change to a membership needs a payment. */
  refusesCards = false;
  prices = new Map<string, Thing>();
  /** Where checkout and portal pages live. */
  pages: string;
  #count = 0;

  constructor(pages = "https://checkout.test") {
    this.pages = pages;
  }

  #id(kind: string) {
    this.#count += 1;
    return `${kind}_${this.#count}`;
  }

  /** What Stripe would send back, as a status and a body. */
  answer(method: string, path: string, authorization: string | null, values: URLSearchParams): [number, Thing] {
    this.asked.push(`${method} ${path}`);
    if (this.isDown) return [503, { error: { message: "Down" } }];
    if (authorization !== `Bearer ${this.key}`) return [401, { error: { message: "Invalid API Key" } }];
    const [kind, id, more] = path.split("/") as [string, string | undefined, string | undefined];
    const missing: [number, Thing] = [404, { error: { code: "resource_missing", param: "id", message: "No such thing" } }];
    const give = (found: Thing | undefined): [number, Thing] => (found ? [200, found] : missing);
    if (method === "POST" && kind === "customers") return give(this.#keep(this.customers, "cus", { email: values.get("email") }));
    if (method === "POST" && path === "checkout/sessions") return this.#checkout(values);
    if (method === "GET" && kind === "checkout") return give(this.sessions.get(more!));
    if (method === "POST" && path === "billing_portal/configurations") return [200, { id: this.#id("bpc") }];
    if (method === "POST" && path === "billing_portal/sessions") return [200, { url: `${this.pages}/portal?customer=${values.get("customer")}&back=${encodeURIComponent(values.get("return_url")!)}` }];
    if (kind === "webhook_endpoints") {
      if (method === "GET") return [200, { data: this.webhooks }];
      if (method === "DELETE") { this.webhooks = this.webhooks.filter((one) => one.id !== id); return [200, { id, deleted: true }]; }
      const made = { id: this.#id("we"), url: values.get("url"), secret: this.#id("whsec") };
      this.webhooks.push(made);
      return [200, made];
    }
    if (kind === "subscriptions" && method === "DELETE") {
      const found = this.subscriptions.get(id!);
      if (found) Object.assign(found, { status: "canceled", canceled_at: Math.floor(Date.now() / 1000), cancellation_details: { reason: "cancellation_requested" } });
      return give(found);
    }
    if (method === "POST" && kind === "prices") return give(this.#keep(this.prices, "price", { unit_amount: Number(values.get("unit_amount")), product: values.get("product_data[name]"), interval: values.get("recurring[interval]") }));
    if (method === "POST" && path === "invoices/create_preview") {
      const found = this.subscriptions.get(values.get("subscription")!);
      const item = "subscription_details[items][0]";
      if (!found || found.items.data[0].id !== values.get(`${item}[id]`) || !values.get(`${item}[price_data][product]`)) return missing;
      const amount = Number(values.get(`${item}[price_data][unit_amount]`));
      const line = (amount: number, proration: boolean) => ({ amount, parent: { subscription_item_details: { proration } } });
      // Stripe can add the next ordinary payment.
      return [200, { lines: { data: [line(this.#rest(found, amount, Number(values.get("subscription_details[proration_date]"))), true), line(amount, false)] } }];
    }
    if (kind === "subscriptions" && method === "POST" && values.has("items[0][price]")) {
      const found = this.subscriptions.get(id!);
      const price = this.prices.get(values.get("items[0][price]")!);
      if (!found || !price || found.items.data[0].id !== values.get("items[0][id]")) return missing;
      const due = found.status === "trialing" ? 0 : this.#rest(found, price.unit_amount, Number(values.get("proration_date")));
      if (due > 0 && this.refusesCards) return [402, { error: { code: "card_declined", message: "Declined" } }];
      found.items.data[0].price = price;
      found.metadata = this.#metadata(values, "metadata");
      this.bill(found.id, due);
      return give(found);
    }
    if (kind === "subscriptions" && method === "POST") {
      const found = this.subscriptions.get(id!);
      const atEnd = values.get("cancel_at_period_end");
      if (atEnd !== null && values.has("cancel_at")) return [400, { error: { message: "Send only one of these" } }];
      const isCancelled = atEnd === "true";
      if (found) Object.assign(found, {
        cancel_at_period_end: isCancelled, cancel_at: isCancelled ? found.items.data[0].current_period_end : null,
        canceled_at: isCancelled ? Math.floor(Date.now() / 1000) : null, cancellation_details: { reason: isCancelled ? "cancellation_requested" : null },
      });
      return give(found);
    }
    if (kind === "subscriptions") return give(this.subscriptions.get(id!));
    if (kind === "invoices") return give(this.invoices.get(id!));
    if (kind === "payment_intents") return give(this.payments.get(id!));
    if (kind === "disputes") return [200, { data: this.disputes.filter((one) => one.payment_intent === values.get("payment_intent")) }];
    return missing;
  }

  #keep(where: Map<string, Thing>, kind: string, thing: Thing): Thing {
    const kept = { id: this.#id(kind), ...thing };
    where.set(kept.id, kept);
    return kept;
  }

  #metadata = (values: URLSearchParams, inside: string) => Object.fromEntries(["price_id", "user_id"].map((name) => [name, values.get(`${inside}[${name}]`)]));

  #checkout(values: URLSearchParams): [number, Thing] {
    if (!this.customers.has(values.get("customer")!)) return [400, { error: { code: "resource_missing", param: "customer", message: "No such customer" } }];
    const line = "line_items[0][price_data]";
    const session = this.#keep(this.sessions, "cs_test", {
      mode: values.get("mode"), payment_status: "unpaid", client_reference_id: values.get("client_reference_id"), metadata: this.#metadata(values, "metadata"),
      amount_total: Number(values.get(`${line}[unit_amount]`)), currency: values.get(`${line}[currency]`), payment_intent: null, subscription: null, invoice: null,
      // Kept for the test, and not part of Stripe's own answer.
      kept: { name: values.get(`${line}[product_data][name]`), interval: values.get(`${line}[recurring][interval]`), trial: Number(values.get("subscription_data[trial_period_days]") ?? 0), success: values.get("success_url"), cancel: values.get("cancel_url"), inner: this.#metadata(values, "subscription_data[metadata]") },
    });
    session.url = `${this.pages}/pay/${session.id}`;
    return [200, session];
  }

  /** The difference between two prices for the rest of the time already paid for. */
  #rest({ items: { data: [item] } }: Thing, amount: number, at: number): number {
    return Math.round(((amount - item.price.unit_amount) * (item.current_period_end - at)) / (item.current_period_end - item.current_period_start));
  }

  #charge(amount: number): Thing {
    return this.#keep(this.payments, "pi", { latest_charge: { refunded: false, amount_refunded: 0, amount } });
  }

  /** Someone pays on Stripe's page. Gives back the finished checkout. */
  pay(sessionId: string): Thing {
    const session = this.sessions.get(sessionId)!;
    if (session.mode === "payment") {
      session.payment_intent = this.#charge(session.amount_total).id;
      session.payment_status = "paid";
      return session;
    }
    const { trial, inner } = session.kept;
    const now = Math.floor(Date.now() / 1000);
    const subscription = this.#keep(this.subscriptions, "sub", {
      status: trial ? "trialing" : "active", metadata: inner, created: now, trial_end: trial ? now + trial * 86_400 : null, cancel_at: null, cancel_at_period_end: false, canceled_at: null, cancellation_details: { reason: null },
      latest_invoice: null, items: { data: [{ id: this.#id("si"), price: { unit_amount: session.amount_total, product: session.kept.name }, current_period_start: now, current_period_end: now + (trial || 30) * 86_400 }] },
    });
    this.bill(subscription.id, trial ? 0 : session.amount_total, session.currency);
    Object.assign(session, { subscription: subscription.id, invoice: subscription.latest_invoice, payment_status: trial ? "no_payment_required" : "paid" });
    return session;
  }

  /** Charges a membership again. */
  bill(subscriptionId: string, amount: number, currency = "cad"): Thing {
    const subscription = this.subscriptions.get(subscriptionId)!;
    const payment = amount > 0 ? this.#charge(amount).id : null;
    const invoice = this.#keep(this.invoices, "in", {
      status: "paid", amount_paid: amount, currency, parent: { subscription_details: { subscription: subscriptionId, metadata: subscription.metadata } },
      payments: { data: payment ? [{ status: "paid", payment: { payment_intent: payment } }] : [] },
    });
    subscription.latest_invoice = invoice.id;
    return invoice;
  }

  refund(paymentId: string, amount?: number): void {
    const charge = this.payments.get(paymentId)!.latest_charge;
    charge.amount_refunded = amount ?? charge.amount;
    charge.refunded = charge.amount_refunded === charge.amount;
  }
}

/** Signs a message the way Stripe does. */
export async function signature(secret: string, body: string, at = Date.now()): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const time = Math.floor(at / 1000);
  const signed = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${time}.${body}`)));
  return `t=${time},v1=${[...signed].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
