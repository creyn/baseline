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
- **THEN** the workflow fails before the image is built, with a message naming the secret

#### Scenario: A usage jump

- **WHEN** Azure OpenAI processes more tokens in one hour than `openAiTokensPerHourAlert`
- **THEN** the owner gets an e-mail from the action group

### Requirement: Ceilings on the cost of the AI services

The model deployment's capacity SHALL come from the parameter `openAiCapacity`, and the hourly token alert's threshold from `openAiTokensPerHourAlert`, both with defaults in `infra/main.bicep` (ADR-0024).

#### Scenario: The deployed capacity

- **WHEN** the Bicep is deployed with its defaults
- **THEN** the model deployment has the capacity of `openAiCapacity`

### Requirement: A monthly budget

`infra/subscription.bicep` SHALL define one budget for the subscription, monthly, with its amount from the parameter `budgetAmount`, and these notifications:

- two warnings on the actual cost, below the amount, to the owner's action group;
- the forecast at the full amount, to the owner's action group;
- the actual cost at the full amount, to the owner's action group and the pause action group.

No e-mail address SHALL be in the repository.

#### Scenario: The month's cost reaches the amount

- **WHEN** the actual cost reaches the budget amount
- **THEN** the owner is e-mailed and the pause action group is called

#### Scenario: The forecast reaches the amount

- **WHEN** the forecast cost reaches the budget amount and the actual cost does not
- **THEN** the owner is e-mailed and the pause action group is not called

### Requirement: A pause switch for the paid AI services

The pause action group SHALL start a Logic App that deletes the model deployment and sets `publicNetworkAccess` of Document Intelligence to `Disabled`, with its own managed identity and two custom roles: one to delete the model deployment on the Azure OpenAI account only, one to change the Document Intelligence account on that account only. It MUST NOT delete a resource group or any data, and running it twice MUST do no harm.

#### Scenario: The pause runs

- **WHEN** the pause action group is called
- **THEN** the model deployment is gone and Document Intelligence refuses calls, and storage, queues and the database are untouched

#### Scenario: The pause runs again

- **WHEN** the model deployment is already deleted
- **THEN** the run ends without an error

### Requirement: Resume with one command

Running the Deploy workflow by hand (workflow_dispatch) SHALL recreate the model deployment and set `publicNetworkAccess` of Document Intelligence back to `Enabled`, and the smoke test SHALL pass. A run that is not started by hand MUST NOT deploy while Document Intelligence is `Disabled` or the Azure OpenAI account has no model deployment.

#### Scenario: After a pause

- **WHEN** the owner runs the Deploy workflow on `main` by hand
- **THEN** the smoke test passes

#### Scenario: A push to main while paused

- **WHEN** a push to `main` starts the Deploy workflow and `publicNetworkAccess` of Document Intelligence is `Disabled` or the OpenAI account has no model deployment
- **THEN** the deploy job fails with a message naming the cost limit and the resume command, and nothing is deployed
