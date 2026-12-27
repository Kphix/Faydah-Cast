import { createServer } from "node:http";
import { FakeCalendars } from "../test/fakeCalendars.ts";

/** Stands in for Google and Outlook, with a plain page where their permission page would be. */
export async function startCalendars(port) {
  const url = `http://127.0.0.1:${port}`;
  const calendars = new FakeCalendars();
  const server = createServer(async (request, response) => {
    if (/auth(orize)?\?/.test(request.url)) {
      response.writeHead(200, { "content-type": "text/html" });
      const no = `${new URL(request.url, url).searchParams.get("redirect_uri")}?error=access_denied`;
      return response.end(`<!doctype html><link rel="icon" href="data:,"><h1>Allow the app?</h1><a href="${await calendars.agree(url + request.url)}">Allow</a> <a href="${no}">Cancel</a>`);
    }
    const parts = [];
    for await (const part of request) parts.push(part);
    const reply = await calendars.handle(new Request(url + request.url, { method: request.method, headers: request.headers, body: parts.length ? Buffer.concat(parts) : undefined }));
    response.writeHead(reply.status, Object.fromEntries(reply.headers));
    response.end(Buffer.from(await reply.arrayBuffer()));
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { calendars, url, stop: () => server.close() };
}
