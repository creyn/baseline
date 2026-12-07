// The date of collection as the user types it: "2026-04-10", "10.04.2026", each with an optional
// time ("2026-04-10 07:25"). The API wants an instant with an offset, so the text is turned into
// one when the request is built.

const ISO_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/;
const POLISH_TEXT = /^(\d{2})\.(\d{2})\.(\d{4})(?: (\d{2}):(\d{2}))?$/;

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  hasTime: boolean;
}

// The date and time as typed. Null for text that is not a real date (`Date.UTC` would roll
// 2026-02-31 over to March, so the day is compared back) or a time that is out of range.
function parseDateText(text: string): DateParts | null {
  const trimmed = text.trim();
  const iso = ISO_TEXT.exec(trimmed);
  const polish = POLISH_TEXT.exec(trimmed);
  const match = iso ?? polish;
  if (!match) return null;
  const number = (i: number) => Number(match[i] ?? 0); // no time typed: midnight
  const [year, month, day] = iso
    ? ([number(1), number(2), number(3)] as const)
    : ([number(3), number(2), number(1)] as const);
  const parts = { year, month, day, hour: number(4), minute: number(5), hasTime: !!match[4] };

  const calendar = new Date(Date.UTC(year, month - 1, day));
  const realDay =
    calendar.getUTCFullYear() === year &&
    calendar.getUTCMonth() === month - 1 &&
    calendar.getUTCDate() === day;
  return realDay && parts.hour <= 23 && parts.minute <= 59 ? parts : null;
}

export function isValidDateText(text: string): boolean {
  return parseDateText(text) !== null;
}

const pad = (n: number) => String(n).padStart(2, '0');

const dayOf = ({ year, month, day }: DateParts) => `${year}-${pad(month)}-${pad(day)}`;
const timeOf = ({ hour, minute }: DateParts) => `${pad(hour)}:${pad(minute)}:00`;

/**
 * The text of the field in one form, "2026-04-10" or "2026-04-10 07:25", whatever form was typed.
 * Text that is not a date stays as it is.
 */
export function normalizeDateText(text: string): string {
  const parts = parseDateText(text);
  if (!parts) return text;
  return parts.hasTime ? `${dayOf(parts)} ${timeOf(parts).slice(0, 5)}` : dayOf(parts);
}

/**
 * The text for the field: the date and time as the instant prints them, without conversion.
 * To check against the API: this assumes the instant carries the printed local offset.
 */
export function dateTextOf(instant: string | null, hasTime: boolean): string {
  if (instant === null) return '';
  return hasTime ? `${instant.slice(0, 10)} ${instant.slice(11, 16)}` : instant.slice(0, 10);
}

/** The offset of an instant, such as "+02:00" or "Z". */
export function offsetOf(instant: string): string {
  return /(Z|[+-]\d{2}:\d{2})$/.exec(instant)?.[0] ?? 'Z';
}

// The time in the browser's own zone, for a document that gives no offset to follow.
// A time that does not exist where the clocks go forward (02:30 on that night) is resolved by the
// browser (03:30+02:00), and the field keeps what was typed. A time that happens twice where they
// go back (02:30 on 2026-10-25 in Poland) takes the first of the two, +02:00.
function inBrowserZone(parts: DateParts): { day: string; time: string; offset: string } {
  const date = new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  const local = {
    ...parts,
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
  };
  // `getTimezoneOffset` counts minutes behind UTC, so east of Greenwich it is negative.
  const minutesEast = -date.getTimezoneOffset();
  const abs = Math.abs(minutesEast);
  const offset = `${minutesEast < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return { day: dayOf(local), time: timeOf(local), offset };
}

/**
 * The instant for the request. Valid text only.
 * `offset` is the one to keep: the contract carries an instant and no zone name, so the offset of
 * the original result is reused as it is. Known edge: a date moved across a clock change keeps the
 * original offset, so it can be an hour off in real time. Without an offset the browser's is used.
 */
export function instantOf(
  text: string,
  offset?: string,
): { collectedAt: string; collectedHasTime: boolean } {
  const parts = parseDateText(text);
  if (!parts) throw new Error('Not a valid date text');
  const zoned =
    offset === undefined
      ? inBrowserZone(parts)
      : { day: dayOf(parts), time: timeOf(parts), offset };
  return {
    collectedAt: `${zoned.day}T${zoned.time}${zoned.offset}`,
    collectedHasTime: parts.hasTime,
  };
}
