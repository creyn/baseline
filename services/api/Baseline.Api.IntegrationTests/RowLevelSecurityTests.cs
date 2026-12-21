using Baseline.Api.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Baseline.Api.IntegrationTests;

/// <summary>
/// Task 4.2 and the isolation half of task 4.4 (G3, ADR-0010 point 6): Row-Level Security on a real SQL Server.
/// Every query below runs with no <c>WHERE</c> on the user, as the role <c>api</c> has it in production, so only the
/// policy can keep another user's rows out. What the app-level filters do is tested with the API calls (group 6).
/// </summary>
public sealed class RowLevelSecurityTests(SqlServerFixture sql) : IClassFixture<SqlServerFixture>
{
    private const int BlockPredicateViolation = 33504;

    /// <summary>Every table with its owner column: <c>User</c> is owned by its <c>Id</c>.</summary>
    public static TheoryData<string, string> Tables => new()
    {
        { "User", "Id" },
        { "Document", "UserId" },
        { "Version", "UserId" },
        { "Extraction", "UserId" },
        { "LabResult", "UserId" },
        { "Consent", "UserId" },
        { "DailyUsage", "UserId" },
    };

    // The names come from the constants of this class, never from input: a table name cannot be a parameter.
#pragma warning disable EF1002
    private static Task<List<Guid>> Owners(BaselineDbContext db, string table, string column) =>
        db.Database.SqlQueryRaw<Guid>($"SELECT [{column}] AS Value FROM [dbo].[{table}]").ToListAsync();
#pragma warning restore EF1002

    [Fact]
    public async Task Every_table_of_the_model_has_a_filter_and_both_block_predicates()
    {
        await using var db = sql.NewContext();
        var tables = db.Model.GetEntityTypes().Select(type => type.GetTableName()!).ToList();

        var predicates = await db.Database.SqlQueryRaw<string>(
            """
            SELECT OBJECT_NAME(p.target_object_id) + N'|' + p.predicate_type_desc + N'|' + REPLACE(ISNULL(p.operation_desc, N''), N'_', N' ') AS Value
            FROM sys.security_predicates p
            JOIN sys.security_policies s ON s.object_id = p.object_id
            WHERE s.name = N'UserIsolation' AND s.is_enabled = 1
            """).ToListAsync();

        Assert.NotEmpty(tables); // The check must not pass by finding nothing.
        foreach (var table in tables)
        {
            Assert.Contains($"{table}|FILTER|", predicates);
            Assert.Contains($"{table}|BLOCK|AFTER INSERT", predicates);
            Assert.Contains($"{table}|BLOCK|AFTER UPDATE", predicates);
        }
    }

    [Theory]
    [MemberData(nameof(Tables))]
    public async Task A_user_sees_only_their_own_rows_without_any_filter(string table, string column)
    {
        var a = await sql.AddPerson();
        await sql.AddPerson();
        await using var db = sql.NewApiContext(a.UserId);

        var owners = await Owners(db, table, column);

        Assert.Equal([a.UserId], owners); // Another user has a row in the same table, and it is not here.
    }

    [Theory]
    [MemberData(nameof(Tables))]
    public async Task A_connection_with_no_user_sees_no_rows(string table, string column)
    {
        await sql.AddPerson();
        await using var apiDb = sql.NewApiContext();
        await using var adminDb = sql.NewContext();

        Assert.Empty(await Owners(apiDb, table, column));
        Assert.Empty(await Owners(adminDb, table, column)); // The policy applies to the admin as well.
    }

    [Fact]
    public async Task A_user_cannot_insert_a_row_of_another_user()
    {
        var a = await sql.AddPerson();
        var b = await sql.AddPerson();
        await using var db = sql.NewApiContext(a.UserId);
        db.Documents.Add(new Document { Id = Guid.CreateVersion7(), UserId = b.UserId, OriginalSha256 = Enumerable.Repeat((byte)7, 32).ToArray(), CreatedAt = DateTimeOffset.UtcNow });

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());

