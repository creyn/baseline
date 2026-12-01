// What the deploying identity cannot make (ADR-0024): two custom roles and a budget at subscription scope.
// Run once by the owner, after the change with la-baseline-pause has been deployed by the Deploy workflow, and
// again only when this file changes. The owner needs Owner or User Access Administrator on the subscription.
//   az deployment sub create -l swedencentral -f infra/subscription.bicep -p resourceGroupName=<group> budgetStartDate=$(date +%Y-%m-01)
targetScope = 'subscription'

@description('The production resource group (the one the Deploy workflow deploys to).')
param resourceGroupName string

@description('The monthly budget of the whole subscription. A starting value (ADR-0024). To check: the amount is in the subscription\'s billing currency (expected EUR).')
param budgetAmount int = 15

@description('First day of the current month, as yyyy-MM-dd. A start in the past must be within the current month.')
param budgetStartDate string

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

module assignments 'pause-roles.bicep' = {
  name: 'pause-roles'
  scope: resourceGroup(resourceGroupName)
  params: {
    modelRoleId: pauseModelRole.id
    networkRoleId: pauseNetworkRole.id
  }
}

// The budget replaces the hand-made one of 10 in the portal (ADR-0004); the owner deletes that one.
// Cost data arrives 8 to 24 hours late and a budget is evaluated every 24 hours, so this limit is soft (ADR-0024).
var ownerGroup = resourceId(subscription().subscriptionId, resourceGroupName, 'Microsoft.Insights/actionGroups', 'ag-${name}-owner')
var pauseGroup = resourceId(subscription().subscriptionId, resourceGroupName, 'Microsoft.Insights/actionGroups', 'ag-${name}-pause')

resource budget 'Microsoft.Consumption/budgets@2024-08-01' = { // to check: 2026-06-01 is the latest; CI shows whether the Bicep types know it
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
