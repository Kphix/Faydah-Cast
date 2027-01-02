import { createExecutionContext } from "cloudflare:test";
import { expect, it } from "vitest";
import { share } from "../brand/share";
import worker from "../src/index";
import { addEpisode, env, ORIGIN } from "./helpers";

const PAGE = "<!doctype html><html><head><title>App</title></head><body></body></html>";

async function open(id: string): Promise<string> {
  const pages = { ...env, ASSETS: { fetch: async () => new Response(PAGE, { headers: { "content-type": "text/html", etag: '"x"' } }) } };
  const response = await worker.fetch(new Request(`${ORIGIN}/episode/${id}`) as Parameters<typeof worker.fetch>[0], pages, createExecutionContext());
  expect(response.status).toBe(200);
  return response.text();
}

it("a shared episode arrives with its title and words, which can't add anything to the page", async () => {
  const id = await addEpisode();
  await env.MAIN_DB.prepare("UPDATE episodes SET title = ?, description = ? WHERE id = ?").bind('Patience <script>"&', '"><script>alert(1)</script>', id).run();
  const page = await open(id);
  expect(page).toContain('property="og:title" content="Patience &lt;script>&quot;&amp;"');
  expect(page).toContain('content="&quot;>&lt;script>alert(1)&lt;/script>"');
  expect(page).toContain(`content="${env.BASE_URL}/icons/icon-512.png"`);
  expect(page).not.toContain("<script>");
});

it("says nothing about an episode that isn't out", async () => {
  for (const id of [await addEpisode({ published: false }), await addEpisode({ showPublished: false }), await addEpisode({ publishAt: Date.now() + 60_000 }), "missing"]) {
    expect(await open(id)).toBe(PAGE);
  }
});

it("the install page arrives with its own title and words", async () => {
  const pages = { ...env, ASSETS: { fetch: async () => new Response(PAGE, { headers: { "content-type": "text/html" } }) } };
  const response = await worker.fetch(new Request(`${ORIGIN}/install`) as Parameters<typeof worker.fetch>[0], pages, createExecutionContext());
  const page = await response.text();
  expect(page).toContain(`property="og:title" content="${share.install.title}"`);
  expect(page).toContain(`property="og:url" content="${env.BASE_URL}/install"`);
});
