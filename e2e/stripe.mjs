import { createServer } from "node:http";
import { FakeStripe, signature } from "../test/fakeStripe.ts";

/** Stands in for Stripe, with a plain page where its payment page would be. */
export async function startStripe(port, app) {
  const url = `http://127.0.0.1:${port}`;
  const shop = new FakeStripe(url);
  /** Tells the app what happened, as Stripe would. */
  const tell = async (type, object) => {
    const body = JSON.stringify({ type, livemode: false, data: { object } });
    const reply = await fetch(`${app}/api/stripe/webhook`, { method: "POST", body, headers: { "stripe-signature": await signature(shop.webhooks[0].secret, body) } });
    if (!reply.ok) throw new Error(`The app refused Stripe's message: ${reply.status}`);
  };
  const server = createServer(async (request, response) => {
    const at = new URL(request.url, url);
    if (at.pathname.startsWith("/v1/")) {
      let body = "";
      for await (const part of request) body += part;
      const [status, reply] = shop.answer(request.method, at.pathname.slice(4), request.headers.authorization ?? null, request.method === "POST" ? new URLSearchParams(body) : at.searchParams);
      response.writeHead(status, { "content-type": "application/json" });
      return response.end(JSON.stringify(reply));
    }
    const page = (html) => { response.writeHead(200, { "content-type": "text/html" }); response.end(`<!doctype html><link rel="icon" href="data:,">${html}`); };
    const id = at.pathname.split("/").at(-1);
    if (at.pathname.startsWith("/pay/")) {
      const { kept } = shop.sessions.get(id);
      return page(`<h1>${kept.name}</h1><a href="/paid/${id}">Pay</a> <a href="${kept.cancel}">Back</a>`);
    }
    if (at.pathname.startsWith("/paid/")) {
      const { kept } = shop.pay(id);
      response.writeHead(302, { location: kept.success.replace("{CHECKOUT_SESSION_ID}", id) });
      return response.end();
    }
    if (at.pathname === "/portal") return page(`<h1>Your billing</h1><a href="${at.searchParams.get("back")}">Back</a>`);
    response.writeHead(404);
    response.end();
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { shop, tell, url, stop: () => server.close() };
}
