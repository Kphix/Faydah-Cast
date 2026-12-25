import { Hono } from "hono";
import { readyListener } from "../auth";
import type { AppEnv } from "../env";
import { DAY_MS, fail, readJson, text } from "../util";

const PER_DAY = 10;

export const feedback = new Hono<AppEnv>().post("/feedback", async (c) => {
  const listener = readyListener(c);
  const message = text((await readJson(c)).message, "Your message", 3000);
  const now = Date.now();
  const sent = await c.env.MAIN_DB.prepare("SELECT COUNT(*) AS n FROM feedback WHERE user_id = ? AND created_at > ?").bind(listener.id, now - DAY_MS).first<{ n: number }>();
  if (sent!.n >= PER_DAY) fail(429, "Thank you, we have plenty to read from you today. Please write again tomorrow.");
  await c.env.MAIN_DB.prepare("INSERT INTO feedback (user_id, message, created_at) VALUES (?, ?, ?)").bind(listener.id, message, now).run();
  return c.json({ ok: true }, 201);
});
