using System.Data;
using Baseline.Api.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Xunit;

namespace Baseline.Api.IntegrationTests;

/// <summary>
/// Task 4.3 and the sweeper half of task 4.4 (ADR-0005 point 7, ADR-0010 point 6, G3): the role <c>sweeper</c> on a
/// real SQL Server. It has no right on any table and works across users only through three stored procedures.
/// The thresholds (age, number of resends) are arguments here, as the code that calls the procedures passes them.
/// </summary>
public sealed class SweeperTests(SqlServerFixture sql) : IClassFixture<SqlServerFixture>
{
    private const int PermissionDenied = 229;

    private static readonly DateTimeOffset Old = DateTimeOffset.UtcNow.AddHours(-1);

    /// <summary>
    /// Every table of the model with the column of its key, as the RLS coverage test takes them: a table added later is
    /// tested without a change here. The model is built without a connection.
    /// </summary>
    public static TheoryData<string, string> Tables
    {
        get
        {
            using var db = new BaselineDbContext(new DbContextOptionsBuilder<BaselineDbContext>().UseSqlServer("Server=none").Options);
            var data = new TheoryData<string, string>();
            foreach (var type in db.Model.GetEntityTypes())
            {
                var table = type.GetTableName()!;
                data.Add(table, type.FindPrimaryKey()!.Properties[0].GetColumnName(StoreObjectIdentifier.Table(table))!);
            }
            return data;
        }
    }

    public static TheoryData<string, string> SweeperProcedures => new()
    {
        { "sweeper.StuckVersions", "@OlderThan = '2000-01-01'" },
        { "sweeper.MarkResent", "@VersionId = '00000000-0000-0000-0000-000000000001', @ResendCount = 0" },
        { "sweeper.TimeOut", "@VersionId = '00000000-0000-0000-0000-000000000001', @MaxResends = 3, @OlderThan = '2000-01-01'" },
    };

    // Names come from this class's constants: a table name cannot be a parameter.
    [Theory]
    [MemberData(nameof(Tables))]
    public async Task The_sweeper_has_no_right_to_read_a_table(string table, string _)
    {
        await using var db = sql.NewSweeperContext();

        Assert.Equal(PermissionDenied, await ErrorOf(db, $"SELECT * FROM [dbo].[{table}]"));
    }

    [Theory]
    [MemberData(nameof(Tables))]
    public async Task The_sweeper_has_no_right_to_change_a_table(string table, string key)
    {
        await using var db = sql.NewSweeperContext();

        Assert.Equal(PermissionDenied, await ErrorOf(db, $"UPDATE [dbo].[{table}] SET [{key}] = [{key}]"));
    }

    [Theory]
    [MemberData(nameof(Tables))]
    public async Task The_sweeper_has_no_right_to_delete_from_a_table(string table, string _)
    {
        await using var db = sql.NewSweeperContext();

        Assert.Equal(PermissionDenied, await ErrorOf(db, $"DELETE FROM [dbo].[{table}]"));
    }

    [Theory]
    [MemberData(nameof(SweeperProcedures))]
    public async Task The_api_cannot_execute_the_sweepers_procedures(string procedure, string arguments)
    {
        await using var db = sql.NewApiContext(Guid.CreateVersion7());

        Assert.Equal(PermissionDenied, await ErrorOf(db, $"EXEC {procedure} {arguments}"));
    }

    /// <summary>
    /// The script of <see cref="DatabaseUsers"/> is parsed, not run: CI's SQL Server cannot make a user of type E.
    /// A syntax error in it, or in the names it builds, shows here.
    /// </summary>
    [Theory]
    [InlineData(DatabaseUsers.ApiRole)]
    [InlineData(DatabaseUsers.SweeperRole)]
    public async Task The_script_for_a_database_user_parses(string role)
    {
        var script = DatabaseUsers.CreateSql("baseline-identity", Guid.NewGuid(), role);
        await using var db = sql.NewContext();
        var connection = await Open(db);
        await using (var on = connection.CreateCommand())
        {
            on.CommandText = "SET PARSEONLY ON";
            await on.ExecuteNonQueryAsync();
        }
        try
        {
            await using var command = connection.CreateCommand();
            command.CommandText = script;
            await command.ExecuteNonQueryAsync(); // A syntax error throws; nothing runs.
        }
        finally
        {
            await using var off = connection.CreateCommand();
            off.CommandText = "SET PARSEONLY OFF";
            await off.ExecuteNonQueryAsync();
        }
    }

