using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Baseline.Api.Data.Migrations
{
    /// <summary>
    /// The sweeper's stored procedures (ADR-0005 point 7, ADR-0010 point 6, task 4.3). The role <c>sweeper</c> has no
    /// right on any table: it may only execute the procedures of the schema <c>sweeper</c>. The schema is owned by
    /// <c>dbo</c>, like the tables, so ownership chaining lets a procedure reach them. Row-Level Security lets the
    /// sweeper through (<c>IS_MEMBER</c> is the caller's, not the owner's). The thresholds (age, number of resends)
    /// are parameters: the code that calls the procedures owns them.
    /// </summary>
    public partial class SweeperProcedures : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Literals, not the constants of Entities.cs: an applied migration must not change when the code does.
            // The CHECK constraints refuse an unknown status, and SweeperTests run every procedure on SQL Server.
            migrationBuilder.Sql("CREATE SCHEMA [sweeper] AUTHORIZATION [dbo];");
            migrationBuilder.Sql("GRANT EXECUTE ON SCHEMA::[sweeper] TO [sweeper];");

            // Only what is needed to send the first message again: no results, no hashes, no regions.
            migrationBuilder.Sql(
                """
                CREATE PROCEDURE [sweeper].[StuckVersions] @OlderThan datetimeoffset
                AS
                BEGIN
                    SET NOCOUNT ON;
                    SELECT [Id], [DocumentId], [UserId], [ResendCount]
                    FROM [dbo].[Version]
                    WHERE [Status] = 'Uploaded' AND [StatusChangedAt] < @OlderThan
                    ORDER BY [StatusChangedAt];
                END
                """);

            // Forward-only, and the count in the WHERE makes two sweeps at once count one resend: the second changes
            // no row. The API marks first and sends after. A crash between the two uses up one resend: after the last one the
            // version times out although that message was never sent. Accepted.
            migrationBuilder.Sql(
                """
                CREATE PROCEDURE [sweeper].[MarkResent] @VersionId uniqueidentifier, @ResendCount tinyint
                AS
                BEGIN
                    SET NOCOUNT ON;
                    UPDATE [dbo].[Version]
                    SET [ResendCount] = [ResendCount] + 1, [StatusChangedAt] = SYSUTCDATETIME()
                    WHERE [Id] = @VersionId AND [Status] = 'Uploaded' AND [ResendCount] = @ResendCount;
                    SELECT @@ROWCOUNT AS [Changed];
                END
                """);

            migrationBuilder.Sql(
                """
                CREATE PROCEDURE [sweeper].[TimeOut] @VersionId uniqueidentifier, @MaxResends tinyint, @OlderThan datetimeoffset
                AS
                BEGIN
                    SET NOCOUNT ON;
                    UPDATE [dbo].[Version]
                    SET [Status] = 'Failed', [FailReason] = 'timeout', [StatusChangedAt] = SYSUTCDATETIME()
                    WHERE [Id] = @VersionId AND [Status] = 'Uploaded' AND [ResendCount] >= @MaxResends AND [StatusChangedAt] < @OlderThan;
                    SELECT @@ROWCOUNT AS [Changed];
                END
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("REVOKE EXECUTE ON SCHEMA::[sweeper] FROM [sweeper];");
            migrationBuilder.Sql("DROP PROCEDURE [sweeper].[TimeOut];");
            migrationBuilder.Sql("DROP PROCEDURE [sweeper].[MarkResent];");
            migrationBuilder.Sql("DROP PROCEDURE [sweeper].[StuckVersions];");
            migrationBuilder.Sql("DROP SCHEMA [sweeper];");
        }
    }
}
