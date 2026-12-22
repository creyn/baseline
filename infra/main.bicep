// Baseline on Azure, resource-group scope (ADR-0004, ADR-0019). Deployed by .github/workflows/deploy.yml.
// It holds the extractor, the API with its SQL database, Key Vault and migration job; the checker comes with its change.
// No keys: every service signs in with Microsoft Entra ID, and local auth is off where Azure allows it.
targetScope = 'resourceGroup'

@description('Region. Only Sweden Central: the model deployment is DataZoneStandard, whose data zone follows the region, so another region could move processing out of the EU (G2, ADR-0004).')
@allowed(['swedencentral'])
param location string = 'swedencentral'

@description('The extractor image, e.g. ghcr.io/creyn/baseline-extractor:<git sha>.')
param extractorImage string

@description('The API image, e.g. ghcr.io/creyn/baseline-api:<git sha>. The workflow passes the API\'s current image, so a deployment never changes it; it updates the image after the migration job succeeded. On the first deployment it passes the new one.')
param apiImage string

@description('The migration job image (the API Dockerfile, target migrate), e.g. ghcr.io/creyn/baseline-migrate:<git sha>.')
param migrateImage string

@description('GitHub repository subject prefix for OIDC, in the immutable-id form GitHub sends, e.g. repo:owner@123/baseline@456.')
param githubSubjectPrefix string

@description('Azure OpenAI deployment capacity in thousands of tokens per minute. A ceiling on cost (ADR-0024): one extraction request is about 11,000 tokens and the live evals send them one after another. A starting value, checked by a live eval run after the deployment.')
param openAiCapacity int = 20

@description('The model and its pinned version (ADR-0007, ADR-0017).')
param openAiModel string = 'gpt-5.4-mini'
param openAiModelVersion string = '2026-03-17'

@description('The fixed test user of the smoke test (a UUIDv7, fictional).')
param smokeUserId string = '019ac000-0000-7000-8000-000000000001'

@description('Where the usage alerts are e-mailed (ADR-0023). A personal address: not in the repository, and secure so that the deployment history does not show it. The workflow passes it from the secret ALERT_EMAIL of the production environment.')
@minLength(3)
@secure()
param alertEmail string

@description('Azure OpenAI tokens (prompt plus generated) in one hour above which the owner is e-mailed. A starting value (ADR-0023), lowered by ADR-0024: at 20,000 tokens a minute one hour cannot take more than 1.2 million.')
param openAiTokensPerHourAlert int = 500000

@description('Document Intelligence calls in one hour above which the owner is e-mailed. A starting value (ADR-0023).')
param documentIntelligenceCallsPerHourAlert int = 500

var suffix = substring(uniqueString(resourceGroup().id), 0, 6)
var name = 'baseline'

// ------------------------------------------------------------------ identities
resource extractorId 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${name}-extractor'
  location: location
}

// The API app has two identities. The sweeper's has a database user in the role "sweeper" and no table rights (ADR-0010, point 6).
resource apiId 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${name}-api'
  location: location
}

resource sweeperId 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${name}-sweeper'
  location: location
}

// The SQL server's Entra admin, and nothing else: it runs the migrations and makes the other database users.
resource migrateId 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${name}-migrate'
  location: location
}

resource evalsId 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${name}-evals'
  location: location
}

resource evalsFederation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: evalsId
  name: 'github-evals'
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: '${githubSubjectPrefix}:environment:evals'
    audiences: ['api://AzureADTokenExchange']
  }
}

resource smokeId 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${name}-smoke'
  location: location
}

resource smokeFederation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: smokeId
  name: 'github-production'
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: '${githubSubjectPrefix}:environment:production'
    audiences: ['api://AzureADTokenExchange']
  }
}

// ------------------------------------------------------------------ monitoring
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-${name}-${suffix}'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-${name}-${suffix}'
  location: location
  kind: 'other'
  properties: {
    Application_Type: 'other'
    WorkspaceResourceId: logs.id
    DisableLocalAuth: true // telemetry is sent with Entra ID (Monitoring Metrics Publisher below)
  }
}

