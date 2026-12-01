## ADDED Requirements

### Requirement: Ceilings on the cost of the AI services

The model deployment SHALL have a capacity of at most 20 thousand tokens a minute (a starting value), and the hourly token alert SHALL be 500,000 tokens (ADR-0024).

#### Scenario: The deployed capacity

- **WHEN** the Bicep is deployed with its defaults
- **THEN** the model deployment has capacity 20

### Requirement: A monthly budget

`infra/subscription.bicep` SHALL define one budget for the subscription, monthly, with notifications at 50 %, 80 % and 100 % of the actual cost and at 100 % of the forecast to the owner's action group, and the 100 % actual notification also to the pause action group. No e-mail address SHALL be in the repository.

#### Scenario: The month's cost reaches the amount

- **WHEN** the actual cost reaches 100 % of the budget
- **THEN** the owner is e-mailed and the pause action group is called

### Requirement: A pause switch for the paid AI services

The pause action group SHALL start a Logic App that deletes the model deployment and sets `publicNetworkAccess` of Document Intelligence to `Disabled`, with its own managed identity and two custom roles: one to delete the model deployment on the Azure OpenAI account only, one to change the Document Intelligence account on that account only. It MUST NOT delete a resource group or any data, and running it twice MUST do no harm.

#### Scenario: The pause runs

- **WHEN** the pause action group is called
- **THEN** the model deployment is gone and Document Intelligence refuses calls, and storage, queues and the database are untouched

#### Scenario: The pause runs again

- **WHEN** the model deployment is already deleted
- **THEN** the run ends without an error

### Requirement: Resume with one command

Running the Deploy workflow by hand (workflow_dispatch) SHALL recreate the model deployment and set `publicNetworkAccess` of Document Intelligence back to `Enabled`, and the smoke test SHALL pass. A run that is not started by hand MUST NOT deploy while Document Intelligence is `Disabled`.

#### Scenario: After a pause

- **WHEN** the owner runs the Deploy workflow on `main` by hand
- **THEN** the smoke test passes

#### Scenario: A push to main while paused

- **WHEN** a push to `main` starts the Deploy workflow and `publicNetworkAccess` of Document Intelligence is `Disabled` or the OpenAI account has no model deployment
- **THEN** the deploy job fails with a message naming the cost limit and the resume command, and nothing is deployed
