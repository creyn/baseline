import { createContext } from 'react';

/**
 * The id of the hint of the date format. `ReviewPage` makes it with `useId` and sets it here,
 * `ResultsTable` renders the hint with it, and the date fields of the table and of the unread
 * places read it for `aria-describedby`.
 */
export const DateHintContext = createContext<string | undefined>(undefined);
