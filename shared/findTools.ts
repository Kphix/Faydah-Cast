import { finding } from "../brand/finding";
import type { ToolId } from "../brand/tools";
import { fold } from "./fold";

const split = (text: string) => fold(text).split(" ").filter(Boolean);
/** The word without "the" in front, so القبلة and قبلة are one. */
const bare = (word: string) => (word.length > 4 && word.startsWith("ال") ? word.slice(2) : word);
const SKIP = new Set(split(finding.skip));
const SAID = Object.fromEntries(Object.entries(finding.words).map(([id, words]) => [id, split(words).map(bare)])) as Record<ToolId, string[]>;
const IDEAS = finding.ideas.map(({ name, words, tools }) => ({ name, tools, said: new Set(split(words).map(bare)) }));

/** The words that say what someone wants, without the small ones around them. */
export const wordsThatMatter = (query: string): string[] => [...new Set(split(query).filter((word) => word.length > 1 && !SKIP.has(word)).map(bare))].slice(0, 8);

/** Questions made only of small words, such as "when is it", still find something if a tool knows them. */
const wanted = (query: string) => {
  const matter = wordsThatMatter(query);
  return matter.length > 0 ? matter : [...new Set(split(query).map(bare))].filter((word) => word.length > 2).slice(0, 8);
};

/** Something people ask for that isn't here, or undefined. */
export function ideaFor(query: string) {
  const typed = wordsThatMatter(query);
  return IDEAS.find(({ said }) => typed.some((word) => said.has(word)));
}

/** The tools that fit a description best, at most three, the likeliest first. Works on the device, so nothing is sent to find them. */
export function findTools<T extends { id: ToolId; name: string }>(query: string, tools: T[]): T[] {
  if (ideaFor(query)) return [];
  const typed = wanted(query);
  // Small words such as "when" say too little to find a tool, but they settle which of two fits better.
  const small = split(query).filter((word) => SKIP.has(word));
  const score = ({ id, name }: T) => {
    const [named, said] = [split(name).map(bare), SAID[id]];
    return typed.reduce((sum, word) => sum + (named.includes(word) ? 3 : said.includes(word) ? 2 : word.length > 3 && [...named, ...said].some((one) => one.startsWith(word)) ? 1 : 0), 0);
  };
  const nudge = ({ id }: T) => small.filter((word) => SAID[id].includes(word)).length;
  return tools.map((tool) => ({ tool, points: score(tool) })).filter(({ points }) => points > 0).sort((a, b) => b.points - a.points || nudge(b.tool) - nudge(a.tool)).slice(0, 3).map(({ tool }) => tool);
}

/** Takes out what could say who someone is: emails, links and anything with a long number. */
export const withoutDetails = (query: string): string =>
  query.normalize("NFKC").replace(/\S*@\S*/g, " ").replace(/\b(?:https?:|www\.)\S*/gi, " ").replace(/\S+\.(?:com|org|net|ca|co|io)\b\S*/gi, " ")
    .replace(/\+?\p{Nd}[\p{Nd}\s().-]{4,}\p{Nd}/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120);
