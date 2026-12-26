/** Every key marked with say`…` or rich`…` in a source file, the way web/src/say.ts builds them. */
export function keysIn(code: string): string[] {
  const keys: string[] = [];
  /** Reads from just after a backtick to its end, and returns where that is. */
  const template = (from: number, marked: boolean): number => {
    let [key, values, at] = ["", 0, from];
    for (; code[at] !== "`"; at++) {
      if (at >= code.length) throw new Error("A template has no end");
      if (code[at] === "\\") key += code[++at];
      else if (code.startsWith("${", at)) {
        key += `{${values++}}`;
        at = until(at + 2);
      } else key += code[at];
    }
    if (marked) keys.push(key);
    return at;
  };
  /** Reads code inside ${ } and returns where its closing brace is. */
  const until = (from: number): number => {
    for (let [at, depth] = [from, 1]; ; at++) {
      if (at >= code.length) throw new Error("A bracket has no end");
      if (code[at] === "`") at = template(at + 1, /\b(say|rich)$/.test(code.slice(0, at)));
      else if (code[at] === "{") depth++;
      else if (code[at] === "}" && --depth === 0) return at;
    }
  };
  for (const { index, 0: tag } of code.matchAll(/\b(say|rich)`/g)) template(index + tag.length, true);
  return [...new Set(keys)];
}

/** Every piece of text inside a set of brand settings, apart from names the code uses. */
export function textsIn(settings: unknown, name = ""): string[] {
  if (typeof settings === "string") return ["id", "arabic", "method", "opens", "usually"].includes(name) || !/[a-z]/i.test(settings) ? [] : [settings];
  if (Array.isArray(settings)) return settings.flatMap((one) => textsIn(one, name));
  if (settings && typeof settings === "object") return Object.entries(settings).flatMap(([key, value]) => textsIn(value, key));
  return [];
}
