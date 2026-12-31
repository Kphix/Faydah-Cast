import { describe, expect, it } from "vitest";
import { daily } from "../brand/daily";
import { finding } from "../brand/finding";
import type { ToolId } from "../brand/tools";
import { trivia } from "../brand/trivia";
import { findTools, ideaFor, withoutDetails, wordsThatMatter } from "../shared/findTools";
import { countSearch, forgetSearches } from "../src/searches";
import { DAY_MS } from "../src/util";
import { call, count, env, OWNER, signIn } from "./helpers";

const tools = (Object.keys(finding.words) as ToolId[]).map((id) => ({ id, name: id === "trivia" ? trivia.name : (daily as unknown as Record<string, { name: string }>)[id]!.name }));
const first = (query: string) => findTools(query, tools)[0]?.id;
const send = (path: string, cookie: string | undefined, body: unknown = {}, method = "POST") => call(`/api${path}`, { method, cookie, body });
const search = (cookie: string | undefined, query: string, best = "", step = "searched", language = "en") => send("/searches", cookie, { query, best, step, language });
const report = async (cookie: string) => (await call("/api/admin/searches", { cookie })).json<any>();

describe("finding a tool by describing it", () => {
  it("understands everyday words, in English and Arabic", () => {
    const asked: [string, ToolId][] = [
      ["Count my dhikr", "tasbih"], ["Fasts I missed", "fasting"], ["When is Ramadan?", "hijri"], ["Which way to face", "qibla"],
      ["what time is maghrib", "prayer"], ["where is makkah", "qibla"], ["a list of duas", "prayerPoints"], ["my birthday in hijri", "convert"],
      ["quiz for my family", "trivia"], ["أين القبلة", "qibla"], ["متى رمضان؟", "hijri"], ["سبحة", "tasbih"], ["كم يوم صيام قضاء", "fasting"],
    ];
    expect(asked.filter(([query, tool]) => first(query) !== tool).map(([query]) => [query, first(query)])).toEqual([]);
  });
  it("finds a tool while its word is still being typed", () => expect(first("tasb")).toBe("tasbih"));
  it("says when something isn't here, rather than showing the wrong tool", () => {
    expect(findTools("mosque near me", tools)).toEqual([]);
    expect(ideaFor("mosque near me")?.name).toBe("A mosque nearby");
    expect(findTools("recipes", tools)).toEqual([]);
    expect(findTools("the", tools)).toEqual([]);
    expect(findTools("", tools)).toEqual([]);
  });
  it("puts searches that mean the same together", () => {
    expect(wordsThatMatter("a masjid near me")).toEqual(wordsThatMatter("Masjid nearby please"));
    expect(wordsThatMatter("القبلة")).toEqual(wordsThatMatter("قبلة"));
  });
  it("takes out what could say who someone is", () => {
    expect(withoutDetails("dua for amina@example.com call +1 (306) 555-0123 see https://x.example/y www.x.com 40 hadith")).toBe("dua for call see 40 hadith");
    expect(withoutDetails("اتصل ٠٥٥١٢٣٤٥٦٧")).toBe("اتصل");
  });
});

