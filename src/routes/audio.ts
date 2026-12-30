import { Hono } from "hono";
import { mustBeOpen } from "../access";
import { readyListener } from "../auth";
import { isFreeNow, seesStories } from "../episodes";
import type { AppContext, AppEnv } from "../env";
import { fail } from "../util";

interface AudioRow {
  storage_key: string; content_type: string; bytes: number;
  is_free: number; paid_from: number | null; status: string; publish_at: number | null; show_published: number; child_ages: string | null;
}

/**
 * Plays an episode. The listener is checked on every request, so there is no link to the
 * audio that works for anyone else, and access can be withdrawn part-way through.
 */
export const audio = new Hono<AppEnv>().get("/audio/:episodeId", async (c) => {
  const listener = readyListener(c);
  const row = await c.env.MAIN_DB.prepare(
    `SELECT a.storage_key, a.content_type, a.bytes, e.is_free, e.paid_from, e.status, e.publish_at, e.child_ages, s.published AS show_published
     FROM episodes e JOIN shows s ON s.id = e.show_id JOIN audio_files a ON a.id = e.audio_file_id
     WHERE e.id = ?`,
  ).bind(c.req.param("episodeId")).first<AudioRow>();

  const live = row && row.show_published === 1 && row.status === "published" && row.publish_at !== null && row.publish_at <= Date.now() && (row.child_ages === null || seesStories(listener));
  if (!row || (!live && !listener.isAdmin)) fail(404, "That episode isn't here.");
  await mustBeOpen(c.env, listener, { id: c.req.param("episodeId"), isFree: isFreeNow(row) });

  return sendFile(c, row.storage_key, row.content_type, row.bytes);
});

/** Sends all or part of a stored recording. Check who is asking first. */
export async function sendFile(c: AppContext, key: string, type: string, bytes: number): Promise<Response> {
  const range = parseRange(c.req.header("range"), bytes);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${bytes}` } });
  }
  const object = await c.env.MEDIA.get(key, range ? { range } : undefined);
  if (!object) {
    console.error(`Audio is missing from storage: ${key}`);
    fail(404, "This recording is missing.");
  }

  const headers = new Headers({
    "content-type": type,
    "content-length": String(range ? range.length : bytes),
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
  if (range) headers.set("content-range", `bytes ${range.offset}-${range.offset + range.length - 1}/${bytes}`);
  return new Response(object.body, { status: range ? 206 : 200, headers });
}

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