// ------------------------------------------------------------------ storage (ADR-0005: one container per stage)
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'st${name}${suffix}'
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    allowSharedKeyAccess: false
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource blobs 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

resource incoming 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'incoming'
}

resource clean 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'clean'
}

resource text 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'text'
}

// The API's Data Protection keys (the session cookie), wrapped by a key in Key Vault.
resource keys 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'keys'
}

resource lifecycle 'Microsoft.Storage/storageAccounts/managementPolicies@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    policy: {
      rules: [
        {
          name: 'incoming-leftovers' // ADR-0005: the checker deletes incoming; leftovers go after a day
          enabled: true
          type: 'Lifecycle'
          definition: {
            filters: { blobTypes: ['blockBlob'], prefixMatch: ['incoming/'] }
            actions: { baseBlob: { delete: { daysAfterModificationGreaterThan: 1 } } }
          }
        }
      ]
    }
  }
}

// ------------------------------------------------------------------ Service Bus (ADR-0005: three queues)
resource bus 'Microsoft.ServiceBus/namespaces@2024-01-01' = {
  name: 'sb-${name}-${suffix}'
  location: location
  sku: { name: 'Basic', tier: 'Basic' }
  properties: {
    disableLocalAuth: true
    minimumTlsVersion: '1.2'
  }
}

var queueProperties = {
  lockDuration: 'PT5M' // the maximum; receivers renew it while they work (ADR-0005, point 6)
  maxDeliveryCount: 10 // above the 5 tries of the services, so a crash on the last try dead-letters
  defaultMessageTimeToLive: 'P14D'
}

resource checkQueue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  parent: bus
  name: 'check'
  properties: union(queueProperties, { deadLetteringOnMessageExpiration: true })
}

resource extractQueue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  parent: bus
  name: 'extract'
  properties: union(queueProperties, { deadLetteringOnMessageExpiration: true })
}

// An expired status event is not dead-lettered: the API's sweeper recovers a version whose event was lost
// (ADR-0005, point 7), and the smoke test's Extracted events, which no API reads yet, must not raise the
// dead-letter alert of ADR-0004.
resource statusQueue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  parent: bus
  name: 'status'
  properties: union(queueProperties, { deadLetteringOnMessageExpiration: false })
}

// ------------------------------------------------------------------ SQL (ADR-0004, ADR-0010; openspec add-first-import, design "SQL")
// Entra authentication only: no SQL login and no password exist. The migration job's identity is the Entra admin;
// the migration job makes the other database users from the client ids of their identities. API version 2025-01-01,
// the newest non-preview one with `useFreeLimit` (checked 2026-12-22, Microsoft Learn, templates reference).
resource sql 'Microsoft.Sql/servers@2025-01-01' = {
  name: 'sql-${name}-${suffix}'
  location: location
  properties: {
    // No administratorLogin and no administratorPassword. To check on the first deployment that the creation
    // accepts that: the template reference of Microsoft Learn does not say.
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Enabled' // the boundary is Entra-only sign-in and the database users (design, "The firewall")
    administrators: {
      administratorType: 'ActiveDirectory'
      principalType: 'Application'
      login: migrateId.name
      sid: migrateId.properties.clientId // to check: Microsoft documents the application (client) id for an application admin, not the object id
      tenantId: tenant().tenantId
      azureADOnlyAuthentication: true
    }
  }
}

// "Allow Azure services": Container Apps without a virtual network have no fixed address (design, "The firewall").
resource sqlAzureServices 'Microsoft.Sql/servers/firewallRules@2025-01-01' = {
  parent: sql
  name: 'AllowAllWindowsAzureIps'
  properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
}

