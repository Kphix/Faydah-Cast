import { useState } from "preact/hooks";

export function Delete({ warning, onDelete, busy }: { warning: string; onDelete: () => void; busy: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" class="quiet danger" onClick={() => setAsking(true)}>Delete</button>;
  return <div class="problem"><p>{warning}</p><div class="actions"><button type="button" class="primary danger" disabled={busy} onClick={onDelete}>Delete it</button><button type="button" class="quiet" onClick={() => setAsking(false)}>Keep it</button></div></div>;
}
