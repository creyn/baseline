# 24. A monthly cost limit with a pause switch

Date: 2026-12-01

## Status

Accepted (2026-12-03, after the test of the switch below). Replaces the budget line of the alert table in point 7 of the second decision of [ADR-0004](0004-serverless-hosting-and-operations.md) (a Cost Management budget made by hand). The rest of ADR-0004 and [ADR-0023](0023-usage-alerts-on-the-ai-services.md) stand; this ADR lowers the hourly token threshold of ADR-0023 (`openAiTokensPerHourAlert`) and the model capacity set in the first deployment (`openAiCapacity`, [design of add-extractor-deployment](../../openspec/changes/archive/2026-11-27-add-extractor-deployment/design.md)).

## Context

The owner decided on 2026-11-29 that the Azure cost of Baseline stays at about a fixed monthly amount (`budgetAmount`). Pay-As-You-Go has no hard cap. Two things work against a limit:
- "Cost and usage data is typically available within 8-24 hours and budgets are evaluated against these costs every 24 hours", and e-mails "are normally sent within an hour of the evaluation" (Microsoft Learn, checked 2026-12-01).
- A budget does nothing to resources: "Resources aren't affected, and your consumption isn't stopped" (checked 2026-12-01).

What bills per use is Azure OpenAI (tokens) and Document Intelligence (pages). Everything else idles at about 0 ([use-cases.md](../use-cases.md)). The budget of ADR-0004 was made by hand in the portal, not in the repository.

Facts checked on Microsoft Learn on 2026-12-01:
- A budget (`Microsoft.Consumption/budgets`) has up to five notifications, each with a percent threshold, `Actual` or `Forecasted`, and action groups (`contactGroups`, at subscription or resource group scope). At subscription scope it needs at least one contact e-mail or one contact group. The start date is the first of a month; a start in the past must be within the current month. The latest API version is 2026-06-01 (CI builds the budget with 2024-08-01 and its warning check passes; whether the Bicep types know 2026-06-01 stays to check).
- The currency of a budget at subscription scope is not stated. Checked on the deployed budget (2026-12-03): the portal shows the amount in EUR, the subscription's billing currency.
- A Container App's `maxReplicas` has a documented minimum of 1, so "zero replicas" cannot stop the extractor. A stop action for Container Apps is not documented (to check). Its cost is about 0 anyway; the AI services are what bills.
- A custom role needs `Microsoft.Authorization/roleDefinitions/write`. Owner and User Access Administrator have it; Role Based Access Control Administrator (the deploying identity, [ADR-0019](0019-deployment-with-bicep-and-a-smoke-test.md)) and Contributor do not.
- Action groups support a Logic App action. Microsoft documents the pattern budget, action group, Logic App or runbook that stops resources (the cost-management budget scenario page).
- Logic Apps Consumption: the pricing page shows "First 4,000 actions free"; its prices could not be read on 2026-12-01, so they were taken from the Azure Retail Prices API on 2026-12-03 (decision point 6). It bills per action run.
- The HTTP action of a Logic App signs in to Azure Resource Manager with `"authentication": { "type": "ManagedServiceIdentity", "audience": "https://management.azure.com/" }`, using the system-assigned identity (Microsoft Learn, secure a logic app, 2026-10-20). For a user-assigned identity the pages conflict, so the system-assigned one is used.

### Considered options

**The ceiling in the services:**
1. **Keep the capacity of the first deployment.** It was chosen to fit the Data Zone quota, not the cost; at that capacity the daily token ceiling is far above the monthly amount.
2. **Lower `openAiCapacity` to at least one extraction request a minute, with headroom** (the tokens per request are in [use-cases.md](../use-cases.md)). The live evals send documents one after another ([evals/extraction/live.py](../../evals/extraction/live.py)), so a capacity below one request would reject it. Checked by a live eval run after the deployment.

**The limit itself:**
1. **A budget with e-mail only.** The owner must act. Nobody may be near a phone for two days.
2. **A budget, then a switch that pauses the paid services.** A Logic App deletes the model deployment and closes the network of Document Intelligence. Data stays. The Microsoft pattern.
3. **A budget, then an Automation runbook.** The same, with an extra service and a PowerShell script to keep.
4. **Delete or scale down the whole resource group.** A bug in the switch could delete data (G5 is about deletion on purpose, not by accident). Rejected: the deploying identity and the switch must never be able to.

