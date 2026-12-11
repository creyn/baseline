using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Xunit;

namespace Baseline.Api.Tests;

/// <summary>ADR-0013, point 2: the headers are on every response (point 7 asks for this test).</summary>
public sealed class SecurityHeadersTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    public static TheoryData<string> Paths => new()
    {
        "/",
        "/index.html",
        "/assets/app.js",
        "/api/health",
        "/documents/some-ui-route",
        "/api/no-such-call",
        "/signin",
        "/signin-oidc",
        "/missing/ui/route",
    };

    [Theory]
    [MemberData(nameof(Paths))]
    public async Task Every_response_has_the_headers(string path)
    {
        using var response = await factory.CreateClient().GetAsync(path);

        AssertHeaders(response);
    }

    [Fact]
    public async Task A_post_answer_has_the_headers()
    {
        using var response = await factory.CreateClient().PostAsync("/api/health", null);

        AssertHeaders(response);
    }

    [Fact]
    public async Task An_unhandled_error_answer_has_the_headers()
    {
        await using var app = ApiFactory.BuildAppThatThrows();
        await app.StartAsync();
        using var response = await app.GetTestClient().GetAsync("/api/boom");

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        AssertHeaders(response);
        Assert.Contains("no-store", response.Headers.CacheControl?.ToString());
    }

    [Theory]
    [InlineData("/api/health", false)]
    [InlineData("/", false)]
    [InlineData("/documents/some-ui-route", false)]
    [InlineData("/api/no-such-call", true)]
    public async Task Only_the_calls_with_user_data_are_not_cached(string path, bool noStore)
    {
        using var response = await factory.CreateClient().GetAsync(path);

        var cacheControl = response.Headers.CacheControl?.ToString();
        if (noStore)
        {
            Assert.Equal("no-store", cacheControl);
        }
        else
        {
            Assert.DoesNotContain("no-store", cacheControl ?? string.Empty);
        }
    }

    [Fact]
    public async Task The_server_header_is_not_sent()
    {
        using var response = await factory.CreateClient().GetAsync("/api/health");

        Assert.False(response.Headers.Contains("Server"));
    }

    private static void AssertHeaders(HttpResponseMessage response)
    {
        Assert.Equal(
            ["default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; " +
             "img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"],
            response.Headers.GetValues("Content-Security-Policy"));
        Assert.Equal(["max-age=31536000"], response.Headers.GetValues("Strict-Transport-Security"));
        Assert.Equal(["nosniff"], response.Headers.GetValues("X-Content-Type-Options"));
        Assert.Equal(["no-referrer"], response.Headers.GetValues("Referrer-Policy"));
    }
}
