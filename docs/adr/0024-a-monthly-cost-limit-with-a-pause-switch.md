# 24. A monthly cost limit with a pause switch

Date: 2026-12-01

## Status

Accepted (2026-12-03, after a test of the switch). Replaces the cost alert of [ADR-0004](0004-serverless-hosting-and-operations.md) (the budget line of the alert table in point 7 of the second decision): the budget covers the whole subscription and, when it is spent, pauses the paid AI services. Extends [ADR-0019](0019-deployment-with-bicep-and-a-smoke-test.md): the few resources that need rights at subscription scope are deployed by the owner, outside the Deploy workflow. The rest of both stands.

## Context

The owner decided on 2026-11-29 that the Azure cost of Baseline stays at about a fixed monthly amount, and that the AI services pause when it is spent. ADR-0004 has a budget that only sends e-mail. Facts that shape the decision (Microsoft Learn, checked 2026-12-01):
- Pay-As-You-Go has no hard cap, and a budget does nothing to resources: "Resources aren't affected, and your consumption isn't stopped".
- "Cost and usage data is typically available within 8-24 hours and budgets are evaluated against these costs every 24 hours." A budget alone reacts days late.
- A budget can call action groups, and an action group can start a Logic App. Microsoft documents this pattern for stopping resources.
- Creating a custom role or a budget at subscription scope needs rights that the deploying identity of ADR-0019 does not have, and must not get.
- A Container App cannot be scaled to zero maximum replicas. It costs about 0 when idle; what bills per use is Azure OpenAI and Document Intelligence ([use-cases.md](../use-cases.md)).

### Considered options

**The limit:**
1. **A budget with e-mail only** (ADR-0004 today). The owner must act, and may be away for days.
2. **A budget that starts a switch pausing the paid AI services.** A Logic App removes what bills and keeps all data. Microsoft's pattern.
3. **The same with an Automation runbook.** One more service and a script to keep.
4. **Delete or scale down the whole resource group.** A bug in the switch could delete data. Rejected: neither the switch nor the deploying identity may be able to delete data.

**Where it is deployed:**
1. **Everything in the Deploy workflow.** The deploying identity would need rights on the subscription. Rejected (ADR-0019).
2. **The switch in the Deploy workflow; the budget and the switch's roles in a separate subscription-scope deployment run by the owner.** The deploying identity stays as it is.

Scores on [decision-criteria.md](../decision-criteria.md); the other criteria barely differ:

| The limit | K1 simple, self-healing (40) | K2 cost (20) | K4 practice (15) |
|---|---|---|---|
| 1. E-mail only | 2: depends on the owner | 5 | 3 |
| 2. Logic App | 4: one small workflow, one command to resume | 5: within the free actions | 4: Microsoft's pattern |
| 3. Runbook | 3: one more service and script | 4 | 3 |

## Decision

Option 2 for the limit, option 2 for the place.

1. **Three layers.** A ceiling on the model's capacity bounds how much Azure OpenAI can spend while cost data is late; Document Intelligence has no such ceiling. The hourly usage alerts of [ADR-0023](0023-usage-alerts-on-the-ai-services.md) warn the owner within about an hour. A monthly budget on the whole subscription warns the owner before the amount and calls the pause switch at the amount. The switch pauses the paid AI services.
2. **The switch pauses, it never deletes data.** It removes the Azure OpenAI model deployment and closes the network of Document Intelligence. Storage, queues, the database and the resource group stay. Running it twice does no harm.
3. **Least privilege.** The switch runs as its own managed identity, with custom roles that allow only these two operations (and reading the account), each on its one account. No keys (G6). It sees resource ids and the alert payload only, never health data (G2).
4. **Resume is a deliberate act.** The owner runs the Deploy workflow by hand; it recreates what the switch removed, and the smoke test proves the services work. A routine deployment does not undo a pause: while the services are paused, the Deploy workflow started by a push fails and deploys nothing.
5. **Subscription-scope resources are deployed by the owner.** The budget and the switch's custom roles live in a separate file that the owner runs when it changes. The runbook is in [infra/README.md](../../infra/README.md).

## Consequences

- **The limit is soft.** Cost data is up to a day late and the budget is evaluated once a day, so the pause can come about two days after the money is spent. The budget amount is not a cap: two days at the model's full capacity can cost several times the amount, and Document Intelligence is bounded only by its alert and the pause. The hourly alerts are the fast warning. Today's numbers are in [infra/README.md](../../infra/README.md).
- While paused, imports fail and wait for Retry ([ADR-0005](0005-asynchronous-import-pipeline.md), [ADR-0016](0016-retry-replaces-a-failed-version.md)), and the weekly live evals fail. Both are expected.
- The owner has one more manual step: the subscription-scope deployment, and deleting the budget made by hand in the portal.
- Whether a budget threshold notifies once per month or on every daily evaluation is not documented (Microsoft Learn, checked 2026-12-03). It decides whether a resume within the month is paused again the next day. To check when a threshold is first crossed; until then, a resume within the month raises the budget first or waits for the next month.
- Checked on 2026-12-03: the owner triggered the switch, it removed the model deployment and closed Document Intelligence, and a resume by hand brought back a green smoke test and green live evals.
