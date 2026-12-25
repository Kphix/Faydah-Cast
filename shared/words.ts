/** One spoken word with when it starts and ends, in thousandths of a second. */
export type Word = [text: string, start: number, end: number];
/** Captions and the transcript show the same lines. */
export type Line = Word[];

export interface Token { text: string; start_ms: number; end_ms: number }

const LONGEST_LINE = 84;
/** A line this long ends at the next comma or short breath. */
const FULL_LINE = 48;
const PAUSE_MS = 900;
const BREATH_MS = 300;

/** Soniox sends pieces of words. A piece that starts with a space starts a new word. */
export function wordsFrom(tokens: Token[]): Word[] {
  const words: Word[] = [];
  let joins = false;
  for (const { text, start_ms: start, end_ms: end } of tokens) {
    if (typeof text !== "string" || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    text.split(/\s+/).forEach((piece, i) => {
      if (i > 0) joins = false;
      if (!piece) return;
      const last = words.at(-1);
      // Punctuation belongs to the word before it, even when it comes after a space.
      if (last && (joins || /^[.,!?;:،؛؟…]+$/.test(piece))) {
        last[0] += piece;
        last[2] = Math.max(last[2], end);
      } else words.push([piece, start, Math.max(start, end)]);
      joins = true;
    });
  }
  return words;
}

/** Splits speech into lines short enough to read at a glance, at sentences and pauses where it can. */
export function linesFrom(words: Word[]): Line[] {
  const lines: Line[] = [];
  let line: Line = [];
  let size = 0;
  words.forEach((word, i) => {
    line.push(word);
    size += word[0].length + 1;
    const next = words[i + 1];
    const gap = next ? next[1] - word[2] : 0;
    const ends = /[.!?؟…]["'”’)]*$/.test(word[0]) && line.length > 1;
    const rests = size >= FULL_LINE && (gap >= BREATH_MS || /[,;:،؛]$/.test(word[0]));
    if (!next || ends || gap >= PAUSE_MS || rests || size + next[0].length > LONGEST_LINE) {
      lines.push(line);
      line = [];
      size = 0;
    }
  });
  return lines;
}

export const lineText = (line: Line): string => line.map(([text]) => text).join(" ");

/** Arabic is drawn larger and bolder, because its letters are small beside English ones. */
export const isArabic = (line: Line): boolean => /^\P{L}*\p{Script=Arabic}/u.test(lineText(line));

/** Puts corrected words on the old timing. Words that didn't change keep theirs, and the rest share the time in between. */
export function retime(line: Line, text: string): Line {
  const fresh = text.split(/\s+/).filter(Boolean);
  if (fresh.length === 0 || line.length === 0) return [];
  if (fresh.length === line.length) return fresh.map((word, i) => [word, line[i]![1], line[i]![2]]);
  const most = Math.min(fresh.length, line.length);
  let head = 0;
  while (head < most && fresh[head] === line[head]![0]) head++;
  let tail = 0;
  while (tail < most - head && fresh.at(-1 - tail) === line.at(-1 - tail)![0]) tail++;
  const start = head < line.length - tail ? line[head]![1] : head > 0 ? line[head - 1]![2] : line[0]![1];
  const end = tail < line.length - head ? line.at(-1 - tail)![2] : line.at(-tail)![1];
  const middle = fresh.slice(head, fresh.length - tail);
  const letters = middle.reduce((sum, word) => sum + word.length, 0);
  let at = start;
  const shared = middle.map((word): Word => {
    const from = at;
    at += (Math.max(start, end) - start) * (word.length / letters);
    return [word, Math.round(from), Math.round(at)];
  });
  return [...line.slice(0, head), ...shared, ...(tail ? line.slice(-tail) : [])];
}

/** The last thing that has started by now, or -1 before the first. */
export function reached<T>(items: T[], startOf: (item: T) => number, now: number): number {
  let [low, high] = [0, items.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (startOf(items[middle]!) <= now) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
