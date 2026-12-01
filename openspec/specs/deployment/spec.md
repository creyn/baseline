# deployment

## Purpose

Baseline's resources on Azure, how they are deployed, and how a deployment is checked.

## Requirements

### Requirement: Infrastructure as code in one group

Every Azure resource of Baseline SHALL be defined in `infra/main.bicep` and deployed at resource-group scope to the production group. Local authentication MUST be off on Storage, Service Bus, the AI services and Application Insights.

#### Scenario: A key is not accepted

- **WHEN** anyone calls Storage, Service Bus, Document Intelligence or Azure OpenAI with a key or a shared access signature
- **THEN** the call is refused, because only Microsoft Entra ID is accepted

#### Scenario: The model version is pinned in code

- **WHEN** the Bicep is deployed
- **THEN** the model deployment has `versionUpgradeOption` `OnceCurrentVersionExpired`

### Requirement: Least privilege per identity

Each caller SHALL have its own managed identity with roles only on the containers, queues and services it uses, as listed in the [design](../../changes/archive/2026-11-27-add-extractor-deployment/design.md). The smoke test's identity MUST NOT read or write blobs outside the test user's path.

#### Scenario: The smoke identity and a real user's data

- **WHEN** the smoke identity reads `text/{another user}/...`
- **THEN** the read is refused

### Requirement: The extractor scales on its queue

The extractor SHALL run as a Container App with no ingress, from 0 to 1 replica, scaled on the length of the `extract` queue with its managed identity.

#### Scenario: Idle

- **WHEN** the `extract` queue stays empty
- **THEN** the extractor scales to zero

### Requirement: Every deployment is smoke tested

After each deployment, a synthetic document SHALL go through the deployed extractor as the test user, and the deployment fails unless a valid `text` blob with at least one result appears within 10 minutes.

#### Scenario: A missing role

- **WHEN** the extractor cannot read `clean` after a deployment
- **THEN** no `text` blob appears and the workflow fails

### Requirement: Usage of the AI services is alerted

The deployment SHALL create metric alerts that e-mail the owner when Azure OpenAI tokens or Document Intelligence calls in one hour exceed their thresholds (ADR-0023). The address SHALL come from the `ALERT_EMAIL` secret of the `production` environment, never from the repository, and SHALL NOT appear in logs or in the deployment history.

#### Scenario: No address set

- **WHEN** a deployment starts and `ALERT_EMAIL` is empty
- **THEN** the workflow fails before the image is built, with a message naming the variable

#### Scenario: A usage jump

- **WHEN** Azure OpenAI processes more tokens in one hour than `openAiTokensPerHourAlert`
- **THEN** the owner gets an e-mail from the action group
