// The date of collection as the user types it: "2026-04-10" or "2026-04-10 07:25". The API wants
// an instant with an offset, so the text is turned into one when the request is built.

const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/;

interface DateParts {
  date: Date;
  hasTime: boolean;
}

// The date and time as typed, read in the browser's own time zone. Null for text that is not a
// real date (`new Date` would roll 2026-02-31 over to March, so the day is compared back).
// A time that does not exist where the clocks go forward (02:30 on that night) is accepted: the
// instant is sent as the browser resolves it (03:30+02:00), while the field keeps what was typed.
function parseDateText(text: string): DateParts | null {
  const match = DATE_TEXT.exec(text.trim());
  if (!match) return null;
  const part = (i: number) => Number(match[i] ?? 0); // no time typed: midnight
  const [year, month, day, hour, minute] = [part(1), part(2), part(3), part(4), part(5)] as const;
  const date = new Date(year, month - 1, day, hour, minute);
  const sameDay =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  const timeInRange = hour <= 23 && minute <= 59;
  return sameDay && timeInRange ? { date, hasTime: match[4] !== undefined } : null;
}

export function isValidDateText(text: string): boolean {
  return parseDateText(text) !== null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The text for the field: the date and time as the instant prints them, without conversion.
 * To check against the API: this assumes the instant carries the printed local offset.
 */
export function dateTextOf(instant: string | null, hasTime: boolean): string {
  if (instant === null) return '';
  return hasTime ? `${instant.slice(0, 10)} ${instant.slice(11, 16)}` : instant.slice(0, 10);
}

/** The instant for the request, with the browser's offset on that day. Valid text only. */
export function instantOf(text: string): { collectedAt: string; collectedHasTime: boolean } {
  const parts = parseDateText(text);
  if (!parts) throw new Error('Not a valid date text');
  const { date, hasTime } = parts;
  // `getTimezoneOffset` counts minutes behind UTC, so east of Greenwich it is negative.
  const minutesEast = -date.getTimezoneOffset();
  const abs = Math.abs(minutesEast);
  const offset = `${minutesEast < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
  return { collectedAt: `${day}T${time}${offset}`, collectedHasTime: hasTime };
}
