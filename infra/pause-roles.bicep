// Part of infra/subscription.bicep (ADR-0024): gives the Logic App of the pause switch the custom role on the
// two AI accounts, and on nothing else. Resource-group scope; the accounts and the Logic App exist already.
targetScope = 'resourceGroup'

@description('The id of the custom role "Baseline AI pause".')
param roleDefinitionId string

var name = 'baseline'
var suffix = substring(uniqueString(resourceGroup().id), 0, 6) // the same suffix as main.bicep

resource pauseApp 'Microsoft.Logic/workflows@2019-05-01' existing = {
  name: 'la-${name}-pause'
}

resource documentIntelligence 'Microsoft.CognitiveServices/accounts@2024-10-01' existing = {
  name: 'di-${name}-${suffix}'
}

resource openAi 'Microsoft.CognitiveServices/accounts@2024-10-01' existing = {
  name: 'aoai-${name}-${suffix}'
}

resource pauseDi 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: documentIntelligence
  name: guid(documentIntelligence.id, pauseApp.id, roleDefinitionId)
  properties: { principalId: pauseApp.identity.principalId, principalType: 'ServicePrincipal', roleDefinitionId: roleDefinitionId }
}

resource pauseAoai 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: openAi
  name: guid(openAi.id, pauseApp.id, roleDefinitionId)
  properties: { principalId: pauseApp.identity.principalId, principalType: 'ServicePrincipal', roleDefinitionId: roleDefinitionId }
}
