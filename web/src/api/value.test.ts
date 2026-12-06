import { isValidRange, isValidUnit, isValidValue } from './value';

describe('isValidValue', () => {
  it.each([
    ...['12', '12,5', '12.5', '-3', '-0,5', '<0,5', '> 100', '<-1'],
    ...['nie wykryto', 'ujemny', '+', '++', '+++'],
  ])(
    'accepts %s',
    (text) => {
      expect(isValidValue(text)).toBe(true);
    },
  );

  it.each(['', '  ', '12,5,3', '1:160', '12 mg', 'abc1', '--3', '1-2', '<', '+-', '+1'])(
    'refuses "%s"',
    (text) => {
      expect(isValidValue(text)).toBe(false);
    },
  );
});

describe('isValidUnit', () => {
  it('accepts no unit, and units with digits; refuses an empty one', () => {
    expect(isValidUnit(null)).toBe(true);
    expect(isValidUnit('10^9/l')).toBe(true);
    expect(isValidUnit('')).toBe(false);
    expect(isValidUnit('  ')).toBe(false);
  });
});

describe('isValidRange', () => {
  const range = { text: '30 - 400', low: '30', high: '400', kind: 'interval' as const };

  it('accepts a range with numbers, and one with no limits', () => {
    expect(isValidRange(range)).toBe(true);
    expect(isValidRange({ text: null, low: null, high: null, kind: 'none' })).toBe(true);
    expect(isValidRange({ ...range, low: '-1,5' })).toBe(true);
  });

  it('refuses an empty text and a limit that is not a number', () => {
    expect(isValidRange({ ...range, text: '' })).toBe(false);
    expect(isValidRange({ ...range, high: '4,0,0' })).toBe(false);
    expect(isValidRange({ ...range, low: 'abc' })).toBe(false);
  });
});
