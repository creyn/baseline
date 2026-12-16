# Infrastructure

Everything Baseline runs on Azure, as Bicep at resource-group scope ([ADR-0004](../docs/adr/0004-serverless-hosting-and-operations.md), [ADR-0019](../docs/adr/0019-deployment-with-bicep-and-a-smoke-test.md)). The workflow [deploy.yml](../.github/workflows/deploy.yml) deploys it on `main` and on demand, then runs the [smoke test](../tools/smoke/extractor_smoke.py). The requirements are in the living spec [deployment](../openspec/specs/deployment/spec.md), the design in the archived change [add-extractor-deployment](../openspec/changes/archive/2026-11-27-add-extractor-deployment/design.md).

| Resource | Why |
|---|---|
| Storage, containers `incoming`, `clean`, `text` | one container per stage (ADR-0005); shared keys off |
| Service Bus Basic, queues `check`, `extract`, `status` | the pipeline (ADR-0005); local auth off |
| Document Intelligence, Azure OpenAI with the pinned model | extraction (ADR-0007, ADR-0017); local auth off |
| Log Analytics, Application Insights | logs and telemetry without content (ADR-0015); local auth off |
| Container Apps environment and `ca-baseline-extractor` | the extractor, scaled on the `extract` queue, to zero when idle |
| Action group `ag-baseline-owner`, metric alerts on Azure OpenAI tokens and Document Intelligence calls per hour | the owner is e-mailed when AI usage jumps (ADR-0023) |
| Identities `id-baseline-extractor`, `-evals`, `-smoke` | one per caller, each with roles on what it uses only |
| Logic App `la-baseline-pause` (own identity), action group `ag-baseline-pause` | the pause switch of the cost limit (ADR-0024) |
| `subscription.bicep`: custom roles "Baseline AI pause model" and "Baseline AI pause network", their assignments, budget `budget-baseline` | run once by the owner (see below) |

**The API's logs.** Outside Development the API writes its logs only to Application Insights, with no console output (ADR-0015, point 6). An error after the start is seen there only; a failure before the start still reaches the container's standard error.

**The smoke test's user** is `019ac000-0000-7000-8000-000000000001`, a fictional UUIDv7 that no real user gets (ours carry the time of sign-up, and its time part is 2025-11-26, before any real user). Its blobs hold only synthetic documents.

The deploying identity, the resource group (in Sweden Central; the Bicep allows no other region) and the GitHub `production` environment are made once by the owner; they are not in the Bicep, because the Bicep runs as that identity.

**Alert e-mail.** The address is personal data, so it is not in the repository. Set it as the secret `ALERT_EMAIL` of the GitHub `production` environment: a variable would be printed in the public Actions logs, a secret is masked. The workflow passes it as the secure Bicep parameter `alertEmail` and stops before building the image when it is empty. The thresholds are the parameters `openAiTokensPerHourAlert` and `documentIntelligenceCallsPerHourAlert` (starting values).

**After the first deployment with the alerts**, open both AI resources in the portal (Metrics) and check that `TokenTransaction` (shown as "Processed Inference Tokens") and `TotalCalls` ("Total Calls") show values after an eval run, and that the run stays below the thresholds (ADR-0023). Done 2026-12-01.

Compile and lint without Azure: `az bicep build --file infra/main.bicep` and the same for `infra/subscription.bicep`.

## Cost limit and pause switch (ADR-0024)

The goal is about 15 EUR a month. Cost data is 8 to 24 hours late and a budget is evaluated every 24 hours, so the limit is soft: the pause can come up to about two days after the money is spent. The fast warning is the hourly alert of ADR-0023 (500,000 tokens).

