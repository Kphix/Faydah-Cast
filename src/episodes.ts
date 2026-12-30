import type { Episode } from "../shared/types";
import { brand } from "../brand/brand";
import type { Bindings, Listener } from "./env";

export interface EpisodeRow {
  id: string;
  show_id: string;
  show_title: string;
  cover_key: string | null;
  picture_key: string | null;
  title: string;
  number: number | null;
  description: string;
  summary: string;
  publish_at: number;
  is_free: number;
  paid_from: number | null;
  duration_ms: number;
  audio_file_id: string;
  is_invocations: number;
  usual_times: number | null;
  has_words: number;
  has_chapters: number;
}

export const EPISODE_COLUMNS = `e.id, e.show_id, s.title AS show_title, s.cover_key, e.picture_key, e.title, e.number,
  e.description, e.summary, e.publish_at, e.is_free, e.paid_from, a.duration_ms, e.audio_file_id, s.is_invocations, e.usual_times,
  EXISTS (SELECT 1 FROM transcripts t WHERE t.audio_file_id = e.audio_file_id AND t.live_key IS NOT NULL) AS has_words,
  EXISTS (SELECT 1 FROM chapters h WHERE h.audio_file_id = e.audio_file_id AND h.live IS NOT NULL) AS has_chapters`;

export const EPISODE_TABLES = `episodes e
  JOIN shows s ON s.id = e.show_id
  JOIN audio_files a ON a.id = e.audio_file_id`;

const IS_OUT = "s.published = 1 AND e.status = 'published' AND e.publish_at <= ?";
/** What listeners can see. Children's stories are never part of it: only Kids stories asks for those. Takes the current time as its one value. */
export const IS_LIVE = `${IS_OUT} AND e.child_ages IS NULL`;
/** A child's story that is out. Takes the current time as its one value. */
export const IS_STORY = `${IS_OUT} AND e.child_ages IS NOT NULL`;
/** Out, of either kind, for a picture or a cover. Takes the current time as its one value. */
export const IS_LIVE_OR_STORY = IS_OUT;

/** Whether Kids stories is there for someone. Until it is switched on, only the owner sees it. */
export const seesStories = (listener: Pick<Listener, "isAdmin">): boolean => brand.features.kidsStories || listener.isAdmin;

/** Shows listeners can see. One that holds nothing but children's stories stays out of the way. */
export const SHOW_IS_OPEN = `shows.published = 1 AND (NOT EXISTS (SELECT 1 FROM episodes k WHERE k.show_id = shows.id AND k.child_ages IS NOT NULL)
  OR EXISTS (SELECT 1 FROM episodes k WHERE k.show_id = shows.id AND k.child_ages IS NULL AND k.status = 'published'))`;

/** Whether an episode is free now. One with a date is free until it arrives. */
export const isFreeNow = (row: { is_free: number; paid_from: number | null }) => row.is_free === 1 && (row.paid_from === null || row.paid_from > Date.now());

/** The opposite, for a search. Takes the current time as its one value. */
export const FOR_MEMBERS = "(e.is_free = 0 OR e.paid_from <= ?)";

export function toEpisode(row: EpisodeRow): Episode {
  return {
    id: row.id,
    showId: row.show_id,
    showTitle: row.show_title,
    coverUrl: pictureUrl(row.id, row.picture_key) ?? coverUrl(row.show_id, row.cover_key),
    hasPicture: row.picture_key !== null,
    title: row.title,
    number: row.number,
    description: row.description,
    summary: row.summary,
    publishAt: row.publish_at,
    isFree: isFreeNow(row),
    paidFrom: isFreeNow(row) ? row.paid_from : null,
    durationMs: row.duration_ms,
    audioVersion: row.audio_file_id.slice(-8),
    isInvocation: row.is_invocations === 1,
    usualTimes: row.usual_times,
    hasWords: row.has_words === 1,
    hasChapters: row.has_chapters === 1,
  };
}

/** The version in the address changes with the image, so a new cover is never hidden by an old copy. */
export function coverUrl(showId: string, coverKey: string | null): string | null {
  return coverKey ? `/api/covers/${showId}?v=${coverKey.slice(-8)}` : null;
}

export function pictureUrl(episodeId: string, pictureKey: string | null): string | null {
  return pictureKey ? `/api/pictures/${episodeId}?v=${pictureKey.slice(-8)}` : null;
}

export async function liveEpisode(env: Bindings, id: string): Promise<Episode | null> {
  const row = await env.MAIN_DB.prepare(`SELECT ${EPISODE_COLUMNS} FROM ${EPISODE_TABLES} WHERE ${IS_LIVE} AND e.id = ?`)
    .bind(Date.now(), id).first<EpisodeRow>();
  return row && toEpisode(row);
}
