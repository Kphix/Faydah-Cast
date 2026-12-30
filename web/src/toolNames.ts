import type { ToolNames } from "../../shared/types";
import { api } from "./api";
import { language } from "./say";

const KEPT = "tool-names";

/** The owner's own names for tools, put in place of those in brand/. They are kept on the device, so a new one shows the next time the app opens. */
export function rename<T extends object>(words: T): T {
  const names = JSON.parse(globalThis.localStorage?.getItem(KEPT) ?? "{}") as ToolNames;
  const changed = Object.entries(words).flatMap(([id, about]) => {
    const name = names[id]?.[language === "ar" ? "arabic" : "english"];
    return name && about && typeof about === "object" && "name" in about ? [[id, { ...about, name }]] : [];
  });
  return changed.length === 0 ? words : { ...words, ...Object.fromEntries(changed) };
}

export async function refreshToolNames(): Promise<void> {
  localStorage.setItem(KEPT, JSON.stringify(await api<ToolNames>("/tool-names")));
}
