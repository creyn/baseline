import { findLiteralTexts } from './test/literalText';

// ADR-0002, point 4: every text the user sees is in the locale file. This test scans every
// component and fails on a literal text in the markup. Texts come from `t('key')`. What the
// scanner reads, and what it does not, is in `src/test/literalText.ts` and the README.

// Every component, except the tests and the test helpers.
const sources = import.meta.glob<string>(['./**/*.tsx', '!./**/*.test.tsx', '!./test/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('literal texts in components', () => {
  it('finds the components to scan', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(5);
  });

  it('keeps every user-visible text in the locale file', () => {
    const found = Object.entries(sources).flatMap(([file, source]) =>
      findLiteralTexts(file, source).map((hit) => `${file}:${hit.line} ${hit.what}`),
    );
    expect(found).toEqual([]);
  });
});

describe('the scanner', () => {
  const scan = (code: string) => findLiteralTexts('x.tsx', code);

  it.each([
    ['text in the markup', 'const a = <p>Hello</p>;'],
    ['a string in braces', "const a = <p>{'Hello'}</p>;"],
    ['a ternary', "const a = <p>{ok ? 'Yes' : t('a.b')}</p>;"],
    ['an && branch', "const a = <p>{ok && 'Hello'}</p>;"],
    ['an array', "const a = <p>{['Hello', 'World']}</p>;"],
    ['a text prop', 'const a = <input aria-label="Name" />;'],
    ['a template in a text prop', 'const a = <img alt={`Logo`} />;'],
    ['a placeholder', "const a = <input placeholder={'Name'} />;"],
    ['a title', 'const a = <p title="Hello" />;'],
    ['a prop nobody listed', 'const a = <input aria-description="Hello" />;'],
    ['the value of an input', 'const a = <input value="Hello" />;'],
    ["a prop of the page's own component", 'const a = <Row subject="Hello" label={`Name`} />;'],
    ['the head of a template', 'const a = <p title={`Hello ${n}`} />;'],
    ['the tail of a template', 'const a = <p>{`${n} items`}</p>;'],
    ['the middle of a template', 'const a = <p>{`${a} and ${b}`}</p>;'],
    ['a literal after the key of t()', "const a = <p>{t('a.b', { name: 'Jan' })}</p>;"],
    ['a literal inside a nested element', "const a = <p>{ok && <b title='Hello' />}</p>;"],
  ])('finds %s', (_name, code) => {
    expect(scan(code).length).toBeGreaterThan(0);
  });

  it('finds the texts a switch returns, but not the case labels', () => {
    const code =
      "const a = <p>{(() => { switch (k) { case 'a': return 'Tak'; default: return 'Nie'; } })()}</p>;";
    expect(scan(code).map((hit) => hit.what)).toEqual([
      'literal text "Tak" in an expression',
      'literal text "Nie" in an expression',
    ]);
  });

  it('reports each hit with its line', () => {
    const hits = scan('const a = (\n  <p>\n    Hello\n  </p>\n);');
    expect(hits.map((hit) => hit.line)).toEqual([3]);
  });

  it('counts one hit for each literal', () => {
    expect(scan("const a = <p>{['Hello', 'World']}</p>;")).toHaveLength(2);
  });

  it.each([
    ['t() with a key', "const a = <p aria-label={t('a.b')}>{t('a.c')}</p>;"],
    ['t() with a template key', 'const a = <p>{t(`place.${state ?? "open"}`)}</p>;'],
    ['names and values from code', 'const a = <p title={name}>{value} / {count}</p>;'],
    ['a comment in braces', 'const a = <p>{/* Hello */}</p>;'],
    ['a comment and code outside the markup', "// Hello\nconst a = 'Hello';"],
    ['marks without letters', 'const a = <p>: , 12 %</p>;'],
    ['an empty alt', 'const a = <img alt="" />;'],
    ['a template of placeholders only', 'const a = <p title={`${count}`} />;'],
    ['a template with a long placeholder name', 'const a = <p title={`${someName}`} />;'],
    ['an entity', 'const a = <p>&nbsp;&times;&#160;</p>;'],
    ['a prop that is not text', 'const a = <input type="text" name="decision" role="group" />;'],
    ['an id, a class and data', 'const a = <p id="x" className="big" data-test="Hello" key="k" />;'],
    ['aria-hidden', 'const a = <i aria-hidden="true" />;'],
    ['aria-invalid', 'const a = <i aria-invalid={bad ? "true" : "false"} />;'],
    ['aria-current', 'const a = <i aria-current="page" />;'],
    ['aria-expanded', 'const a = <i aria-expanded="false" />;'],
    ['aria-sort', 'const a = <i aria-sort="ascending" />;'],
    ['style', "const a = <i style={{ display: 'none' }} />;"],
    ['href, rel and target', 'const a = <a href="/x" rel="noreferrer" target="_blank" />;'],
    ['a type cast', "const a = <p>{(x as 'accepted') === y && t('a.b')}</p>;"],
    ['a type cast in a call', "const a = <p>{show(k as 'one' | 'two')}</p>;"],
    ['a handler',"const a = <button onClick={() => choose('entered')} />;"],
    ['a comparison', "const a = <p>{row.decision === 'accepted' && t('a.b')}</p>;"],
    ['a comparison with a default', "const a = <i checked={(row ?? 'accepted') === d} />;"],
    ['the keys of our own TextField', 'const a = <TextField prefix={p} field="value" />;'],
  ])('accepts %s', (_name, code) => {
    expect(scan(code)).toEqual([]);
  });

  it('still finds a text next to an entity', () => {
    expect(scan('const a = <p>&nbsp;Hello</p>;')).toHaveLength(1);
  });
});
