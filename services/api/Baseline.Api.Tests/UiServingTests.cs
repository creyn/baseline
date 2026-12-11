using System.Net;
using Xunit;

namespace Baseline.Api.Tests;

public sealed class UiServingTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Theory]
    [InlineData("/")]
    [InlineData("/documents")]
    [InlineData("/documents/0197a1b2-0000-7000-8000-000000000000/review")]
    [InlineData("/results")]
    [InlineData("/signin-something-else")]
    public async Task A_path_of_the_ui_serves_index_html(string path)
    {
        using var response = await factory.CreateClient().GetAsync(path);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(ApiFactory.IndexHtml, await response.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("/signin")]
    [InlineData("/signout")]
    [InlineData("/signin-oidc")]
    [InlineData("/signin/return")]
    public async Task The_sign_in_paths_are_not_the_uis(string path)
    {
        // Until sign-in is built (tasks 6.x) nothing serves them; they must still never be index.html.
        using var response = await factory.CreateClient().GetAsync(path);

        Assert.NotEqual(ApiFactory.IndexHtml, await response.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task A_file_of_the_build_is_served_as_it_is()
    {
        using var response = await factory.CreateClient().GetAsync("/assets/app.js");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("console.log('fake');", await response.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("/assets/missing.js")]
    [InlineData("/missing.css")]
    public async Task A_missing_file_is_a_404_not_the_ui_and_has_the_headers(string path)
    {
        using var response = await factory.CreateClient().GetAsync(path);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.DoesNotContain("fake ui", await response.Content.ReadAsStringAsync());
        Assert.Equal(["nosniff"], response.Headers.GetValues("X-Content-Type-Options"));
        Assert.Equal(["no-referrer"], response.Headers.GetValues("Referrer-Policy"));
        Assert.True(response.Headers.Contains("Content-Security-Policy"));
        Assert.True(response.Headers.Contains("Strict-Transport-Security"));
    }

    [Theory]
    [InlineData("/", true)]
    [InlineData("/index.html", true)]
    [InlineData("/documents/some-ui-route", true)]
    [InlineData("/assets/app.js", false)]
    public async Task The_index_page_is_always_asked_for_again(string path, bool noCache)
    {
        using var response = await factory.CreateClient().GetAsync(path);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var cacheControl = response.Headers.CacheControl?.ToString();
        if (noCache)
        {
            Assert.Equal("no-cache", cacheControl);
        }
        else
        {
            Assert.Null(cacheControl);
        }
    }
}
