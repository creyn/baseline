// What the deploying identity cannot make: custom roles, their assignments, locks (ADR-0004, point 6) and a budget
// (ADR-0024). Run by the owner, and again only when this file changes. The owner needs Owner or User Access
// Administrator on the subscription. Two passes, because main.bicep needs the custom roles and the assignments,
// locks and budget need what main.bicep makes (infra/README.md, "Set up, once"):
//   1. roles only, before the Deploy workflow runs main.bicep (also on a fresh group):
//      az deployment sub create -l swedencentral -f infra/subscription.bicep -p resourceGroupName=<group> budgetStartDate=$(date +%Y-%m-01)
//   2. everything, once main.bicep has been deployed (and again whenever this file changes):
//      az deployment sub create -l swedencentral -f infra/subscription.bicep -p resourceGroupName=<group> budgetStartDate=$(date +%Y-%m-01) resourcesExist=true
targetScope = 'subscription'

@description('The production resource group (the one the Deploy workflow deploys to).')
param resourceGroupName string

@description('The monthly budget of the whole subscription. A starting value (ADR-0024), in the subscription\'s billing currency (EUR, checked 2026-12-03).')
param budgetAmount int = 15

@description('First day of the current month, as yyyy-MM-dd. A start in the past must be within the current month.')
param budgetStartDate string

@description('Whether main.bicep has made its resources. Off for the first pass: only the custom roles, which main.bicep needs. On for every run after the first deployment: also the assignments of the pause roles (they need la-baseline-pause), the locks (they need the storage account, the SQL server and the Key Vault) and the budget (it needs the action groups).')
param resourcesExist bool = false

var name = 'baseline'
var groupId = subscriptionResourceId('Microsoft.Resources/resourceGroups', resourceGroupName)

// Two roles, one action set each, so the switch has no more than it needs (ADR-0024).
// "Baseline AI pause model": delete the model deployment. Assigned on the Azure OpenAI account only.
resource pauseModelRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(subscription().id, 'baseline-ai-pause-model')
  properties: {
    roleName: 'Baseline AI pause model'
    description: 'Lets the pause switch of Baseline delete the model deployment of the Azure OpenAI account (ADR-0024).'
    type: 'CustomRole'
    permissions: [
      {
        actions: [
          'Microsoft.CognitiveServices/accounts/deployments/read'
          'Microsoft.CognitiveServices/accounts/deployments/delete'
        ]
        notActions: []
      }
    ]
    assignableScopes: [groupId] // the production group only
  }
}

// "Baseline AI pause network": change the Document Intelligence account (close its network). Assigned there only.
resource pauseNetworkRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(subscription().id, 'baseline-ai-pause-network')
  properties: {
    roleName: 'Baseline AI pause network'
    description: 'Lets the pause switch of Baseline close the network of the Document Intelligence account (ADR-0024).'
    type: 'CustomRole'
    permissions: [
      {
        actions: [
          'Microsoft.CognitiveServices/accounts/read'
          'Microsoft.CognitiveServices/accounts/write'
        ]
        notActions: []
      }
    ]
    assignableScopes: [groupId]
  }
}

// "Baseline blob delete": the one data action that deletes a blob, for the API on `clean` only, where it may not
// read or write (the page image is a later change). A data-only role: Storage Blob Data Contributor would also
// let it read and write. main.bicep assigns it by the same id.
resource blobDeleteRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(subscription().id, 'baseline-blob-delete')
  properties: {
    roleName: 'Baseline blob delete'
    description: 'Lets the API of Baseline delete blobs in a container and nothing else: no read, no write, no list.'
    type: 'CustomRole'
    permissions: [
      {
        actions: []
        notActions: []
        dataActions: ['Microsoft.Storage/storageAccounts/blobServices/containers/blobs/delete']
        notDataActions: []
      }
    ]
    assignableScopes: [groupId] // the production group only
  }
}

module assignments 'pause-roles.bicep' = if (resourcesExist) {
  name: 'pause-roles'
  scope: resourceGroup(resourceGroupName)
  params: {
    modelRoleId: pauseModelRole.id
    networkRoleId: pauseNetworkRole.id
  }
}

// CanNotDelete on the three stores (ADR-0004, point 6). Contributor excludes writing locks, so the owner makes them.
// Deleting one of these needs its lock removed by hand first.
module locks 'locks.bicep' = if (resourcesExist) {
  name: 'locks'
  scope: resourceGroup(resourceGroupName)
}

// The budget replaces the hand-made one of 10 in the portal (ADR-0004); the owner deletes that one.
// Cost data arrives 8 to 24 hours late and a budget is evaluated every 24 hours, so this limit is soft (ADR-0024).
var ownerGroup = resourceId(subscription().subscriptionId, resourceGroupName, 'Microsoft.Insights/actionGroups', 'ag-${name}-owner')
var pauseGroup = resourceId(subscription().subscriptionId, resourceGroupName, 'Microsoft.Insights/actionGroups', 'ag-${name}-pause')

resource budget 'Microsoft.Consumption/budgets@2024-08-01' = if (resourcesExist) { // to check: 2026-06-01 is the latest; CI shows whether the Bicep types know it
  name: 'budget-${name}'
  properties: {
    category: 'Cost'
    amount: budgetAmount
    timeGrain: 'Monthly'
    timePeriod: { startDate: '${budgetStartDate}T00:00:00Z' }
    notifications: {
      actual50: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 50
        thresholdType: 'Actual'
        contactEmails: [] // the address is in the action group, not in the repository
        contactGroups: [ownerGroup]
      }
      actual80: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 80
        thresholdType: 'Actual'
        contactEmails: [] // the address is in the action group, not in the repository
        contactGroups: [ownerGroup]
      }
      actual100: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 100
        thresholdType: 'Actual'
        contactEmails: [] // the address is in the action group, not in the repository
        contactGroups: [ownerGroup, pauseGroup] // the pause switch
      }
      forecast100: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 100
        thresholdType: 'Forecasted'
        contactEmails: [] // the address is in the action group, not in the repository
        contactGroups: [ownerGroup]
      }
    }
  }
}
