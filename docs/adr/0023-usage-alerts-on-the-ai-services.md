# 23. Usage alerts on the AI services

Date: 2026-11-30

## Status

Accepted (2026-12-01, after the check of the first deployment below). Adds to the alert table in point 7 of the second decision of [ADR-0004](0004-serverless-hosting-and-operations.md). The rest of that ADR stands. Changed by [ADR-0024](0024-a-monthly-cost-limit-with-a-pause-switch.md): a lower hourly token threshold (`openAiTokensPerHourAlert`).

## Context

Document Intelligence and Azure OpenAI bill per use. The extractor and the live evals call them ([ADR-0007](0007-extraction-with-document-intelligence-and-an-llm.md), [ADR-0017](0017-catching-changes-on-the-ai-services.md)). A stuck retry loop, a burst of uploads or a broken workflow can spend money in hours.

The controls so far act late or inside the API only:
- the monthly budget alert ([ADR-0004](0004-serverless-hosting-and-operations.md), [ADR-0013](0013-application-security-baseline.md)) fires after the money is spent;
- the daily limits per user ([ADR-0013](0013-application-security-baseline.md), point 4) do not cover the evals or a bug that bypasses them.

### Considered options

1. **Only the budget alert.** Nothing to add, but the owner learns of a jump when the cost data catches up.
2. **Metric alerts on usage of the two services, checked every 15 minutes over a one-hour window, e-mailed to the owner.** The owner learns within about an hour.

## Decision

We choose option 2.

1. One action group with one e-mail receiver. The address is a secure Bicep parameter without a default, passed by the deployment workflow from the secret `ALERT_EMAIL` of the `production` environment. It is not in the repository (personal data). It is a secret, not a variable, because the repository is public and GitHub prints variables in the Actions logs but masks secrets; it is an address, not a credential, so OIDC stays the only way to sign in (G6). The workflow stops when it is empty, so a deployment never leaves the owner without alerts. Later alerts (the dead-letter and SQL alerts of ADR-0004) use the same action group.
2. Azure OpenAI: metric `TokenTransaction` (processed inference tokens, prompt plus generated), Total over one hour, above 1,000,000 tokens (a starting value).
3. Document Intelligence: metric `TotalCalls`, Total over one hour, above 500 calls (a starting value). It counts calls, not billed pages; whether the polls for a result count too is to check.
4. Both thresholds are Bicep parameters. They are changed after the first real weeks of use.

Facts from Microsoft Learn, supported metrics of `Microsoft.CognitiveServices/accounts` (checked 2026-11-30):
- `TokenTransaction` is "Processed Inference Tokens", Count, Total.
- `TotalCalls` is "Total number of calls", Count, Total. The page says not to use it for Azure OpenAI and does not say it is emitted for kind `FormRecognizer`. It is: the portal shows it for Document Intelligence (checked 2026-12-01, see Consequences).
- The portal shows the display names: "Processed Inference Tokens" and "Total Calls" (checked 2026-12-01).
- Which `evaluationFrequency` values a metric alert allows is not stated: to check. `PT15M` is used.

Facts from the Azure Monitor pricing page (checked 2026-11-30): 10 monitored metric time series a month and 1,000 e-mails a month are free. Two alerts on one series each use 2 of the 10 free series; the two metric alerts ADR-0004 plans would make 4.

## Consequences

- Action groups and metric alerts are global resources. They hold the owner's address and see metric values and resource ids only, never health data, so G2 is not touched.
- The first deployment is checked by hand: both metrics show values after an eval run, and the run stays below the thresholds ([infra/README.md](../../infra/README.md)). Checked 2026-12-01 by the owner: an hour with live evals peaked at about 250,000 tokens and about 140 Document Intelligence calls, so `TotalCalls` is emitted for Document Intelligence and both alerts have headroom.
- A jump in AI usage reaches the owner within about an hour, before the budget alert. A slower leak that stays below the hourly thresholds is left to the budget alert.
- The thresholds are guesses. A normal import or eval run must stay below them; if it does not, raise them in the parameters.
- No new cost within the free units above. These two alerts are not in the table of ADR-0004.
