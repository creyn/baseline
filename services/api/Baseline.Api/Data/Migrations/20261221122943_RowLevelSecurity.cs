using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Baseline.Api.Data.Migrations
{
    /// <summary>
    /// Row-Level Security (G3, ADR-0010 point 6, task 4.2): every table with <c>UserId</c>, and <c>User</c>, show and
    /// accept only the rows of the user in the connection's session context, set by <c>SessionContextInterceptor</c>.
    /// The predicates are SCHEMABINDING: a later migration that changes a column they use must drop the policy
    /// first and make it again (docs/data-model.md, "Rules for every table").
    /// </summary>
    public partial class RowLevelSecurity : Migration
    {
        /// <summary>The tables with a <c>UserId</c> column.</summary>
        private static readonly string[] UserTables = ["Document", "Version", "Extraction", "LabResult", "Consent", "DailyUsage"];

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // The sweeper's role is empty here: task 4.3 gives it its stored procedures. The predicates need it to exist.
            migrationBuilder.Sql("CREATE ROLE [sweeper];");
            // The API's role: data only. No DDL, no ALTER ANY SECURITY POLICY, nothing outside dbo.
            migrationBuilder.Sql("CREATE ROLE [api];");
            migrationBuilder.Sql("GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::[dbo] TO [api];");
            // The grant on dbo would also cover EF's history table: the API must not read or rewrite it.
            migrationBuilder.Sql("DENY SELECT, INSERT, UPDATE, DELETE ON [dbo].[__EFMigrationsHistory] TO [api];");

            migrationBuilder.Sql("CREATE SCHEMA [security];");
            // A connection without a user context compares with NULL, which is never true: it sees no rows.
            migrationBuilder.Sql(
                """
                CREATE FUNCTION [security].[UserPredicate](@UserId uniqueidentifier)
                RETURNS TABLE
                WITH SCHEMABINDING
                AS
                RETURN SELECT 1 AS [Allowed]
                WHERE @UserId = CAST(SESSION_CONTEXT(N'UserId') AS uniqueidentifier)
                   OR IS_MEMBER(N'sweeper') = 1;
                """);
            // User: its own Id, or the ExternalId of sign-in and consent (ADR-0015).
            migrationBuilder.Sql(
                """
                CREATE FUNCTION [security].[UserRowPredicate](@Id uniqueidentifier, @ExternalId varchar(128))
                RETURNS TABLE
                WITH SCHEMABINDING
                AS
                RETURN SELECT 1 AS [Allowed]
                WHERE @Id = CAST(SESSION_CONTEXT(N'UserId') AS uniqueidentifier)
                   OR @ExternalId = CAST(SESSION_CONTEXT(N'ExternalId') AS varchar(128))
                   OR IS_MEMBER(N'sweeper') = 1;
                """);

            var predicates = new List<string>
            {
                "ADD FILTER PREDICATE [security].[UserRowPredicate]([Id], [ExternalId]) ON [dbo].[User]",
                "ADD BLOCK PREDICATE [security].[UserRowPredicate]([Id], [ExternalId]) ON [dbo].[User] AFTER INSERT",
                "ADD BLOCK PREDICATE [security].[UserRowPredicate]([Id], [ExternalId]) ON [dbo].[User] AFTER UPDATE",
            };
            foreach (var table in UserTables)
            {
                predicates.Add($"ADD FILTER PREDICATE [security].[UserPredicate]([UserId]) ON [dbo].[{table}]");
                predicates.Add($"ADD BLOCK PREDICATE [security].[UserPredicate]([UserId]) ON [dbo].[{table}] AFTER INSERT");
                predicates.Add($"ADD BLOCK PREDICATE [security].[UserPredicate]([UserId]) ON [dbo].[{table}] AFTER UPDATE");
            }
            migrationBuilder.Sql(
                $"CREATE SECURITY POLICY [security].[UserIsolation]\n{string.Join(",\n", predicates)}\nWITH (STATE = ON);");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP SECURITY POLICY [security].[UserIsolation];");
            migrationBuilder.Sql("DROP FUNCTION [security].[UserRowPredicate];");
            migrationBuilder.Sql("DROP FUNCTION [security].[UserPredicate];");
            migrationBuilder.Sql("DROP SCHEMA [security];");
            // A role with members cannot be dropped: take the members out first.
            migrationBuilder.Sql(
                """
                DECLARE @sql nvarchar(max) = N'';
                SELECT @sql += N'ALTER ROLE ' + QUOTENAME(r.name) + N' DROP MEMBER ' + QUOTENAME(m.name) + N';'
                FROM sys.database_role_members rm
                JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
                JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id
                WHERE r.name IN (N'api', N'sweeper');
                EXEC (@sql);
                """);
            migrationBuilder.Sql("DROP ROLE [api];");
            migrationBuilder.Sql("DROP ROLE [sweeper];");
        }
    }
}
