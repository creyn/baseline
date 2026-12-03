# Design

## Context

Why and the options: [ADR-0024](../../../../docs/adr/0024-a-monthly-cost-limit-with-a-pause-switch.md). The deploying identity has Contributor and Role Based Access Control Administrator on the production group only ([ADR-0019](../../../../docs/adr/0019-deployment-with-bicep-and-a-smoke-test.md)). It cannot create a custom role or a budget at subscription scope, and we do not widen it.

## Goals and non-goals

- Goal: AI cost stops growing soon after the month's budget is used up, without deleting data.
- Goal: resume with one command.
- Non-goals: a hard cap (impossible on Pay-As-You-Go), stopping Container Apps, a ceiling for Document Intelligence.

## Decisions

### Flow

```
budget (100 % Actual) -> ag-baseline-pause -> la-baseline-pause
  1. DELETE  .../accounts/<openai>/deployments/<model>      (a 404 is fine)
  2. PATCH   .../accounts/<document intelligence>            publicNetworkAccess = Disabled
  3. if a step failed (other than that 404): the run ends Failed
```

The Logic App calls Azure Resource Manager with its system-assigned identity (HTTP action, `ManagedServiceIdentity`, audience `https://management.azure.com/`). The workflow is inline in `main.bicep`. Step 2 runs even if step 1 failed.

### Files

| File | Deployed by | Holds |
|---|---|---|
| `infra/main.bicep` | the Deploy workflow | `la-baseline-pause`, `ag-baseline-pause`, the lower ceilings |
| `infra/subscription.bicep` | the owner, once and when it changes | roles "Baseline AI pause model" (delete the deployment, OpenAI account only) and "Baseline AI pause network" (change the account, Document Intelligence only), the budget |
| `infra/pause-roles.bicep` | module of the file above | each role on its one AI account |

- The model role has `accounts/deployments/read` and `accounts/deployments/delete`, the network role `accounts/read` and `accounts/write`; both are assignable at the production group only. Names are `guid()`, so a second run changes nothing.
- The Logic App must exist before `subscription.bicep` runs, because the assignment needs its principal id. The AI account names use the same suffix as `main.bicep`.
- The trigger URL carries a signature. `listCallbackUrl` reads it at deployment, it goes only into the action group, and no output, log or file holds it.

### Budget

Subscription scope, monthly, amount 15 (parameter), starting on the first of the current month (parameter). Four notifications: 50 % and 80 % Actual to the owner, 100 % Actual to the owner and the pause group, 100 % Forecasted to the owner. The owner's group is `ag-baseline-owner` ([ADR-0023](../../../../docs/adr/0023-usage-alerts-on-the-ai-services.md)); no address is in the repository.

### Resume

The Deploy workflow declares the model deployment and `publicNetworkAccess: Enabled`, so running it recreates both. The smoke test proves the services work.

### To check on the first deployment

Settled on 2026-12-03 (the owner's test of the switch, then a resume):
- The HTTP action signs in with the system-assigned identity, and a PATCH of `publicNetworkAccess` is accepted by a Cognitive Services account.
- The budget amount's currency is EUR.
- The DELETE of the model deployment succeeded (run history).
- The linter accepts the schema URL of the workflow (CI builds `main.bicep` with its warning check).

Still to check (now kept in [infra/README.md](../../../../infra/README.md)):
- How long the network change takes to apply.
- The property name of the status code in the 404 condition, on the next run of a pause.
- Whether a threshold notifies once per period.
- Whether the Bicep types know the budget API 2026-06-01 (2024-08-01 is used).

## Risks

- Two days of late data: the limit is soft (ADR-0024).
- The old budget of 10 stays and fires too, until the owner deletes it.
