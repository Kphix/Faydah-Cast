import { calling, close, playAdhan, stopAdhan } from "./alerts";
import { clockTime } from "./format";
import { say } from "./say";
import { Icon } from "./ui";
import { daily } from "./wording";

/** Says which prayer has begun. The space is always there, so screen readers hear it arrive. */
export function AlertCard() {
  const now = calling.use();
  return (
    <div class="cheer" role="status">
      {now && (
        <>
          <div><p>{say`It's time for ${daily.prayer.names[now.name]}`}</p><p class="closes">{clockTime(new Date(now.at))}</p></div>
          <div class="ends">
            {now.hasAdhan && <button class="quiet" onClick={() => (now.playing ? stopAdhan() : void playAdhan(now.name))}>{now.playing ? say`Stop` : say`Play the adhan`}</button>}
            <button class="round" aria-label={say`Close`} onClick={close}><Icon name="close" size={20} /></button>
          </div>
        </>
      )}
    </div>
  );
}
