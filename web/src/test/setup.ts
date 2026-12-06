import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { mock } from '../mocks/mockApi';
import { server } from '../mocks/server';

// Every test talks to the mock API. A call that no handler knows is an error, so a test never
// reaches a real network by accident.
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));

afterEach(() => {
  cleanup();
  server.resetHandlers();
  // Each test starts with the example review, signed in, with no failure set.
  mock.reset();
});

afterAll(() => server.close());