// The free offer (checked 2026-12-22, Microsoft Learn, "Deploy Azure SQL Database for free"): 100,000 vCore
// seconds, 32 GB of data and 32 GB of backup storage per database per month. When the allowance runs out,
// 'AutoPause' pauses the database until the next month instead of billing. A free database pauses after 15
// minutes without a connection and the delay cannot be changed. To check: the template reference says
// `useFreeLimit` is allowed on one database per subscription, the article says up to 10 per subscription.
resource sqlDb 'Microsoft.Sql/servers/databases@2025-01-01' = {
  parent: sql
  name: 'baseline'
  location: location
  sku: { name: 'GP_S_Gen5', tier: 'GeneralPurpose', family: 'Gen5', capacity: 2 }
  properties: {
    useFreeLimit: true
    freeLimitExhaustionBehavior: 'AutoPause'
    maxSizeBytes: 34359738368
    requestedBackupStorageRedundancy: 'Local'
  }
}

// ------------------------------------------------------------------ Key Vault (ADR-0010, point 3)
// Holds the sign-in certificate and the key that wraps the session's Data Protection keys. The deploying
// identity cannot write to the data plane, so the certificate is the owner's manual step (infra/README.md).
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'kv-${name}-${suffix}'
  location: location
  properties: {
    tenantId: tenant().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    enablePurgeProtection: true
    publicNetworkAccess: 'Enabled'
  }
}

// Made through the control plane, so the deploying identity can. A repeated deployment does not make a new
// version (to check on the second deployment: Microsoft documents that an existing key is returned unchanged).
resource dataProtectionKey 'Microsoft.KeyVault/vaults/keys@2023-07-01' = {
  parent: vault
  name: 'dataprotection'
  properties: {
    kty: 'RSA'
    keySize: 2048
    keyOps: ['wrapKey', 'unwrapKey']
  }
}

// ------------------------------------------------------------------ AI services (ADR-0007, ADR-0017, ADR-0019)
resource documentIntelligence 'Microsoft.CognitiveServices/accounts@2024-10-01' = {
  name: 'di-${name}-${suffix}'
  location: location
  kind: 'FormRecognizer'
  sku: { name: 'S0' } // F0 reads only the first 2 pages of a document
  properties: {
    customSubDomainName: 'di-${name}-${suffix}' // needed for Entra ID sign-in
    disableLocalAuth: true
    publicNetworkAccess: 'Enabled'
  }
}

resource openAi 'Microsoft.CognitiveServices/accounts@2024-10-01' = {
  name: 'aoai-${name}-${suffix}'
  location: location
  kind: 'OpenAI'
  sku: { name: 'S0' }
  properties: {
    customSubDomainName: 'aoai-${name}-${suffix}'
    disableLocalAuth: true
    publicNetworkAccess: 'Enabled'
  }
}

resource model 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = {
  parent: openAi
  name: openAiModel
  sku: { name: 'DataZoneStandard', capacity: openAiCapacity } // EU Data Zone (G2)
  properties: {
    model: { format: 'OpenAI', name: openAiModel, version: openAiModelVersion }
    versionUpgradeOption: 'OnceCurrentVersionExpired' // pinned until retirement (ADR-0017)
  }
}

// ------------------------------------------------------------------ usage alerts (ADR-0023)
// Both AI services bill per use. A stuck retry loop, a burst of uploads or a broken workflow shows as a jump
// within the hour; the budget alert of ADR-0004 comes only after the money is spent.
// Action groups and metric alerts are global resources. They hold the owner's address and see only
// metric values and resource ids, never health data, so G2 (health data in the EU) is not touched.
resource ownerAlerts 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: 'ag-${name}-owner'
  location: 'global'
  properties: {
    groupShortName: 'baseline' // at most 12 characters
    enabled: true
    emailReceivers: [
      { name: 'owner', emailAddress: alertEmail, useCommonAlertSchema: true }
    ]
  }
}

