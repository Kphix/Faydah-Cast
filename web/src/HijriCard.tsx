import { useRef, useState } from "preact/hooks";
import { DAY } from "../../shared/hijri";
import { fullDay, hijri } from "./format";
import { comingDays, dateOf, shift, useToday } from "./hijri";
import { MonthBox, untilDay } from "./MonthBox";
import { Link } from "./router";
import { say } from "./say";
import { Icon } from "./ui";
import { daily } from "./wording";

/** Today's Islamic date on the home page. A tap floats the month over the page, which blurs behind it like glass until it is closed. */
export function HijriCard() {
  const [today, ahead] = [useToday(), shift.use()];
  const glass = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  const next = comingDays(today, ahead)[0];
  const dates = <><strong>{hijri(today + ahead * DAY)}</strong><span class="meta">{fullDay(dateOf(today))}</span></>;
  return (
    <>
      <button class="today" aria-haspopup="dialog" onClick={() => { setOpen(true); glass.current!.showModal(); }}>{dates}</button>
      <dialog class="glass" ref={glass} aria-label={daily.hijri.name} onClose={() => setOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div class="pane">
          <header><p class="hijri-today">{dates}</p><button class="round" aria-label={say`Close`} onClick={() => glass.current!.close()}><Icon name="close" /></button></header>
          {isOpen && <MonthBox />}
          {next && <p class="meta">{untilDay(next, today)}</p>}
          <div class="actions"><Link to="/daily/convert" class="quiet">{say`Convert a date`}</Link><Link to="/daily/hijri" class="quiet">{say`See more`}</Link></div>
        </div>
      </dialog>
    </>
  );
}
