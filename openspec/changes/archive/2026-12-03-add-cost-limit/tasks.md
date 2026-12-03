# Tasks

## 1. Decision and infrastructure

- [x] 1.1 ADR-0024: a monthly cost limit with a pause switch
- [x] 1.2 `infra/main.bicep`: ceilings, `la-baseline-pause`, `ag-baseline-pause`
- [x] 1.3 `infra/subscription.bicep` and `infra/pause-roles.bicep`: two roles, assignments, budget
- [x] 1.4 CI builds `infra/subscription.bicep`
- [x] 1.5 `deploy.yml` refuses a routine deployment while Document Intelligence is `Disabled`
- [x] 1.6 Runbook in `infra/README.md`

## 2. Before the merge

- [x] 2.1 The owner registers the provider: `az provider register -n Microsoft.Logic` (the deploying identity cannot; without it the next Deploy fails)

## 3. After merge

- [x] 3.1 The owner decides ADR-0024 (accepted when merged with that status). When it is accepted, point the status lines of ADR-0004 (its budget is replaced) and ADR-0019 (extended) to ADR-0024. ADR-0023 needs no pointer: a changed threshold is a code change
- [x] 3.2 The Deploy workflow runs; the smoke test passes; a live eval run passes with 20 thousand tokens a minute
- [x] 3.3 The owner runs `infra/subscription.bicep` and deletes the old budget of 10 in the portal
- [x] 3.4 The owner tests the switch, then resumes (runbook); the "to check" facts in the design are settled. Settled: the identity's sign-in, the delete of the model deployment, the network PATCH, the currency. Still open, listed in `infra/README.md` and the design: the time of the network change, the 404 condition, notifications per period, the budget API version in the Bicep types
- [x] 3.5 Archive the change
