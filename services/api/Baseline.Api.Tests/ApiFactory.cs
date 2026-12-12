using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Hosting;

namespace Baseline.Api.Tests;

/// <summary>The API with a small fake UI build in its web root. No file of the real build is needed.</summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    public const string IndexHtml = "<!doctype html><title>fake ui</title>";

    private readonly string _webRoot = Directory.CreateTempSubdirectory("baseline-wwwroot-").FullName;

    public ApiFactory()
    {
        File.WriteAllText(Path.Combine(_webRoot, "index.html"), IndexHtml);
        Directory.CreateDirectory(Path.Combine(_webRoot, "assets"));
        File.WriteAllText(Path.Combine(_webRoot, "assets", "app.js"), "console.log('fake');");
    }

    /// <summary>The API on a test server, with extra routes mapped after the shared middleware. Not started.</summary>
    public static WebApplication BuildApp(Action<WebApplication> extra) =>
        ApiApp.Build(
            ["--environment", Environments.Development],
            new ApiTestHooks { Configure = builder => builder.WebHost.UseTestServer(), BeforeEndpoints = extra });

    /// <summary>An API, not started, whose <c>/api/boom</c> throws. The exception text must never reach the answer.</summary>
    public static WebApplication BuildAppThatThrows() =>
        BuildApp(app => app.MapGet("/api/boom", () =>
        {
            throw new InvalidOperationException("secret detail");
        }));

    protected override void ConfigureWebHost(IWebHostBuilder builder) =>
        builder.UseSetting(WebHostDefaults.WebRootKey, _webRoot);

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing && Directory.Exists(_webRoot))
        {
            Directory.Delete(_webRoot, recursive: true);
        }
    }
}