    /// <summary>
    /// Run, not only parsed: the check of the other role comes first, so a user made <c>WITHOUT LOGIN</c> reaches it.
    /// The user is left in its first role only, and nothing else runs.
    /// </summary>
    [Theory]
    [InlineData(DatabaseUsers.ApiRole, DatabaseUsers.SweeperRole)]
    [InlineData(DatabaseUsers.SweeperRole, DatabaseUsers.ApiRole)]
    public async Task A_member_of_one_role_is_refused_the_other(string member, string asked)
    {
        var name = "baseline-" + Guid.NewGuid().ToString("N")[..12];
        await using var db = sql.NewContext();
        var connection = await Open(db);
        await Execute(connection, $"CREATE USER [{name}] WITHOUT LOGIN; ALTER ROLE [{member}] ADD MEMBER [{name}];");
        try
        {
            var error = await Assert.ThrowsAsync<SqlException>(
                () => Execute(connection, DatabaseUsers.CreateSql(name, Guid.NewGuid(), asked)));
            Assert.Equal(DatabaseUsers.OtherRoleError, error.Number);

            await using var roles = connection.CreateCommand();
            roles.CommandText = """
                SELECT r.name FROM sys.database_role_members rm
                JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
                JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id
                WHERE m.name = @name
                """;
            roles.Parameters.AddWithValue("@name", name);
            var names = new List<string>();
            await using (var reader = await roles.ExecuteReaderAsync())
            {
                while (await reader.ReadAsync())
                {
                    names.Add(reader.GetString(0));
                }
            }
            Assert.Equal(new[] { member }, names);
        }
        finally
        {
            await Execute(connection, $"ALTER ROLE [{member}] DROP MEMBER [{name}]; DROP USER [{name}];");
        }
    }

    [Fact]
    public async Task Stuck_versions_of_two_users_are_found_and_nothing_else()
    {
        var a = await sql.AddPerson();
        var b = await sql.AddPerson();
        var stuckA = await sql.AddVersion(a, VersionStatus.Uploaded, Old, resendCount: 2);
        var stuckB = await sql.AddVersion(b, VersionStatus.Uploaded, Old);
        var fresh = await sql.AddVersion(a, VersionStatus.Uploaded, DateTimeOffset.UtcNow);
        // Old, but not Uploaded: the PendingReview version AddPerson made is the same kind.
        var reviewed = await sql.AddVersion(b, VersionStatus.PendingReview, Old);
        await using var db = sql.NewSweeperContext();

        var found = await StuckVersions(db, DateTimeOffset.UtcNow.AddMinutes(-10));

        Assert.Contains(found, v => v == new Stuck(stuckA, a.DocumentId, a.UserId, 2));
        Assert.Contains(found, v => v == new Stuck(stuckB, b.DocumentId, b.UserId, 0));
        Assert.DoesNotContain(found, v => v.Id == fresh);
        Assert.DoesNotContain(found, v => v.Id == reviewed);
        Assert.DoesNotContain(found, v => v.Id == a.VersionId || v.Id == b.VersionId);
    }

    [Fact]
    public async Task Stuck_versions_say_nothing_but_their_ids_and_the_resend_count()
    {
        var person = await sql.AddPerson();
        await sql.AddVersion(person, VersionStatus.Uploaded, Old);
        await using var db = sql.NewSweeperContext();
        var connection = await Open(db);
        await using var command = connection.CreateCommand();
        command.CommandText = "sweeper.StuckVersions";
        command.CommandType = CommandType.StoredProcedure;
        command.Parameters.Add(new SqlParameter("@OlderThan", SqlDbType.DateTimeOffset) { Value = DateTimeOffset.UtcNow });
        await using var reader = await command.ExecuteReaderAsync();

        var columns = Enumerable.Range(0, reader.FieldCount).Select(reader.GetName).ToList();

        Assert.Equal(["Id", "DocumentId", "UserId", "ResendCount"], columns);
    }

    [Fact]
    public async Task A_resend_is_counted_once_even_when_two_sweeps_mark_it()
    {
        var person = await sql.AddPerson();
        var id = await sql.AddVersion(person, VersionStatus.Uploaded, Old);
        await using var sweeper = sql.NewSweeperContext();

        var first = await MarkResent(sweeper, id, 0);
        var second = await MarkResent(sweeper, id, 0); // The other sweep read the same count.

        Assert.Equal(1, first);
        Assert.Equal(0, second);
        var version = await Read(person, id);
        Assert.Equal(1, version.ResendCount);
        Assert.True(version.StatusChangedAt > Old.AddMinutes(30), "The mark restarts the waiting time.");
        Assert.Equal(VersionStatus.Uploaded, version.Status);
    }

    [Fact]
    public async Task A_resend_is_not_counted_for_a_version_that_moved_on()
    {
        var person = await sql.AddPerson();
        var id = await sql.AddVersion(person, VersionStatus.PendingReview, Old);
        await using var sweeper = sql.NewSweeperContext();

        Assert.Equal(0, await MarkResent(sweeper, id, 0));
        Assert.Equal(0, (await Read(person, id)).ResendCount);
    }

