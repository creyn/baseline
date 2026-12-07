import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Instant } from '../api/schemas';
import {
  dateTextOf,
  instantOf,
  isValidDateText,
  normalizeDateText,
  offsetOf,
} from './collectedAt';

// The browser's time zone matters only without an offset to keep. A test sets it by the process
// variable and puts it back.
function inTimeZone(zone: string) {
  const before = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = zone;
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
}

describe('isValidDateText', () => {
  it.each([
    '2026-04-10',
    '2026-04-10 07:25',
    ' 2026-04-10 ',
    '10.04.2026',
    '10.04.2026 07:25',
  ])('accepts %j', (text) => {
    expect(isValidDateText(text)).toBe(true);
  });

  it.each([
    '',
    '10/04/2026',
    '2026-4-10',
    '2026-02-31',
    '31.02.2026',
    '2026-04-10 25:00',
    '2026-04-10T07:25',
  ])('refuses %j', (text) => {
    expect(isValidDateText(text)).toBe(false);
  });
});

describe('normalizeDateText', () => {
  it('writes either form as the year first', () => {
    expect(normalizeDateText('10.04.2026')).toBe('2026-04-10');
    expect(normalizeDateText('10.04.2026 07:25')).toBe('2026-04-10 07:25');
    expect(normalizeDateText('2026-04-10 07:25')).toBe('2026-04-10 07:25');
  });

  it('leaves text that is not a date as it is', () => {
    expect(normalizeDateText('soon')).toBe('soon');
  });
});

describe('dateTextOf and offsetOf', () => {
  it('shows the date and time as the instant prints them', () => {
    expect(dateTextOf('2026-04-10T07:25:00+02:00', true)).toBe('2026-04-10 07:25');
  });

  it('shows only the date when the result has no time', () => {
    expect(dateTextOf('2026-04-10T00:00:00+02:00', false)).toBe('2026-04-10');
  });

  it('is empty without a date', () => {
    expect(dateTextOf(null, false)).toBe('');
  });

  it.each([
    ['2026-04-10T07:25:00+02:00', '+02:00'],
    ['2026-01-10T07:25:00.123-05:30', '-05:30'],
    ['2026-01-10T07:25:00Z', 'Z'],
  ])('the offset of %s is %s', (instant, offset) => {
    expect(offsetOf(instant)).toBe(offset);
  });
});

describe('instantOf with an offset to keep', () => {
  it('uses the offset as given, and either form of the date', () => {
    expect(instantOf('2026-04-10 07:25', '+02:00')).toEqual({
      collectedAt: '2026-04-10T07:25:00+02:00',
      collectedHasTime: true,
    });
    expect(instantOf('10.04.2026', '-05:30')).toEqual({
      collectedAt: '2026-04-10T00:00:00-05:30',
      collectedHasTime: false,
    });
  });

  describe('in London', () => {
    inTimeZone('Europe/London');

    it('keeps the offset of a Warsaw result, summer and winter', () => {
      expect(instantOf('2026-04-11 08:00', '+02:00').collectedAt).toBe('2026-04-11T08:00:00+02:00');
      expect(instantOf('2026-01-11 08:00', '+01:00').collectedAt).toBe('2026-01-11T08:00:00+01:00');
    });
  });

  // The contract carries an instant and no zone name, so the offset of the original is kept even
  // when the date moves across a clock change. It is then an hour off in real time.
  it('keeps the original offset when the date moves across a clock change', () => {
    expect(instantOf('2026-01-11 08:00', '+02:00').collectedAt).toBe('2026-01-11T08:00:00+02:00');
  });

  it('refuses text that is not a date', () => {
    expect(() => instantOf('soon', '+02:00')).toThrow();
  });
});

describe('instantOf in the zone of the browser', () => {
  it('makes an instant that the contract accepts, with the time as typed', () => {
    const { collectedAt, collectedHasTime } = instantOf('2026-04-10 07:25');
    expect(Instant.safeParse(collectedAt).success).toBe(true);
    expect(collectedAt).toMatch(/^2026-04-10T07:25:00[+-]\d{2}:\d{2}$/);
    expect(collectedHasTime).toBe(true);
  });

  it('a date alone is midnight, without a time', () => {
    const { collectedAt, collectedHasTime } = instantOf('10.04.2026');
    expect(collectedAt).toMatch(/^2026-04-10T00:00:00[+-]\d{2}:\d{2}$/);
    expect(collectedHasTime).toBe(false);
  });

  describe('in Warsaw', () => {
    inTimeZone('Europe/Warsaw');

    // On 2026-03-29 the clocks went forward: 02:30 did not exist that night.
    it('a time inside the gap is sent as the browser resolves it', () => {
      expect(isValidDateText('2026-03-29 02:30')).toBe(true);
      expect(instantOf('2026-03-29 02:30').collectedAt).toBe('2026-03-29T03:30:00+02:00');
    });

    // On 2026-10-25 the clocks went back: 02:30 happened twice, at +02:00 and then at +01:00.
    it('a time that happens twice takes the first one, +02:00', () => {
      expect(instantOf('2026-10-25 02:30').collectedAt).toBe('2026-10-25T02:30:00+02:00');
    });
  });

  it('refuses text that is not a date', () => {
    expect(() => instantOf('soon')).toThrow();
  });
});
