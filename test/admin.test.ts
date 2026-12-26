import type { AdminShowWithEpisodes } from "../shared/types";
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
    // The owner's list has every episode, even before it is published.
    const shows = await (await call("/api/admin/shows", { cookie })).json<AdminShowWithEpisodes[]>();
    expect(shows.find((one) => one.id === show.id)!.episodes).toMatchObject([{ id: episode.id, status: "draft" }]);
    const publish = () => call(`/api/admin/episodes/${episode.id}`, { method: "PUT", cookie, body: { title: "One", number: 1, description: "", status: "published", publishAt: null } });

    expect((await publish()).status).toBe(409);
    expect((await upload(cookie, episode.id, MP3)).status).toBe(200);
    expect((await publish()).status).toBe(200);
    expect((await call(`/api/episodes/${episode.id}`)).status).toBe(404); // The show is still hidden.
    await call(`/api/admin/shows/${show.id}`, { method: "PUT", cookie, body: { title: "My show", description: "", published: true, isInvocations: false, isAudiobook: false } });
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

  it("gives an episode its own picture, and goes back to the show's cover without one", async () => {
    const cookie = await signIn(OWNER);
    const id = await addEpisode();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const picture = `/api/admin/episodes/${id}/picture`;
    const read = async () => (await call(`/api/episodes/${id}`)).json<{ coverUrl: string | null; hasPicture: boolean }>();

    expect((await call(picture, { method: "PUT", cookie, raw: "<svg/>" })).status).toBe(415);
    expect((await read()).hasPicture).toBe(false);

    for (let i = 0; i < 2; i++) expect((await call(picture, { method: "PUT", cookie, raw: png })).status).toBe(200);
    expect((await env.MEDIA.list({ prefix: `pictures/${id}/` })).objects).toHaveLength(1);
    const { coverUrl, hasPicture } = await read();
    expect(hasPicture).toBe(true);
    const shown = await call(coverUrl!);
    expect(shown.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(png);

    await env.MAIN_DB.prepare("UPDATE episodes SET status = 'draft' WHERE id = ?").bind(id).run();
    expect((await call(coverUrl!)).status).toBe(404);
    const preview = await call(coverUrl!, { cookie });
    expect(preview.status).toBe(200);
    expect(preview.headers.get("cache-control")).toBe("private, no-store");
    await preview.arrayBuffer();
    await env.MAIN_DB.prepare("UPDATE episodes SET status = 'published' WHERE id = ?").bind(id).run();

    expect((await call(picture, { method: "DELETE", cookie })).status).toBe(200);
    expect(await read()).toMatchObject({ coverUrl: null, hasPicture: false });
    expect((await env.MEDIA.list({ prefix: `pictures/${id}/` })).objects).toHaveLength(0);
  });

  it("deletes an episode with everything in it, and a show only once it is empty", async () => {
    const owner = await signIn(OWNER);
    const listener = await signIn("bola@example.com");
    const id = await addEpisode();
    const { show_id: showId } = (await env.MAIN_DB.prepare("SELECT show_id FROM episodes WHERE id = ?").bind(id).first<{ show_id: string }>())!;
    expect((await upload(owner, id, MP3)).status).toBe(200);
    await call(`/api/admin/episodes/${id}/uploads`, { method: "POST", cookie: owner, body: { bytes: 3000, durationMs: 60_000 } });
    expect((await env.MEDIA.list({ prefix: `audio/${id}/` })).objects).toHaveLength(1);

    expect((await call(`/api/admin/episodes/${id}`, { method: "DELETE", cookie: listener })).status).toBe(403);
    expect((await call(`/api/admin/shows/${showId}`, { method: "DELETE", cookie: owner })).status).toBe(409);
    expect((await call(`/api/admin/episodes/${id}`, { method: "DELETE", cookie: owner })).status).toBe(200);
    expect((await env.MEDIA.list({ prefix: `audio/${id}/` })).objects).toHaveLength(0);
    expect((await call(`/api/audio/${id}`, { cookie: listener })).status).toBe(404);
    expect((await call(`/api/library`, { cookie: listener })).status).toBe(200);
    expect((await call(`/api/admin/shows/${showId}`, { method: "DELETE", cookie: owner })).status).toBe(200);
    expect((await call(`/api/admin/shows/${showId}`, { cookie: owner })).status).toBe(404);
  });
});
