import ts from 'typescript';

// The scanner behind `literalText.test.ts` (ADR-0002, point 4: every text the user sees is in the
// locale file). It reads a component with the TypeScript compiler, so comments and code are not
// mistaken for text. It flags a literal with a letter in it:
//   - in JSX text,
//   - inside a JSX expression container `{...}` (ternaries, `&&`, arrays, calls),
//   - in the value of a JSX attribute, also on the page's own components (`subject="..."`).
// It does not look at `.ts` files, or at a literal that is first held in a variable.

/**
 * Props that never hold text the user reads. Each has a reason. A prop that is not here is
 * checked, so a new text prop is caught without any change to this list.
 */
const NON_TEXT_PROPS = new Map<string, string>([
  ['type', 'the type of an input or button'],
  ['name', 'the name of an input'],
  ['id', 'an element id'],
  ['key', 'the key of a list item'],
  ['className', 'a CSS class'],
  ['role', 'an ARIA role'],
  ['scope', 'the scope of a table header'],
  ['htmlFor', 'an element id'],
  ['inputMode', 'a keyboard hint'],
  ['autoComplete', 'a browser hint'],
  ['lang', 'a language code'],
  ['method', 'a form method'],
  ['aria-describedby', 'element ids'],
  ['aria-labelledby', 'element ids'],
  ['aria-controls', 'element ids'],
  ['aria-live', 'a mode of the live region'],
  ['aria-hidden', 'a boolean'],
  ['aria-invalid', 'a boolean'],
  ['aria-current', 'a state keyword'],
  ['aria-expanded', 'a boolean'],
  ['aria-sort', 'a state keyword'],
  ['style', 'CSS values'],
  ['href', 'a URL'],
  ['rel', 'a link relation'],
  ['target', 'a link target'],
  ['field', 'the field key of our TextField'],
  ['prefix', 'the form path of our TextField'],
]);

/**
 * A handler (`onClick`, `onChange`) is skipped, because it mostly passes keys and states. This is
 * a gap: a handler can put text on the screen (`confirm('...')`, `setState('...')`).
 */
function isNonTextProp(name: string): boolean {
  return NON_TEXT_PROPS.has(name) || name.startsWith('data-') || /^on[A-Z]/.test(name);
}

const HAS_LETTER = /\p{L}/u;
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi;

/** True when the text has a letter. An HTML entity (`&nbsp;`, `&times;`) is not text. */
function hasLetter(text: string): boolean {
  return HAS_LETTER.test(text.replace(ENTITY, ''));
}

export interface Hit {
  line: number;
  what: string;
}

const COMPARISONS = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

/** Finds the literal texts in the markup of one source file. */
export function findLiteralTexts(fileName: string, source: string): Hit[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const hits: Hit[] = [];
  const add = (node: ts.Node, what: string) => {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    hits.push({ line: line + 1, what });
  };
  const check = (node: ts.Node, text: string, where: string) => {
    if (hasLetter(text)) add(node, `literal text ${JSON.stringify(text.trim())} ${where}`);
  };

  // `inCode` is true inside `{...}` and in an attribute value.
  const visit = (node: ts.Node, inCode: boolean): void => {
    if (ts.isJsxText(node)) {
      check(node, node.text, 'in the markup');
      return;
    }
    if (ts.isJsxAttribute(node)) {
      if (isNonTextProp(node.name.getText(file))) return;
      const value = node.initializer;
      if (value) visit(value, true);
      return;
    }
    if (inCode) {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        check(node, node.text, 'in an expression');
        return;
      }
      // The parts of a template. The names inside `${...}` are visited as code, not as text.
      if (
        node.kind === ts.SyntaxKind.TemplateHead ||
        node.kind === ts.SyntaxKind.TemplateMiddle ||
        node.kind === ts.SyntaxKind.TemplateTail
      ) {
        check(node, (node as ts.TemplateLiteralLikeNode).text, 'in a template');
        return;
      }
      // `t('key')` and `t(`key.${x}`)`: the first argument is a key, not a text. `t` is matched
      // by its name only; components import it from `i18n`, and a local `t` would be trusted too.
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
        node.arguments.slice(1).forEach((argument) => visit(argument, true));
        return;
      }
      // `state === 'accepted'` compares; it shows nothing.
      if (ts.isBinaryExpression(node) && COMPARISONS.has(node.operatorToken.kind)) return;
      // `case 'a':` compares, but the statements of the clause can return a text.
      if (ts.isCaseClause(node)) {
        node.statements.forEach((statement) => visit(statement, inCode));
        return;
      }
      // A type, such as `as 'accepted'`, is not shown.
      if (ts.isTypeNode(node)) return;
    }
    ts.forEachChild(node, (child) => visit(child, inCode || ts.isJsxExpression(node)));
  };
  visit(file, false);
  return hits;
}
