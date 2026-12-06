import { QueryClient } from '@tanstack/react-query';
import type { ApiError } from './client';

// Tells TanStack Query that every query error in this app is an ApiError, so `error` in
// `useQuery` has that type and not `Error | null` guesswork.
declare module '@tanstack/react-query' {
  interface Register {
    defaultError: ApiError;
  }
}

// One QueryClient holds the cache of all queries. main.tsx makes one for the app, and each test
// makes its own, so no test sees the cache of another.
// The cache lives in memory only: nothing is written to localStorage or sessionStorage.
export function createQueryClient(): QueryClient {
  return new QueryClient();
}
