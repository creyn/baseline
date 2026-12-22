// Part of infra/subscription.bicep (ADR-0004, point 6): CanNotDelete locks on the storage account, the SQL server
// and the Key Vault, so a mistake in a deployment or a command cannot delete the data. Resource-group scope; the
// three resources exist already. Contributor excludes writing locks, which is why the owner deploys this file.
targetScope = 'resourceGroup'

var name = 'baseline'
var suffix = substring(uniqueString(resourceGroup().id), 0, 6) // the same suffix as main.bicep

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: 'st${name}${suffix}'
}

resource sql 'Microsoft.Sql/servers@2025-01-01' existing = {
  name: 'sql-${name}-${suffix}'
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: 'kv-${name}-${suffix}'
}

resource storageLock 'Microsoft.Authorization/locks@2020-05-01' = {
  scope: storage
  name: 'lock-${name}-storage'
  properties: { level: 'CanNotDelete', notes: 'Protects the documents against a mistake (ADR-0004). Remove by hand to delete.' }
}

resource sqlLock 'Microsoft.Authorization/locks@2020-05-01' = {
  scope: sql
  name: 'lock-${name}-sql'
  properties: { level: 'CanNotDelete', notes: 'Protects the database against a mistake (ADR-0004). Remove by hand to delete.' }
}

resource vaultLock 'Microsoft.Authorization/locks@2020-05-01' = {
  scope: vault
  name: 'lock-${name}-keyvault'
  properties: { level: 'CanNotDelete', notes: 'Protects the sign-in certificate and the session key against a mistake (ADR-0004). Remove by hand to delete.' }
}
