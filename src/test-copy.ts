/**
 * The test copy's way in. It runs the same app, but keeps the app's own pages and pictures in R2 under
 * "site/", put there by upload-test-files.mjs. The launch copy uses Cloudflare's static assets instead.
 */
import headerFile from "../web/public/_headers";
import type { Bindings } from "./env";
import server from "./index";

export { LiveRoom } from "./liveRoom";

const FOLDER = "site";

/** The same rules Cloudflare would read from the _headers file: a path, then its indented headers. */
const rules = headerFile.split(/\n(?=\/)/).map((block) => {
  const [path, ...lines] = block.trim().split("\n");
  return { start: path!.replace("*", ""), headers: lines.map((line) => line.trim().split(/:\s*(.*)/s).slice(0, 2) as [string, string]) };
});

async function page(request: Request, env: Bindings): Promise<Response> {
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
  const { pathname } = new URL(request.url);
  let path = pathname === "/" ? "/index.html" : pathname;
  const options = { onlyIf: request.headers };
  let file = await env.MEDIA.get(FOLDER + path, options);
  if (!file) {
    // A missing file is an error. Anything else is one of the app's own pages.
    if (/^\/(assets|pdf|icons)\//.test(path)) return new Response("Not found", { status: 404 });
    path = "/index.html";
    file = await env.MEDIA.get(FOLDER + path, options);
    if (!file) return new Response("Not found", { status: 404 });
  }
  const headers = new Headers({ "cache-control": "public, max-age=0, must-revalidate", "x-robots-tag": "noindex, nofollow" });
  file.writeHttpMetadata(headers);
  headers.set("etag", file.httpEtag);
  for (const rule of rules) if (path.startsWith(rule.start)) for (const [name, value] of rule.headers) headers.set(name, value);
  if (!("body" in file)) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : file.body, { headers });
}

export default {
  ...server,
  async fetch(request, env, context) {
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith("/api/");
    // Anyone on the address the test copy started with moves to the new one.
    if (!isApi && url.origin !== env.BASE_URL) return Response.redirect(env.BASE_URL + url.pathname + url.search, 302);
    if (!isApi && !url.pathname.startsWith("/episode/")) return page(request, env);
    return server.fetch(request, { ...env, ASSETS: { fetch: (asked) => page(asked, env) } }, context);
  },
} satisfies ExportedHandler<Bindings>;
