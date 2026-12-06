/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { msw } from 'msw/vite';
import { defineConfig } from 'vite';

// The API serves the build output from the same domain (ADR-0002, ADR-0010),
// so the UI calls it with relative URLs and the session cookie only.
export default defineConfig({
  // The msw plugin serves mockServiceWorker.js from the dev server. It adds the file to a build
  // only when the bundle imports `virtual:msw`, which this app does not, so no worker file and
  // no mock code reaches the production build.
  plugins: [react(), msw()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
});
