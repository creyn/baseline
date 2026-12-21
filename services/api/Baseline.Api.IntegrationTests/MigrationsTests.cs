using Baseline.Api.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Baseline.Api.IntegrationTests;

/// <summary>
/// Task 4.4 (first half): every migration on an empty SQL Server makes the tables of docs/data-model.md, the
/// filtered unique indexes of ADR-0006 and ADR-0016 refuse what they must, and deletion cascades (G5, ADR-0012,
/// point 10). Every row is written with the context of its user, because Row-Level Security applies to every login; the policy
/// itself is tested in RowLevelSecurityTests.
/// </summary>
public sealed class MigrationsTests(SqlServerFixture sql) : IClassFixture<SqlServerFixture>
{
    private const int UniqueIndexViolation = 2601;
    private const int UniqueConstraintViolation = 2627;
    private const int CheckConstraintViolation = 547;

    /// <summary>A document and its user: every row below it takes the same <c>UserId</c>.</summary>
    private sealed record Doc(Guid Id, Guid UserId);

    [Fact]
    public async Task The_migrations_make_every_table_of_the_model()
    {
        await using var db = sql.NewContext();
        var expected = db.Model.GetEntityTypes().Select(type => type.GetTableName()!).ToList();

        var tables = await db.Database.SqlQueryRaw<string>("SELECT name AS Value FROM sys.tables").ToListAsync();

        Assert.NotEmpty(expected); // The check must not pass by finding nothing.
        foreach (var table in expected)
        {
            Assert.Contains(table, tables);
        }
    }

    [Fact]
    public async Task The_migrations_make_the_filtered_unique_indexes()
    {
        await using var db = sql.NewContext();

        var filters = await db.Database.SqlQueryRaw<string>(
            "SELECT name AS Value FROM sys.indexes WHERE is_unique = 1 AND has_filter = 1").ToListAsync();

        Assert.Contains("IX_Version_DocumentId_ZipSha256", filters);
        Assert.Contains("IX_Version_DocumentId_Approved", filters);
    }

    [Fact]
    public async Task A_document_has_at_most_one_approved_version()
    {
        var document = await AddDocument();
        await AddVersion(document, VersionStatus.Approved, Hash(1));

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => AddVersion(document, VersionStatus.Approved, Hash(2)));

