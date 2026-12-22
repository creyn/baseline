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
/// login that is a member of the role <c>api</c>, the rights of the API in production: <see cref="NewApiContext"/>. Another is a member of the role <c>sweeper</c>:
/// <see cref="NewSweeperContext"/>.
/// </para>
/// </summary>
public sealed class SqlServerFixture : IAsyncLifetime
{
    public const string Variable = "BASELINE_TEST_SQL";

    private SqlConnectionStringBuilder _admin = new();
    private string _database = "";
    private string _apiLogin = "";
    private string _apiLoginSecret = "";
    private string _sweeperLogin = "";
    private string _sweeperLoginSecret = "";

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

        // Made at run time, never kept: the logins exist only while the database does.
        _apiLogin = $"api_{Guid.NewGuid():N}";
        _apiLoginSecret = $"Aa1!{Guid.NewGuid():N}";
        _sweeperLogin = $"sweeper_{Guid.NewGuid():N}";
        _sweeperLoginSecret = $"Aa1!{Guid.NewGuid():N}";
        await using var master = new SqlConnection(new SqlConnectionStringBuilder(_admin.ConnectionString) { InitialCatalog = "master" }.ConnectionString);
        await master.OpenAsync();
        await CreateLogin(master, _apiLogin, _apiLoginSecret);
        await CreateLogin(master, _sweeperLogin, _sweeperLoginSecret);
        await master.ChangeDatabaseAsync(_database);
        await Execute(master, $"CREATE USER [{_apiLogin}] FOR LOGIN [{_apiLogin}]; ALTER ROLE [api] ADD MEMBER [{_apiLogin}];");
        await Execute(master, $"CREATE USER [{_sweeperLogin}] FOR LOGIN [{_sweeperLogin}]; ALTER ROLE [sweeper] ADD MEMBER [{_sweeperLogin}];");
    }

    // CREATE LOGIN takes its secret as a literal, so the server builds the statement from a parameter.
    private static async Task CreateLogin(SqlConnection master, string login, string secret)
    {
        await using var create = new SqlCommand(
            $$"""
            DECLARE @sql nvarchar(max) = N'CREATE LOGIN [{{login}}] WITH PASSWORD = ' + QUOTENAME(@secret, '''') + N', CHECK_POLICY = OFF;';
            EXEC (@sql);
            """, master);
        create.Parameters.AddWithValue("@secret", secret);
        await create.ExecuteNonQueryAsync();
    }

    public async Task DisposeAsync()
    {
        await using (var db = NewContext())
        {
            await db.Database.EnsureDeletedAsync();
        }
        SqlConnection.ClearAllPools();
        await using var master = new SqlConnection(new SqlConnectionStringBuilder(_admin.ConnectionString) { InitialCatalog = "master" }.ConnectionString);
        await master.OpenAsync();
        // An empty name: the login was never made, because InitializeAsync failed before it.
        foreach (var login in new[] { _apiLogin, _sweeperLogin }.Where(login => login != ""))
        {
            await Execute(master, $"DROP LOGIN [{login}];");
        }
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

    /// <summary>
    /// A context as a member of the role <c>sweeper</c>, which has no right on any table: it can only execute the
    /// procedures of the schema <c>sweeper</c>. It sets no user, as the sweeper does not work for one.
    /// </summary>
    public BaselineDbContext NewSweeperContext() =>
        Create(new SqlConnectionStringBuilder(_admin.ConnectionString) { UserID = _sweeperLogin, Password = _sweeperLoginSecret }.ConnectionString, null, null);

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

    /// <summary>
    /// One more version of the person's document, written with that person's own context. Its ZIP hash is random,
    /// so any number of them can exist next to the one <see cref="AddPerson"/> made.
    /// </summary>
    public async Task<Guid> AddVersion(Person person, string status, DateTimeOffset statusChangedAt, byte resendCount = 0)
    {
        var versionId = Guid.CreateVersion7();
        await using var db = NewContext(person.UserId, person.ExternalId);
        db.Versions.Add(new DocumentVersion
        {
            Id = versionId,
            DocumentId = person.DocumentId,
            UserId = person.UserId,
            ZipSha256 = RandomNumberGenerator.GetBytes(32),
            Status = status,
            StatusChangedAt = statusChangedAt,
            ResendCount = resendCount,
            CreatedAt = statusChangedAt,
        });
        await db.SaveChangesAsync();
        return versionId;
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
