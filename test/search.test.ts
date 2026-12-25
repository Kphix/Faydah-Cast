import { beforeEach, describe, expect, it } from "vitest";
import { fold } from "../shared/fold";
import type { Episode, OwnTag } from "../shared/types";
import { addEpisode, call, count, env, OWNER, signIn } from "./helpers";

const find = async (query: string, cookie?: string) => (await (await call("/api/search", { method: "POST", cookie, body: { query } })).json<Episode[]>()).map(({ title }) => title);
const tag = (cookie: string, kind: "episodes" | "reflections", id: string, names: string[]) => call(`/api/own-tags/${kind}/${id}`, { method: "PUT", cookie, body: { names } });

let quran: string, hidden: string, owner: string;

async function write(id: string, title: string, description: string, extra: object = {}) {
  const response = await call(`/api/admin/episodes/${id}`, { method: "PUT", cookie: owner, body: { title, description, status: "published", publishAt: null, number: null, ...extra } });
  expect(response.status).toBe(200);
}

beforeEach(async () => {
  owner = await signIn(OWNER);
  quran = await addEpisode();
  await write(quran, "Living with the Qur'an", "On سُورَةُ الْفَاتِحَةِ and patience.");
  await write(await addEpisode({ isFree: false }), "Café of hearts", "For members, about the Quran.");
  hidden = await addEpisode({ showPublished: false });
  await write(hidden, "Secret Quran draft", "");
});

describe("search", () => {
  it("ignores capitals, accents, apostrophes and Arabic vowel marks", () => {
    expect(fold("Qur’ān")).toBe("quran");
    expect(fold("سُورَةُ الْفَاتِحَةِ")).toBe(fold("سورة الفاتحة"));
    expect(fold("أحمد")).toBe(fold("احمد"));
    expect(fold("al-Fatihah")).toBe("al fatihah");
  });

  it("finds live episodes only, with titles first, for anyone", async () => {
    expect(await find("QURAN")).toEqual(["Living with the Qur'an", "Café of hearts"]);
    expect(await find("cafe")).toEqual(["Café of hearts"]);
    expect(await find("الفاتحة")).toEqual(["Living with the Qur'an"]);
    expect(await find("quran patience")).toEqual(["Living with the Qur'an"]);
    expect(await find("quran zebra")).toEqual([]);
    expect(await find(" !? ")).toEqual([]);
    expect(await find("%")).toEqual([]);
  });

  it("finds a show and a topic by name", async () => {
    await call("/api/admin/topics", { method: "POST", cookie: owner, body: { name: "Sabr" } });
    const topic = await env.MAIN_DB.prepare("SELECT id FROM topics WHERE name = 'Sabr'").first<{ id: string }>();
    await write(quran, "Living with the Qur'an", "On سُورَةُ الْفَاتِحَةِ and patience.", { topicIds: [topic!.id] });
    expect(await find("sabr")).toEqual(["Living with the Qur'an"]);
    expect(await find("a show living")).toEqual(["Living with the Qur'an"]);
  });
});

describe("a listener's own tags", () => {
  it("are found by them alone, and open nothing", async () => {
    const [ada, ben] = [await signIn("ada@example.com"), await signIn("ben@example.com")];
    const saved = await (await tag(ada, "episodes", quran, ["Morning walk", "morning  WALK", "Family"])).json<OwnTag[]>();
    expect(saved.map(({ name }) => name).sort()).toEqual(["Family", "morning WALK"]);
    expect(await find("walk", ada)).toEqual(["Living with the Qur'an"]);
    expect(await find("walk", ben)).toEqual([]);
    expect(await find("walk", owner)).toEqual([]);
    expect(await find("walk")).toEqual([]);
    expect(await (await call("/api/own-tags", { cookie: ben })).json()).toEqual([]);
    const listed = await call("/api/search/tag", { method: "POST", cookie: ada, body: { name: "Family" } });
    expect((await listed.json<Episode[]>()).map(({ id }) => id)).toEqual([quran]);

    const members = await env.MAIN_DB.prepare("SELECT id FROM episodes WHERE is_free = 0").first<{ id: string }>();
    expect((await tag(ada, "episodes", members!.id, ["Member"])).status).toBe(200);
    expect((await call(`/api/audio/${members!.id}`, { cookie: ada })).status).toBe(402);
  });

  it("go only on live episodes and the listener's own reflections", async () => {
    const ada = await signIn("ada@example.com");
    const { id } = await (await call(`/api/episodes/${quran}/reflections`, { method: "POST", cookie: owner, body: { positionMs: 0, message: "Mine" } })).json<{ id: string }>();
    expect((await tag(ada, "reflections", id, ["x"])).status).toBe(404);
    expect((await tag(ada, "episodes", hidden, ["x"])).status).toBe(404);
    expect((await tag(ada, "episodes", quran, Array.from({ length: 11 }, (_, i) => `t${i}`))).status).toBe(400);
    expect((await call(`/api/own-tags/episodes/${quran}`, { method: "PUT", body: { names: ["x"] } })).status).toBe(401);
    expect((await tag(owner, "reflections", id, ["Dua"])).status).toBe(200);
    await call(`/api/reflections/${id}`, { method: "DELETE", cookie: owner });
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM own_tags WHERE reflection_id = ?", id)).toBe(0);
  });

  it("go when the account goes", async () => {
    const cookie = await signIn("leaving@example.com");
    await tag(cookie, "episodes", quran, ["Later"]);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM own_tags WHERE name = 'Later'")).toBe(1);
    expect((await call("/api/me", { method: "DELETE", cookie })).status).toBe(200);
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM own_tags WHERE name = 'Later'")).toBe(0);
  });
});
