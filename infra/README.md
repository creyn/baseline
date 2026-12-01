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

**The smoke test's user** is `019ac000-0000-7000-8000-000000000001`, a fictional UUIDv7 that no real user gets (ours carry the time of sign-up, and its time part is 2025-11-26, before any real user). Its blobs hold only synthetic documents.

The deploying identity, the resource group (in Sweden Central; the Bicep allows no other region) and the GitHub `production` environment are made once by the owner; they are not in the Bicep, because the Bicep runs as that identity.

**Alert e-mail.** The address is personal data, so it is not in the repository. Set it as the secret `ALERT_EMAIL` of the GitHub `production` environment: a variable would be printed in the public Actions logs, a secret is masked. The workflow passes it as the secure Bicep parameter `alertEmail` and stops before building the image when it is empty. The thresholds are the parameters `openAiTokensPerHourAlert` and `documentIntelligenceCallsPerHourAlert` (starting values).

**After the first deployment with the alerts**, open both AI resources in the portal (Metrics) and check that `TokenTransaction` (shown as "Processed Inference Tokens") and `TotalCalls` ("Total Calls") show values after an eval run, and that the run stays below the thresholds (ADR-0023). Done 2026-12-01.

Compile and lint without Azure: `az bicep build --file infra/main.bicep`.
