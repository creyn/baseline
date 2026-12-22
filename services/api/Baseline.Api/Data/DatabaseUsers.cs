namespace Baseline.Api.Data;

/// <summary>
/// The SQL that makes the database user of one identity (design.md, "SQL"). The migration job's identity is the
/// server's Entra admin and runs it, so the server needs no Microsoft Graph permission: the user is made
/// <c>WITH SID = …, TYPE = E</c> from the identity's client id, without a lookup in Entra.
/// </summary>
public static class DatabaseUsers
{
    public const string ApiRole = "api";
    public const string SweeperRole = "sweeper";

    /// <summary>The error the script throws when the name is taken by another principal or client id.</summary>
    public const int NameTakenError = 50000;

    /// <summary>The error the script throws when the user is already a member of the other role.</summary>
    public const int OtherRoleError = 50001;

    private const int MaxNameLength = 128;

    /// <summary>
    /// The statements for one user, safe to run again: the user is made only when missing and added to the role only
    /// when not a member. The name and the role are checked here, because identifiers cannot be parameters. A user that
    /// is already a member of the other role stops the script: api and sweeper never share a user.
    /// </summary>
    public static string CreateSql(string name, Guid clientId, string role)
    {
        if (!IsValidName(name))
        {
            throw new ArgumentException("A user name has 1 to 128 ASCII letters, digits, '-' or '_'.", nameof(name));
        }
        if (role is not (ApiRole or SweeperRole))
        {
            throw new ArgumentException($"The role is '{ApiRole}' or '{SweeperRole}'.", nameof(role));
        }
        if (clientId == Guid.Empty)
        {
            throw new ArgumentException("The client id is empty.", nameof(clientId));
        }

        // The SID of a managed identity is its client id as a uniqueidentifier in bytes, which is what
        // Guid.ToByteArray() gives (first three groups little-endian).
        // To check on Azure SQL in task 5.x (the pull request that wires the identities).
        var sid = "0x" + Convert.ToHexString(clientId.ToByteArray());
        var otherRole = role == ApiRole ? SweeperRole : ApiRole;

        // The roles api and sweeper never share a user: Row-Level Security lets every member of sweeper see every
        // user, so an API identity in both would show every user to every request, silently. A copied parameter is
        // enough to cause it, so the script stops first.
        // A principal of that name that is not this identity (another type, another SID) stops the script too: it
        // could be a role such as sweeper or dbo, or an identity of another client id, and the rest must not run for it.
        return $"""
            IF EXISTS (
                SELECT 1 FROM sys.database_role_members rm
                JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
                JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id
                WHERE r.name = N'{otherRole}' AND m.name = N'{name}')
                THROW {OtherRoleError}, N'The user {name} is a member of the role {otherRole}: api and sweeper never share a user.', 1;
            IF EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'{name}' AND NOT (type = 'E' AND sid = {sid}))
                THROW {NameTakenError}, N'The name {name} is taken by another principal or by another client id.', 1;
            IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'{name}')
                CREATE USER [{name}] WITH SID = {sid}, TYPE = E;
            IF NOT EXISTS (
                SELECT 1 FROM sys.database_role_members rm
                JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
                JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id
                WHERE r.name = N'{role}' AND m.name = N'{name}')
                ALTER ROLE [{role}] ADD MEMBER [{name}];
            """;
    }

    // ASCII only, by hand: char.IsLetterOrDigit would let Polish letters and other scripts in.
    private static bool IsValidName(string name) =>
        name.Length is >= 1 and <= MaxNameLength
        && name.All(c => c is (>= 'a' and <= 'z') or (>= 'A' and <= 'Z') or (>= '0' and <= '9') or '-' or '_');
}
