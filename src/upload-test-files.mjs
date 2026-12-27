// Puts the built test copy into its R2 bucket. Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const [folder, bucket] = process.argv.slice(2);
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".ttf": "font/ttf", ".wasm": "application/wasm",
  ".json": "application/json", ".mp3": "audio/mpeg", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8",
};
const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name !== "_headers")
  .map((entry) => join(entry.parentPath, entry.name).slice(join(folder, "/").length));
// The page that names the other files goes last, so nobody loads it before they are there.
const last = files.splice(files.indexOf("index.html"), 1);

async function put(file) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/r2/buckets/${bucket}/objects/site/${file}`;
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      method: "PUT",
      headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, "content-type": TYPES[extname(file)] ?? "application/octet-stream" },
      body: await readFile(join(folder, file)),
    });
    if (response.ok) return;
    if (attempt === 4) throw new Error(`${file}: ${response.status} ${await response.text()}`);
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
}
const waiting = [...files];
await Promise.all(Array.from({ length: 6 }, async () => { while (waiting.length) await put(waiting.shift()); }));
for (const file of last) await put(file);
console.log(`${files.length + last.length} files uploaded.`);