        AssertUniqueViolation(refused);
    }

    [Fact]
    public async Task A_second_approved_version_is_allowed_once_the_first_is_archived()
    {
        var document = await AddDocument();
        var first = await AddVersion(document, VersionStatus.Approved, Hash(1));
        await SetStatus(document, first, VersionStatus.Archived);

        await AddVersion(document, VersionStatus.Approved, Hash(2));
    }

    [Fact]
    public async Task The_same_zip_cannot_make_a_second_live_version()
    {
        var document = await AddDocument();
        await AddVersion(document, VersionStatus.Uploaded, Hash(1));

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => AddVersion(document, VersionStatus.Uploaded, Hash(1)));

        AssertUniqueViolation(refused);
    }

    [Fact]
    public async Task The_same_zip_makes_a_new_version_once_the_first_has_failed()
    {
        var document = await AddDocument();
        var first = await AddVersion(document, VersionStatus.Uploaded, Hash(1));
        await SetStatus(document, first, VersionStatus.Failed);

        await AddVersion(document, VersionStatus.Uploaded, Hash(1));
    }

    [Fact]
    public async Task Reprocessed_copies_have_no_hash_and_never_collide()
    {
        var document = await AddDocument();
        await AddVersion(document, VersionStatus.PendingReview, zipSha256: null);

        await AddVersion(document, VersionStatus.PendingReview, zipSha256: null);
    }

    [Fact]
    public async Task The_same_zip_of_another_document_is_not_a_collision()
    {
        var first = await AddDocument();
        var second = await AddDocument();
        await AddVersion(first, VersionStatus.Uploaded, Hash(1));

        await AddVersion(second, VersionStatus.Uploaded, Hash(1));
    }

    [Fact]
    public async Task Deleting_a_document_deletes_its_versions_extractions_and_results()
    {
        var document = await AddDocument();
        var kept = await AddDocument();
        foreach (var owner in new[] { document, kept })
        {
            var version = await AddVersion(owner, VersionStatus.PendingReview, Hash(1));
            await AddExtractionAndResult(owner, version);
        }

        await using (var db = sql.NewContext(document.UserId))
        {
            await db.Documents.Where(x => x.Id == document.Id).ExecuteDeleteAsync();
        }

        // Each owner's rows are read with that owner's context: the policy hides the rest, so the zeros below
        // are real only because the same context sees the rows when they exist (the other document).
        await using var check = sql.NewContext(document.UserId);
        Assert.Equal(0, await check.Versions.CountAsync(x => x.DocumentId == document.Id));
        Assert.Equal(0, await check.Extractions.CountAsync(x => x.UserId == document.UserId));
        Assert.Equal(0, await check.LabResults.CountAsync(x => x.UserId == document.UserId));
        // The rows of the other document stay, so the check cannot pass by deleting everything.
        await using var checkKept = sql.NewContext(kept.UserId);
        Assert.Equal(1, await checkKept.Versions.CountAsync(x => x.DocumentId == kept.Id));
        Assert.Equal(1, await checkKept.Extractions.CountAsync(x => x.UserId == kept.UserId));
        Assert.Equal(1, await checkKept.LabResults.CountAsync(x => x.UserId == kept.UserId));
    }

    [Fact]
    public async Task Deleting_a_user_deletes_its_consents()
    {
        var user = await AddUser("oid-deleted");
        var other = await AddUser("oid-kept");
        foreach (var owner in new[] { user, other })
        {
            await using var db = sql.NewContext(owner);
            db.Consents.Add(new Consent { UserId = owner, TextVersion = "v1", GivenAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync();
        }
        await using (var db = sql.NewContext(user))
        {
            await db.Users.Where(x => x.Id == user).ExecuteDeleteAsync();
        }

        await using var check = sql.NewContext(user);
        Assert.Equal(0, await check.Consents.CountAsync(x => x.UserId == user));
        await using var checkOther = sql.NewContext(other);
        Assert.Equal(1, await checkOther.Consents.CountAsync(x => x.UserId == other));
    }

    [Fact]
    public async Task A_version_with_an_unknown_status_is_refused()
    {
        var document = await AddDocument();

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => AddVersion(document, "PendingReveiw", Hash(1)));

        AssertCheckViolation(refused, "CK_Version_Status");
    }

    [Fact]
    public async Task A_version_with_an_unknown_fail_reason_is_refused()
    {
        var document = await AddDocument();

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => AddVersion(document, VersionStatus.Failed, Hash(1), failReason: "timeuot"));

        AssertCheckViolation(refused, "CK_Version_FailReason");
    }

    [Fact]
    public async Task A_result_with_an_unknown_range_kind_is_refused()
    {
        var document = await AddDocument();
        var version = await AddVersion(document, VersionStatus.PendingReview, Hash(1));

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => AddResult(document, version, rangeKind: "between"));

        AssertCheckViolation(refused, "CK_LabResult_RangeKind");
    }

    [Fact]
    public async Task A_result_with_an_unknown_flag_is_refused()
    {
        var document = await AddDocument();
        var version = await AddVersion(document, VersionStatus.PendingReview, Hash(1));

        var refused = await Assert.ThrowsAsync<DbUpdateException>(() => AddResult(document, version, labFlag: "X"));

        AssertCheckViolation(refused, "CK_LabResult_LabFlag");
    }

    [Fact]
    public async Task A_result_may_have_no_flag()
    {
        var document = await AddDocument();
        var version = await AddVersion(document, VersionStatus.PendingReview, Hash(1));

        await AddResult(document, version, labFlag: null);
    }

    private static void AssertCheckViolation(DbUpdateException exception, string constraint)
    {
        var sqlException = Assert.IsType<SqlException>(exception.InnerException);
        Assert.Equal(CheckConstraintViolation, sqlException.Number);
        Assert.Contains(constraint, sqlException.Message);
    }

    private static void AssertUniqueViolation(DbUpdateException exception)
    {
        var sqlException = Assert.IsType<SqlException>(exception.InnerException);
        Assert.Contains(sqlException.Number, new[] { UniqueIndexViolation, UniqueConstraintViolation });
    }

    // A fixed byte pattern, not a real hash: only its uniqueness matters here.
    private static byte[] Hash(byte seed) => Enumerable.Repeat(seed, 32).ToArray();

    private async Task<Guid> AddUser(string externalId)
    {
        var id = Guid.CreateVersion7();
        await using var db = sql.NewContext(id, externalId);
        db.Users.Add(new User { Id = id, ExternalId = externalId, Issuer = "https://issuer.example", CreatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
        return id;
    }

    private async Task<Doc> AddDocument()
    {
        var document = new Doc(Guid.CreateVersion7(), Guid.CreateVersion7());
        await using var db = sql.NewContext(document.UserId);
        db.Documents.Add(new Document { Id = document.Id, UserId = document.UserId, OriginalSha256 = Hash(9), CreatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
        return document;
    }

    private async Task<Guid> AddVersion(Doc document, string status, byte[]? zipSha256, string? failReason = null)
    {
        await using var db = sql.NewContext(document.UserId);
        var id = Guid.CreateVersion7();
        var now = DateTimeOffset.UtcNow;
        db.Versions.Add(new DocumentVersion
        {
            Id = id,
            DocumentId = document.Id,
            UserId = document.UserId,
            ZipSha256 = zipSha256,
            Status = status,
            FailReason = failReason,
            StatusChangedAt = now,
            CreatedAt = now,
        });
        await db.SaveChangesAsync();
        return id;
    }

    private async Task AddExtractionAndResult(Doc document, Guid versionId)
    {
        await using var db = sql.NewContext(document.UserId);
        db.Extractions.Add(new Extraction
        {
            VersionId = versionId,
            UserId = document.UserId,
            Model = "model-1",
            PromptVersion = "extract.v1",
            ExtractorVersion = "1",
            ExtractedAt = DateTimeOffset.UtcNow,
            Unread = "[]",
        });
        await db.SaveChangesAsync();
        await AddResult(document, versionId);
    }

    private async Task AddResult(Doc document, Guid versionId, string rangeKind = RangeKind.None, string? labFlag = null)
    {
        await using var db = sql.NewContext(document.UserId);
        db.LabResults.Add(new LabResult
        {
            Id = Guid.CreateVersion7(),
            VersionId = versionId,
            UserId = document.UserId,
            Ordinal = 1,
            PrintedName = "Test",
            Value = "1",
            RangeKind = rangeKind,
            LabFlag = labFlag,
            Dates = "[]",
            PageSha256 = Hash(3),
            Source = "{}",
        });
        await db.SaveChangesAsync();
    }

    private async Task SetStatus(Doc document, Guid versionId, string status)
    {
        await using var db = sql.NewContext(document.UserId);
        await db.Versions.Where(x => x.Id == versionId).ExecuteUpdateAsync(x => x.SetProperty(v => v.Status, status));
    }
}
