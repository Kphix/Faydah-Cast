import { finding } from "../brand/finding";
import type { ToolId } from "../brand/tools";
import { ideaFor, withoutDetails, wordsThatMatter } from "../shared/findTools";
import type { SearchReport } from "../shared/types";
import type { Bindings } from "./env";
import { DAY_MS } from "./util";

/** The owner sees words only once this many searches used them. */
export const ENOUGH = 3;
/** The privacy notice says the words go within this many days. */
const KEEP_DAYS = 90;
/** Stops someone from filling the database with made-up words. After this many, only words already there are counted. */
const MOST_WORDS_A_MONTH = 5000;

export const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);
/** The first month whose words are still kept. */
const oldestMonth = (now: number) => {
  const start = new Date(now - KEEP_DAYS * DAY_MS);
  return monthOf(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
};

/** "searched" once someone stops typing, "opened" when they then open something, "both" at once, and "wrong" when nothing shown was what they meant. */
export type SearchStep = "searched" | "opened" | "both" | "wrong";
export const isBest = (value: string): boolean => value === "" || value === "episode" || Object.hasOwn(finding.words, value);

/** Counts a search. It is never told who searched, so nothing here could keep that by mistake. */
export async function countSearch(env: Bindings, search: { query: string; language: "en" | "ar"; best: string; step: SearchStep }, now: number): Promise<void> {
  const words = withoutDetails(search.query);
  const matters = wordsThatMatter(words).sort().join(" ");
  if (!matters) return;
  const month = monthOf(now);
  const best = search.step === "wrong" ? "" : search.best;
  const times = search.step === "opened" ? 0 : 1;
  const opened = search.step === "opened" || search.step === "both" ? 1 : 0;
  await env.MAIN_DB.batch([
    env.MAIN_DB.prepare(
      `INSERT INTO searches (month, language, matters, best, words, times, opened) SELECT ?1, ?2, ?3, ?4, ?5, ?6, MIN(?6, ?7)
       WHERE EXISTS (SELECT 1 FROM searches WHERE month = ?1 AND language = ?2 AND matters = ?3 AND best = ?4) OR (?6 = 1 AND (SELECT COUNT(*) FROM searches WHERE month = ?1) < ?8)
       ON CONFLICT DO UPDATE SET times = times + ?6, opened = MIN(times + ?6, opened + ?7)`,
    ).bind(month, search.language, matters, best, words, times, opened, MOST_WORDS_A_MONTH),
    ...(search.step === "wrong" ? [] : [
      env.MAIN_DB.prepare(
        `INSERT INTO search_totals (month, times, opened, missed) VALUES (?1, ?2, MIN(?2, ?3), ?4)
         ON CONFLICT DO UPDATE SET times = times + ?2, opened = MIN(times + ?2 - missed - ?4, opened + ?3), missed = missed + ?4`,
      ).bind(month, times, opened, best === "" ? times : 0),
    ]),
  ]);
}

interface Row { matters: string; best: string; words: string; times: number; opened: number }
interface Group { name: string; phrases: string[]; times: number; opened: number }

/** Puts rows together under a name. Words few people used are counted, and never shown. */
function gather(rows: Row[], keyOf: (row: Row) => string): Map<string, Group> {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key) ?? { name: key, phrases: [], times: 0, opened: 0 };
    group.times += row.times;
    group.opened += row.opened;
    if (row.times >= ENOUGH) group.phrases.push(row.words);
    groups.set(key, group);
  }
  return groups;
}
const mostFirst = (groups: Iterable<Group>) => [...groups].sort((a, b) => b.times - a.times);

/** What people look for, in words and counts. */
export async function searchReport(env: Bindings, now: number): Promise<SearchReport> {
  const from = oldestMonth(now);
  const [rows, totals, asked] = await env.MAIN_DB.batch([
    env.MAIN_DB.prepare("SELECT matters, best, MIN(words) AS words, SUM(times) AS times, SUM(opened) AS opened FROM searches WHERE month >= ? GROUP BY matters, best ORDER BY times DESC").bind(from),
    env.MAIN_DB.prepare("SELECT COALESCE(SUM(times), 0) AS times, COALESCE(SUM(opened), 0) AS opened, COALESCE(SUM(missed), 0) AS missed FROM search_totals WHERE month >= ?").bind(from),
    env.MAIN_DB.prepare("SELECT id, month, words FROM tool_requests ORDER BY rowid DESC LIMIT 200"),
  ]);
  const all = rows!.results as Row[];
  const missed = gather(all.filter(({ best }) => best === ""), ({ matters }) => ideaFor(matters)?.name ?? `=${matters}`);
  const missing = mostFirst(missed.values()).filter(({ times }) => times >= ENOUGH);
  const tools = mostFirst(gather(all.filter(({ best }) => best !== "" && best !== "episode"), ({ best }) => best).values());
  return {
    from, ...(totals!.results[0] as { times: number; opened: number; missed: number }),
    // Without a name of its own, a group is one search, called by its words.
    missing: missing.map(({ name, phrases, times }) => (name.startsWith("=") ? { name: phrases[0]!, phrases: [], times } : { name, phrases: phrases.slice(0, 3), times })).slice(0, 20),
    others: [...missed.values()].reduce((sum, { times }) => sum + (times < ENOUGH ? times : 0), 0),
    hard: tools.filter(({ times, opened }) => times >= ENOUGH && opened * 2 < times).map(({ name, phrases, times, opened }) => ({ tool: name as ToolId, phrases: phrases.slice(0, 3), times, opened })),
    requests: asked!.results as SearchReport["requests"],
  };
}

/** Each night the oldest words go. The totals say nothing about anyone, so they stay. */
export const forgetSearches = (env: Bindings, now: number) => env.MAIN_DB.prepare("DELETE FROM searches WHERE month < ?").bind(oldestMonth(now)).run();
