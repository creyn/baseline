using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;

namespace Baseline.Api.Data;

/// <summary>Executes texts on one open connection. A test replaces it, so that no database is needed.</summary>
internal interface IDatabaseUserRunner
{
    /// <summary>Opens one connection and runs each text as its own command, in order.</summary>
    /// <exception cref="DatabaseUserSqlException">SQL Server refused a text.</exception>
    void Run(string connectionString, IReadOnlyList<string> texts);
}

/// <summary>A SQL error, reduced to its number: nothing else of it is printed.</summary>
internal sealed class DatabaseUserSqlException(int number) : Exception($"SQL error {number}")
{
    public int Number { get; } = number;
}

internal sealed class SqlDatabaseUserRunner : IDatabaseUserRunner
{
    public void Run(string connectionString, IReadOnlyList<string> texts)
    {
        try
        {
            using var connection = new SqlConnection(connectionString);
            connection.Open();
            foreach (var text in texts)
            {
                using var command = connection.CreateCommand();
                command.CommandText = text;
                command.ExecuteNonQuery();
            }
        }
        catch (SqlException error)
        {
            throw new DatabaseUserSqlException(error.Number);
        }
    }
}

/// <summary>
/// <c>dotnet Baseline.Api.dll database-users</c>: the second step of the migration job (design.md, "SQL"). The
/// client ids differ per environment, so the users are made here, from settings, and not by a migration.
/// It prints no client id and no connection string. Exit code 0 when both users are in place, 1 otherwise.
/// </summary>
internal static class DatabaseUsersCommand
{
    public const string Name = "database-users";

    private const string ConnectionSetting = "ConnectionStrings:Sql";
    private const string ApiName = "DatabaseUsers:Api:Name";
    private const string ApiClientId = "DatabaseUsers:Api:ClientId";
    private const string SweeperName = "DatabaseUsers:Sweeper:Name";
    private const string SweeperClientId = "DatabaseUsers:Sweeper:ClientId";

    /// <summary>The command of the process: settings from the environment, the real database.</summary>
    public static int Run() =>
        Run(new ConfigurationBuilder().AddEnvironmentVariables().Build(), new SqlDatabaseUserRunner(), Console.Out, Console.Error);

    public static int Run(IConfiguration configuration, IDatabaseUserRunner runner, TextWriter output, TextWriter error)
    {
        try
        {
            var connection = Required(configuration, ConnectionSetting);
            var apiName = Required(configuration, ApiName);
            var apiId = RequiredGuid(configuration, ApiClientId);
            var sweeperName = Required(configuration, SweeperName);
            var sweeperId = RequiredGuid(configuration, SweeperClientId);
            if (apiId == sweeperId)
            {
                throw new SettingException($"{ApiClientId} and {SweeperClientId} must differ: api and sweeper never share an identity.");
            }

            if (string.Equals(apiName, sweeperName, StringComparison.OrdinalIgnoreCase))
            {
                throw new SettingException($"{ApiName} and {SweeperName} must differ.");
            }

            var texts = new[]
            {
                Sql(apiName, apiId, DatabaseUsers.ApiRole, ApiName),
                Sql(sweeperName, sweeperId, DatabaseUsers.SweeperRole, SweeperName),
            };
            runner.Run(connection, texts);
            output.WriteLine($"database user {apiName}: role {DatabaseUsers.ApiRole}");
            output.WriteLine($"database user {sweeperName}: role {DatabaseUsers.SweeperRole}");
            return 0;
        }
        catch (SettingException refused)
        {
            error.WriteLine(refused.Message);
            return 1;
        }
        catch (DatabaseUserSqlException sql)
        {
            error.WriteLine($"database-users failed: SQL error {sql.Number}.");
            return 1;
        }
        catch (Exception other)
        {
            // The type only: a message can quote the connection string.
            error.WriteLine($"database-users failed: {other.GetType().Name}.");
            return 1;
        }
    }

    private static string Sql(string name, Guid clientId, string role, string setting)
    {
        try
        {
            return DatabaseUsers.CreateSql(name, clientId, role);
        }
        catch (ArgumentException)
        {
            throw new SettingException($"The setting {setting} is not a valid user name (1 to 128 ASCII letters, digits, '-' or '_').");
        }
    }

    private static string Required(IConfiguration configuration, string setting) =>
        configuration[setting] is { } value && !string.IsNullOrWhiteSpace(value)
            ? value
            : throw new SettingException($"The setting {setting} is required.");

    private static Guid RequiredGuid(IConfiguration configuration, string setting) =>
        Guid.TryParse(Required(configuration, setting), out var id) && id != Guid.Empty
            ? id
            : throw new SettingException($"The setting {setting} must be a client id (a GUID that is not empty).");

    private sealed class SettingException(string message) : Exception(message);
}
