import { useState } from "preact/hooks";
import { DAY, FIRST_YEAR, LAST_MONTH, LAST_YEAR, type Method, METHODS, monthLength, monthNumber, monthStart, toGregorian, toHijri } from "../../../shared/hijri";
import { date, fullDay, hijri, HIJRI_MONTHS } from "../format";
import { chooseMethod, chooseShift, comingDays, dateOf, dayOf, method, MOST_SHIFT, shift, useToday } from "../hijri";
import { MonthBox, untilDay } from "../MonthBox";
import { Link } from "../router";
import { locale, say } from "../say";
import { useTitle } from "../ui";
import { daily } from "../wording";

function MethodChoice({ value, onChoose }: { value: Method; onChoose: (method: Method) => void }) {
  const { methods } = daily.hijri;
  return (
    <label>
      {say`How the months are worked out`}
      <select value={value} onChange={(event) => onChoose(event.currentTarget.value as Method)}>{METHODS.map((one) => <option key={one} value={one}>{methods[one].name}</option>)}</select>
      <span class="meta">{methods[value].about}</span>
    </label>
  );
}

export function HijriPage() {
  const { name, days } = daily.hijri;
  useTitle(name);
  const [today, ahead, by] = [useToday(), shift.use(), method.use()];
  const choices = Array.from({ length: MOST_SHIFT * 2 + 1 }, (_, i) => i - MOST_SHIFT);
  return (
    <div class="narrow">
      <h1>{name}</h1>
      <p class="hijri-today"><strong>{hijri(today + ahead * DAY, by)}</strong><span class="meta">{fullDay(dateOf(today))}</span></p>

      <MonthBox />

      <div class="actions"><Link to="/daily/convert" class="primary">{say`Convert a date`}</Link></div>

      {days.length > 0 && (
        <section>
          <h2>{say`Coming up`}</h2>
          <dl class="facts coming">{comingDays(today, ahead, by).map((one) => <div key={one.name}><dt>{untilDay(one, today)}</dt><dd>{date(dateOf(one.day).getTime())}</dd></div>)}</dl>
        </section>
      )}

      <h2>{say`Match your community`}</h2>
      <p class="meta">{say`Every calendar here is worked out in advance. Where a month begins when the new moon is seen, the date can differ by a day or two. Follow your local mosque for Ramadan and Eid.`}</p>
      <MethodChoice value={by} onChoose={chooseMethod} />
      <label>
        {say`Today where you live`}
        <select value={ahead} onChange={(event) => chooseShift(Number(event.currentTarget.value))}>
          {choices.map((days) => <option key={days} value={days}>{hijri(today + days * DAY, by)}{days === 0 && say` (calculated)`}</option>)}
        </select>
        <span class="meta">{say`This moves the whole calendar, so check it again when a new month begins. It stays on this device.`}</span>
      </label>
      <p class="meta">{say`The Islamic day begins at sunset. After Maghrib, it is already the next date.`}</p>
    </div>
  );
}

const field = (day: number) => new Date(day).toISOString().slice(0, 10);
const weekday = (day: number) => dateOf(day).toLocaleDateString(locale ?? "en", { weekday: "long" });

function FromHijri({ by }: { by: Method }) {
  const [chosen, setChosen] = useState(() => toHijri(dayOf(new Date()), by));
  const [typed, setTyped] = useState(String(chosen.year));
  const year = Number(typed);
  const isKnown = /^\d{4}$/.test(typed) && year >= FIRST_YEAR && year <= LAST_YEAR;
  const length = isKnown ? monthLength(monthNumber({ year, month: chosen.month }), by) : 30;
  const day = Math.min(chosen.day, length); // Some months have no 30th.
  return (
    <>
      <div class="date-fields">
        <label>{say`Day number`}<select value={day} onChange={(event) => setChosen({ ...chosen, day: Number(event.currentTarget.value) })}>{Array.from({ length }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
        <label>{say`Month`}<select value={chosen.month} onChange={(event) => setChosen({ ...chosen, day, month: Number(event.currentTarget.value) })}>{HIJRI_MONTHS.map((name, i) => <option key={name} value={i + 1}>{i + 1}. {name}</option>)}</select></label>
        <label>{say`Year (AH)`}<input inputMode="numeric" maxLength={4} value={typed} onInput={(event) => setTyped(event.currentTarget.value.trim())} /></label>
      </div>
      <p class="converted" role="status">{isKnown ? <strong>{fullDay(dateOf(toGregorian({ year, month: chosen.month, day }, by)))}</strong> : say`Type a year from ${String(FIRST_YEAR)} to ${String(LAST_YEAR)}.`}</p>
    </>
  );
}

function FromGregorian({ by }: { by: Method }) {
  const [earliest, latest] = [monthStart(0, by), monthStart(LAST_MONTH + 1, by) - DAY];
  const [typed, setTyped] = useState(() => field(dayOf(new Date())));
  const day = Date.parse(typed); // A date alone is read as the start of that day in UTC.
  return (
    <>
      <label>{say`Date`}<input type="date" min={field(earliest)} max={field(latest)} value={typed} onInput={(event) => setTyped(event.currentTarget.value)} /></label>
      <p class="converted" role="status">{day >= earliest && day <= latest ? <><span class="meta">{weekday(day)}</span><strong>{hijri(day, by)}</strong></> : say`Choose a date from ${fullDay(dateOf(earliest))} to ${fullDay(dateOf(latest))}.`}</p>
    </>
  );
}

export function ConvertPage() {
  const { name } = daily.convert;
  useTitle(name);
  const [isFromHijri, setFromHijri] = useState(true);
  // Begins with their own calendar. Trying another here leaves that as it is.
  const [by, setBy] = useState(method.get());
  return (
    <div class="narrow">
      <h1>{name}</h1>
      <div class="chips convert-from" role="group" aria-label={say`Convert from`}>
        <button class="chip" aria-pressed={isFromHijri} onClick={() => setFromHijri(true)}>{say`Hijri to Gregorian`}</button>
        <button class="chip" aria-pressed={!isFromHijri} onClick={() => setFromHijri(false)}>{say`Gregorian to Hijri`}</button>
      </div>
      {isFromHijri ? <FromHijri by={by} /> : <FromGregorian by={by} />}
      <MethodChoice value={by} onChoose={setBy} />
      <p class="meta">{say`Dates are worked out by this method, even for years before it was in use. Where the month began by seeing the moon, the real date may be a day or two different.`}</p>
      <p class="meta">{say`Each Islamic day begins at sunset the evening before the date shown.`}</p>
      <div class="actions"><Link to="/daily/hijri" class="quiet">{daily.hijri.name}</Link></div>
    </div>
  );
}
