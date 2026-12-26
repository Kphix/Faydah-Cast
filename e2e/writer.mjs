import { createServer } from "node:http";

const DRAFT = {
  title: "Begin the day with thanks",
  summary: "Three short habits that help you begin the day with thanks.",
  description: "What do you say before you check your phone?\n\nThis talk walks through three small habits for the morning.",
  hashtags: ["gratitude", "#Dhikr", "الحمد_لله", "Islam", "morning", "reminder", "shukr"],
};
/** Three parts, on lines five seconds apart. The owner removed an early line, so these start at 5:00 and 10:00. */
const CHAPTERS = { chapters: [{ line: 1, title: "Welcome" }, { line: 60, title: "Why gratitude matters" }, { line: 120, title: "Three habits for the morning" }] };
const VIEWS = { gratitude: 1_200_000, Dhikr: 84_000, "الحمد_لله": 310_000, Islam: 9_400_000, reminder: 52_000, shukr: 7_100 };

/** Stands in for Cloudflare's AI and for YouTube. */
export async function startWriter(port) {
  const seen = { asked: null };
  const server = createServer(async (request, response) => {
    const send = (status, body) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
    const { pathname, searchParams } = new URL(request.url, "http://localhost");
    if (pathname === "/ai") {
      let body = "";
      for await (const part of request) body += part;
      seen.asked = JSON.parse(body);
      return send(200, { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(seen.asked.response_format.json_schema.name === "chapters" ? CHAPTERS : DRAFT) } }] });
    }
    if (request.headers["x-goog-api-key"] !== "pretend-youtube") return send(403, {});
    if (pathname.endsWith("/search")) {
      const tag = searchParams.get("q").slice(1);
      return send(200, { items: tag in VIEWS ? [{ id: { videoId: encodeURIComponent(tag) } }] : [] });
    }
    send(200, { items: searchParams.get("id").split(",").map((id) => ({ id, snippet: { title: "A talk", description: `Listen #${decodeURIComponent(id)}` }, statistics: { viewCount: String(VIEWS[decodeURIComponent(id)]) } })) });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { seen, url: `http://127.0.0.1:${port}`, stop: () => server.close() };
}