resource openAiTokensAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'alert-${name}-openai-tokens'
  location: 'global'
  properties: {
    description: 'Azure OpenAI processed more tokens in one hour than the threshold (ADR-0023).'
    severity: 2
    enabled: true
    scopes: [openAi.id]
    evaluationFrequency: 'PT15M' // to check: which values the service allows
    windowSize: 'PT1H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'tokens'
          criterionType: 'StaticThresholdCriterion'
          metricNamespace: 'Microsoft.CognitiveServices/accounts'
          metricName: 'TokenTransaction' // Processed Inference Tokens: prompt plus generated
          operator: 'GreaterThan'
          threshold: openAiTokensPerHourAlert
          timeAggregation: 'Total'
        }
      ]
    }
    actions: [{ actionGroupId: ownerAlerts.id }]
  }
}

resource documentIntelligenceCallsAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'alert-${name}-di-calls'
  location: 'global'
  properties: {
    description: 'Document Intelligence got more calls in one hour than the threshold (ADR-0023).'
    severity: 2
    enabled: true
    scopes: [documentIntelligence.id]
    evaluationFrequency: 'PT15M' // to check: which values the service allows
    windowSize: 'PT1H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'calls'
          criterionType: 'StaticThresholdCriterion'
          metricNamespace: 'Microsoft.CognitiveServices/accounts'
          metricName: 'TotalCalls' // emitted for kind FormRecognizer (checked 2026-12-01); to check: whether result polls count
          operator: 'GreaterThan'
          threshold: documentIntelligenceCallsPerHourAlert
          timeAggregation: 'Total'
        }
      ]
    }
    actions: [{ actionGroupId: ownerAlerts.id }]
  }
}

// ------------------------------------------------------------------ pause switch (ADR-0024)
// The budget (infra/subscription.bicep) calls this action group at 100 % of the monthly amount. The Logic App
// deletes the model deployment and closes the network of Document Intelligence, so neither AI service can
// bill any more. It deletes no resource group and no data. Running it twice does no harm.
// Resume: run the Deploy workflow again; this file declares both settings (ADR-0024).
// The Logic App signs in with its own system-assigned identity. The two custom roles it needs are made by
// infra/subscription.bicep, because the deploying identity cannot create roles. While the services are paused,
// the Deploy workflow refuses a push to main and resumes only on demand (ADR-0024).
var armBase = '${az.environment().resourceManager}subscriptions/${subscription().subscriptionId}/resourceGroups/${resourceGroup().name}/providers/Microsoft.CognitiveServices/accounts'
var pauseAuthentication = {
  type: 'ManagedServiceIdentity'
  audience: az.environment().resourceManager
}

resource pauseApp 'Microsoft.Logic/workflows@2019-05-01' = {
  name: 'la-${name}-pause'
  location: location
  identity: { type: 'SystemAssigned' }
  properties: {
    state: 'Enabled'
    definition: {
      '$schema': 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#'
      contentVersion: '1.0.0.0'
      triggers: {
        manual: {
          type: 'Request'
          kind: 'Http'
          inputs: { schema: {} } // the action group sends the common alert schema; the content is not used
        }
      }
      actions: {
        Delete_model: {
          type: 'Http'
          inputs: {
            method: 'DELETE'
            uri: '${armBase}/${openAi.name}/deployments/${model.name}?api-version=2024-10-01'
            authentication: pauseAuthentication
          }
          operationOptions: 'DisableAsyncPattern' // no polling of operation URLs outside the accounts
          runAfter: {}
        }
        Disable_document_intelligence: {
          type: 'Http'
          inputs: {
            method: 'PATCH'
            uri: '${armBase}/${documentIntelligence.name}?api-version=2024-10-01'
            headers: { 'Content-Type': 'application/json' }
            body: { properties: { publicNetworkAccess: 'Disabled' } } // to check: how long the change of this property takes to apply
            authentication: pauseAuthentication
          }
          operationOptions: 'DisableAsyncPattern'
          runAfter: { Delete_model: ['Succeeded', 'Failed', 'TimedOut', 'Skipped'] } // whatever the delete did, the second step runs
        }
        // The delete is fine when it succeeded (2xx, including 202 and 204) or answered 404 (paused already). Anything else fails the run.
        Check_result: {
          type: 'If'
          expression: {
            and: [
              {
                or: [
                  { equals: ['@actions(\'Delete_model\').status', 'Succeeded'] }
                  { equals: ['@actions(\'Delete_model\').outputs.statusCode', 404] } // to check: the property name
                ]
              }
              { equals: ['@actions(\'Disable_document_intelligence\').status', 'Succeeded'] }
            ]
          }
          actions: {}
          else: {
            actions: {
              Fail: {
                type: 'Terminate'
                inputs: { runStatus: 'Failed', runError: { code: 'PauseFailed', message: 'The pause did not finish. Check the two steps above.' } }
              }
            }
          }
          runAfter: { Disable_document_intelligence: ['Succeeded', 'Failed', 'TimedOut', 'Skipped'] }
        }
      }
      outputs: {}
    }
  }
}

