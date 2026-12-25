import type { Episode } from "../../shared/types";
import { api } from "./api";
import { Store } from "./state";

/** Null until loaded. The tab for them only shows once there are some. */
export const invocations = new Store<Episode[] | null>(null);

export async function refreshInvocations(): Promise<void> {
  invocations.set(await api<Episode[]>("/invocations"));
}
