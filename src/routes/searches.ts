import { Hono } from "hono";
import { brand } from "../../brand/brand";
import { finding } from "../../brand/finding";
import type { ToolNames } from "../../shared/types";
import { withoutDetails } from "../../shared/findTools";
import { adminOnly, readyListener } from "../auth";
import type { AppEnv } from "../env";
import { countSearch, isBest, monthOf, searchReport, type SearchStep } from "../searches";
import { fail, readJson, text, uuid } from "../util";
import { logged } from "./admin";

const STEPS: SearchStep[] = ["searched", "opened", "both", "wrong"];
const MOST_REQUESTS_A_MONTH = 500;

export const searches = new Hono<AppEnv>()
  .post("/searches", async (c) => {
    const listener = readyListener(c);
    const body = await readJson(c);
    const query = text(body.query, "Search", 200);
    const step = STEPS.find((one) => one === body.step) ?? fail(400, "That request was not understood.");
    const best = typeof body.best === "string" && isBest(body.best) ? body.best : fail(400, "That request was not understood.");
    const choice = await c.env.MAIN_DB.prepare("SELECT keep_searches FROM profiles WHERE user_id = ?").bind(listener.id).first<{ keep_searches: number }>();
    if (brand.features.searchLog && choice!.keep_searches === 1) await countSearch(c.env, { query, language: body.language === "ar" ? "ar" : "en", best, step }, Date.now());
    return c.json({ ok: true });
  })
  /** Asking for something new. Only the words are kept. */
  .post("/tool-requests", async (c) => {
    readyListener(c);
    const words = withoutDetails(text((await readJson(c)).words, "Your words", 300));
    if (!words) fail(400, "Tell us in a few words what you hoped to find.");
    const { meta } = await c.env.MAIN_DB.prepare("INSERT INTO tool_requests (id, month, words) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM tool_requests WHERE month = ?2) < ?4")
      .bind(crypto.randomUUID(), monthOf(Date.now()), words, MOST_REQUESTS_A_MONTH).run();
    if (meta.changes === 0) fail(429, "Thank you, we have plenty to read this month. Please ask again next month.");
    return c.json({ ok: true }, 201);
  })
  .get("/tool-names", async (c) => {
    const { results } = await c.env.MAIN_DB.prepare("SELECT tool, english, arabic FROM tool_names").all<{ tool: string; english: string; arabic: string }>();
    return c.json<ToolNames>(Object.fromEntries(results.map(({ tool, english, arabic }) => [tool, { english, arabic }])));
  })
  .get("/admin/searches", adminOnly, async (c) => c.json(await searchReport(c.env, Date.now())))
  .delete("/admin/tool-requests/:id", adminOnly, async (c) => {
    await c.env.MAIN_DB.prepare("DELETE FROM tool_requests WHERE id = ?").bind(uuid(c.req.param("id"), "Request")).run();
    return c.json({ ok: true });
  })
  .put("/admin/tool-names/:tool", adminOnly, async (c) => {
    const tool = c.req.param("tool");
    if (!Object.hasOwn(finding.words, tool)) fail(404, "That tool isn't here.");
    const body = await readJson(c);
    const [english, arabic] = [text(body.english, "Name", 40, false), text(body.arabic, "Arabic name", 40, false)];
    await c.env.MAIN_DB.batch([
      english || arabic
        ? c.env.MAIN_DB.prepare("INSERT INTO tool_names (tool, english, arabic) VALUES (?1, ?2, ?3) ON CONFLICT DO UPDATE SET english = ?2, arabic = ?3").bind(tool, english, arabic)
        : c.env.MAIN_DB.prepare("DELETE FROM tool_names WHERE tool = ?").bind(tool),
      logged(c, "Renamed a tool", tool),
    ]);
    return c.json({ ok: true });
  });
