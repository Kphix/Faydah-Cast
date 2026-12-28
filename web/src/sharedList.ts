import { useEffect } from "preact/hooks";
import { api } from "./api";
import { type Loaded, me, Store } from "./state";

interface State<T> { email: string; data: T | null; error: string | null }

/** Something of the listener's that several parts of a page show at once, so a change in one shows in the others. */
export class SharedList<T> {
  private store = new Store<State<T> | null>(null);
  private asking: Promise<void> | null = null;
  private isStale = false;
  constructor(private path: string) {}

  /** Puts in what the server answered after a change. */
  set(data: T) {
    const email = me.get()?.email;
    if (email) this.store.set({ email, data, error: null });
  }
  private load = () => {
    const who = me.get();
    if (!who?.ready || this.asking) return;
    const { email } = who;
    const finish = (part: Partial<State<T>>) => {
      this.asking = null;
      const again = this.isStale;
      this.isStale = false;
      if (me.get()?.email !== email) return this.load(); // Someone else signed in while it was on its way.
      this.store.set({ email, data: this.store.get()?.email === email ? this.store.get()!.data : null, error: null, ...part });
      if (again) this.load();
    };
    this.asking = api<T>(this.path).then((data) => finish({ data }), (error: Error) => finish({ error: error.message }));
  };
  /** After a change. An answer already on its way may be from before it, so this asks again once that one is in. */
  private reload = () => {
    if (this.asking) this.isStale = true;
    else this.load();
  };
  use(): Loaded<T> {
    const state = this.store.use();
    const who = me.use();
    const email = who?.ready ? who.email : null;
    useEffect(() => { if (email) this.load(); }, [email]);
    const mine = state !== null && state.email === email ? state : null;
    return { data: mine?.data ?? null, error: mine?.data ? null : mine?.error ?? null, reload: this.reload };
  }
}
