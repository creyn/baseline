# Proposal

## Why

The owner wants Azure cost to stay at about 15 EUR a month. Pay-As-You-Go has no hard cap, cost data arrives 8 to 24 hours late, and a budget only sends e-mail. [ADR-0024](../../../../docs/adr/0024-a-monthly-cost-limit-with-a-pause-switch.md) (proposed) decides a limit in three layers: lower ceilings in the services, a budget, and a switch that pauses the two paid AI services.

## What Changes

- **Ceilings:** Azure OpenAI capacity from 50 to 20 thousand tokens a minute; the hourly token alert from 1,000,000 to 500,000.
- **`infra/main.bicep`:** the Logic App `la-baseline-pause` (system-assigned identity) and the action group `ag-baseline-pause`.
- **`infra/subscription.bicep` and `infra/pause-roles.bicep` (new):** two custom roles ("Baseline AI pause model" and "Baseline AI pause network"), each assigned on one AI account, and the budget `budget-baseline`. Run once by the owner.
- **`deploy.yml`:** a routine deployment fails while Document Intelligence is `Disabled`; only a run by hand resumes.
- **CI:** builds `infra/subscription.bicep` with the same warning check.
- **Runbook** in [infra/README.md](../../../../infra/README.md): thresholds, pause, resume, test, what fails while paused.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `deployment`: a monthly cost limit and a pause switch.

## Out of scope

- A stop action for Container Apps (none documented; the extractor costs about 0).
- A capacity ceiling for Document Intelligence (none exists in the Bicep; the call alert and the pause limit it).
- Deleting the old budget of 10 in the portal (an owner step).

## Impact

- Cost: within free units (budgets, action groups, "First 4,000 actions free" for the Logic App, checked 2026-12-01).
- The owner runs `infra/subscription.bicep` once and deletes the old budget.
- The limit is soft: it acts up to about two days late (ADR-0024, consequences).
