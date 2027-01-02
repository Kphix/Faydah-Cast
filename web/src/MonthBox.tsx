import { useState } from "preact/hooks";
import { DAY, LAST_MONTH, type Method, monthAt, monthLength, monthStart } from "../../shared/hijri";
import { HIJRI_MONTHS, shortDay } from "./format";
import { dateOf, method, monthOf, shift, type SpecialDay, useToday } from "./hijri";
import { locale, say } from "./say";
import { Icon } from "./ui";
import { daily } from "./wording";

export function untilDay({ name, day }: Pick<SpecialDay, "name" | "day">, today: number): string {
  const days = Math.round((day - today) / DAY);
  return days === 0 ? say`${name} is today` : days === 1 ? say`${name} is tomorrow` : say`${name} in ${days} days`;
}

// 4 January 2026 was a Sunday.
const WEEK = Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 4 + i));
const written = (day: number, options: Intl.DateTimeFormatOptions) => dateOf(day).toLocaleDateString(locale ?? "en", options);

/** The Gregorian months a Hijri month runs across: December 2026 to January 2027. */
function span(first: number, last: number): string {
  const [from, to] = [first, last].map((day) => written(day, { month: "long", year: "numeric" }));
  return from === to ? from! : say`${from} to ${to}`;
}

function MonthTable({ shown, today, ahead, by }: { shown: number; today: number; ahead: number; by: Method }) {
  const [first, length] = [monthStart(shown, by) - ahead * DAY, monthLength(shown, by)];
  const blanks = new Date(first).getUTCDay();
  const special = daily.hijri.days.filter((one) => one.month === monthAt(shown).month);
  const cells = [...Array<null>(blanks).fill(null), ...Array.from({ length }, (_, i) => i + 1)];
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => Array.from({ length: 7 }, (_, j) => cells[i * 7 + j] ?? null));
  return (
    <>
      <p class="meta">{span(first, first + (length - 1) * DAY)}</p>
      <table class="month">
        <thead><tr>{WEEK.map((day) => <th key={day.getDay()} scope="col" abbr={day.toLocaleDateString(locale ?? "en", { weekday: "long" })}>{day.toLocaleDateString(locale ?? "en", { weekday: "narrow" })}</th>)}</tr></thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={i}>
              {week.map((date, j) => {
                if (date === null) return <td key={j} />;
                const day = first + (date - 1) * DAY;
                const at = dateOf(day).getDate();
                return (
                  <td key={j} aria-current={day === today ? "date" : undefined} class={special.some((one) => one.date === date) ? "special" : undefined}>
                    <b>{date}</b><small>{date === 1 || at === 1 ? shortDay(dateOf(day)) : at}</small>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {special.map(({ name, date }) => <p key={name} class="special-day"><b>{date}</b> {name}</p>)}
    </>
  );
}

/** One Hijri month at a time, starting with this one. */
export function MonthBox() {
  const [today, ahead, by] = [useToday(), shift.use(), method.use()];
  const now = monthOf(today + ahead * DAY, by);
  /** Null follows today. */
  const [chosen, setChosen] = useState<number | null>(null);
  const shown = chosen ?? now;
  const { year, month } = monthAt(shown);
  return (
    <section class="month-box">
      <header>
        <h2 aria-live="polite">{say`${HIJRI_MONTHS[month - 1]} ${year} AH`}</h2>
        <button class="round before" disabled={shown === 0} aria-label={say`Previous month`} onClick={() => setChosen(shown - 1)}><Icon name="down" /></button>
        <button class="round after" disabled={shown === LAST_MONTH} aria-label={say`Next month`} onClick={() => setChosen(shown + 1)}><Icon name="down" /></button>
      </header>
      <MonthTable shown={shown} today={today} ahead={ahead} by={by} />
      {shown !== now && <button class="quiet" onClick={() => setChosen(null)}>{say`Back to today`}</button>}
    </section>
  );
}
