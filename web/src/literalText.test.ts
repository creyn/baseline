import ts from 'typescript';

// ADR-0002, point 4: every text the user sees is in the locale file. This test reads every
// component with the TypeScript compiler (so comments and code are not mistaken for text) and
// fails on a literal text in the markup. Texts come from `t('key')`.

/** The props whose value a user reads or hears. */
const TEXT_PROPS = new Set(['aria-label', 'title', 'placeholder', 'alt']);

const HAS_LETTER = /\p{L}/u;

export interface Hit {
  line: number;
  what: string;
}

function isLiteral(node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

/** Finds the literal texts in the markup of one source file. */
export function findLiteralTexts(fileName: string, source: string): Hit[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const hits: Hit[] = [];
  const add = (node: ts.Node, what: string) => {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    hits.push({ line: line + 1, what });
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && HAS_LETTER.test(node.text)) {
      add(node, `text in the markup: ${JSON.stringify(node.text.trim())}`);
    } else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
      // A string in braces between tags: {'text'}.
      const inner = node.expression;
      if (inner && (isLiteral(inner) || ts.isTemplateExpression(inner))) {
        if (HAS_LETTER.test(inner.getText(file))) add(inner, 'string in braces in the markup');
      }
    } else if (ts.isJsxAttribute(node) && TEXT_PROPS.has(node.name.getText(file))) {
      const value = node.initializer;
      const inner = value && ts.isJsxExpression(value) ? value.expression : value;
      if (inner && (isLiteral(inner) || ts.isTemplateExpression(inner))) {
        add(node, `literal in the prop ${node.name.getText(file)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return hits;
}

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

  describe('the scanner', () => {
    const scan = (code: string) => findLiteralTexts('x.tsx', code).map((hit) => hit.what);

    it('finds text in the markup, in braces and in the text props', () => {
      expect(scan('const a = <p>Hello</p>;')).toHaveLength(1);
      expect(scan("const a = <p>{'Hello'}</p>;")).toHaveLength(1);
      expect(scan('const a = <input aria-label="Name" />;')).toHaveLength(1);
      expect(scan("const a = <img alt={'Logo'} />;")).toHaveLength(1);
      expect(scan('const a = <input placeholder={`Name`} title="x" />;')).toHaveLength(2);
    });

    it('reports the line', () => {
      const [hit] = findLiteralTexts('x.tsx', 'const a = (\n  <p>\n    Hello\n  </p>\n);');
      expect(hit?.line).toBe(3);
    });

    it('accepts texts from t(), code, comments and marks without letters', () => {
      expect(scan("const a = <p aria-label={t('a.b')}>{t('a.c')}</p>;")).toEqual([]);
      expect(scan('const a = <p title={name}>{value} / {count}</p>;')).toEqual([]);
      expect(scan('const a = <p>{/* Hello */}</p>;')).toEqual([]);
      expect(scan("// Hello\nconst a = 'Hello';")).toEqual([]);
      expect(scan('const a = <p>: , 12 %</p>;')).toEqual([]);
      expect(scan('const a = <input type="text" name="decision" />;')).toEqual([]);
    });
  });
});
