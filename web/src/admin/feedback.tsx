import { useState } from "preact/hooks";
import type { Feedback } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { Link } from "../router";
import { useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";

export function AdminFeedbackPage() {
  useTitle("Feedback");
  const { data, error, reload } = useApi<Feedback[]>("/admin/feedback");
  const [problem, setProblem] = useState<string | null>(null);
  const mark = (id: number, handled: boolean) => api(`/admin/feedback/${id}`, { method: "PUT", body: { handled } }).then(reload, (failure: Error) => setProblem(failure.message));
  return (
    <>
      <p><Link to="/admin">Manage</Link></p>
      <h1>Feedback</h1>
      {(error ?? problem) && <Problem message={(error ?? problem)!} retry={reload} />}
      {!data ? !error && <Loading /> : data.length === 0 ? <Empty title="Nothing yet">Messages from listeners will appear here.</Empty> : (
        <ul class="feedback-list">
          {data.map((item) => (
            <li key={item.id}>
              <p class="meta"><a href={`mailto:${item.email}`}>{item.email}</a> · {date(item.createdAt)}</p>
              <p class="prose">{item.message}</p>
              <button class="quiet" aria-pressed={item.handled} onClick={() => mark(item.id, !item.handled)}>{item.handled ? "Dealt with" : "Mark as dealt with"}</button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
