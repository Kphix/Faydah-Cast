import { useState } from "preact/hooks";
import type { Topic } from "../../../shared/types";
import { api } from "../api";
import { Link } from "../router";
import { useApi } from "../state";
import { Loading, Problem, useTitle } from "../ui";
import { NewItem } from "./admin";

export function AdminTopicsPage() {
  useTitle("Topics");
  const { data, error, reload } = useApi<Topic[]>("/topics");
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = (id: string) => api(`/admin/topics/${id}`, { method: "DELETE" }).then(() => { setRemoving(null); reload(); }, (failure: Error) => setProblem(failure.message));
  return (
    <>
      <p><Link to="/admin">Manage</Link></p>
      <h1>Topics</h1>
      <p>Add topics here, then tick them on each episode. Listeners choose their favourites when they join, and we recommend episodes to match.</p>
      <NewItem label="New topic" button="Add topic" maxLength={40} create={async (name) => { await api("/admin/topics", { method: "POST", body: { name } }); reload(); }} />
      {(error ?? problem) && <Problem message={(error ?? problem)!} retry={reload} />}
      {!data ? !error && <Loading /> : (
        <ul class="episodes">
          {data.map((topic) => (
            <li class="episode" key={topic.id}>
              <div class="about"><span class="name">{topic.name}</span>{removing === topic.id && <p class="meta">This also removes it from episodes and listeners.</p>}</div>
              {removing === topic.id
                ? <><button class="quiet" onClick={() => setRemoving(null)}>Keep</button><button class="quiet danger" onClick={() => remove(topic.id)}>Remove topic</button></>
                : <button class="quiet" aria-label={`Remove ${topic.name}`} onClick={() => setRemoving(topic.id)}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
