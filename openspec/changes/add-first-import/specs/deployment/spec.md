## ADDED Requirements

### Requirement: The database

The deployment SHALL create one Azure SQL serverless database under the free offer, on a logical server that accepts Entra authentication only, in the production group's region. The migration job's identity SHALL be the server's Entra admin; the migration job SHALL create the other database users from their identities' ids, without a Microsoft Graph permission. The job SHALL run the EF Core bundle, then create the database users, in one container of a second image built from the API's Dockerfile; the API's image SHALL NOT contain the bundle. The job is a Container Apps job; the Deploy workflow SHALL update the API's image only after the job succeeded.

#### Scenario: A password login

- **WHEN** anyone connects to the SQL server with a SQL login and password
- **THEN** the connection is refused

#### Scenario: A failed migration

- **WHEN** the migration job fails
- **THEN** the Deploy workflow stops and the API keeps its previous image

### Requirement: Key Vault for the sign-in

The deployment SHALL create a Key Vault with RBAC and purge protection, holding the sign-in certificate and the key that wraps the session keys. Only the API's identity SHALL read them. The SQL server and the Key Vault SHALL have `CanNotDelete` locks.

#### Scenario: The checker reads the certificate

- **WHEN** the checker's identity asks Key Vault for the certificate
- **THEN** the call is refused

### Requirement: The API and the checker scale to zero

The API SHALL scale on HTTP requests and on the length of `status`, and once a day on a cron rule; the checker SHALL scale on the length of `check`. Each SHALL have at most one replica.

#### Scenario: A status event while the API sleeps

- **WHEN** a message arrives on `status` and the API has no replica
- **THEN** a replica starts and receives it

### Requirement: Alerts for the import path

The deployment SHALL alert the owner by e-mail on a message in any dead-letter queue, on the SQL free allowance above 80%, and through one log alert on the events `AccountDeleted`, `ConsentDeclined`, `CertificateExpiring` and `VersionFailed` ([ADR-0004](../../../../../docs/adr/0004-serverless-hosting-and-operations.md), point 7).

#### Scenario: A dead-lettered status event

- **WHEN** a message lands in the dead-letter queue of `status`
- **THEN** the owner gets an e-mail

### Requirement: The API and the checker are smoke tested

The smoke test SHALL keep its extractor step ([ADR-0019](../../../../../docs/adr/0019-deployment-with-bicep-and-a-smoke-test.md), point 6) and add two steps. The checker step SHALL write a ZIP of one blank page, built in the test, to `incoming` for the test user, send `CheckRequested`, and fail unless the ZIP reaches `clean` and leaves `incoming` within its timeout. The API step SHALL call `GET /api/health` and check the answer and the security headers.

#### Scenario: A checker without its role

- **WHEN** the checker's identity cannot read `incoming`
- **THEN** the smoke test fails and the workflow fails

#### Scenario: Missing headers

- **WHEN** the new revision answers without a Content Security Policy
- **THEN** the smoke test fails and the workflow fails

## MODIFIED Requirements

### Requirement: Least privilege per identity

Each caller SHALL have its own managed identity with roles only on the containers, queues and services it uses, as listed in the [design of add-extractor-deployment](../../../archive/2026-11-27-add-extractor-deployment/design.md) and below. The smoke test's identity MUST NOT read or write blobs outside the test user's path.

- **API:** write and delete on `incoming`; read and delete on `text`; delete only on `clean`; send on `check`; Data Owner on `status` (to receive, and for its scale rule, as for the extractor); read and write on `keys`; the Key Vault roles; Monitoring Metrics Publisher on Application Insights; its database user.
- **Sweeper** (a second identity of the API app): its database user only, in the role `sweeper`; send on `check` and `extract`.
- **Checker:** read and delete on `incoming`; read and write on `clean`; Data Owner on `check`; send on `extract` and `status`; Monitoring Metrics Publisher on Application Insights.
- **Migration job:** the SQL server's Entra admin; nothing else.
- **Smoke test:** in addition, write on `incoming` and read on `clean` under the test user's path, and send on `check` (a queue role has no path condition).

None of these identities SHALL have a role on Document Intelligence or Azure OpenAI.

#### Scenario: The smoke identity and a real user's data

- **WHEN** the smoke identity reads `text/{another user}/...`
- **THEN** the read is refused

#### Scenario: The API reads a clean page

- **WHEN** the API's identity reads a blob in `clean`
- **THEN** the call is refused, because the page image is a later change; it may only delete there
