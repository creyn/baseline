using System.Data;
using Baseline.Api.Data;
using Microsoft.Data.SqlClient;
using Xunit;

namespace Baseline.Api.Tests;

/// <summary>
/// Task 4.2: what the connection interceptor sends when a connection opens (G3). No database is opened: the
/// commands are built on a connection that is never opened. What SQL Server does with them is tested in the
/// integration tests.
/// </summary>
public sealed class SessionContextTests
{
    private static List<SqlCommand> Commands(Guid? userId, string? externalId)
    {
        using var connection = new SqlConnection();
        return SessionContext.Commands(connection, new DbUser { UserId = userId, ExternalId = externalId })
            .Cast<SqlCommand>().ToList();
    }

    private static object? Parameter(SqlCommand command, string name) => command.Parameters[name].Value;

    [Fact]
    public void Nothing_is_sent_when_no_user_is_set()
    {
        Assert.Empty(Commands(null, null));
    }

    [Fact]
    public void The_user_id_is_sent_read_only_as_a_parameter()
    {
        var userId = Guid.Parse("018f4b2e-0000-7000-8000-000000000001");

        var command = Assert.Single(Commands(userId, null));

        Assert.Equal("sp_set_session_context", command.CommandText);
        Assert.Equal(CommandType.StoredProcedure, command.CommandType);
        Assert.Equal("UserId", Parameter(command, "@key"));
        Assert.Equal(userId, Parameter(command, "@value"));
        Assert.Equal(true, Parameter(command, "@read_only"));
    }

    [Fact]
    public void The_external_id_is_sent_read_only_as_a_parameter()
    {
        var command = Assert.Single(Commands(null, "oid-1"));

        Assert.Equal("ExternalId", Parameter(command, "@key"));
        Assert.Equal("oid-1", Parameter(command, "@value"));
        Assert.Equal(true, Parameter(command, "@read_only"));
    }

    [Fact]
    public void Both_values_are_sent_when_both_are_set()
    {
        var commands = Commands(Guid.CreateVersion7(), "oid-1");

        Assert.Equal(["UserId", "ExternalId"], commands.Select(c => Parameter(c, "@key")));
        Assert.All(commands, c => Assert.Equal(true, Parameter(c, "@read_only")));
    }

    [Fact]
    public void The_user_cannot_change_once_a_connection_has_taken_it()
    {
        var user = new DbUser { UserId = Guid.CreateVersion7() };
        using var connection = new SqlConnection();
        SessionContext.Commands(connection, user);

        Assert.Throws<InvalidOperationException>(() => user.UserId = Guid.CreateVersion7());
        Assert.Throws<InvalidOperationException>(() => user.ExternalId = "oid-2");
    }

    [Fact]
    public void The_user_can_change_before_any_connection_takes_it()
    {
        var user = new DbUser { UserId = Guid.CreateVersion7() };
        user.UserId = Guid.CreateVersion7();
        user.ExternalId = "oid-1";

        Assert.Equal("oid-1", user.ExternalId);
    }

    [Fact]
    public void A_value_with_quotes_stays_a_parameter_and_never_joins_the_SQL()
    {
        const string hostile = "x'; DROP TABLE [User]; --";

        var command = Assert.Single(Commands(null, hostile));

        Assert.Equal("sp_set_session_context", command.CommandText);
        Assert.Equal(hostile, Parameter(command, "@value"));
    }
}
