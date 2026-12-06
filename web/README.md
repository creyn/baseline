# web

The UI of Baseline: TypeScript and React 19, built with Vite ([ADR-0002](../docs/adr/0002-languages-dotnet-python-and-typescript.md)). The API serves the build output from the same domain and the UI calls it with the session cookie only, with no tokens in the browser ([ADR-0010](../docs/adr/0010-identity-users-and-consent.md)).

Today it shows the results list of one review on static data (the contract example from `contracts/examples`): no data fetching and no correction form yet.

## Commands

Node 22 (`.nvmrc`). Run in this folder:

```sh
npm ci              # install the pinned versions from package-lock.json
npm run dev         # development server
npm run lint        # ESLint (typescript-eslint, react-hooks)
npm run typecheck   # tsc, strict, noUncheckedIndexedAccess
npm test            # Vitest with jsdom and Testing Library
npm run build       # typecheck, then vite build into dist/
```

CI runs the same steps in the `web` job.

## Rules

- **Polish text lives only in [src/locales/pl.json](src/locales/pl.json).** Components read it through `t('key')` from [src/i18n.ts](src/i18n.ts), and a wrong key fails the typecheck. Code, comments and tests are in English.
- **Exact versions.** Dependencies are pinned without ranges and `package-lock.json` is committed.
- **TypeScript is held below 6.1** because typescript-eslint does not support a newer version yet (to check when updating).
- **No real data.** Tests use fictional data only.
