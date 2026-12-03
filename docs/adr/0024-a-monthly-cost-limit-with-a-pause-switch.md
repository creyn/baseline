# 24. A monthly cost limit with a pause switch

Date: 2026-12-01

## Status

Accepted (2026-12-03). Replaces the cost alert of [ADR-0004](0004-serverless-hosting-and-operations.md) (the budget line of the alert table in point 7 of the second decision): the budget covers the whole subscription and, when it is spent, pauses the services that bill per call or per token. Extends [ADR-0019](0019-deployment-with-bicep-and-a-smoke-test.md): the few resources that need rights at subscription scope are deployed by the owner, outside the Deploy workflow. The rest of both stands.

## Context

The owner decided on 2026-11-29 that the Azure cost of Baseline stays at about a fixed monthly amount, and that the services that bill per call or per token pause when it is spent. ADR-0004 has a budget that only sends e-mail. Facts that shape the decision (Microsoft Learn, checked 2026-12-01):
- Pay-As-You-Go has no hard cap, and a budget does nothing to resources: "Resources aren't affected, and your consumption isn't stopped".
- "Cost and usage data is typically available within 8-24 hours and budgets are evaluated against these costs every 24 hours." A budget alone reacts days late.
- A budget can call action groups, and an action group can start automation. Microsoft documents this pattern for stopping resources.
- Creating a custom role or a budget at subscription scope needs rights that the deploying identity of ADR-0019 does not have, and must not get.
- Idle parts of the system cost about 0 ([ADR-0004](0004-serverless-hosting-and-operations.md)). The cost that can grow fast comes from the services that bill per call or per token ([use-cases.md](../use-cases.md)); the rest costs little even when busy, and stopping it would stop the whole system.

### Considered options

**The limit:**
1. **A budget with e-mail only** (ADR-0004 today). The owner must act, and may be away for days.
2. **A budget that starts an automated switch pausing the services that bill per call or per token.** The switch stops what bills and keeps all data.
3. **Delete or scale down the whole resource group.** A bug in the switch could delete data. Rejected: neither the switch nor the deploying identity may be able to delete data.

**Where it is deployed:**
1. **Everything in the Deploy workflow.** The deploying identity would need rights on the subscription. Rejected (ADR-0019).
2. **The switch in the Deploy workflow; the budget and the switch's roles in a separate subscription-scope deployment run by the owner.** The deploying identity stays as it is.

Scores on [decision-criteria.md](../decision-criteria.md); the other criteria barely differ:

| The limit | K1 simple, self-healing (40) | K2 cost (20) | K4 practice (15) |
|---|---|---|---|
| 1. E-mail only | 2: depends on the owner | 5 | 3 |
| 2. Automated switch | 4: one small switch, one deliberate resume | 5 | 4: Microsoft's pattern |

## Decision

Option 2 for the limit, option 2 for the place.

1. **Three layers.** Where a service offers a capacity ceiling, it bounds what the service can spend while cost data is late. The usage alerts of [ADR-0023](0023-usage-alerts-on-the-ai-services.md) warn the owner within about an hour. A monthly budget on the whole subscription warns the owner before the amount and calls the pause switch at the amount.
2. **The switch pauses every service that bills per call or per token, and never deletes data.** Such a service joins the switch, and gets a usage alert of ADR-0023, when it is added. Running the switch twice does no harm.
3. **Least privilege.** The switch runs as its own managed identity, with custom roles that allow only the pause, each on its one resource. No keys (G6). It sees resource ids and the alert payload only, never health data (G2).
4. **Resume is a deliberate act.** The owner runs the Deploy workflow by hand; it restores what the switch paused, and the smoke test proves the services work. A routine deployment does not undo a pause.
5. **Subscription-scope resources are deployed by the owner.** The budget and the switch's custom roles are deployed apart from the Deploy workflow, by the owner, when they change. The runbook is in [infra/README.md](../../infra/README.md).

## Consequences

- **The limit is soft.** Cost data is late and the budget is evaluated once a day, so the pause can come days after the money is spent. The budget amount is not a cap. A service without a capacity ceiling is bounded only by its alert and the pause. The hourly alerts are the fast warning.
- While paused, imports fail and wait for Retry ([ADR-0005](0005-asynchronous-import-pipeline.md), [ADR-0016](0016-retry-replaces-a-failed-version.md)), and the weekly live evals fail. Both are expected.
- The owner has one more manual step: the subscription-scope deployment.
- A new service that bills per call or per token needs its pause in the switch, with a role in the subscription-scope deployment, its resume and paused-state check in the Deploy workflow, and a usage alert.
