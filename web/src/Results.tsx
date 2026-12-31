import type { PollChoice } from "../../shared/types";

/** What people chose, as numbers and bars. */
export function Results({ choices }: { choices: PollChoice[] }) {
  const all = choices.reduce((sum, { votes }) => sum + votes, 0);
  const most = Math.max(...choices.map(({ votes }) => votes));
  return (
    <ul class="results">
      {[...choices].sort((a, b) => b.votes - a.votes).map(({ name, votes }) => (
        <li key={name} data-most={votes === most ? "" : undefined}><span dir="auto">{name}</span><b>{votes.toLocaleString()}</b><span class="bar" aria-hidden="true"><span style={{ width: `${(votes / Math.max(1, all)) * 100}%` }} /></span></li>
      ))}
    </ul>
  );
}
