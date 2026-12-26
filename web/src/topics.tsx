import type { Topic } from "../../shared/types";
import { Slide } from "./ui";
import { say } from "./say";

export function TopicPicker({ topics, chosen, onChange, label = say`Topics` }: { topics: Pick<Topic, "id" | "name">[]; label?: string; chosen: string[]; onChange: (chosen: string[]) => void }) {
  return (
    <Slide class="topics" label={label}>
      {topics.map((topic) => {
        const on = chosen.includes(topic.id);
        return <button type="button" key={topic.id} class="quiet" aria-pressed={on} onClick={() => onChange(on ? chosen.filter((id) => id !== topic.id) : [...chosen, topic.id])}>{topic.name}</button>;
      })}
    </Slide>
  );
}
