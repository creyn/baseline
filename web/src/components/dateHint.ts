import { createContext } from 'react';

/**
 * The id of the hint of the date format, set by the table that renders the hint. A date field
 * inside the table reads it for `aria-describedby`; a field outside has none.
 */
export const DateHintContext = createContext<string | undefined>(undefined);
