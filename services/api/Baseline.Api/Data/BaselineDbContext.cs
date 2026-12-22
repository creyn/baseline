using Microsoft.EntityFrameworkCore;

namespace Baseline.Api.Data;

/// <summary>
/// The database of docs/data-model.md. Row-Level Security is in the migration RowLevelSecurity; the user comes from
/// <see cref="SessionContextInterceptor"/>.
/// </summary>
public sealed class BaselineDbContext(DbContextOptions<BaselineDbContext> options) : DbContext(options)
{
    public DbSet<Document> Documents => Set<Document>();
    public DbSet<DocumentVersion> Versions => Set<DocumentVersion>();
    public DbSet<Extraction> Extractions => Set<Extraction>();
    public DbSet<LabResult> LabResults => Set<LabResult>();
    public DbSet<User> Users => Set<User>();
    public DbSet<Consent> Consents => Set<Consent>();
    public DbSet<DailyUsage> DailyUsages => Set<DailyUsage>();

    // The live statuses of ADR-0016: a version in one of them blocks the same ZIP again.
    private static readonly string LiveVersionFilter =
        $"[ZipSha256] IS NOT NULL AND {In("Status", VersionStatus.Live)}";

    private static readonly string ApprovedFilter = $"[Status] = '{VersionStatus.Approved}'";

    /// <summary><c>[Column] IN ('a', 'b')</c>: each list of values is written once, as constants, and the SQL is built from it.</summary>
    private static string In(string column, IEnumerable<string> values) =>
        $"[{column}] IN ({string.Join(", ", values.Select(value => $"'{value}'"))})";

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        // Keys are made by the API (Guid.CreateVersion7), never by the database.
        modelBuilder.Entity<Document>(entity =>
        {
            entity.ToTable("Document");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Id).ValueGeneratedNever();
            entity.Property(x => x.OriginalSha256).HasColumnType("binary(32)");
            entity.HasIndex(x => new { x.UserId, x.OriginalSha256 }).IsUnique();
        });

        modelBuilder.Entity<DocumentVersion>(entity =>
        {
            entity.ToTable("Version", table =>
            {
                table.HasCheckConstraint("CK_Version_Status", In("Status", VersionStatus.All));
                table.HasCheckConstraint("CK_Version_FailReason", $"[FailReason] IS NULL OR {In("FailReason", FailReason.All)}");
            });
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Id).ValueGeneratedNever();
            entity.Property(x => x.ZipSha256).HasColumnType("binary(32)");
            entity.Property(x => x.Status).HasMaxLength(16).IsUnicode(false);
            entity.Property(x => x.FailReason).HasMaxLength(16).IsUnicode(false);
            entity.Property(x => x.BlockedRegions).HasColumnType("nvarchar(max)");
            entity.Property(x => x.DocumentDates).HasColumnType("nvarchar(max)");
            entity.Property(x => x.RowVersion).IsRowVersion();
            entity.HasOne<Document>().WithMany().HasForeignKey(x => x.DocumentId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(x => new { x.DocumentId, x.ZipSha256 }).IsUnique().HasFilter(LiveVersionFilter);
            entity.HasIndex(x => x.DocumentId).IsUnique().HasFilter(ApprovedFilter).HasDatabaseName("IX_Version_DocumentId_Approved");
            entity.HasIndex(x => new { x.Status, x.StatusChangedAt });
        });

        modelBuilder.Entity<Extraction>(entity =>
        {
            entity.ToTable("Extraction");
            entity.HasKey(x => x.VersionId);
            entity.Property(x => x.VersionId).ValueGeneratedNever();
            entity.Property(x => x.Model).HasMaxLength(64).IsUnicode(false);
            entity.Property(x => x.PromptVersion).HasMaxLength(32).IsUnicode(false);
            entity.Property(x => x.DictionaryVersion).HasMaxLength(32).IsUnicode(false);
            entity.Property(x => x.ExtractorVersion).HasMaxLength(32).IsUnicode(false);
            entity.Property(x => x.Unread).HasColumnType("nvarchar(max)");
            entity.HasOne<DocumentVersion>().WithOne().HasForeignKey<Extraction>(x => x.VersionId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<LabResult>(entity =>
        {
            entity.ToTable("LabResult", table =>
            {
                table.HasCheckConstraint("CK_LabResult_RangeKind", In("RangeKind", RangeKind.All));
                table.HasCheckConstraint("CK_LabResult_LabFlag", $"[LabFlag] IS NULL OR {In("LabFlag", LabFlag.All)}");
            });
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Id).ValueGeneratedNever();
            // Text as printed is nvarchar, because results are in Polish. The lengths are those of text.v1.
            entity.Property(x => x.PrintedName).HasMaxLength(200);
            entity.Property(x => x.ParameterCode).HasMaxLength(64).IsUnicode(false);
            entity.Property(x => x.Value).HasMaxLength(100);
            entity.Property(x => x.Unit).HasMaxLength(50);
            entity.Property(x => x.RangeText).HasMaxLength(2000);
            entity.Property(x => x.RangeLow).HasMaxLength(50);
            entity.Property(x => x.RangeHigh).HasMaxLength(50);
            entity.Property(x => x.RangeKind).HasMaxLength(8).IsUnicode(false);
            entity.Property(x => x.LabFlag).HasMaxLength(1).IsUnicode(false).IsFixedLength();
            entity.Property(x => x.LabFlagPrinted).HasMaxLength(10);
            entity.Property(x => x.Icd9).HasMaxLength(10);
            entity.Property(x => x.Material).HasMaxLength(100);
            entity.Property(x => x.Condition).HasMaxLength(100);
            entity.Property(x => x.Method).HasMaxLength(400);
            entity.Property(x => x.Analyser).HasMaxLength(200);
            entity.Property(x => x.SuggestedParameter).HasMaxLength(64);
            entity.Property(x => x.Dates).HasColumnType("nvarchar(max)");
            entity.Property(x => x.PageSha256).HasColumnType("binary(32)");
            entity.Property(x => x.Source).HasColumnType("nvarchar(max)");
            entity.HasOne<DocumentVersion>().WithMany().HasForeignKey(x => x.VersionId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(x => new { x.VersionId, x.Ordinal }).IsUnique();
            entity.HasIndex(x => new { x.UserId, x.ParameterCode, x.CollectedAt });
            entity.HasIndex(x => new { x.UserId, x.PrintedName, x.CollectedAt })
                .HasFilter("[ParameterCode] IS NULL")
                .HasDatabaseName("IX_LabResult_UserId_PrintedName_CollectedAt_Unmapped");
        });

        // The one foreign key to User is Consent's: deleting a user deletes its consents. No other UserId has one.
        modelBuilder.Entity<User>(entity =>
        {
            entity.ToTable("User");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Id).ValueGeneratedNever();
            entity.Property(x => x.ExternalId).HasMaxLength(128).IsUnicode(false);
            entity.Property(x => x.Issuer).HasMaxLength(256).IsUnicode(false);
            entity.HasIndex(x => x.ExternalId).IsUnique();
        });

        modelBuilder.Entity<Consent>(entity =>
        {
            entity.ToTable("Consent");
            entity.HasKey(x => new { x.UserId, x.TextVersion });
            entity.Property(x => x.TextVersion).HasMaxLength(32).IsUnicode(false);
            entity.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<DailyUsage>(entity =>
        {
            entity.ToTable("DailyUsage");
            entity.HasKey(x => new { x.UserId, x.Day });
            entity.Property(x => x.Day).HasColumnType("date");
        });
    }
}