resource pauseTrigger 'Microsoft.Logic/workflows/triggers@2019-05-01' existing = {
  parent: pauseApp
  name: 'manual'
}

// The trigger URL carries a signature. It goes only into the action group below: never to an output, a log
// or the repository.
resource pauseAlerts 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: 'ag-${name}-pause'
  location: 'global'
  properties: {
    groupShortName: 'blpause' // at most 12 characters
    enabled: true
    logicAppReceivers: [
      {
        name: 'pause'
        resourceId: pauseApp.id
        callbackUrl: pauseTrigger.listCallbackUrl().value
        useCommonAlertSchema: true
      }
    ]
  }
}

// ------------------------------------------------------------------ roles
var roles = {
  blobReader: '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1' // Storage Blob Data Reader
  blobContributor: 'ba92f5b4-2d11-453d-a403-e96b0029c9fe' // Storage Blob Data Contributor
  busOwner: '090c5cfd-751d-490a-894a-3ce6f1109419' // Azure Service Bus Data Owner (the scaler reads the message count)
  busSender: '69a216fc-b8fb-44d8-bc22-1f3c2cd27a39' // Azure Service Bus Data Sender
  cognitiveUser: 'a97b65f3-24c7-4388-baec-2e87135dc908' // Cognitive Services User
  openAiUser: '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd' // Cognitive Services OpenAI User
  metricsPublisher: '3913510d-42f4-4e42-8a64-420c390055eb' // Monitoring Metrics Publisher
  keyVaultSecretsUser: '4633458b-17de-408a-b874-0445c86b69e6' // Key Vault Secrets User (a certificate with its private key is read as a secret)
  keyVaultCryptoUser: '12338af0-0e69-4776-bea7-57ae8d297424' // Key Vault Crypto User (wrap and unwrap with a key)
}

// "Baseline blob delete": the one data action `blobs/delete`, made by infra/subscription.bicep because the
// deploying identity cannot create roles. Its id is the same there. Run subscription.bicep before this file is deployed.
var blobDeleteRoleId = guid(subscription().id, 'baseline-blob-delete')

// The extractor: reads clean, writes text, receives from extract, sends to status, calls the AI services.
resource extractorClean 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: clean
  name: guid(clean.id, extractorId.id, roles.blobReader)
  properties: { principalId: extractorId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobReader) }
}

resource extractorText 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: text
  name: guid(text.id, extractorId.id, roles.blobContributor)
  properties: { principalId: extractorId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor) }
}

resource extractorExtract 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: extractQueue
  name: guid(extractQueue.id, extractorId.id, roles.busOwner)
  properties: { principalId: extractorId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.busOwner) }
}

resource extractorStatus 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: statusQueue
  name: guid(statusQueue.id, extractorId.id, roles.busSender)
  properties: { principalId: extractorId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.busSender) }
}

resource extractorDi 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: documentIntelligence
  name: guid(documentIntelligence.id, extractorId.id, roles.cognitiveUser)
  properties: { principalId: extractorId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.cognitiveUser) }
}

