using Azure.Core;
using Azure.Monitor.OpenTelemetry.AspNetCore;
using OpenTelemetry;

namespace Baseline.Api;

/// <summary>Hooks for the tests of the API. Production passes none.</summary>
internal sealed record ApiTestHooks
{
    /// <summary>Called before the app is built.</summary>
    public Action<WebApplicationBuilder>? Configure { get; init; }

    /// <summary>Called after the shared middleware and before the endpoints.</summary>
    public Action<WebApplication>? BeforeEndpoints { get; init; }

    /// <summary>The exporter that stands in for Azure Monitor. It is always wired when given.</summary>
    public Action<OpenTelemetryBuilder>? TelemetryExporter { get; init; }

    /// <summary>Only a test sets it to false, to prove that its checks would see a leak.</summary>
    public bool DropSensitiveTelemetry { get; init; } = true;

    /// <summary>Stands in for the managed identity credential, so that no test asks a metadata endpoint.</summary>
    public TokenCredential? Credential { get; init; }

    /// <summary>Changes the options of the Azure Monitor distro, for a test that runs it without a network.</summary>
    public Action<AzureMonitorOptions>? ConfigureAzureMonitor { get; init; }
}

/// <summary>Builds the API: the pipeline in the order that gives every response its headers.</summary>
public static class ApiApp
{
    public static WebApplication Build(string[] args) => Build(args, new ApiTestHooks());

    internal static WebApplication Build(string[] args, ApiTestHooks hooks)
    {
        var builder = WebApplication.CreateBuilder(args);
        // No "Server: Kestrel" header.
        builder.WebHost.ConfigureKestrel(kestrel => kestrel.AddServerHeader = false);
        hooks.Configure?.Invoke(builder);
        Telemetry.Add(builder, hooks);
        var app = builder.Build();

        // The log scope with the ids first, so that it also covers the exception handler's log entry.
        app.UseMiddleware<TelemetryScopeMiddleware>();
        // Next, so that the headers are on every response, also a problem answer or a static file.
        app.UseMiddleware<SecurityHeadersMiddleware>();
        app.UseExceptionHandler(errors => errors.Run(Problems.WriteServerError));
        app.UseDefaultFiles();
        app.UseStaticFiles(new StaticFileOptions
        {
            OnPrepareResponse = context =>
            {
                if (context.File.Name == "index.html")
                {
                    context.Context.Response.Headers.CacheControl = UiRoutes.IndexCacheControl;
                }
            },
        });
        // Explicit, after the static files and the handlers above, so that a routing error also gets the headers and a problem.
        app.UseRouting();
        hooks.BeforeEndpoints?.Invoke(app);

        ApiRoutes.Map(app);
        UiRoutes.Map(app);
        return app;
    }
}
