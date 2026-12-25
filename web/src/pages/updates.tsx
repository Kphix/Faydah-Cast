import { useEffect } from "preact/hooks";
import type { Update } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { Link } from "../router";
import { refreshMe, useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";

export const KINDS: Record<Update["kind"], string> = { episode: "Episode", news: "News", note: "Note", answer: "Question and answer", pdf: "PDF" };

export function UpdatesPage() {
  useTitle("What's new");
  const { data, error, reload } = useApi<Update[]>("/updates");
  // The marks stay until they leave the page, so they can still tell which ones were new.
  useEffect(() => { if (data?.some(({ unread }) => unread)) api("/me/updates-seen", { method: "PUT", body: {} }).then(refreshMe).catch((problem) => console.warn("Not marked as seen:", problem)); }, [data]);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <h1>What's new</h1>
      {data.length === 0 ? <Empty title="Nothing yet">New episodes, notes and books will appear here.</Empty> : (
        <ul class="episodes">
          {data.map((item) => (
            <li class="episode" key={item.id}>
              <div class="about"><Link to={`/${item.kind === "episode" ? "episode" : "post"}/${item.id}`} class="name">{item.title}</Link><p class="meta">{item.detail || KINDS[item.kind]} · {date(item.at)}{!item.isFree && " · Members"}</p></div>
              {item.unread && <strong class="count">New</strong>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
