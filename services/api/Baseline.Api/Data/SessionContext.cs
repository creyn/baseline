using System.Data;
using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Baseline.Api.Data;

/// <summary>
/// The user a database connection works for (G3, ADR-0010 point 6). Row-Level Security reads it from the
/// connection's session context. Nothing set means the connection sees no rows.
/// </summary>
public interface IDbUser
{
    /// <summary>Our own user id (ADR-0015). Sets what every table with <c>UserId</c> shows.</summary>
    Guid? UserId { get; }

    /// <summary>The Entra <c>oid</c>. It lets <c>User</c> be found by it: sign-in sets only this one, consent sets both.</summary>
    string? ExternalId { get; }

    /// <summary>Called when a connection takes the user. From then on the user cannot change (see <see cref="DbUser"/>).</summary>
    void Freeze();
}

/// <summary>
/// The scoped holder of the user. The API (sign-in, from task 6) and background handlers (the status consumer,
/// from the message) set it before the first query of the scope: a connection takes it when it opens.
/// Once a connection has taken it, changing it throws: the open connection would keep the old user, silently.
/// A new user needs a new scope (sign-in, then the work of the user).
/// </summary>
public sealed class DbUser : IDbUser
{
    private Guid? _userId;
    private string? _externalId;
    private bool _frozen;

    public Guid? UserId
    {
        get => _userId;
        set { EnsureNotFrozen(); _userId = value; }
    }

    public string? ExternalId
    {
        get => _externalId;
        set { EnsureNotFrozen(); _externalId = value; }
    }

    public void Freeze() => _frozen = true;

    private void EnsureNotFrozen()
    {
        if (_frozen)
        {
            throw new InvalidOperationException("A connection has taken the user already. Open a new scope for another user.");
        }
    }
}

/// <summary>The session context keys of the policy <c>security.UserIsolation</c> (docs/data-model.md).</summary>
internal static class SessionContext
{
    public const string UserIdKey = "UserId";
    public const string ExternalIdKey = "ExternalId";

    /// <summary>
    /// One <c>sp_set_session_context</c> call for each value that is set, read-only so that nothing after it, such
    /// as an injected query, can change the user. Values are parameters, never part of the SQL.
    /// </summary>
    public static List<DbCommand> Commands(DbConnection connection, IDbUser user)
    {
        user.Freeze();
        var commands = new List<DbCommand>();
        if (user.UserId is { } userId)
        {
            commands.Add(Command(connection, UserIdKey, DbType.Guid, userId));
        }
        if (user.ExternalId is { } externalId)
        {
            commands.Add(Command(connection, ExternalIdKey, DbType.String, externalId));
        }
        return commands;
    }

    private static DbCommand Command(DbConnection connection, string key, DbType type, object value)
    {
        var command = connection.CreateCommand();
        command.CommandText = "sp_set_session_context";
        command.CommandType = CommandType.StoredProcedure;
        Add(command, "@key", DbType.String, key);
        Add(command, "@value", type, value);
        Add(command, "@read_only", DbType.Boolean, true);
        return command;
    }

    private static void Add(DbCommand command, string name, DbType type, object value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = name;
        parameter.DbType = type;
        parameter.Value = value;
        command.Parameters.Add(parameter);
    }
}

/// <summary>Sets the user on every connection the moment it opens, before EF runs any command on it.</summary>
public sealed class SessionContextInterceptor(IDbUser user) : DbConnectionInterceptor
{
    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData)
    {
        foreach (var command in SessionContext.Commands(connection, user))
        {
            using (command)
            {
                command.ExecuteNonQuery();
            }
        }
    }

    public override async Task ConnectionOpenedAsync(
        DbConnection connection, ConnectionEndEventData eventData, CancellationToken cancellationToken = default)
    {
        foreach (var command in SessionContext.Commands(connection, user))
        {
            await using (command)
            {
                await command.ExecuteNonQueryAsync(cancellationToken);
            }
        }
    }
}

public static class DatabaseServiceCollectionExtensions
{
    /// <summary>
    /// Registers the context with the interceptor and a scoped <see cref="DbUser"/>. Whoever opens a scope sets the
    /// user on <see cref="DbUser"/> before the first query.
    /// </summary>
    public static IServiceCollection AddBaselineDatabase(this IServiceCollection services, string connectionString)
    {
        services.AddScoped<DbUser>();
        services.AddScoped<IDbUser>(provider => provider.GetRequiredService<DbUser>());
        services.AddScoped<SessionContextInterceptor>();
        services.AddDbContext<BaselineDbContext>((provider, options) => options
            .UseSqlServer(connectionString)
            .AddInterceptors(provider.GetRequiredService<SessionContextInterceptor>()));
        return services;
    }
}
