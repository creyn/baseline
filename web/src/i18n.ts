import pl from './locales/pl.json';

// The only place that reads the locale file. Every text the user sees comes from here (ADR-0002).
export type Texts = typeof pl;

type Path<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${Path<T[K]>}`;
}[keyof T & string];

export type TextKey = Path<Texts>;

export type TextParams = Record<string, string | number>;

// Fills `{name}` placeholders, so word order and separators stay in the locale file.
export function t(key: TextKey, params?: TextParams): string {
  let node: unknown = pl;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown>)[part];
  }
  const text = node as string;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
