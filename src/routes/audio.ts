import { Hono } from "hono";
import { mustBeOpen } from "../access";
import { readyListener } from "../auth";
import type { AppEnv } from "../env";
import { fail } from "../util";

interface AudioRow {
  storage_key: string; content_type: string; bytes: number;
  is_free: number; status: string; publish_at: number | null; show_published: number;
}

/**
 * Plays an episode. The listener is checked on every request, so there is no link to the
 * audio that works for anyone else, and access can be withdrawn part-way through.
 */
export const audio = new Hono<AppEnv>().get("/audio/:episodeId", async (c) => {
  const listener = readyListener(c);
  const row = await c.env.MAIN_DB.prepare(
    `SELECT a.storage_key, a.content_type, a.bytes, e.is_free, e.status, e.publish_at, s.published AS show_published
     FROM episodes e JOIN shows s ON s.id = e.show_id JOIN audio_files a ON a.id = e.audio_file_id
     WHERE e.id = ?`,
  ).bind(c.req.param("episodeId")).first<AudioRow>();

  const live = row && row.show_published === 1 && row.status === "published" && row.publish_at !== null && row.publish_at <= Date.now();
  if (!row || (!live && !listener.isAdmin)) fail(404, "That episode isn't here.");
  await mustBeOpen(c.env, listener, { id: c.req.param("episodeId"), isFree: row.is_free === 1 });

  const range = parseRange(c.req.header("range"), row.bytes);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${row.bytes}` } });
  }
  const object = await c.env.MEDIA.get(row.storage_key, range ? { range } : undefined);
  if (!object) {
    console.error(`Audio is missing from storage: ${row.storage_key}`);
    fail(404, "This episode's audio is missing.");
  }

  const headers = new Headers({
    "content-type": row.content_type,
    "content-length": String(range ? range.length : row.bytes),
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
  if (range) headers.set("content-range", `bytes ${range.offset}-${range.offset + range.length - 1}/${row.bytes}`);
  return new Response(object.body, { status: range ? 206 : 200, headers });
});

/** Reads a single byte range. Anything else, such as several ranges, is answered with the whole file. */
export function parseRange(header: string | undefined, size: number): { offset: number; length: number } | "unsatisfiable" | null {
  const match = header && /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const length = Math.min(Number(match[2]), size);
    return length > 0 ? { offset: size - length, length } : "unsatisfiable";
  }
  const offset = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (offset >= size) return "unsatisfiable";
  return end < offset ? null : { offset, length: end - offset + 1 };
}
