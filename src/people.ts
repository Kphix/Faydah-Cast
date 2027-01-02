import { brand } from "../brand/brand";
import type { Paying, PeopleFilter } from "../shared/types";
import { accessValues, HAS_ACCESS, tiersFrom } from "./access";
import type { Bindings } from "./env";
import { DAY_MS, fail, uuid } from "./util";

/** Someone who hasn't listened for this long counts as quiet. */
const QUIET_AFTER_MS = 30 * DAY_MS;

const SUBSCRIBES = 'EXISTS (SELECT 1 FROM paid_tiers t WHERE t.user_id = u."id" AND t.trial = 0)';
const TRIES = 'EXISTS (SELECT 1 FROM paid_tiers t WHERE t.user_id = u."id" AND t.trial = 1)';
const BOUGHT = `EXISTS (SELECT 1 FROM sales s JOIN prices b ON b.id = s.price_id WHERE s.user_id = u."id" AND b.period = 'once' AND s.status = 'paid')`;
const EVER_PAID = 'EXISTS (SELECT 1 FROM sales s WHERE s.user_id = u."id")';
/** The ways of paying, as conditions on "user" as u. Someone can both subscribe and have bought something. */
export const PAYING: Record<Paying, string> = {
  any: `(${SUBSCRIBES} OR ${BOUGHT})`, subscription: SUBSCRIBES, once: BOUGHT, trial: TRIES,
  past: `(${EVER_PAID} AND NOT ${SUBSCRIBES} AND NOT ${BOUGHT})`, never: `NOT ${EVER_PAID}`,
};

type Value = string | number;
/** Conditions on "user" as u, all of which must be true. */
export interface Condition { where: string; values: Value[] }

const one = <T extends string>(value: unknown, choices: readonly T[], name: string): T => choices.find((choice) => choice === (value ?? "")) ?? fail(400, `${name} was not understood.`);
/** Account ids are made by the sign-in library, so they aren't uuids. */
export function accountIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 5000 || !value.every((one) => typeof one === "string")) fail(400, "People were not understood.");
  return value as string[];
}

const maybeId = (value: unknown, name: string) => (value ? uuid(value, name) : "");

export function readFilter(body: Record<string, unknown>): PeopleFilter {
  return {
    find: typeof body.find === "string" ? body.find.trim().toLowerCase().slice(0, 100) : "",
    level: one(body.level, ["", "members", "free", ...brand.tiers.map(({ id }) => id)], "Level"),
    activity: one(body.activity, ["", "active", "quiet", "never"], "Listening"),
    paying: one(body.paying, ["", "any", "subscription", "once", "trial", "past", "never"], "Paying"),
    tagId: maybeId(body.tagId, "Tag"), topicId: maybeId(body.topicId, "Topic"), segmentId: maybeId(body.segmentId, "Segment"),
  };
}

/** Turns a filter into conditions. Everything chosen must match, and a segment's own rules are added to the rest. */
export async function matching(env: Bindings, filter: PeopleFilter, now: number): Promise<Condition> {
  const rules: string[] = ["1"];
  const values: Value[] = [];
  const add = (rule: string, ...more: Value[]) => { rules.push(rule); values.push(...more); };
  if (filter.find) {
    add(`(instr(lower(u."email"), ?) > 0 OR instr(lower((SELECT coalesce(display_name, '') FROM profiles WHERE user_id = u."id")), ?) > 0
      OR EXISTS (SELECT 1 FROM user_tags JOIN tags ON tags.id = tag_id WHERE user_id = u."id" AND instr(lower(tags.name), ?) > 0))`, filter.find, filter.find, filter.find);
  }
  if (filter.level === "members" || filter.level === "free") add(filter.level === "members" ? HAS_ACCESS : `NOT ${HAS_ACCESS}`, ...accessValues(now));
  else if (filter.level) add(HAS_ACCESS, now, tiersFrom(filter.level), tiersFrom(filter.level));
  if (filter.paying) add(PAYING[filter.paying]);
  if (filter.tagId) add('EXISTS (SELECT 1 FROM user_tags WHERE user_id = u."id" AND tag_id = ?)', filter.tagId);
  if (filter.topicId) add('EXISTS (SELECT 1 FROM listener_topics WHERE user_id = u."id" AND topic_id = ?)', filter.topicId);
  if (filter.activity) {
    // Listening lives in its own database, so the people are looked up there first. Its totals are added up each night.
    const listened = await env.LISTENING_DB.prepare("SELECT user_id FROM listener_stats WHERE last_active_at >= ?").bind(filter.activity === "never" ? 0 : now - QUIET_AFTER_MS).all<{ user_id: string }>();
    const ids = JSON.stringify(listened.results.map(({ user_id }) => user_id));
    add(`u."id" ${filter.activity === "active" ? "" : "NOT "}IN (SELECT value FROM json_each(?))`, ids);
    if (filter.activity === "quiet") {
      const ever = await env.LISTENING_DB.prepare("SELECT user_id FROM listener_stats").all<{ user_id: string }>();
      add('u."id" IN (SELECT value FROM json_each(?))', JSON.stringify(ever.results.map(({ user_id }) => user_id)));
    }
  }
  if (filter.segmentId) {
    const segment = await env.MAIN_DB.prepare("SELECT filter FROM segments WHERE id = ?").bind(filter.segmentId).first<{ filter: string }>();
    if (!segment) add("0"); // Deleted since. Nobody, rather than everybody.
    else {
      const inside = await matching(env, { ...readFilter(JSON.parse(segment.filter) as Record<string, unknown>), segmentId: "" }, now);
      add(inside.where, ...inside.values);
    }
  }
  return { where: `(${rules.join(" AND ")})`, values };
}
