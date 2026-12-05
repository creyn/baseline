import pl from './locales/pl.json';

// The only place that reads the locale file. Every text the user sees comes from here (ADR-0002).
export type Texts = typeof pl;

type Path<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${Path<T[K]>}`;
}[keyof T & string];

export type TextKey = Path<Texts>;

export function t(key: TextKey): string {
  let node: unknown = pl;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown>)[part];
  }
  return node as string;
}
