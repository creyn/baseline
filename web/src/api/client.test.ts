import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAntiforgeryToken } from './client';

describe('getAntiforgeryToken', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is a fixed value in development', () => {
    vi.stubEnv('DEV', true);
    expect(getAntiforgeryToken()).toBe('dev-antiforgery-token');
  });

  it('refuses to make one outside development', () => {
    vi.stubEnv('DEV', false);
    expect(() => getAntiforgeryToken()).toThrow(/sign-in change/);
  });
});
