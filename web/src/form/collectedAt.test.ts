import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Instant } from '../api/schemas';
import { dateTextOf, instantOf, isValidDateText } from './collectedAt';

describe('isValidDateText', () => {
  it.each(['2026-04-10', '2026-04-10 07:25', ' 2026-04-10 '])('accepts %j', (text) => {
    expect(isValidDateText(text)).toBe(true);
  });

  it.each(['', '10.04.2026', '2026-4-10', '2026-02-31', '2026-04-10 25:00', '2026-04-10T07:25'])(
    'refuses %j',
    (text) => {
      expect(isValidDateText(text)).toBe(false);
    },
  );
});

describe('dateTextOf', () => {
  it('shows the date and time as the instant prints them', () => {
    expect(dateTextOf('2026-04-10T07:25:00+02:00', true)).toBe('2026-04-10 07:25');
  });

  it('shows only the date when the result has no time', () => {
    expect(dateTextOf('2026-04-10T00:00:00+02:00', false)).toBe('2026-04-10');
  });

  it('is empty without a date', () => {
    expect(dateTextOf(null, false)).toBe('');
  });
});

describe('instantOf', () => {
  it('makes an instant that the contract accepts, with the time as typed', () => {
    const { collectedAt, collectedHasTime } = instantOf('2026-04-10 07:25');
    expect(Instant.safeParse(collectedAt).success).toBe(true);
    expect(collectedAt).toMatch(/^2026-04-10T07:25:00[+-]\d{2}:\d{2}$/);
    expect(collectedHasTime).toBe(true);
  });

  it('a date alone is midnight, without a time', () => {
    const { collectedAt, collectedHasTime } = instantOf('2026-04-10');
    expect(collectedAt).toMatch(/^2026-04-10T00:00:00[+-]\d{2}:\d{2}$/);
    expect(collectedHasTime).toBe(false);
  });

  it('refuses text that is not a date', () => {
    expect(() => instantOf('soon')).toThrow();
  });
});

// In Poland the clocks went forward on 2026-03-29: 02:30 did not exist that night.
describe('a time inside the gap of the clock change', () => {
  const before = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'Europe/Warsaw';
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  it('is accepted as the browser resolves it, with a real offset', () => {
    expect(isValidDateText('2026-03-29 02:30')).toBe(true);
    expect(instantOf('2026-03-29 02:30').collectedAt).toBe('2026-03-29T03:30:00+02:00');
  });
});
