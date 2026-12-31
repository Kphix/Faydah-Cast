/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { arabic } from "../brand/arabic";
import { brand } from "../brand/brand";
import { daily } from "../brand/daily";
import { encouragement } from "../brand/encouragement";
import { greetings, hello, specialDay } from "../brand/greetings";
import { suggestions } from "../brand/looks";
import { listenTimes } from "../brand/listenTimes";
import { leaving } from "../brand/leaving";
import { moods } from "../brand/moods";
import { share } from "../brand/share";
import { tools } from "../brand/tools";
import { tour } from "../brand/tour";
import { trivia } from "../brand/trivia";
import { finding } from "../brand/finding";
import { upgrade } from "../brand/upgrade";
import { weekly } from "../brand/weekly";
import * as wording from "../brand/wording";
import { keysIn, textsIn } from "./wording";

const pages = import.meta.glob<string>(["../web/src/*.{ts,tsx}", "../web/src/pages/*.tsx", "!../web/src/say.ts"], { query: "?raw", import: "default", eager: true });
const { NOTICE_VERSION, ...agreed } = wording;
const settings = {
  // What a reminder's notification says is sent by the server, in English for now.
  daily: { ...daily, reminders: daily.reminders.map(({ name }) => name) },
  moments: listenTimes.moments.map(({ name }) => name),
  tools: { ...tools, sections: tools.sections.map(({ name }) => name), pinned: [] },
  encouragement, greetings, hello, specialDay, suggestions, share, moods, leaving: leaving.reasons, upgrade, tour, trivia, agreed, examples: finding.examples,
  // What its notifications say is sent by the server, in English for now.
  weekly: { rating: weekly.rating, thanks: weekly.thanks },
  brand: { invocations: brand.invocations, tiers: brand.tiers, kids: brand.kids.groups.map(({ name }) => name), welcome: brand.welcome },
};
const used = new Set([...Object.values(pages).flatMap((code) => keysIn(code)), ...textsIn(settings)]);
const holes = (text: string) => [...text.matchAll(/\{\d\}/g)].map(([hole]) => hole).sort().join();
const versions = (words: (typeof arabic)[string]) => (typeof words === "string" ? [words] : Object.values(words));

describe("Arabic wording", () => {
  it("finds the wording in the pages", () => {
    expect(used.size).toBeGreaterThan(400);
    expect(keysIn("say`a ${x ? say`b` : `c`} d` rich`e ${<b>{say`f`}</b>}`")).toEqual(["b", "a {0} d", "f", "e {0}"]);
  });
  it("covers everything listeners see", () => {
    expect([...used].filter((key) => !(key in arabic))).toEqual([]);
  });
  it("fills in the same names and numbers", () => {
    // A number may be written as a word instead, such as "twice", when the wording changes with it.
    const wrong = Object.entries(arabic).filter(([key, words]) => (typeof words === "string" ? holes(words) !== holes(key) : holes(words.other) !== holes(key)));
    expect(wrong.map(([key]) => key)).toEqual([]);
  });
  it("is in Arabic", () => {
    expect(Object.entries(arabic).filter(([key, words]) => versions(words).some((text) => !/[\u0600-\u06ff]/.test(text))).map(([key]) => key)).toEqual([]);
  });
});
