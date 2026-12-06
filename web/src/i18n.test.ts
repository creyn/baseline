import { t } from './i18n';

describe('t', () => {
  it('returns the text as it is without parameters', () => {
    expect(t('app.name')).toBe('Baseline');
  });

  it('fills the placeholders', () => {
    const text = t('counts.accepted', { count: 3 });
    expect(text).toContain('3');
    expect(text).not.toContain('{');
  });

  it('keeps a placeholder that has no parameter', () => {
    expect(t('counts.accepted', { other: 1 })).toContain('{count}');
  });
});