**Where the pause is built:**
1. **Everything in `main.bicep`.** The deploying identity cannot create the custom role, and the budget is at subscription scope. Widening that identity (Owner on the subscription) is rejected.
2. **`main.bicep` for the Logic App and the action group, and a new `infra/subscription.bicep` for two custom roles, their assignments and the budget**, run once by the owner. The deploying identity stays as it is.

Scores on [decision-criteria.md](../decision-criteria.md); the other criteria barely differ:

| The limit | K1 simple, self-healing (40) | K2 cost (20) | K4 practice (15) |
|---|---|---|---|
| 1. E-mail only | 2: depends on the owner | 5 | 3 |
| 2. Logic App | 4: one small workflow, one command to resume | 5: inside the free actions | 4: Microsoft's pattern |
| 3. Runbook | 3: one more service and script | 4 | 3 |

## Decision

Option 2 for the ceiling, option 2 for the limit, option 2 for the place.

1. **Ceilings.** `openAiCapacity` is lowered to at least one extraction request a minute, with headroom. `openAiTokensPerHourAlert` is lowered below what the capacity allows in one hour and above the hourly peak of the live evals (measured 2026-12-01, [ADR-0023](0023-usage-alerts-on-the-ai-services.md)). Container Apps stay at 0 to 1 replicas. The values are the defaults of these parameters in [infra/main.bicep](../../infra/main.bicep).
2. **One budget for the whole subscription**, `budget-baseline`, monthly, with its amount in the parameter `budgetAmount` of [infra/subscription.bicep](../../infra/subscription.bicep). Four notifications (the provider's limit is five), with thresholds set in that file:
   - two warnings on the actual cost, below the amount: e-mail through `ag-baseline-owner` ([ADR-0023](0023-usage-alerts-on-the-ai-services.md); the address is not in the repository);
   - the full amount, actual cost: `ag-baseline-owner` and the pause action group;
   - the full amount, forecast: `ag-baseline-owner`.

   It replaces the budget made by hand. The owner deletes the old one in the portal.
3. **The pause switch.** Action group `ag-baseline-pause` calls the Logic App `la-baseline-pause` (Consumption, system-assigned identity). Its workflow, after an HTTP request trigger:
   1. DELETE the Azure OpenAI model deployment;
   2. PATCH `publicNetworkAccess` of the Document Intelligence account to `Disabled` (it has no deployment to delete, and bills per page).

   Both are calls to Azure Resource Manager with the identity, with `DisableAsyncPattern` so that no operation URL outside the accounts is polled. The second step runs whatever the first did. The first counts as done when it succeeded (2xx) or answered 404 ("already paused"), so a second run is harmless. The run fails if the second step fails or the first fails otherwise. The switch deletes no resource group, no storage, no queue, no data. Closing Document Intelligence also stops the live evals, which use the same services.
4. **Where it lives.**
   - [infra/main.bicep](../../infra/main.bicep), deployed by the Deploy workflow with the unchanged identity: `la-baseline-pause`, `ag-baseline-pause`, and the new defaults. The trigger URL (with its signature) is read by `listCallbackUrl` at deployment and goes only into the action group; never to an output, a log or the repository.
   - [infra/subscription.bicep](../../infra/subscription.bicep), run by the owner once after that deployment and again only when it changes: two custom roles, assignable at the production group only: "Baseline AI pause model" (`Microsoft.CognitiveServices/accounts/deployments/read` and `.../deployments/delete`), assigned to the Logic App's identity on the Azure OpenAI account only, and "Baseline AI pause network" (`.../accounts/read` and `.../accounts/write`), assigned on the Document Intelligence account only ([infra/pause-roles.bicep](../../infra/pause-roles.bicep)); and the budget.
   - CI builds both files with the same warning check.
5. **Resume with one command, on purpose.** Running the Deploy workflow by hand (workflow_dispatch on `main`) recreates the model deployment and sets `publicNetworkAccess` back to `Enabled`, because `main.bicep` declares both. The smoke test then proves it works. A routine deployment must not undo a pause: the deploy job reads `publicNetworkAccess` of Document Intelligence after the sign-in, and when it is `Disabled` and the event is not workflow_dispatch, it fails with a message and deploys nothing. The deploying identity can read the account.
   - Whether a threshold notifies once per period or on every daily evaluation is not stated: "Budget alerts are generated automatically whenever the budget alert conditions are met" (Microsoft Learn, checked 2026-12-03). To check when a threshold is first crossed. If on every evaluation, the budget pauses again the next day after a resume. If once per period, nothing pauses again until the next month, and only the hourly alert protects. In both cases a resume within the month should raise `budgetAmount` first (in `subscription.bicep`, run by the owner), or wait for the next month.
   - The Monday live evals fail while paused; that is expected.
6. **Cost of the switch.** The Logic App runs only when the budget fires: a few built-in actions a run. The Consumption plan bills built-in actions at 0.000025 USD each after the first 4,000 (Azure Retail Prices API, Sweden Central, checked 2026-12-03), so the switch costs 0 USD in a normal month. Action groups and budgets are free ([ADR-0023](0023-usage-alerts-on-the-ai-services.md)). The Logic App therefore adds nothing to the cost table in [use-cases.md](../use-cases.md).
7. **G6 and G2.** No keys: the switch signs in with a managed identity, and the owner's address is not in the repository. The Logic App is in Sweden Central and sees resource ids and the alert payload only, never health data.

## Consequences

- **The limit is soft.** Cost data is 8 to 24 hours late, a budget is evaluated every 24 hours, and the notification comes within about an hour after. The pause can therefore act up to about two days after the money is spent.
- **Worst case, stated plainly.** Azure OpenAI can process `openAiCapacity` × 1,000 × 1,440 tokens a day. At 0.825 USD per 1M input tokens (Azure Retail Prices API, Sweden Central, gpt-5.4 mini Data Zone input, checked 2026-12-01; output is 4.95), two days of that, before the pause acts, is the cost to compare with `budgetAmount`. With the defaults it is several times the amount (today's numbers are in [infra/README.md](../../infra/README.md)). The cap is the ceiling and the speed of the pause, not the amount. The hourly token alert warns within about an hour and is the fast control; the budget is the slow one.
- Document Intelligence has no capacity ceiling here. Its hourly call alert (`documentIntelligenceCallsPerHourAlert`, [ADR-0023](0023-usage-alerts-on-the-ai-services.md)) and the pause are what limit it.
- While paused, imports do not wait. The extractor still takes each message from its queue, its calls to the AI services fail, and after the retries the version ends as `Failed`, `Failed (timeout)` or in the dead-letter queue ([ADR-0005](0005-asynchronous-import-pipeline.md), points 6 and 7). After the resume the user presses Retry ([ADR-0016](0016-retry-replaces-a-failed-version.md)). The dead-letter alert of ADR-0004 will report the dead letters once it is built.
- A push to `main` while paused (Document Intelligence `Disabled` or no model deployment, so a half-done pause counts too) fails the deploy job on purpose, so the pause stays until the owner resumes.
- The provider `Microsoft.Logic` must be registered on the subscription by the owner before the merge; the deploying identity cannot register providers, and without it the next deployment fails.
- One more step for the owner: `subscription.bicep` is run by hand, because creating a role and a subscription budget needs rights the deploying identity must not have ([ADR-0019](0019-deployment-with-bicep-and-a-smoke-test.md)).
- The budget made by hand in the portal must be deleted by hand, or two budgets run side by side.
- Checked with the first deployment (2026-12-03): the budget is in EUR. The owner tested the switch with Test action group; a live eval run right after it failed with HTTP errors from Document Intelligence, so the identity signs in and the PATCH of `publicNetworkAccess` is accepted. A Deploy run by hand resumed the services, its smoke test passed, and a live eval run passed at the default `openAiCapacity`. Still to check: that the DELETE of the model deployment succeeded (in the run history of `la-baseline-pause`; the second step runs whatever the first did, so the failed evals do not prove it), how long the network change takes to apply, the 404 condition (on the next run of a pause), and whether a threshold notifies once per period. The switch is tested by hand ([infra/README.md](../../infra/README.md)).
- A live eval run passed with the default `openAiCapacity` on 2026-12-03. If a run is rejected for rate, raise the parameter.
