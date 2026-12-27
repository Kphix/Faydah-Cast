import { useRef, useState } from "preact/hooks";
import { DAY, toHijri } from "../../shared/hijri";
import { briefDay, fullDay, hijri, HIJRI_MONTHS } from "./format";
import { comingDays, dateOf, method, shift, useToday } from "./hijri";
import { MonthBox, untilDay } from "./MonthBox";
import { Link } from "./router";
import { say } from "./say";
import { Icon } from "./ui";
import { daily } from "./wording";

/** Today's Islamic date on the home page. A tap floats the month over the page, which blurs behind it like glass until it is closed. */
export function HijriCard() {
  const [today, ahead, by] = [useToday(), shift.use(), method.use()];
  const glass = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  const next = comingDays(today, ahead, by)[0];
  const { year, month, day } = toHijri(today + ahead * DAY, by);
  return (
    <>
      <button class="date-widget" aria-haspopup="dialog" onClick={() => { setOpen(true); glass.current!.showModal(); }}>
        <span class="day">{day}</span> <strong>{HIJRI_MONTHS[month - 1]}</strong> <span class="year">{say`${year} AH`}</span> <small>{briefDay(dateOf(today))}</small>
      </button>
      <dialog class="glass" ref={glass} aria-label={daily.hijri.name} onClose={() => setOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div class="pane">
          <header><p class="hijri-today"><strong>{hijri(today + ahead * DAY, by)}</strong><span class="meta">{fullDay(dateOf(today))}</span></p><button class="round" aria-label={say`Close`} onClick={() => glass.current!.close()}><Icon name="close" /></button></header>
          {isOpen && <MonthBox />}
          {next && <p class="meta">{untilDay(next, today)}</p>}
          <div class="actions"><Link to="/daily/convert" class="quiet">{say`Convert a date`}</Link><Link to="/daily/hijri" class="quiet">{say`See more`}</Link></div>
        </div>
      </dialog>
    </>
  );
}