**What happens** (budget `budget-baseline`, amount 15, a parameter, in the subscription's billing currency, EUR, checked 2026-12-03):

| Cost | What happens |
|---|---|
| 50 % and 80 % actual | e-mail from `ag-baseline-owner` |
| 100 % forecast | e-mail from `ag-baseline-owner` |
| 100 % actual | e-mail, and `ag-baseline-pause` starts `la-baseline-pause`: it deletes the model deployment and sets `publicNetworkAccess` of Document Intelligence to `Disabled` |

The pause deletes no resource group and no data. A second run does no harm. Container Apps cannot be scaled to zero maximum replicas (the minimum is 1), and they cost about 0 idle, so they stay.

**Set up, once.**

1. Before the merge, register the Logic Apps provider (the deploying identity cannot register providers; without it the next Deploy fails):

```sh
az provider register -n Microsoft.Logic
```

2. After the Deploy workflow has deployed `la-baseline-pause`, run (needs Owner or User Access Administrator on the subscription, because the deploying identity cannot create roles):

```sh
az deployment sub create -l swedencentral -f infra/subscription.bicep -p resourceGroupName=<production group> budgetStartDate=$(date +%Y-%m-01)
```

Run step 2 again only when `subscription.bicep` changes. Notes:
- The first run may fail with `RoleDefinitionDoesNotExist` while the new roles replicate. Run it again.
- If `la-baseline-pause` is ever deleted and created again, it gets a new principal. Delete the old role assignments of the two roles first.
- Running it in a later month changes `budgetStartDate` of the existing budget. To check that the API accepts that.
- Two runs at once can get a 409 and end Failed. That is harmless; run it again.
- The budget uses API version 2024-08-01. To check whether the Bicep types know 2026-06-01, the latest.

**Resume** after a pause:

```sh
gh workflow run deploy.yml -R creyn/baseline --ref main
```

The Deploy workflow recreates the model deployment and sets `publicNetworkAccess` back to `Enabled`; the smoke test must pass. Only a run started by hand resumes: while Document Intelligence is `Disabled` or the model deployment is missing (even after a half-done pause), a push to `main` makes the deploy job fail with a message and deploy nothing, so a routine deployment never undoes a pause.

Before a resume within the month, raise `budgetAmount` in `subscription.bicep` and run step 2 above. Or wait for the next month. It is not documented whether a threshold notifies once per period or on every daily evaluation; to check when a threshold is first crossed. If on every evaluation, the budget pauses again the next day. If once per period, nothing pauses again until the next month, and only the hourly alert protects.

**While paused:**
- Imports do not wait. The extractor still takes each message; its calls to the AI services fail, and after the retries the version ends as `Failed`, `Failed (timeout)` or in the dead-letter queue (no alert on the dead letters yet; ADR-0004 plans one). After the resume the user presses Retry (ADR-0005, ADR-0016).
- The Monday live evals fail. That is expected; they use the same services.
- Storage, queues and all data are untouched.

**Test the switch** (after the first deployment, when nothing important is running): in the portal open `ag-baseline-pause` and use Test action group, or open `la-baseline-pause` and Run trigger. Check in the run history that both steps ran, that the model deployment is gone and that Document Intelligence refuses calls. Then resume (above) and see the smoke test green. Tested 2026-12-03: the switch closed Document Intelligence (live evals failed with HTTP errors), and the resume brought back a green smoke test and green live evals. The run history showed that the DELETE of the model deployment succeeded. Still to check on a later pause: that the status check for a 404 works, and how long the network change takes to apply.

**Worst case today:** at 20 thousand tokens a minute Azure OpenAI can take 28.8M tokens a day; all of it as input at 0.825 USD per 1M (Azure Retail Prices API, Sweden Central, gpt-5.4 mini Data Zone input, checked 2026-12-01; output 4.95) is about 24 USD a day, so two days before the pause are several times the budget. Document Intelligence has no capacity ceiling; its hourly call alert and the pause limit it.

**Why a Logic App:** an Automation runbook would do the same, but it is one more service and a script to keep. The Logic App is Microsoft's documented pattern for a budget that stops resources, and it runs within the free actions.

**Cost of the switch:** 0 USD in a normal month. It runs a few built-in actions only when the budget fires; the Logic Apps Consumption plan bills them at 0.000025 USD each after the first 4,000 (Azure Retail Prices API, Sweden Central, checked 2026-12-03). Budgets and action groups are free.

**Ceilings** (starting values): the model capacity is 20 thousand tokens a minute (`openAiCapacity`), the hourly token alert 500,000. A live eval run passed at 20 thousand on 2026-12-03; if a later run is rejected for rate, raise `openAiCapacity`.
