# Tasks

## 1. Decision and infrastructure

- [x] 1.1 ADR-0024: a monthly cost limit with a pause switch (proposed)
- [x] 1.2 `infra/main.bicep`: ceilings, `la-baseline-pause`, `ag-baseline-pause`
- [x] 1.3 `infra/subscription.bicep` and `infra/pause-roles.bicep`: role, assignments, budget
- [x] 1.4 CI builds `infra/subscription.bicep`
- [x] 1.5 Runbook in `infra/README.md`

## 2. After merge

- [ ] 2.1 The owner decides ADR-0024 (accepted when merged with that status)
- [ ] 2.2 The Deploy workflow runs; the smoke test passes; a live eval run passes with 20 thousand tokens a minute
- [ ] 2.3 The owner runs `infra/subscription.bicep` and deletes the old budget of 10 in the portal
- [ ] 2.4 The owner tests the switch, then resumes (runbook); the "to check" facts in the design are settled
- [ ] 2.5 Archive the change
