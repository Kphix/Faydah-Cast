import { useEffect } from "preact/hooks";
import type { Update } from "../../../shared/types";
import { api } from "../api";
import { date } from "../format";
import { Link } from "../router";
import { refreshMe, useApi } from "../state";
import { Empty, Loading, Problem, useTitle } from "../ui";
import { say } from "../say";

export const KINDS: Record<Update["kind"], string> = { episode: say`Episode`, news: say`News`, note: say`Note`, answer: say`Question and answer`, pdf: "PDF" };

export function UpdatesPage() {
  useTitle(say`What's new`);
  const { data, error, reload } = useApi<Update[]>("/updates");
  // The marks stay until they leave the page, so they can still tell which ones were new.
  useEffect(() => { if (data?.some(({ unread }) => unread)) api("/me/updates-seen", { method: "PUT", body: {} }).then(refreshMe).catch((problem) => console.warn("Not marked as seen:", problem)); }, [data]);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <h1>{say`What's new`}</h1>
      {data.length === 0 ? <Empty title={say`Nothing yet`}>{say`New episodes, notes and books will appear here.`}</Empty> : (
        <ul class="episodes">
          {data.map((item) => (
            <li class="episode" key={item.id}>
              <div class="about"><Link to={`/${item.kind === "episode" ? "episode" : "post"}/${item.id}`} class="name">{item.title}</Link><p class="meta">{item.kind === "news" && item.detail ? say`You said, we did` : item.detail || KINDS[item.kind]} · {date(item.at)}{!item.isFree && say` · Members`}</p></div>
              {item.unread && <strong class="count">{say`New`}</strong>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
