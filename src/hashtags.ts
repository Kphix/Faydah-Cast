import type { Bindings } from "./env";
import { DAY_MS } from "./util";

const YOUTUBE = "https://www.googleapis.com";
/** Five videos for each of ten hashtags is as many as one look at the numbers can hold. */
const EACH = 5;

interface Video { id: string; snippet: { title: string; description: string; tags?: string[] }; statistics?: { viewCount?: string } }

/** Letters, numbers and underscores, which is all a hashtag can hold on any of the apps. */
export function cleanTag(value: string): string {
  return value.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}_]/gu, "").slice(0, 50);
}

const uses = ({ snippet }: Video, tag: string) =>
  `${snippet.title} ${snippet.description}`.toLowerCase().match(/#[\p{L}\p{M}\p{N}_]+/gu)?.includes(`#${tag.toLowerCase()}`) ?? false;

/**
 * The views of the most-watched YouTube video from the last 30 days that uses each hashtag: 0 when none turned up,
 * and null when it couldn't be checked. YouTube is the only one of the big apps that gives these numbers out freely.
 */
export async function topViews(env: Bindings, tags: string[], now: number): Promise<(number | null)[]> {
  if (!env.YOUTUBE_API_KEY) return tags.map(() => null);
  const ask = async <T>(path: string, query: Record<string, string>): Promise<T | null> => {
    const response = await fetch(`${env.YOUTUBE_URL || YOUTUBE}/youtube/v3/${path}?${new URLSearchParams(query)}`, { headers: { "x-goog-api-key": env.YOUTUBE_API_KEY! } });
    if (response.ok) return response.json<T>();
    console.error(`YouTube refused a hashtag check: ${response.status}`);
    await response.body?.cancel();
    return null;
  };
  try {
    const found = await Promise.all(tags.map(async (tag) => {
      const page = await ask<{ items: { id: { videoId?: string } }[] }>("search", {
        part: "id", type: "video", order: "viewCount", maxResults: String(EACH), q: `#${tag}`, publishedAfter: `${new Date(now - 30 * DAY_MS).toISOString().slice(0, 19)}Z`,
      });
      return page && page.items.flatMap(({ id }) => id.videoId ?? []);
    }));
    const ids = [...new Set(found.flatMap((some) => some ?? []))];
    const videos = ids.length === 0 ? { items: [] } : await ask<{ items: Video[] }>("videos", { part: "snippet,statistics", id: ids.join(",") });
    if (!videos) return tags.map(() => null);
    // YouTube's search is loose, so a video only counts when the hashtag is really on it.
    return tags.map((tag, i) => {
      const own = found[i];
      return own ? Math.max(0, ...videos.items.filter((video) => own.includes(video.id) && uses(video, tag)).map((video) => Number(video.statistics?.viewCount ?? 0))) : null;
    });
  } catch (error) {
    console.error("The hashtag check failed:", error);
    return tags.map(() => null);
  }
}
