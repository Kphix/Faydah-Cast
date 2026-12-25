import { useEffect, useState } from "preact/hooks";
import type { Me } from "../../shared/types";
import { api } from "./api";

/** A small shared value that redraws whatever is using it. */
export class Store<T> {
  private watchers = new Set<() => void>();
  constructor(private value: T) {}
  get = () => this.value;
  set(value: T) {
    this.value = value;
    for (const watcher of this.watchers) watcher();
  }
  /** For code that isn't part of a page. It is never removed. */
  watch(watcher: () => void) {
    this.watchers.add(watcher);
  }
  use(): T {
    const [, redraw] = useState(0);
    useEffect(() => {
      const watcher = () => redraw((n) => n + 1);
      this.watchers.add(watcher);
      watcher();
      return () => void this.watchers.delete(watcher);
    }, []);
    return this.value;
  }
}

/** undefined while loading, null when signed out. */
export const me = new Store<Me | null | undefined>(undefined);

export async function refreshMe(): Promise<void> {
  me.set(await api<Me | null>("/me"));
}

export interface Loaded<T> { data: T | null; error: string | null; reload: () => void }

/** Fetches something for a page. Pass null to wait. */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>({ path: null, data: null, error: null });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (path === null) return;
    let current = true;
    api<T>(path).then(
      (data) => current && setState({ path, data, error: null }),
      (error: Error) => current && setState({ path, data: null, error: error.message }),
    );
    return () => { current = false; };
  }, [path, round]);
  const fresh = state.path === path;
  return { data: fresh ? state.data : null, error: fresh ? state.error : null, reload: () => setRound((n) => n + 1) };
}