describe("what people search for", () => {
  it("keeps words and counts, and nothing about who searched", async () => {
    const [ada, owner] = [await signIn("ada@example.com"), await signIn(OWNER)];
    expect((await search(ada, "a masjid near me")).status).toBe(200);
    await search(ada, "masjid nearby");
    await search(ada, "MASJID");
    await search(ada, "count my dhikr", "tasbih");
    await search(ada, "count my dhikr", "tasbih", "opened");
    await search(ada, "which way", "qibla", "both");
    const { results } = await env.MAIN_DB.prepare("SELECT * FROM searches ORDER BY times DESC").all<Record<string, unknown>>();
    expect(results[0]).toMatchObject({ matters: "masjid", words: "a masjid near me", times: 3, opened: 0 });
    expect(JSON.stringify(results)).not.toMatch(/ada/);
    expect(Object.keys(results[0]!)).toEqual(["month", "language", "matters", "best", "words", "times", "opened"]);
    expect(await report(owner)).toMatchObject({ times: 5, opened: 2, missed: 3, missing: [{ name: "A mosque nearby", phrases: ["a masjid near me"], times: 3 }], hard: [] });
  });
  it("shows words only once three searches have used them", async () => {
    const [ada, owner] = [await signIn("ada@example.com"), await signIn(OWNER)];
    for (const query of ["secret recipe", "secret recipe", "camel milk"]) await search(ada, query);
    let shown = await report(owner);
    expect(shown).toMatchObject({ missing: [], others: 3 });
    expect(JSON.stringify(shown)).not.toMatch(/recipe|camel/);
    await search(ada, "secret recipe");
    shown = await report(owner);
    expect(shown).toMatchObject({ missing: [{ name: "secret recipe", times: 3 }], others: 1 });
    // A group under a name of ours may be made of words too rare to show.
    for (const query of ["mosque", "jummah", "iqamah"]) await search(ada, query);
    expect((await report(owner)).missing).toContainEqual({ name: "A mosque nearby", phrases: [], times: 3 });
  });
  it("points out tools that people find but don't open", async () => {
    const [ada, owner] = [await signIn("ada@example.com"), await signIn(OWNER)];
    for (let i = 0; i < 4; i++) await search(ada, "good deeds plan", "deeds", i === 0 ? "both" : "searched");
    for (let i = 0; i < 4; i++) await search(ada, "tasbih", "tasbih", i < 2 ? "both" : "searched");
    expect((await report(owner)).hard).toEqual([{ tool: "deeds", phrases: ["good deeds plan"], times: 4, opened: 1 }]);
  });
  it("counts what wasn't what they meant as something missing, without counting the search twice", async () => {
    const [ada, owner] = [await signIn("ada@example.com"), await signIn(OWNER)];
    for (let i = 0; i < 3; i++) { await search(ada, "duas for travel", "prayerPoints"); await search(ada, "duas for travel", "prayerPoints", "wrong"); }
    expect(await report(owner)).toMatchObject({ times: 3, missed: 0, missing: [{ name: "duas for travel", times: 3 }] });
  });
  it("keeps nothing for someone who switched it off, or who isn't signed in", async () => {
    const ada = await signIn("ada@example.com");
    expect((await send("/me/switches", ada, { name: "searches", on: false }, "PUT")).status).toBe(200);
    expect((await (await call("/api/me", { cookie: ada })).json<any>()).switches).toEqual({ checkIns: true, searches: false, goodTime: false });
    expect((await search(ada, "zakat")).status).toBe(200);
    expect((await search(undefined, "zakat")).status).toBe(401);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM searches")).toBe(0);
    expect((await search(ada, "zakat", "not a tool")).status).toBe(400);
  });
  it("lets the words go within 90 days and keeps the totals", async () => {
    const at = Date.parse("2026-10-01T10:00:00Z");
    await countSearch(env, { query: "zakat", language: "en", best: "", step: "searched" }, at);
    await forgetSearches(env, at + 60 * DAY_MS);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM searches")).toBe(1);
    await forgetSearches(env, at + 90 * DAY_MS);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM searches")).toBe(0);
    expect(await count(env.MAIN_DB, "SELECT times AS n FROM search_totals")).toBe(1);
  });
});

describe("asking for something new, and renaming", () => {
  it("sends the owner the words without a name", async () => {
    const [ada, owner] = [await signIn("ada@example.com"), await signIn(OWNER)];
    expect((await send("/tool-requests", ada, { words: "Zakat for gold, write to ada@example.com" })).status).toBe(201);
    expect((await send("/tool-requests", ada, { words: "ada@example.com" })).status).toBe(400);
    expect((await send("/tool-requests", undefined, { words: "Zakat" })).status).toBe(401);
    const { requests } = await report(owner);
    expect(requests).toEqual([{ id: expect.any(String), month: expect.any(String), words: "Zakat for gold, write to" }]);
    expect((await send(`/admin/tool-requests/${requests[0].id}`, owner, {}, "DELETE")).status).toBe(200);
    expect((await report(owner)).requests).toEqual([]);
  });
  it("gives everyone the owner's new name, and lets the owner go back", async () => {
    const [ada, owner] = [await signIn("ada@example.com"), await signIn(OWNER)];
    const names = async () => (await call("/api/tool-names")).json();
    expect((await send("/admin/tool-names/tasbih", owner, { english: "Dhikr counter", arabic: "" }, "PUT")).status).toBe(200);
    expect(await names()).toEqual({ tasbih: { english: "Dhikr counter", arabic: "" } });
    await send("/admin/tool-names/tasbih", owner, { english: "", arabic: "" }, "PUT");
    expect(await names()).toEqual({});
    expect((await send("/admin/tool-names/nothing", owner, { english: "X", arabic: "" }, "PUT")).status).toBe(404);
    expect((await send("/admin/tool-names/tasbih", ada, { english: "X", arabic: "" }, "PUT")).status).toBe(403);
    expect((await call("/api/admin/searches", { cookie: ada })).status).toBe(403);
  });
});
