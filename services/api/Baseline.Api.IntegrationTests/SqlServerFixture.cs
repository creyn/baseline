using System.Security.Cryptography;
using Baseline.Api.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Baseline.Api.IntegrationTests;

/// <summary>One person with a row in every table, made by <see cref="SqlServerFixture.AddPerson"/>.</summary>
public sealed record Person(Guid UserId, string ExternalId, Guid DocumentId, Guid VersionId);

/// <summary>
/// An empty database on the SQL Server of CI, with every migration applied. The server comes from the
/// environment variable <see cref="Variable"/>, which CI sets with a password it generated for the job.
/// Each test class gets a database of its own and drops it at the end.
/// <para>
/// Row-Level Security applies to every login, the admin of the test server included: a context that names no user
/// sees no rows. So <see cref="NewContext"/> takes the user whose rows the test works with. The database also has one
/// login that is a member of the role <c>api</c>, the rights of the API in production: <see cref="NewApiContext"/>.
/// </para>
/// </summary>
public sealed class SqlServerFixture : IAsyncLifetime
{
    public const string Variable = "BASELINE_TEST_SQL";

    private SqlConnectionStringBuilder _admin = new();
    private string _database = "";
    private string _apiLogin = "";
    private string _apiLoginSecret = "";

    public async Task InitializeAsync()
    {
        var server = Environment.GetEnvironmentVariable(Variable);
        // A missing server is a failure, not a skip: a skipped test would look like a green CI.
        Assert.False(string.IsNullOrEmpty(server), $"{Variable} must hold the connection to an empty SQL Server.");

        _database = $"baseline_{Guid.NewGuid():N}";
        _admin = new SqlConnectionStringBuilder(server) { InitialCatalog = _database };
        await using (var db = NewContext())
        {
            await db.Database.MigrateAsync();
        }

        // Made at run time, never kept: the login exists only while the database does.
        _apiLogin = $"api_{Guid.NewGuid():N}";
        _apiLoginSecret = $"Aa1!{Guid.NewGuid():N}";
        await using var master = new SqlConnection(new SqlConnectionStringBuilder(_admin.ConnectionString) { InitialCatalog = "master" }.ConnectionString);
        await master.OpenAsync();
        // CREATE LOGIN takes its secret as a literal, so the server builds the statement from a parameter.
        await using (var create = new SqlCommand(
            $$"""
            DECLARE @sql nvarchar(max) = N'CREATE LOGIN [{{_apiLogin}}] WITH PASSWORD = ' + QUOTENAME(@secret, '''') + N', CHECK_POLICY = OFF;';
            EXEC (@sql);
            """, master))
        {
            create.Parameters.AddWithValue("@secret", _apiLoginSecret);
            await create.ExecuteNonQueryAsync();
        }
        await master.ChangeDatabaseAsync(_database);
        await Execute(master, $"CREATE USER [{_apiLogin}] FOR LOGIN [{_apiLogin}]; ALTER ROLE [api] ADD MEMBER [{_apiLogin}];");
    }

    public async Task DisposeAsync()
    {
        await using (var db = NewContext())
        {
            await db.Database.EnsureDeletedAsync();
        }
        SqlConnection.ClearAllPools();
        if (_apiLogin == "")
        {
            return; // The login was never made: InitializeAsync failed before it.
        }
        await using var master = new SqlConnection(new SqlConnectionStringBuilder(_admin.ConnectionString) { InitialCatalog = "master" }.ConnectionString);
        await master.OpenAsync();
        await Execute(master, $"DROP LOGIN [{_apiLogin}];");
    }

    /// <summary>A context as the test server's admin, working for the user, or for nobody when both are null.</summary>
    public BaselineDbContext NewContext(Guid? userId = null, string? externalId = null) =>
        Create(_admin.ConnectionString, userId, externalId);

    /// <summary>
    /// A context as a member of the role <c>api</c>. <paramref name="applicationName"/> and <paramref name="maxPoolSize"/>
    /// give the connections a pool of their own, for the test of the pool.
    /// </summary>
    public BaselineDbContext NewApiContext(Guid? userId = null, string? externalId = null, string? applicationName = null, int? maxPoolSize = null)
    {
        var builder = new SqlConnectionStringBuilder(_admin.ConnectionString) { UserID = _apiLogin, Password = _apiLoginSecret };
        if (applicationName is not null)
        {
            builder.ApplicationName = applicationName;
        }
        if (maxPoolSize is { } size)
        {
            builder.MaxPoolSize = size;
        }
        return Create(builder.ConnectionString, userId, externalId);
    }

    /// <summary>A new user with a row in every table, written with that user's own context.</summary>
    public async Task<Person> AddPerson()
    {
        var userId = Guid.CreateVersion7();
        var externalId = $"oid-{Guid.NewGuid():N}";
        var documentId = Guid.CreateVersion7();
        var versionId = Guid.CreateVersion7();
        var now = DateTimeOffset.UtcNow;
        await using var db = NewContext(userId, externalId);
        db.Users.Add(new User { Id = userId, ExternalId = externalId, Issuer = "https://issuer.example", CreatedAt = now });
        db.Consents.Add(new Consent { UserId = userId, TextVersion = "v1", GivenAt = now });
        db.DailyUsages.Add(new DailyUsage { UserId = userId, Day = DateOnly.FromDateTime(now.UtcDateTime), Imports = 1 });
        db.Documents.Add(new Document { Id = documentId, UserId = userId, OriginalSha256 = RandomNumberGenerator.GetBytes(32), CreatedAt = now });
        db.Versions.Add(new DocumentVersion
        {
            Id = versionId,
            DocumentId = documentId,
            UserId = userId,
            ZipSha256 = Hash(2),
            Status = VersionStatus.PendingReview,
            StatusChangedAt = now,
            CreatedAt = now,
        });
        db.Extractions.Add(new Extraction
        {
            VersionId = versionId,
            UserId = userId,
            Model = "model-1",
            PromptVersion = "extract.v1",
            ExtractorVersion = "1",
            ExtractedAt = now,
            Unread = "[]",
        });
        db.LabResults.Add(new LabResult
        {
            Id = Guid.CreateVersion7(),
            VersionId = versionId,
            UserId = userId,
            Ordinal = 1,
            PrintedName = "Test",
            Value = "1",
            RangeKind = RangeKind.None,
            Dates = "[]",
            PageSha256 = Hash(3),
            Source = "{}",
        });
        await db.SaveChangesAsync();
        return new Person(userId, externalId, documentId, versionId);
    }

    // A fixed byte pattern, not a real hash: only its uniqueness matters here.
    private static byte[] Hash(byte seed) => Enumerable.Repeat(seed, 32).ToArray();

    private static BaselineDbContext Create(string connectionString, Guid? userId, string? externalId) =>
        new(new DbContextOptionsBuilder<BaselineDbContext>()
            .UseSqlServer(connectionString)
            .AddInterceptors(new SessionContextInterceptor(new DbUser { UserId = userId, ExternalId = externalId }))
            .Options);

    // The names and the password are made here from a Guid, never from a test's input.
    private static async Task Execute(SqlConnection connection, string sql)
    {
        await using var command = new SqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync();
    }
}
