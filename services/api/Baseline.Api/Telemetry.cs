using System.Diagnostics;
using Azure.Identity;
using Azure.Monitor.OpenTelemetry.AspNetCore;
using OpenTelemetry;
using OpenTelemetry.Instrumentation.AspNetCore;
using OpenTelemetry.Instrumentation.Http;
using OpenTelemetry.Logs;
using OpenTelemetry.Trace;

namespace Baseline.Api;

/// <summary>
/// Telemetry to Application Insights through OpenTelemetry (ADR-0015, points 4 and 6).
/// Every request span and log entry carries <c>userId</c>, <c>docId</c> and <c>verId</c> where they apply, and the trace context.
/// A request span never holds the query string or the <c>Cookie</c> and <c>Set-Cookie</c> headers.
/// </summary>
internal static class Telemetry
{
    public const string ConnectionStringSetting = "APPLICATIONINSIGHTS_CONNECTION_STRING";

    // The API app has two user-assigned identities, so the client names the one it uses.
    public const string ClientIdSetting = "AZURE_CLIENT_ID";

    /// <summary>
    /// The claim that holds our own user id (a UUIDv7, ADR-0015), never the <c>oid</c> or an e-mail address.
    /// Sign-in (group 6) sets it on the principal; until then no request has it.
    /// </summary>
    public const string UserIdClaimType = "userId";

    public const string UserId = "userId";
    public const string DocId = "docId";
    public const string VerId = "verId";

    // What a request span must never hold. The ASP.NET Core instrumentation captures no header unless asked,
    // so the header tags are removed as well in case a later version or a setting turns them on.
    private static readonly string[] ForbiddenTags =
    [
        "url.query",
        "http.request.header.cookie",
        "http.response.header.set-cookie",
    ];

    // Tags that may hold a whole URL: cut at the query, if one is ever there.
    private static readonly string[] UrlTags = ["url.full", "http.url", "http.target"];

    /// <summary>
    /// Wires OpenTelemetry. The Azure Monitor exporter when the connection string is set. Outside Development
    /// both settings are required, so a missing one stops the start instead of silently dropping telemetry
    /// or using another identity.
    /// </summary>
    /// <param name="builder">The app builder.</param>
    /// <param name="hooks">The exporter, credential and options that tests replace.</param>
    public static void Add(WebApplicationBuilder builder, ApiTestHooks hooks)
    {
        var dropSensitive = hooks.DropSensitiveTelemetry;
        var connectionString = builder.Configuration[ConnectionStringSetting];
        var clientId = builder.Configuration[ClientIdSetting];
        var useAzureMonitor = !string.IsNullOrWhiteSpace(connectionString);
        if (!builder.Environment.IsDevelopment())
        {
            RequireSetting(connectionString, ConnectionStringSetting);
            RequireSetting(clientId, ClientIdSetting);
        }

        var services = builder.Services;

        // The Enrich callbacks of the instrumentation run inside it, on the span itself, before any processor and
        // so before the exporter, whatever the order in which the providers are built.
        services.Configure<AspNetCoreTraceInstrumentationOptions>(options =>
        {
            // The exception text must never carry document content (ADR-0015, point 4); code that throws keeps it out.
            options.RecordException = true;
            // The query is set when the span starts and is removed when it ends: nothing exports a span before that.
            options.EnrichWithHttpResponse = (activity, response) =>
            {
                Tag(activity, response.HttpContext);
                Clean(activity, dropSensitive);
            };
            options.EnrichWithException = (activity, _) => Clean(activity, dropSensitive);
        });

        // Calls to Azure services: a URL there never holds a query we care about, but the same rule applies to every span.
        services.Configure<HttpClientTraceInstrumentationOptions>(options =>
        {
            options.EnrichWithHttpRequestMessage = (activity, _) => Clean(activity, dropSensitive);
            options.EnrichWithHttpResponseMessage = (activity, _) => Clean(activity, dropSensitive);
            options.EnrichWithException = (activity, _) => Clean(activity, dropSensitive);
        });

        // Log entries carry the scope, which holds the ids.
        services.Configure<OpenTelemetryLoggerOptions>(options => options.IncludeScopes = true);

        if (dropSensitive)
        {
            // This message holds the whole URL, with the query string.
            // A rule for one provider in the Logging configuration (for example under "OpenTelemetry") can override this filter.
            builder.Logging.AddFilter("Microsoft.AspNetCore.Hosting.Diagnostics", LogLevel.Warning);
        }

        var otel = services.AddOpenTelemetry();
        if (useAzureMonitor)
        {
            otel.UseAzureMonitor(options =>
            {
                options.ConnectionString = connectionString;
                // Local auth is off on the resource: telemetry is sent with Entra ID, no key.
                options.Credential = hooks.Credential ?? new ManagedIdentityCredential(IdentityOf(clientId));
                // Every span and every log entry is kept, so that an error entry is never sampled away.
                options.SamplingRatio = 1.0f;
                options.TracesPerSecond = null; // no rate limit either
                options.EnableTraceBasedLogsSampler = false;
                // Nobody watches it, and it is one data flow less.
                options.EnableLiveMetrics = false;
                hooks.ConfigureAzureMonitor?.Invoke(options);
            });
        }
        else
        {
            // Azure Monitor adds this instrumentation itself.
            otel.WithTracing(tracing => tracing.AddAspNetCoreInstrumentation());
        }

        hooks.TelemetryExporter?.Invoke(otel);
    }

    private static void RequireSetting(string? value, string name)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            throw new InvalidOperationException($"The setting {name} is required outside Development.");
        }
    }

    private static ManagedIdentityId IdentityOf(string? clientId) =>
        string.IsNullOrWhiteSpace(clientId)
            ? ManagedIdentityId.SystemAssigned
            : ManagedIdentityId.FromUserAssignedClientId(clientId);

    /// <summary>Removes the query string and the cookie headers from a span.</summary>
    internal static void Clean(Activity activity, bool drop = true)
    {
        if (!drop)
        {
            return;
        }

        foreach (var key in ForbiddenTags)
        {
            activity.SetTag(key, null);
        }

        foreach (var key in UrlTags)
        {
            if (activity.GetTagItem(key) is string url && url.IndexOf('?') is var at and >= 0)
            {
                activity.SetTag(key, url[..at]);
            }
        }
    }

    private static void Tag(Activity activity, HttpContext context)
    {
        foreach (var (key, value) in Ids(context))
        {
            activity.SetTag(key, value);
        }
    }

    /// <summary>
    /// The ids that apply to the request. Only a well-formed id is taken, so that a made-up route value never reaches a log.
    /// </summary>
    internal static IEnumerable<KeyValuePair<string, object?>> Ids(HttpContext context)
    {
        if (Id(context.User.FindFirst(UserIdClaimType)?.Value) is { } userId)
        {
            yield return new(UserId, userId);
        }

        if (Id(context.GetRouteValue(DocId) as string) is { } docId)
        {
            yield return new(DocId, docId);
        }

        if (Id(context.GetRouteValue(VerId) as string) is { } verId)
        {
            yield return new(VerId, verId);
        }
    }

    private static string? Id(string? value) =>
        Guid.TryParse(value, out var id) ? id.ToString("D") : null;
}
