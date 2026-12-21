using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Baseline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class Initial : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "DailyUsage",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Day = table.Column<DateOnly>(type: "date", nullable: false),
                    Imports = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DailyUsage", x => new { x.UserId, x.Day });
                });

            migrationBuilder.CreateTable(
                name: "Document",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    OriginalSha256 = table.Column<byte[]>(type: "binary(32)", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Document", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "User",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ExternalId = table.Column<string>(type: "varchar(128)", unicode: false, maxLength: 128, nullable: false),
                    Issuer = table.Column<string>(type: "varchar(256)", unicode: false, maxLength: 256, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_User", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Version",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    DocumentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ZipSha256 = table.Column<byte[]>(type: "binary(32)", nullable: true),
                    ReprocessOf = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Status = table.Column<string>(type: "varchar(16)", unicode: false, maxLength: 16, nullable: false),
                    FailReason = table.Column<string>(type: "varchar(16)", unicode: false, maxLength: 16, nullable: true),
                    StatusChangedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    ResendCount = table.Column<byte>(type: "tinyint", nullable: false),
                    BlockedRegions = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    DocumentDates = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Version", x => x.Id);
                    table.CheckConstraint("CK_Version_FailReason", "[FailReason] IS NULL OR [FailReason] IN ('integrity', 'check_error', 'extract_invalid', 'extract_error', 'no_results', 'timeout')");
                    table.CheckConstraint("CK_Version_Status", "[Status] IN ('Uploaded', 'Blocked', 'PendingReview', 'Approved', 'Archived', 'Superseded', 'Failed')");
                    table.ForeignKey(
                        name: "FK_Version_Document_DocumentId",
                        column: x => x.DocumentId,
                        principalTable: "Document",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Consent",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TextVersion = table.Column<string>(type: "varchar(32)", unicode: false, maxLength: 32, nullable: false),
                    GivenAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Consent", x => new { x.UserId, x.TextVersion });
                    table.ForeignKey(
                        name: "FK_Consent_User_UserId",
                        column: x => x.UserId,
                        principalTable: "User",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Extraction",
                columns: table => new
                {
                    VersionId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Model = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: false),
                    PromptVersion = table.Column<string>(type: "varchar(32)", unicode: false, maxLength: 32, nullable: false),
                    DictionaryVersion = table.Column<string>(type: "varchar(32)", unicode: false, maxLength: 32, nullable: true),
                    ExtractorVersion = table.Column<string>(type: "varchar(32)", unicode: false, maxLength: 32, nullable: false),
                    ExtractedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    Unread = table.Column<string>(type: "nvarchar(max)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Extraction", x => x.VersionId);
                    table.ForeignKey(
                        name: "FK_Extraction_Version_VersionId",
                        column: x => x.VersionId,
                        principalTable: "Version",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "LabResult",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    VersionId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Ordinal = table.Column<int>(type: "int", nullable: false),
                    PrintedName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    ParameterCode = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: true),
                    Value = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Unit = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: true),
                    RangeText = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    RangeLow = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: true),
                    RangeHigh = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: true),
                    RangeKind = table.Column<string>(type: "varchar(8)", unicode: false, maxLength: 8, nullable: false),
                    LabFlag = table.Column<string>(type: "char(1)", unicode: false, fixedLength: true, maxLength: 1, nullable: true),
                    LabFlagPrinted = table.Column<string>(type: "nvarchar(10)", maxLength: 10, nullable: true),
                    Icd9 = table.Column<string>(type: "nvarchar(10)", maxLength: 10, nullable: true),
                    Material = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    Condition = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    Method = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    Analyser = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    SuggestedParameter = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    CollectedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    CollectedHasTime = table.Column<bool>(type: "bit", nullable: false),
                    LowConfidence = table.Column<bool>(type: "bit", nullable: false),
                    Dates = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    PageSha256 = table.Column<byte[]>(type: "binary(32)", nullable: false),
                    Source = table.Column<string>(type: "nvarchar(max)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LabResult", x => x.Id);
                    table.CheckConstraint("CK_LabResult_LabFlag", "[LabFlag] IS NULL OR [LabFlag] IN ('H', 'L')");
                    table.CheckConstraint("CK_LabResult_RangeKind", "[RangeKind] IN ('interval', 'lt', 'gt', 'text', 'none')");
                    table.ForeignKey(
                        name: "FK_LabResult_Version_VersionId",
                        column: x => x.VersionId,
                        principalTable: "Version",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Document_UserId_OriginalSha256",
                table: "Document",
                columns: new[] { "UserId", "OriginalSha256" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_LabResult_UserId_ParameterCode_CollectedAt",
                table: "LabResult",
                columns: new[] { "UserId", "ParameterCode", "CollectedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_LabResult_UserId_PrintedName_CollectedAt_Unmapped",
                table: "LabResult",
                columns: new[] { "UserId", "PrintedName", "CollectedAt" },
                filter: "[ParameterCode] IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_LabResult_VersionId_Ordinal",
                table: "LabResult",
                columns: new[] { "VersionId", "Ordinal" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_User_ExternalId",
                table: "User",
                column: "ExternalId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Version_DocumentId_Approved",
                table: "Version",
                column: "DocumentId",
                unique: true,
                filter: "[Status] = 'Approved'");

            migrationBuilder.CreateIndex(
                name: "IX_Version_DocumentId_ZipSha256",
                table: "Version",
                columns: new[] { "DocumentId", "ZipSha256" },
                unique: true,
                filter: "[ZipSha256] IS NOT NULL AND [Status] IN ('Uploaded', 'Blocked', 'PendingReview', 'Approved')");

            migrationBuilder.CreateIndex(
                name: "IX_Version_Status_StatusChangedAt",
                table: "Version",
                columns: new[] { "Status", "StatusChangedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Consent");

            migrationBuilder.DropTable(
                name: "DailyUsage");

            migrationBuilder.DropTable(
                name: "Extraction");

            migrationBuilder.DropTable(
                name: "LabResult");

            migrationBuilder.DropTable(
                name: "User");

            migrationBuilder.DropTable(
                name: "Version");

            migrationBuilder.DropTable(
                name: "Document");
        }
    }
}
