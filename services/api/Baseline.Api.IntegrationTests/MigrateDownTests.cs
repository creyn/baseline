using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Xunit;

namespace Baseline.Api.IntegrationTests;

/// <summary>
/// Task 4.4: the Down of RowLevelSecurity and of SweeperProcedures works with members in the roles, and the migration can be applied again.
/// The class has a database of its own (the fixture), so nothing else runs against it meanwhile.
/// </summary>
public sealed class MigrateDownTests(SqlServerFixture sql) : IClassFixture<SqlServerFixture>
{
    [Fact]
    public async Task The_row_level_security_migration_goes_down_and_up_again()
    {
        await using var db = sql.NewContext();
        var initial = db.Database.GetMigrations().First(id => id.EndsWith("_Initial", StringComparison.Ordinal));
        var migrator = db.GetService<IMigrator>();

        // The fixture's api login is a member of the role: the Down must take it out first.
        await migrator.MigrateAsync(initial);
        Assert.Empty(await Names(db, "SELECT name AS Value FROM sys.security_policies"));
        Assert.Empty(await Names(db, "SELECT name AS Value FROM sys.database_principals WHERE name IN (N'api', N'sweeper')"));
        Assert.Empty(await Names(db, "SELECT name AS Value FROM sys.schemas WHERE name = N'sweeper'"));

        await migrator.MigrateAsync();
        Assert.Equal(["UserIsolation"], await Names(db, "SELECT name AS Value FROM sys.security_policies"));
        Assert.Equal(["MarkResent", "StuckVersions", "TimeOut"], await Names(db,
            "SELECT p.name AS Value FROM sys.procedures p JOIN sys.schemas s ON s.schema_id = p.schema_id WHERE s.name = N'sweeper' ORDER BY p.name"));
    }

    private static Task<List<string>> Names(DbContext db, string query) =>
        db.Database.SqlQueryRaw<string>(query).ToListAsync();
}
