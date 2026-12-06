import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createQueryClient } from './api/queryClient';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

// Only `npm run dev` starts the mock API. `import.meta.env.DEV` is false in a production build,
// so the bundler drops this branch and the mock code with it (and the build has no worker file).
async function startMocks() {
  if (import.meta.env.DEV) {
    const { startMockApi } = await import('./mocks/browser');
    await startMockApi();
  }
}

// One QueryClient for the whole app, made once outside React.
const queryClient = createQueryClient();

void startMocks().then(() => {
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
});