resource extractorAoai 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: openAi
  name: guid(openAi.id, extractorId.id, roles.openAiUser)
  properties: { principalId: extractorId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.openAiUser) }
}

resource extractorMetrics 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: insights
  name: guid(insights.id, extractorId.id, roles.metricsPublisher)
  properties: { principalId: extractorId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.metricsPublisher) }
}

// The evals: the two AI services only, never storage or queues (ADR-0004).
resource evalsDi 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: documentIntelligence
  name: guid(documentIntelligence.id, evalsId.id, roles.cognitiveUser)
  properties: { principalId: evalsId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.cognitiveUser) }
}

resource evalsAoai 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: openAi
  name: guid(openAi.id, evalsId.id, roles.openAiUser)
  properties: { principalId: evalsId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.openAiUser) }
}

// The smoke test: writes clean and reads text under the test user's path only (G3), sends to extract.
// The conditions limit data actions only. Storage Blob Data Contributor also allows deleting the container
// itself (a management action). A data-only custom role needs rights the deploying identity does not have;
// infra/subscription.bicep makes one for the API ("Baseline blob delete"), and a smoke role of that kind could
// be made the same way. The lock on the storage account blocks deleting the account itself (ADR-0019, consequences).
var smokePath = '${smokeUserId}/'
var smokeCleanCondition = '((!(ActionMatches{\'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read\'}) AND !(ActionMatches{\'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/write\'}) AND !(ActionMatches{\'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/add/action\'}) AND !(ActionMatches{\'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/delete\'})) OR (@Resource[Microsoft.Storage/storageAccounts/blobServices/containers/blobs:path] StringStartsWith \'${smokePath}\'))'
var smokeTextCondition = '((!(ActionMatches{\'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read\'})) OR (@Resource[Microsoft.Storage/storageAccounts/blobServices/containers/blobs:path] StringStartsWith \'${smokePath}\'))'

resource smokeClean 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: clean
  name: guid(clean.id, smokeId.id, roles.blobContributor)
  properties: {
    principalId: smokeId.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor)
    condition: smokeCleanCondition
    conditionVersion: '2.0'
  }
}

resource smokeText 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: text
  name: guid(text.id, smokeId.id, roles.blobReader)
  properties: {
    principalId: smokeId.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobReader)
    condition: smokeTextCondition
    conditionVersion: '2.0'
  }
}

resource smokeExtract 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: extractQueue
  name: guid(extractQueue.id, smokeId.id, roles.busSender)
  properties: { principalId: smokeId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.busSender) }
}

// The API (the spec's "Least privilege per identity"): write and delete on incoming; read and delete on text;
// delete only on clean; send on check; Data Owner on status; read and write on keys; the Key Vault roles; telemetry.
resource apiVaultSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, apiId.id, roles.keyVaultSecretsUser)
  properties: { principalId: apiId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.keyVaultSecretsUser) }
}

resource apiVaultCrypto 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, apiId.id, roles.keyVaultCryptoUser)
  properties: { principalId: apiId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.keyVaultCryptoUser) }
}

resource apiKeys 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: keys
  name: guid(keys.id, apiId.id, roles.blobContributor)
  properties: { principalId: apiId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor) }
}

// incoming: write and delete only (the spec); the checker reads there. Blob Data Contributor, minus the read action.
var apiIncomingCondition = '(!(ActionMatches{\'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read\'}))'

resource apiIncoming 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: incoming
  name: guid(incoming.id, apiId.id, roles.blobContributor)
  properties: {
    principalId: apiId.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor)
    condition: apiIncomingCondition
    conditionVersion: '2.0'
  }
}

// text: read and delete only. Storage Blob Data Contributor, minus the two data actions that write a blob.
var apiTextCondition = '(!(ActionMatches{\'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/write\'}) AND !(ActionMatches{\'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/add/action\'}))'

