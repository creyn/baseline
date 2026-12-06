import { QueryClient } from '@tanstack/react-query';
import type { ApiError } from './client';

// Makes `error` of every query an ApiError instead of `Error`.
declare module '@tanstack/react-query' {
  interface Register {
    defaultError: ApiError;
  }
}

// One QueryClient holds the cache of all queries. main.tsx makes one for the app, and each test
// makes its own, so no test sees the cache of another. The cache is in memory only.
export function createQueryClient(): QueryClient {
  return new QueryClient();
}
