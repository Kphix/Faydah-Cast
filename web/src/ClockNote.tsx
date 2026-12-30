import { clock, isWrong, prayerTime, rightNow } from "./clock";
import { say } from "./say";

/** Beside prayer times, on a phone whose clock is wrong, so they aren't mistaken for the ones that are. */
export function ClockNote() {
  clock.use();
  if (!isWrong()) return null;
  return (
    <div class="offer" role="note">
      <p><strong>{say`This phone's clock settings look out of date`}</strong></p>
      <p>{say`The right time is ${prayerTime(rightNow())}. We've corrected the prayer times here, so follow them and not the phone's clock.`}</p>
      <p class="meta">{say`To fix the phone, install its updates and turn on automatic date and time.`}</p>
    </div>
  );
}
