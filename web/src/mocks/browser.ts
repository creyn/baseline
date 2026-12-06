import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';
import { mock } from './mockApi';

// The mock API in the browser: a service worker that answers the UI's calls. Only `npm run dev`
// loads this file (see main.tsx), so it is not in the production build.
const worker = setupWorker(...handlers);

export async function startMockApi(): Promise<void> {
  // A short wait, so the loading state of the screen is visible.
  mock.setDelay(600);
  // The service worker file is served by Vite's dev server (the `msw` plugin in vite.config.ts).
  await worker.start({ onUnhandledFrame: 'bypass' });
  // Try the error states from the browser console, for example:
  //   baselineMock.fail('serverError', { times: 1 })
  //   baselineMock.fail('unavailable', { retryAfterSeconds: 3 })
  //   baselineMock.setVersionStatus('Superseded')
  //   baselineMock.signOut()
  //   baselineMock.reset()
  Object.assign(window, { baselineMock: mock });
}
