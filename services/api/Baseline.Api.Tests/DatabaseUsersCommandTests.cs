using Baseline.Api.Data;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Baseline.Api.Tests;

/// <summary>
/// Task 5.1: the command <c>database-users</c> of the migration job. A fake runner stands in for the database;
/// whether Azure SQL accepts the SID is checked on the first deployment.
/// </summary>
public sealed class DatabaseUsersCommandTests
{
    private const string ApiId = "00112233-4455-6677-8899-aabbccddeeff";
    private const string SweeperId = "ffeeddcc-bbaa-9988-7766-554433221100";
    private const string Connection = "Server=example.invalid;Database=test;Authentication=Active Directory Default";

    private static Dictionary<string, string?> Good() => new()
    {
        ["ConnectionStrings:Sql"] = Connection,
        ["DatabaseUsers:Api:Name"] = "baseline-api",
        ["DatabaseUsers:Api:ClientId"] = ApiId,
        ["DatabaseUsers:Sweeper:Name"] = "baseline-sweeper",
        ["DatabaseUsers:Sweeper:ClientId"] = SweeperId,
    };

    private sealed class FakeRunner : IDatabaseUserRunner
    {
        public string? ConnectionString;
        public List<string> Texts = [];
        public Exception? Fail;

        public void Run(string connectionString, IReadOnlyList<string> texts)
        {
            ConnectionString = connectionString;
            Texts.AddRange(texts);
            if (Fail is not null)
            {
                throw Fail;
            }
        }
    }

    private static (int Code, string Out, string Err, FakeRunner Runner) Run(Dictionary<string, string?> settings, Exception? fail = null)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var runner = new FakeRunner { Fail = fail };
        var output = new StringWriter();
        var error = new StringWriter();
        var code = DatabaseUsersCommand.Run(configuration, runner, output, error);
        return (code, output.ToString(), error.ToString(), runner);
    }

    [Fact]
    public void The_api_user_gets_the_api_role_and_then_the_sweeper_user_the_sweeper_role()
    {
        var result = Run(Good());

        Assert.Equal(0, result.Code);
        Assert.Equal(Connection, result.Runner.ConnectionString);
        // Literal expectations: the texts are what DatabaseUsers makes for each name, id and role.
        Assert.Equal(
            [
                DatabaseUsers.CreateSql("baseline-api", Guid.Parse(ApiId), "api"),
                DatabaseUsers.CreateSql("baseline-sweeper", Guid.Parse(SweeperId), "sweeper"),
            ],
            result.Runner.Texts);
        Assert.Contains("ADD MEMBER [baseline-api]", result.Runner.Texts[0]);
        Assert.Contains("r.name = N'api' AND m.name = N'baseline-api'", result.Runner.Texts[0]);
        Assert.Contains("r.name = N'sweeper' AND m.name = N'baseline-sweeper'", result.Runner.Texts[1]);
    }

    [Fact]
    public void One_line_a_user_and_no_client_id_or_connection_string()
    {
        var result = Run(Good());

        Assert.Equal(
            "database user baseline-api: role api" + Environment.NewLine
            + "database user baseline-sweeper: role sweeper" + Environment.NewLine,
            result.Out);
        Assert.DoesNotContain(ApiId, result.Out + result.Err, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(SweeperId, result.Out + result.Err, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("example.invalid", result.Out + result.Err);
    }

    [Theory]
    [InlineData("ConnectionStrings:Sql")]
    [InlineData("DatabaseUsers:Api:Name")]
    [InlineData("DatabaseUsers:Api:ClientId")]
    [InlineData("DatabaseUsers:Sweeper:Name")]
    [InlineData("DatabaseUsers:Sweeper:ClientId")]
    public void A_missing_setting_is_refused_by_name_and_nothing_runs(string missing)
    {
        var settings = Good();
        settings.Remove(missing);

        var result = Run(settings);

        Assert.Equal(1, result.Code);
        Assert.Contains(missing, result.Err);
        Assert.Empty(result.Runner.Texts);
        Assert.Null(result.Runner.ConnectionString);
    }

    [Theory]
    [InlineData("DatabaseUsers:Api:ClientId")]
    [InlineData("DatabaseUsers:Sweeper:ClientId")]
    public void A_client_id_that_is_not_a_guid_is_refused_without_its_value(string setting)
    {
        var settings = Good();
        settings[setting] = "not-a-guid-secret-value";

        var result = Run(settings);

        Assert.Equal(1, result.Code);
        Assert.Contains(setting, result.Err);
        Assert.DoesNotContain("not-a-guid-secret-value", result.Err);
        Assert.Empty(result.Runner.Texts);
    }

    [Theory]
    [InlineData("DatabaseUsers:Api:ClientId")]
    [InlineData("DatabaseUsers:Sweeper:ClientId")]
    public void An_empty_guid_is_refused(string setting)
    {
        var settings = Good();
        settings[setting] = Guid.Empty.ToString();

        var result = Run(settings);

        Assert.Equal(1, result.Code);
        Assert.Contains(setting, result.Err);
        Assert.Empty(result.Runner.Texts);
    }

    [Fact]
    public void Equal_client_ids_are_refused_because_api_and_sweeper_never_share_an_identity()
    {
        var settings = Good();
        settings["DatabaseUsers:Sweeper:ClientId"] = ApiId.ToUpperInvariant();

        var result = Run(settings);

        Assert.Equal(1, result.Code);
        Assert.Contains("ClientId", result.Err);
        Assert.Empty(result.Runner.Texts);
    }

    [Fact]
    public void Equal_names_are_refused()
    {
        var settings = Good();
        settings["DatabaseUsers:Sweeper:Name"] = "baseline-api";

        var result = Run(settings);

        Assert.Equal(1, result.Code);
        Assert.Contains("Name", result.Err);
        Assert.Empty(result.Runner.Texts);
    }

    [Fact]
    public void A_name_the_sql_rules_refuse_is_reported_with_its_setting_and_exit_code_1()
    {
        var settings = Good();
        settings["DatabaseUsers:Api:Name"] = "bad name]; DROP";

        var result = Run(settings);

        Assert.Equal(1, result.Code);
        Assert.Contains("DatabaseUsers:Api:Name", result.Err);
        Assert.DoesNotContain("DROP", result.Err);
        Assert.Empty(result.Runner.Texts);
    }

    [Fact]
    public void A_sql_error_is_a_failure_with_its_number_and_nothing_else()
    {
        var result = Run(Good(), new DatabaseUserSqlException(DatabaseUsers.OtherRoleError));

        Assert.Equal(1, result.Code);
        Assert.Contains("50001", result.Err);
        Assert.DoesNotContain("example.invalid", result.Err);
        Assert.DoesNotContain(ApiId, result.Err, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Any_other_failure_of_the_runner_is_a_failure_too()
    {
        var result = Run(Good(), new TimeoutException("Server=example.invalid"));

        Assert.Equal(1, result.Code);
        Assert.DoesNotContain("example.invalid", result.Err);
    }
}
