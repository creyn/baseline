using Baseline.Api.Data;
using Xunit;

namespace Baseline.Api.Tests;

/// <summary>
/// Task 4.3: the SQL that makes a database user from an identity's client id (design.md, "SQL"). Nothing is
/// executed: the tests check the text against the documented rule. Whether Azure SQL accepts such a SID is
/// checked in task 5.x.
/// </summary>
public sealed class DatabaseUsersTests
{
    // 00112233-4455-6677-8899-aabbccddeeff written as the bytes SQL Server makes of a uniqueidentifier:
    // the first three groups little-endian, the rest as written. A literal, not computed with the code under test.
    private static readonly Guid ClientId = Guid.Parse("00112233-4455-6677-8899-aabbccddeeff");
    private const string ExpectedSid = "0x33221100554477668899AABBCCDDEEFF";

    [Fact]
    public void The_sid_is_the_client_id_as_a_uniqueidentifier_in_bytes()
    {
        var sql = DatabaseUsers.CreateSql("baseline-api", ClientId, DatabaseUsers.ApiRole);

        Assert.Contains($"WITH SID = {ExpectedSid}, TYPE = E", sql);
    }

    [Fact]
    public void The_user_is_made_only_when_missing_and_added_to_the_role_only_when_not_a_member()
    {
        var sql = DatabaseUsers.CreateSql("baseline-sweeper", ClientId, DatabaseUsers.SweeperRole);

        Assert.Contains("IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'baseline-sweeper')", sql);
        Assert.Contains("CREATE USER [baseline-sweeper]", sql);
        Assert.Contains("sys.database_role_members", sql);
        Assert.Contains("ALTER ROLE [sweeper] ADD MEMBER [baseline-sweeper]", sql);
        Assert.True(sql.IndexOf("CREATE USER", StringComparison.Ordinal) < sql.IndexOf("ADD MEMBER", StringComparison.Ordinal));
    }

    [Fact]
    public void A_principal_of_the_name_that_is_not_this_identity_stops_the_script_before_anything_is_made()
    {
        var sql = DatabaseUsers.CreateSql("baseline-api", ClientId, DatabaseUsers.ApiRole);

        var guard = $"WHERE name = N'baseline-api' AND NOT (type = 'E' AND sid = {ExpectedSid}))";
        Assert.Contains(guard, sql);
        Assert.Contains("THROW", sql);
        Assert.True(sql.IndexOf("THROW", StringComparison.Ordinal) < sql.IndexOf("CREATE USER", StringComparison.Ordinal));
        Assert.True(sql.IndexOf("THROW", StringComparison.Ordinal) < sql.IndexOf("ADD MEMBER", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData(DatabaseUsers.ApiRole, DatabaseUsers.SweeperRole)]
    [InlineData(DatabaseUsers.SweeperRole, DatabaseUsers.ApiRole)]
    public void A_member_of_the_other_role_stops_the_script_before_anything_is_made(string role, string otherRole)
    {
        var sql = DatabaseUsers.CreateSql("baseline-x", ClientId, role);

        var guard = $"WHERE r.name = N'{otherRole}' AND m.name = N'baseline-x')";
        Assert.Contains(guard, sql);
        Assert.Contains($"THROW {DatabaseUsers.OtherRoleError}", sql);
        Assert.True(sql.IndexOf(guard, StringComparison.Ordinal) < sql.IndexOf("CREATE USER", StringComparison.Ordinal));
        Assert.True(sql.IndexOf(guard, StringComparison.Ordinal) < sql.IndexOf("ADD MEMBER", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("api")]
    [InlineData("sweeper")]
    public void Both_roles_are_accepted(string role)
    {
        Assert.Contains($"ALTER ROLE [{role}] ADD MEMBER", DatabaseUsers.CreateSql("x", ClientId, role));
    }

    [Theory]
    [InlineData("db_owner")]
    [InlineData("API")]
    [InlineData("api]; DROP ROLE [sweeper")]
    [InlineData("")]
    public void A_role_other_than_the_two_is_refused(string role)
    {
        Assert.Throws<ArgumentException>(() => DatabaseUsers.CreateSql("x", ClientId, role));
    }

    [Theory]
    [InlineData("a]b")]
    [InlineData("a;b")]
    [InlineData("a b")]
    [InlineData("a'b")]
    [InlineData("a]; DROP USER [dbo")]
    [InlineData("")]
    [InlineData("zażółć")]
    public void A_name_with_other_characters_is_refused(string name)
    {
        Assert.Throws<ArgumentException>(() => DatabaseUsers.CreateSql(name, ClientId, DatabaseUsers.ApiRole));
    }

    [Fact]
    public void A_name_of_128_characters_is_accepted_and_one_of_129_is_refused()
    {
        Assert.Contains("CREATE USER", DatabaseUsers.CreateSql(new string('a', 128), ClientId, DatabaseUsers.ApiRole));
        Assert.Throws<ArgumentException>(() => DatabaseUsers.CreateSql(new string('a', 129), ClientId, DatabaseUsers.ApiRole));
    }

    [Fact]
    public void An_empty_client_id_is_refused()
    {
        Assert.Throws<ArgumentException>(() => DatabaseUsers.CreateSql("x", Guid.Empty, DatabaseUsers.ApiRole));
    }
}
