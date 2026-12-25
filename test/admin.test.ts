import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import { addEpisode, call, env, OWNER, signIn } from "./helpers";

const MP3 = new Uint8Array(3000).fill(7);
MP3.set([0x49, 0x44, 0x33]);

async function upload(cookie: string, episodeId: string, data: Uint8Array<ArrayBuffer>) {
  const start = await call(`/api/admin/episodes/${episodeId}/uploads`, { method: "POST", cookie, body: { bytes: data.length, durationMs: 60_000 } });
  const { uploadId } = await start.json<{ uploadId: string }>();
  const part = await call(`/api/admin/episodes/${episodeId}/uploads/${uploadId}/1`, {
    method: "PUT", cookie, raw: data, headers: { "content-length": String(data.length) },
  });
  if (part.status !== 200) return part;
  return call(`/api/admin/episodes/${episodeId}/uploads/${uploadId}/finish`, { method: "POST", cookie, body: { parts: [await part.json()] } });
}

describe("admin", () => {
  it("is closed to everyone but the owner, on every route", async () => {
    const listener = await signIn("ada@example.com");
    const routes = app.routes.filter((route) => route.path.startsWith("/api/admin/") && route.method !== "ALL");
    expect(routes.length).toBeGreaterThan(10);
    for (const route of routes) {
      const path = route.path.replace(/:\w+/g, crypto.randomUUID());
      const body = route.method === "GET" ? undefined : {};
      expect((await call(path, { method: route.method, body })).status, `${route.method} ${path}`).toBe(401);
      expect((await call(path, { method: route.method, body, cookie: listener })).status, `${route.method} ${path}`).toBe(403);
    }
  });

  it("publishes an episode from start to finish", async () => {
    const cookie = await signIn(OWNER);
    const show = await (await call("/api/admin/shows", { method: "POST", cookie, body: { title: "My show" } })).json<{ id: string }>();
    const episode = await (await call(`/api/admin/shows/${show.id}/episodes`, { method: "POST", cookie, body: { title: "One" } })).json<{ id: string }>();
    const publish = () => call(`/api/admin/episodes/${episode.id}`, { method: "PUT", cookie, body: { title: "One", number: 1, description: "", status: "published", publishAt: null } });

    expect((await publish()).status).toBe(409);
    expect((await upload(cookie, episode.id, MP3)).status).toBe(200);
    expect((await publish()).status).toBe(200);
    expect((await call(`/api/episodes/${episode.id}`)).status).toBe(404); // The show is still hidden.
    await call(`/api/admin/shows/${show.id}`, { method: "PUT", cookie, body: { title: "My show", description: "", published: true, isInvocations: false } });
    expect(await (await call(`/api/episodes/${episode.id}`)).json()).toMatchObject({ title: "One", durationMs: 60_000 });

    const listener = await signIn("ada@example.com");
    expect(new Uint8Array(await (await call(`/api/audio/${episode.id}`, { cookie: listener })).arrayBuffer())).toEqual(MP3);
  });

  it("replaces audio and removes the old file", async () => {
    const cookie = await signIn(OWNER);
    const id = await addEpisode();
    expect((await upload(cookie, id, MP3)).status).toBe(200);
    expect((await env.MEDIA.list({ prefix: `audio/${id}/` })).objects).toHaveLength(1);
    expect(new Uint8Array(await (await call(`/api/audio/${id}`, { cookie })).arrayBuffer())).toEqual(MP3);
  });

  it("refuses files that aren't what they say", async () => {
    const cookie = await signIn(OWNER);
    const id = await addEpisode();
    expect((await upload(cookie, id, new TextEncoder().encode("<script>alert(1)</script>"))).status).toBe(415);
    const show = await env.MAIN_DB.prepare("SELECT id FROM shows").first<{ id: string }>();
    const svg = await call(`/api/admin/shows/${show!.id}/cover`, { method: "PUT", cookie, raw: "<svg onload='alert(1)'/>" });
    expect(svg.status).toBe(415);
  });
});
