import { createServer } from "node:http";

/** Stands in for Soniox: it fetches the recording as Soniox would, and gives back made-up words that fill it. */
export async function startSoniox(port) {
  const seen = { bytes: 0, deleted: 0, asked: null };
  const said = (n) => n % 6 === 5 ? ["الحمد", "لله", "رب", "العالمين."] : ["This", "is", "line", String(n + 1), "about", n % 2 ? "patience" : "gratitude", "every", "morning."];
  const tokens = Array.from({ length: 180 }, (_, n) => said(n).flatMap((word, i, all) => {
    const start = n * 5000 + i * 500;
    // Longer words arrive in two pieces, and the first word of all has no space before it.
    const pieces = word.length > 6 ? [word.slice(0, 4), word.slice(4)] : [word];
    return pieces.map((piece, p) => ({ text: (p === 0 && n + i > 0 ? " " : "") + piece, start_ms: start + p * 200, end_ms: start + 200 + p * 200, confidence: 0.9 }));
  })).flat();
  const server = createServer(async (request, response) => {
    const send = (status, body) => { response.writeHead(status, { "content-type": "application/json" }); response.end(body && JSON.stringify(body)); };
    if (request.headers.authorization !== "Bearer pretend-key") return send(401, { message: "Bad key" });
    if (request.method === "POST") {
      let body = "";
      for await (const part of request) body += part;
      seen.asked = JSON.parse(body);
      send(201, { id: "job-1", status: "queued" });
      // The recording's address starts working once the job is saved, or a moment before.
      const audio = await fetch(seen.asked.audio_url);
      seen.bytes = (await audio.arrayBuffer()).byteLength;
    } else if (request.method === "DELETE") {
      seen.deleted += 1;
      send(204);
    } else if (request.url.endsWith("/transcript")) send(200, { id: "job-1", text: "", tokens });
    else send(200, { id: "job-1", status: seen.bytes ? "completed" : "processing" });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { seen, url: `http://127.0.0.1:${port}`, stop: () => server.close() };
}