    [Fact]
    public async Task A_version_times_out_only_after_the_last_resend()
    {
        var person = await sql.AddPerson();
        var id = await sql.AddVersion(person, VersionStatus.Uploaded, Old, resendCount: 2);
        await using var sweeper = sql.NewSweeperContext();

        var waited = DateTimeOffset.UtcNow.AddMinutes(-10);
        Assert.Equal(0, await TimeOut(sweeper, id, 3, waited)); // Two resends of three.
        Assert.Equal(VersionStatus.Uploaded, (await Read(person, id)).Status);

        Assert.Equal(1, await MarkResent(sweeper, id, 2)); // The third resend.
        Assert.Equal(0, await TimeOut(sweeper, id, 3, waited)); // Marked just now: the last resend has not waited yet.
        Assert.Equal(1, await TimeOut(sweeper, id, 3, DateTimeOffset.UtcNow.AddMinutes(1)));

        var version = await Read(person, id);
        Assert.Equal(VersionStatus.Failed, version.Status);
        Assert.Equal(FailReason.Timeout, version.FailReason);
        Assert.True(version.StatusChangedAt > Old.AddMinutes(30));
        Assert.Equal(0, await TimeOut(sweeper, id, 3, DateTimeOffset.UtcNow.AddMinutes(1))); // Forward-only: a second time changes nothing.
    }

    [Fact]
    public async Task A_version_that_is_not_uploaded_does_not_time_out()
    {
        var person = await sql.AddPerson();
        var id = await sql.AddVersion(person, VersionStatus.PendingReview, Old, resendCount: 3);
        await using var sweeper = sql.NewSweeperContext();

        Assert.Equal(0, await TimeOut(sweeper, id, 3, DateTimeOffset.UtcNow.AddMinutes(1)));
        Assert.Equal(VersionStatus.PendingReview, (await Read(person, id)).Status);
    }

    private sealed record Stuck(Guid Id, Guid DocumentId, Guid UserId, byte ResendCount);

    // The three calls below are the sweeper's: stored procedures, with the thresholds as arguments.
    private static async Task<List<Stuck>> StuckVersions(BaselineDbContext db, DateTimeOffset olderThan)
    {
        var connection = await Open(db);
        await using var command = connection.CreateCommand();
        command.CommandText = "sweeper.StuckVersions";
        command.CommandType = CommandType.StoredProcedure;
        command.Parameters.Add(new SqlParameter("@OlderThan", SqlDbType.DateTimeOffset) { Value = olderThan });
        await using var reader = await command.ExecuteReaderAsync();
        var found = new List<Stuck>();
        while (await reader.ReadAsync())
        {
            found.Add(new Stuck(reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2), reader.GetByte(3)));
        }
        return found;
    }

    private static Task<int> MarkResent(BaselineDbContext db, Guid versionId, byte resendCount) =>
        Changed(db, "sweeper.MarkResent", ("@VersionId", SqlDbType.UniqueIdentifier, versionId), ("@ResendCount", SqlDbType.TinyInt, resendCount));

    private static Task<int> TimeOut(BaselineDbContext db, Guid versionId, byte maxResends, DateTimeOffset olderThan) =>
        Changed(db, "sweeper.TimeOut", ("@VersionId", SqlDbType.UniqueIdentifier, versionId), ("@MaxResends", SqlDbType.TinyInt, maxResends), ("@OlderThan", SqlDbType.DateTimeOffset, olderThan));

    private static async Task<int> Changed(BaselineDbContext db, string procedure, params (string Name, SqlDbType Type, object Value)[] arguments)
    {
        var connection = await Open(db);
        await using var command = connection.CreateCommand();
        command.CommandText = procedure;
        command.CommandType = CommandType.StoredProcedure;
        foreach (var (name, type, value) in arguments)
        {
            command.Parameters.Add(new SqlParameter(name, type) { Value = value });
        }
        return (int)(await command.ExecuteScalarAsync())!;
    }

    /// <summary>The number of the SQL error a statement raises as this context's login, or 0 when it runs.</summary>
    private static async Task<int> ErrorOf(BaselineDbContext db, string statement)
    {
        var connection = await Open(db);
        await using var command = connection.CreateCommand();
        command.CommandText = statement;
        try
        {
            await using var reader = await command.ExecuteReaderAsync();
            return 0;
        }
        catch (SqlException error)
        {
            return error.Number;
        }
    }

    private static async Task Execute(SqlConnection connection, string text)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = text;
        await command.ExecuteNonQueryAsync();
    }

    // The connection is the context's own, so it is closed with the context. EF's interceptor does not run for a
    // connection opened here: the sweeper sets no user.
    private static async Task<SqlConnection> Open(BaselineDbContext db)
    {
        var connection = (SqlConnection)db.Database.GetDbConnection();
        if (connection.State != ConnectionState.Open)
        {
            await connection.OpenAsync();
        }
        return connection;
    }

    // Read as the person who owns the version: Row-Level Security shows nothing else.
    private async Task<DocumentVersion> Read(Person person, Guid versionId)
    {
        await using var db = sql.NewContext(person.UserId, person.ExternalId);
        return await db.Versions.AsNoTracking().SingleAsync(v => v.Id == versionId);
    }
}
