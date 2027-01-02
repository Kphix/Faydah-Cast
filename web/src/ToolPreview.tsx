import { useEffect, useRef } from "preact/hooks";
import { levelTag } from "./levels";
import { minuteText } from "./ReminderParts";
import { go } from "./router";
import { say } from "./say";
import type { ShownTool } from "./tools";
import { Icon } from "./ui";
import { tools as words, upgrade } from "./wording";

export const Star = () => <span class="star" role="img" aria-label={say`For members`}><Icon name="star" size={22} /></span>;

/** What a members' tool does, and the way to it. */
export function PreviewSheet({ tool, onClose }: { tool: ShownTool; onClose: () => void }) {
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => sheet.current?.showModal(), []);
  const { preview, line } = words.about[tool.id];
  return (
    <dialog class="sheet preview" ref={sheet} aria-label={tool.name} onClose={onClose}>
      <p class="for-members"><Icon name="star" size={20} />{levelTag(tool.tier)}</p>
      <h2>{tool.name}</h2>
      <p>{preview?.about ?? line}</p>
      {preview && (
        <ul class="sample" aria-label={say`An example`}>
          {preview.sample.map(({ name, note, at, done }) => <li key={name}><span class="about"><span class="name">{name}</span><span class="meta">{at === undefined ? note : minuteText(at)}</span></span><span class="tick" data-done={done ? "" : undefined}>{done && <Icon name="check" size={18} />}</span></li>)}
        </ul>
      )}
      <p><strong>{words.invite}</strong></p>
      <div class="actions">
        <button class="primary" onClick={() => go("/upgrade")}>{upgrade.accept}</button>
        <button class="quiet" onClick={() => sheet.current!.close()}>{upgrade.close}</button>
      </div>
      {tool.takesCodes && <button class="fold" onClick={() => go(tool.to)}>{say`I have a code from a friend`}</button>}
    </dialog>
  );
}