resource apiText 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: text
  name: guid(text.id, apiId.id, roles.blobContributor)
  properties: {
    principalId: apiId.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor)
    condition: apiTextCondition
    conditionVersion: '2.0'
  }
}

// clean: delete only (the page image is a later change). The role id is the custom role of subscription.bicep.
resource apiClean 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: clean
  name: guid(clean.id, apiId.id, blobDeleteRoleId)
  properties: { principalId: apiId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', blobDeleteRoleId) }
}

resource apiCheck 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: checkQueue
  name: guid(checkQueue.id, apiId.id, roles.busSender)
  properties: { principalId: apiId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.busSender) }
}

resource apiStatus 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: statusQueue
  name: guid(statusQueue.id, apiId.id, roles.busOwner)
  properties: { principalId: apiId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.busOwner) }
}

resource apiMetrics 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: insights
  name: guid(insights.id, apiId.id, roles.metricsPublisher)
  properties: { principalId: apiId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.metricsPublisher) }
}

// The sweeper: send on check and extract. Its database user is made by the migration job. The migration
// job's identity has no role here: it is the SQL server's admin and nothing else.
resource sweeperCheck 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: checkQueue
  name: guid(checkQueue.id, sweeperId.id, roles.busSender)
  properties: { principalId: sweeperId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.busSender) }
}

resource sweeperExtract 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: extractQueue
  name: guid(extractQueue.id, sweeperId.id, roles.busSender)
  properties: { principalId: sweeperId.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.busSender) }
}

// ------------------------------------------------------------------ Container Apps (ADR-0004: scale to zero)
resource environment 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: 'cae-${name}-${suffix}'
  location: location
  properties: {
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
    appLogsConfiguration: { destination: 'azure-monitor' } // to Log Analytics through the diagnostic setting below, no shared key
  }
}

resource environmentLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: environment
  name: 'to-log-analytics'
  properties: {
    workspaceId: logs.id
    logs: [{ categoryGroup: 'allLogs', enabled: true }]
  }
}

// API version 2025-01-01 or later: `identity` on a scale rule does not exist before it.
resource extractor 'Microsoft.App/containerApps@2025-01-01' = {
  name: 'ca-${name}-extractor'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${extractorId.id}': {} } }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single' // the previous revision stays for a rollback (ADR-0004, point 5)
    }
    template: {
      containers: [
        {
          name: 'extractor'
          image: extractorImage
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'AZURE_CLIENT_ID', value: extractorId.properties.clientId } // DefaultAzureCredential picks this identity
            { name: 'SERVICEBUS_NAMESPACE', value: '${bus.name}.servicebus.windows.net' }
            { name: 'STORAGE_ACCOUNT_URL', value: storage.properties.primaryEndpoints.blob }
            { name: 'DOCUMENT_INTELLIGENCE_ENDPOINT', value: documentIntelligence.properties.endpoint }
            { name: 'AZURE_OPENAI_ENDPOINT', value: openAi.properties.endpoint }
            { name: 'AZURE_OPENAI_DEPLOYMENT', value: model.name }
            { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString } // an address, not a key: local auth is off
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 1 // ADR-0004: at most one replica
        rules: [
          {
            name: 'extract-queue'
            custom: {
              type: 'azure-servicebus'
              identity: extractorId.id // no connection string
              metadata: { namespace: bus.name, queueName: 'extract', messageCount: '1' }
            }
          }
        ]
      }
    }
  }
  dependsOn: [extractorClean, extractorText, extractorExtract, extractorStatus, extractorDi, extractorAoai, extractorMetrics]
}

