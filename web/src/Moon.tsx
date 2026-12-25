/** A moon that fills from the right as they listen. `part` is from 0 to 1. */
export function Moon({ part }: { part: number }) {
  const lit = part > 0.995 ? "M2 100a98 98 0 1 0 196 0a98 98 0 1 0 -196 0"
    : part < 0.004 ? ""
    : `M100 2A98 98 0 0 1 100 198A${(98 * Math.abs(1 - 2 * part)).toFixed(1)} 98 0 0 ${part < 0.5 ? 0 : 1} 100 2Z`;
  return <svg class="moon" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="98" /><path d={lit} /></svg>;
}
