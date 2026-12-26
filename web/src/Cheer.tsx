import { encouragement } from "./wording";
import { cheering, quiet } from "./cheer";
import { Icon } from "./ui";
import { say } from "./say";

/** A few warm words at the top of the screen. The space is always there, so screen readers hear them arrive. */
export function Cheer() {
  const line = cheering.use();
  return (
    <div class="cheer" role="status">
      {line && <><div><p class="opens" dir="auto">{encouragement.opens}</p><p>{line}</p><p class="closes">{encouragement.closes}</p></div><button class="round" aria-label={say`Close`} onClick={quiet}><Icon name="close" size={20} /></button></>}
    </div>
  );
}
