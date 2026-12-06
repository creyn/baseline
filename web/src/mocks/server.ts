import { setupServer } from 'msw/node';
import { handlers } from './handlers';

// The mock API in Node, for Vitest: it intercepts `fetch` in the test process, so the tests need
// no browser and no network (src/test/setup.ts starts it).
export const server = setupServer(...handlers);
