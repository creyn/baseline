using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Xunit;

namespace Baseline.Api.Tests;

public sealed class HealthAndProblemTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Health_answers_ok_as_in_the_contract()
    {
        using var response = await factory.CreateClient().GetAsync("/api/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        // The contract: exactly {"status": "ok"}, no other property.
        var property = Assert.Single(body.RootElement.EnumerateObject());
        Assert.Equal("status", property.Name);
        Assert.Equal("ok", property.Value.GetString());
    }

    [Theory]
    [InlineData("GET", "/api/no-such-call")]
    [InlineData("GET", "/api")]
    [InlineData("POST", "/api/documents/nothing/here")]
    [InlineData("DELETE", "/api/health")]
    public async Task An_unknown_call_under_api_is_a_404_problem_not_the_ui(string method, string path)
    {
        using var response = await factory.CreateClient().SendAsync(new HttpRequestMessage(new HttpMethod(method), path));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var body = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("fake ui", body);
        AssertProblem(body, 404);
    }

    [Fact]
    public async Task An_unhandled_error_is_a_500_problem_without_details()
    {
        await using var app = ApiFactory.BuildAppThatThrows();
        await app.StartAsync();
        using var response = await app.GetTestClient().GetAsync("/api/boom");

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var body = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("secret detail", body);
        Assert.DoesNotContain("InvalidOperationException", body);
        AssertProblem(body, 500);
    }

    // The contract's Problem: type, title and status; detail and instance only when needed. No other property.
    private static void AssertProblem(string json, int status)
    {
        using var body = JsonDocument.Parse(json);
        var root = body.RootElement;
        Assert.Equal(status, root.GetProperty("status").GetInt32());
        Assert.False(string.IsNullOrEmpty(root.GetProperty("title").GetString()));
        Assert.Equal("about:blank", root.GetProperty("type").GetString());
        var allowed = new[] { "type", "title", "status", "detail", "instance" };
        Assert.All(root.EnumerateObject(), property => Assert.Contains(property.Name, allowed));
        Assert.False(root.TryGetProperty("detail", out _));
    }
}
