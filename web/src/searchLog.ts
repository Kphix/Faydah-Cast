import { useEffect, useRef } from "preact/hooks";
import { brand } from "../../brand/brand";
import { wordsThatMatter } from "../../shared/findTools";
import { api } from "./api";
import { language } from "./say";
import { me } from "./state";

/** Someone who stops typing for this long has finished asking. */
const SETTLES_MS = 3000;
/** Searches already counted since the app opened, so one person trying again doesn't look like several. Forgotten when it closes. */
const counted = new Map<string, { opened: boolean }>();

const send = (query: string, best: string, step: "searched" | "opened" | "both" | "wrong") =>
  api("/searches", { method: "POST", body: { query, best, step, language }, keepalive: true }).catch((error) => console.warn("Search not counted:", error));

/**
 * Counts a search once it has settled. best is the tool shown first, "episode", empty for nothing, or null when it
 * shouldn't be counted: still looking, or something of their own matched, such as a tag or a reflection.
 */
export function useSearchLog(query: string, best: string | null): { opened: () => void; wrong: () => void } {
  const now = useRef({ query, best });
  now.current = { query, best };
  const count = (step: "searched" | "opened" | "wrong") => {
    const { query, best } = now.current;
    const key = wordsThatMatter(query).sort().join(" ");
    const who = me.get();
    if (!brand.features.searchLog || !who?.ready || !who.switches.searches || best === null || !key) return;
    const before = counted.get(key);
    if (step === "wrong") return void send(query, best, "wrong");
    if (step === "opened" ? before?.opened : before) return;
    counted.set(key, { opened: step === "opened" });
    void send(query, best, step === "searched" || before ? step : "both");
  };
  useEffect(() => {
    if (best === null) return;
    const timer = setTimeout(() => count("searched"), SETTLES_MS);
    return () => clearTimeout(timer);
  }, [query, best]);
  return { opened: () => count("opened"), wrong: () => count("wrong") };
}