// The API and the UI, one image (ADR-0004: scales to zero). Two identities: the API's own for the
// calls it makes, the sweeper's for its database user (design, "SQL"); every client names its identity's client id.
// Only the HTTP rule for now. The `status` queue rule comes with the status consumer (tasks.md, group 11) and the
// daily cron rule with the sweeper (task 14.1): a `status` rule without its consumer would keep the API awake on
// the smoke test's Extracted events. No secret in the environment: the connection string names an identity.
resource api 'Microsoft.App/containerApps@2025-01-01' = {
  name: 'ca-${name}-api'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${apiId.id}': {}, '${sweeperId.id}': {} } }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single' // the previous revision stays for a rollback (ADR-0004, point 5)
      ingress: {
        external: true
        targetPort: 8080
        transport: 'auto'
        allowInsecure: false // HTTPS only
      }
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiImage
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'AZURE_CLIENT_ID', value: apiId.properties.clientId } // DefaultAzureCredential picks this identity
            { name: 'Sweeper__ClientId', value: sweeperId.properties.clientId }
            { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString } // an address, not a key: local auth is off
            { name: 'ConnectionStrings__Sql', value: 'Server=tcp:${sql.properties.fullyQualifiedDomainName},1433;Database=${sqlDb.name};Authentication=Active Directory Managed Identity;User Id=${apiId.properties.clientId};Encrypt=True' }
            { name: 'KeyVault__Uri', value: vault.properties.vaultUri }
            { name: 'DataProtection__BlobUri', value: '${storage.properties.primaryEndpoints.blob}${keys.name}' } // the keys container
            { name: 'DataProtection__KeyUri', value: dataProtectionKey.properties.keyUri } // the key without a version
            { name: 'SERVICEBUS_NAMESPACE', value: '${bus.name}.servicebus.windows.net' } // as the extractor gets them
            { name: 'STORAGE_ACCOUNT_URL', value: storage.properties.primaryEndpoints.blob }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 1 // ADR-0004: at most one replica
        rules: [
          {
            name: 'http'
            http: { metadata: { concurrentRequests: '10' } } // a starting value
          }
        ]
      }
    }
  }
  dependsOn: [apiVaultSecrets, apiVaultCrypto, apiKeys, apiIncoming, apiText, apiClean, apiCheck, apiStatus, apiMetrics, sweeperCheck, sweeperExtract, sqlAzureServices]
}

// The migration job (ADR-0004, point 4): the EF bundle, then the database users. Started by the Deploy workflow
// after each deployment; it signs in as the SQL server's admin. The workflow waits for it and stops when it fails.
resource migrate 'Microsoft.App/jobs@2025-01-01' = {
  name: 'caj-${name}-migrate'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${migrateId.id}': {} } }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 1800 // seconds; a starting value, long enough for a database that resumes from its pause
      replicaRetryLimit: 0 // a failed migration is not repeated by itself
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
    }
    template: {
      containers: [
        {
          name: 'migrate'
          image: migrateImage
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'ConnectionStrings__Sql', value: 'Server=tcp:${sql.properties.fullyQualifiedDomainName},1433;Database=${sqlDb.name};Authentication=Active Directory Managed Identity;User Id=${migrateId.properties.clientId};Encrypt=True' }
            { name: 'DatabaseUsers__Api__Name', value: apiId.name }
            { name: 'DatabaseUsers__Api__ClientId', value: apiId.properties.clientId }
            { name: 'DatabaseUsers__Sweeper__Name', value: sweeperId.name }
            { name: 'DatabaseUsers__Sweeper__ClientId', value: sweeperId.properties.clientId }
          ]
        }
      ]
    }
  }
  dependsOn: [sqlAzureServices]
}

output storageAccountUrl string = storage.properties.primaryEndpoints.blob
output serviceBusNamespace string = '${bus.name}.servicebus.windows.net'
output documentIntelligenceEndpoint string = documentIntelligence.properties.endpoint
output openAiEndpoint string = openAi.properties.endpoint
output openAiDeployment string = model.name
output evalsClientId string = evalsId.properties.clientId
output smokeClientId string = smokeId.properties.clientId
output smokeUserId string = smokeUserId
output apiFqdn string = api.properties.configuration.ingress.fqdn
output apiAppName string = api.name
output migrateJobName string = migrate.name
output logAnalyticsCustomerId string = logs.properties.customerId // an id of the workspace, not a key
