# web

The UI of Baseline: TypeScript and React 19, built with Vite ([ADR-0002](../docs/adr/0002-languages-dotnet-python-and-typescript.md)). The API serves the build output from the same domain and the UI calls it with the session cookie only, with no tokens in the browser ([ADR-0010](../docs/adr/0010-identity-users-and-consent.md)).

Today it reads the review of one version from the API with TanStack Query and shows its results list in a correction form (react-hook-form with zod), and approves it with a mutation. It has loading, error, retry and 409 and 422 states. There is no real API yet: `npm run dev` answers every call with a mock (MSW), built from the contract examples.

The only screen is `/documents/{docId}/versions/{verId}/review`. With `npm run dev`, open the example version (fictional data):

```
http://localhost:5173/documents/019ab3c4-5d6e-7f80-9a1b-2c3d4e5f6a7b/versions/019ab3c4-6e7f-7081-8b2c-3d4e5f6a7b8c/review
```

Any other path shows "not found".

## Commands

Node 22 (`.nvmrc`). Run in this folder:

```sh
npm ci              # install the pinned versions from package-lock.json
npm run dev         # development server, with the mock API (MSW) in the browser
npm run lint        # ESLint (typescript-eslint, react-hooks)
npm run typecheck   # tsc, strict, noUncheckedIndexedAccess
npm test            # Vitest with jsdom and Testing Library
npm run build       # typecheck, then vite build into dist/
```

CI runs the same steps in the `web` job.

## The mock API

[src/mocks](src/mocks) answers like the API in [contracts/api.v1.openapi.json](../contracts/api.v1.openapi.json): the same codes and the same order of checks. It uses MSW, as the [design of the review screen](../openspec/changes/archive/2026-12-08-add-review-screen/design.md) says.

- **In the browser**, only `npm run dev` starts it (a service worker that Vite's dev server serves). A production build has neither the mock code nor the worker file. Try the error states from the browser console: `baselineMock.fail('serverError', { times: 1 })`, `baselineMock.fail('unavailable', { retryAfterSeconds: 3 })`, `baselineMock.setVersionStatus('Superseded')`, `baselineMock.signOut()`, `baselineMock.reset()`.
- **In tests**, [src/test/setup.ts](src/test/setup.ts) starts the same handlers in Node and resets the mock after each test. A test changes the answer with `mock` from [src/mocks/mockApi.ts](src/mocks/mockApi.ts).
- **The zod schemas** of the contract are in [src/api/schemas.ts](src/api/schemas.ts), and a test parses every `contracts/examples/api.v1.*` file with them.

## Rules

- **Polish text lives only in [src/locales/pl.json](src/locales/pl.json).** Components read it through `t('key')` from [src/i18n.ts](src/i18n.ts), and a wrong key fails the typecheck. Code, comments and tests are in English. [src/literalText.test.ts](src/literalText.test.ts) enforces this with the scanner in [src/test/literalText.ts](src/test/literalText.ts). It reads every `.tsx` component (not tests, not `src/test`) with the TypeScript compiler and fails, with file and line, on a literal with a letter in it that is in JSX text, in a JSX expression `{...}` (ternary, `&&`, array, template) or in a JSX attribute, also on our own components. It skips the key of `t(...)`, comparisons, handlers (`onClick`), HTML entities and a short list of props that are not text (`type`, `id`, `className`, `field` and others, each with its reason in the scanner). It does not read `.ts` files, it does not see a literal that is first put in a variable and then shown, and it does not read handlers (`onClick`, `onChange`), which can put text on the screen (`confirm('...')`, `setState('...')`). It matches `t` by its name only.
- **Exact versions.** Dependencies are pinned without ranges and `package-lock.json` is committed.
- **TypeScript is held below 6.1** because typescript-eslint does not support a newer version yet (to check when updating).
- **The antiforgery token** is a fixed development value from `getAntiforgeryToken` in [src/api/client.ts](src/api/client.ts). The header name and the source of the token are placeholders (to check); the sign-in change replaces it.
- **No real data.** Tests use fictional data only.
