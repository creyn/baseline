using Baseline.Api.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Baseline.Api.IntegrationTests;

/// <summary>
/// An empty database on the SQL Server of CI, with every migration applied. The server comes from the
/// environment variable <see cref="Variable"/>, which CI sets with a password it generated for the job.
/// Each test class gets a database of its own and drops it at the end.
/// </summary>
public sealed class SqlServerFixture : IAsyncLifetime
{
    public const string Variable = "BASELINE_TEST_SQL";

    private string _connectionString = "";

    public async Task InitializeAsync()
    {
        var server = Environment.GetEnvironmentVariable(Variable);
        // A missing server is a failure, not a skip: a skipped test would look like a green CI.
        Assert.False(string.IsNullOrEmpty(server), $"{Variable} must hold the connection to an empty SQL Server.");

        _connectionString = new SqlConnectionStringBuilder(server) { InitialCatalog = $"baseline_{Guid.NewGuid():N}" }.ConnectionString;
        await using var db = NewContext();
        await db.Database.MigrateAsync();
    }

    public async Task DisposeAsync()
    {
        await using var db = NewContext();
        await db.Database.EnsureDeletedAsync();
    }

    public BaselineDbContext NewContext() =>
        new(new DbContextOptionsBuilder<BaselineDbContext>().UseSqlServer(_connectionString).Options);
}