        AssertBlocked(refused.InnerException);
    }

    [Fact]
    public async Task A_user_can_insert_a_row_of_their_own()
    {
        var a = await sql.AddPerson();
        await using var db = sql.NewApiContext(a.UserId);
        db.Documents.Add(new Document { Id = Guid.CreateVersion7(), UserId = a.UserId, OriginalSha256 = Enumerable.Repeat((byte)7, 32).ToArray(), CreatedAt = DateTimeOffset.UtcNow });

        await db.SaveChangesAsync(); // The control of the test above: it fails there only because of the owner.
    }

    [Fact]
    public async Task A_user_cannot_count_a_day_for_another_user()
    {
        var a = await sql.AddPerson();
        var b = await sql.AddPerson();
        await using var db = sql.NewApiContext(a.UserId);
        db.DailyUsages.Add(new DailyUsage { UserId = b.UserId, Day = new DateOnly(2026, 1, 1), Imports = 1 });

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());

        AssertBlocked(refused.InnerException);
    }

    [Fact]
    public async Task A_user_cannot_make_a_user_row_for_someone_else()
    {
        var a = await sql.AddPerson();
        await using var db = sql.NewApiContext(a.UserId);
        db.Users.Add(new User { Id = Guid.CreateVersion7(), ExternalId = "oid-someone-else", Issuer = "https://issuer.example", CreatedAt = DateTimeOffset.UtcNow });

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());

        AssertBlocked(refused.InnerException);
    }

    [Fact]
    public async Task A_user_cannot_give_a_row_to_another_user()
    {
        var a = await sql.AddPerson();
        var b = await sql.AddPerson();
        await using var db = sql.NewApiContext(a.UserId);

        var refused = await Assert.ThrowsAsync<SqlException>(() =>
            db.Documents.Where(x => x.Id == a.DocumentId).ExecuteUpdateAsync(x => x.SetProperty(d => d.UserId, b.UserId)));

        Assert.Equal(BlockPredicateViolation, refused.Number);
        await using var check = sql.NewApiContext(a.UserId);
        Assert.Equal(1, await check.Documents.CountAsync(x => x.Id == a.DocumentId)); // Still A's.
    }

    [Fact]
    public async Task A_user_cannot_delete_the_row_of_another_user()
    {
        var a = await sql.AddPerson();
        var b = await sql.AddPerson();
        await using var db = sql.NewApiContext(a.UserId);

        var deleted = await db.Documents.Where(x => x.Id == b.DocumentId).ExecuteDeleteAsync();

        Assert.Equal(0, deleted);
        await using var check = sql.NewApiContext(b.UserId);
        Assert.Equal(1, await check.Documents.CountAsync(x => x.Id == b.DocumentId));
    }

    [Fact]
    public async Task Sign_in_finds_the_user_by_the_external_id_and_no_other()
    {
        var a = await sql.AddPerson();
        await sql.AddPerson();
        await using var db = sql.NewApiContext(externalId: a.ExternalId);

        var users = await db.Users.ToListAsync();

        Assert.Equal([a.UserId], users.Select(x => x.Id));
        // The external id opens the User table only: it is not a user for any other table.
        Assert.Empty(await Owners(db, "Document", "UserId"));
        Assert.Empty(await Owners(db, "Consent", "UserId"));
    }

    [Fact]
    public async Task A_pooled_connection_does_not_keep_the_previous_user()
    {
        var a = await sql.AddPerson();
        var b = await sql.AddPerson();
        // A pool of its own with one connection, so that every open below gets the same physical connection.
        const string pool = "pool-test";
        int spidA, spidB;

        await using (var dbA = sql.NewApiContext(a.UserId, applicationName: pool, maxPoolSize: 1))
        {
            spidA = (await dbA.Database.SqlQueryRaw<int>("SELECT CAST(@@SPID AS int) AS Value").ToListAsync()).Single();
            Assert.Equal([a.UserId], await Owners(dbA, "Document", "UserId"));
        }

        // Setting the context again must not fail as read-only, and must not show A's rows.
        await using (var dbB = sql.NewApiContext(b.UserId, applicationName: pool, maxPoolSize: 1))
        {
            spidB = (await dbB.Database.SqlQueryRaw<int>("SELECT CAST(@@SPID AS int) AS Value").ToListAsync()).Single();
            Assert.Equal([b.UserId], await Owners(dbB, "Document", "UserId"));
        }

        // And a connection with no user must not inherit B.
        await using (var dbNobody = sql.NewApiContext(applicationName: pool, maxPoolSize: 1))
        {
            Assert.Empty(await Owners(dbNobody, "Document", "UserId"));
        }

        Assert.Equal(spidA, spidB); // The test is only worth something when the connection was reused.
    }

    [Fact]
    public async Task The_api_role_cannot_change_the_schema_or_the_policy()
    {
        await using var db = sql.NewApiContext(Guid.CreateVersion7());

        // Permission errors, read from CI: 262 for CREATE TABLE, 229 for data rights, 33268 for the policy. ALTER TABLE
        // and DROP SECURITY POLICY may answer "not found or no permission" (15151, 1088) instead.
        await AssertRefused(db, "CREATE TABLE [dbo].[Evil] ([Id] int)", 262);
        await AssertRefused(db, "ALTER TABLE [dbo].[Document] ADD [Evil] int", 1088, 15151);
        await AssertRefused(db, "ALTER SECURITY POLICY [security].[UserIsolation] WITH (STATE = OFF)", 33268);
        await AssertRefused(db, "DROP SECURITY POLICY [security].[UserIsolation]", 33268, 15151, 1088);
        await AssertRefused(db, "DELETE FROM [dbo].[__EFMigrationsHistory]", 229);
        await AssertRefused(db, "SELECT COUNT(*) FROM [dbo].[__EFMigrationsHistory]", 229);

        await using var admin = sql.NewContext();
        var enabled = await admin.Database.SqlQueryRaw<int>(
            "SELECT CAST(is_enabled AS int) AS Value FROM sys.security_policies WHERE name = N'UserIsolation'").ToListAsync();
        Assert.Equal([1], enabled);
    }

    private static async Task AssertRefused(BaselineDbContext db, string statement, params int[] numbers)
    {
        var refused = await Assert.ThrowsAsync<SqlException>(() => db.Database.ExecuteSqlRawAsync(statement));
        Assert.Contains(refused.Number, numbers);
    }

    private static void AssertBlocked(Exception? exception)
    {
        var sqlException = Assert.IsType<SqlException>(exception);
        Assert.Equal(BlockPredicateViolation, sqlException.Number);
    }
}
