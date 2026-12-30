import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { DAY, FIRST_YEAR, LAST_MONTH, LAST_YEAR, type Method, METHODS, monthLength, monthNumber, monthStart, toGregorian, toHijri } from "../../../shared/hijri";
import { date, fullDay, hijri, HIJRI_MONTHS } from "../format";
import { AgeQuiz } from "../AgeQuiz";
import { ageOn, chooseMethod, chooseShift, comingDays, dateOf, dayOf, field, method, MOST_SHIFT, nextTime, shift, useToday } from "../hijri";
import { MonthBox, untilDay } from "../MonthBox";
import { Remove } from "../OwnComments";
import { Link } from "../router";
import { forgetDate, LONGEST_NAME, MOST_DATES, saveDate, type SavedDate, savedDates } from "../savedDates";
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
  const { name } = daily.hijri;
  useTitle(name);
  const [today, ahead, by] = [useToday(), shift.use(), method.use()];
  const mine = savedDates.use().map((one) => ({ key: one.id, name: one.name, day: nextOf(one, today, ahead) }));
  const coming = [...comingDays(today, ahead, by).map((one) => ({ key: one.name, ...one })), ...mine].sort((a, b) => a.day - b.day);
  const choices = Array.from({ length: MOST_SHIFT * 2 + 1 }, (_, i) => i - MOST_SHIFT);
  return (
    <div class="narrow">
      <h1>{name}</h1>
      <p class="hijri-today"><strong>{hijri(today + ahead * DAY, by)}</strong><span class="meta">{fullDay(dateOf(today))}</span></p>

      <MonthBox />

      <div class="actions"><Link to="/daily/convert" class="primary">{say`Convert a date`}</Link></div>

      {coming.length > 0 && (
        <section>
          <h2>{say`Coming up`}</h2>
          <dl class="facts coming">{coming.map((one) => <div key={one.key}><dt>{untilDay(one, today)}</dt><dd>{date(dateOf(one.day).getTime())}</dd></div>)}</dl>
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

/** The next time a saved date comes round in the Hijri calendar, or the date itself if it is still to come. */
const nextOf = ({ day, by }: SavedDate, today: number, ahead: number) => day > today ? day : nextTime(toHijri(day, by), today, ahead, by);

/** Keeps the date just converted, under a name. */
function SaveDate({ day, by }: { day: number; by: Method }) {
  const [saved, isRoom] = [savedDates.use(), savedDates.use().length < MOST_DATES];
  const [name, setName] = useState<string | null>(null);
  if (!brand.features.savedDates) return null;
  if (!isRoom) return <p class="meta">{say`You have saved ${saved.length} dates, which is all there is room for. Delete one to save another.`}</p>;
  if (name === null) return <div class="actions"><button class="quiet" onClick={() => setName("")}>{say`Save this date`}</button></div>;
  return (
    <form class="own-form" onSubmit={(event) => { event.preventDefault(); if (!name.trim()) return; saveDate({ name: name.trim(), day, by }); setName(null); }}>
      <label>{say`Whose date is it, or what is it for?`}<input required maxLength={LONGEST_NAME} dir="auto" placeholder={say`Such as my daughter's birthday`} value={name} onInput={(event) => setName(event.currentTarget.value)} /></label>
      <div class="actions"><button class="primary">{say`Save`}</button><button type="button" class="quiet" onClick={() => setName(null)}>{say`Cancel`}</button></div>
    </form>
  );
}

function YourDates() {
  const [today, ahead, saved] = [useToday(), shift.use(), savedDates.use()];
  if (!brand.features.savedDates || saved.length === 0) return null;
  return (
    <section>
      <h2>{say`Your dates`}</h2>
      <p class="meta">{say`${saved.length} of ${String(MOST_DATES)} saved. They stay on this device, and we never see them.`}</p>
      <ul>
        {[...saved].sort((a, b) => nextOf(a, today, ahead) - nextOf(b, today, ahead)).map((one) => {
          const next = nextOf(one, today, ahead);
          const years = one.day > today ? 0 : ageOn(one.day, today, ahead, one.by).years;
          return (
            <li key={one.id} class="own-note saved-date">
              <h3 dir="auto">{one.name}</h3>
              <p><strong>{hijri(one.day, one.by)}</strong><span class="meta">{fullDay(dateOf(one.day))}</span></p>
              {years > 0 && <p class="meta">{years === 1 ? say`1 Islamic year so far` : say`${years} Islamic years so far`}</p>}
              <p class="meta">{next === today ? say`It is today` : say`Next on ${fullDay(dateOf(next))}`}</p>
              <div class="actions"><Remove label={say`Delete: ${one.name}`} onRemove={() => forgetDate(one.id)} /></div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const weekday = (day: number) => dateOf(day).toLocaleDateString(locale ?? "en", { weekday: "long" });

function FromHijri({ by }: { by: Method }) {
  const [chosen, setChosen] = useState(() => toHijri(dayOf(new Date()), by));
  const [typed, setTyped] = useState(String(chosen.year));
  const year = Number(typed);
  const isKnown = /^\d{4}$/.test(typed) && year >= FIRST_YEAR && year <= LAST_YEAR;
  const length = isKnown ? monthLength(monthNumber({ year, month: chosen.month }), by) : 30;
  const day = Math.min(chosen.day, length); // Some months have no 30th.
  const found = isKnown ? toGregorian({ year, month: chosen.month, day }, by) : null;
  return (
    <>
      <div class="date-fields">
        <label>{say`Day number`}<select value={day} onChange={(event) => setChosen({ ...chosen, day: Number(event.currentTarget.value) })}>{Array.from({ length }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
        <label>{say`Month`}<select value={chosen.month} onChange={(event) => setChosen({ ...chosen, day, month: Number(event.currentTarget.value) })}>{HIJRI_MONTHS.map((name, i) => <option key={name} value={i + 1}>{i + 1}. {name}</option>)}</select></label>
        <label>{say`Year (AH)`}<input inputMode="numeric" maxLength={4} value={typed} onInput={(event) => setTyped(event.currentTarget.value.trim())} /></label>
      </div>
      <p class="converted" role="status">{found !== null ? <strong>{fullDay(dateOf(found))}</strong> : say`Type a year from ${String(FIRST_YEAR)} to ${String(LAST_YEAR)}.`}</p>
      {found !== null && <SaveDate day={found} by={by} />}
    </>
  );
}

function FromGregorian({ by }: { by: Method }) {
  const [earliest, latest] = [monthStart(0, by), monthStart(LAST_MONTH + 1, by) - DAY];
  const [typed, setTyped] = useState(() => field(dayOf(new Date())));
  const day = Date.parse(typed); // A date alone is read as the start of that day in UTC.
  const isKnown = day >= earliest && day <= latest;
  return (
    <>
      <label>{say`Date`}<input type="date" min={field(earliest)} max={field(latest)} value={typed} onInput={(event) => setTyped(event.currentTarget.value)} /></label>
      <p class="converted" role="status">{isKnown ? <><span class="meta">{weekday(day)}</span><strong>{hijri(day, by)}</strong></> : say`Choose a date from ${fullDay(dateOf(earliest))} to ${fullDay(dateOf(latest))}.`}</p>
      {isKnown && <SaveDate day={day} by={by} />}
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
      {brand.features.ageQuiz && <AgeQuiz by={by} />}
      <div class="chips convert-from" role="group" aria-label={say`Convert from`}>
        <button class="chip" aria-pressed={isFromHijri} onClick={() => setFromHijri(true)}>{say`Hijri to Gregorian`}</button>
        <button class="chip" aria-pressed={!isFromHijri} onClick={() => setFromHijri(false)}>{say`Gregorian to Hijri`}</button>
      </div>
      {isFromHijri ? <FromHijri by={by} /> : <FromGregorian by={by} />}
      <YourDates />
      <MethodChoice value={by} onChoose={setBy} />
      <p class="meta">{say`Dates are worked out by this method, even for years before it was in use. Where the month began by seeing the moon, the real date may be a day or two different.`}</p>
      <p class="meta">{say`Each Islamic day begins at sunset the evening before the date shown.`}</p>
      <div class="actions"><Link to="/daily/hijri" class="quiet">{daily.hijri.name}</Link></div>
    </div>
  );
}
