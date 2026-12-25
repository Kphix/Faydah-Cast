import type { Topic } from "../../shared/types";

export function TopicPicker({ topics, chosen, onChange }: { topics: Topic[]; chosen: string[]; onChange: (chosen: string[]) => void }) {
  return (
    <div class="topics">
      {topics.map((topic) => {
        const on = chosen.includes(topic.id);
        return <button type="button" key={topic.id} class="quiet" aria-pressed={on} onClick={() => onChange(on ? chosen.filter((id) => id !== topic.id) : [...chosen, topic.id])}>{topic.name}</button>;
      })}
    </div>
  );
}
