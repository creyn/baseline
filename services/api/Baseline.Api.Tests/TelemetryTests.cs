using System.Diagnostics;
using System.Net;
using System.Security.Claims;
using System.Text;
using Azure.Core;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using OpenTelemetry.Instrumentation.Http;
using Microsoft.Extensions.Logging;
using OpenTelemetry;
using OpenTelemetry.Logs;
using OpenTelemetry.Trace;
using Xunit;

namespace Baseline.Api.Tests;

/// <summary>
/// Task 3.3: request telemetry and log entries carry the ids and the trace context, and never the query string
/// or the Cookie and Set-Cookie headers. The API is built by the same code as in production;
/// only the exporter is the in-memory one instead of Azure Monitor.
/// </summary>
public sealed class TelemetryTests
{
    private const string UserId = "0194f7a0-0000-7000-8000-000000000001";
    private const string DocId = "0194f7a0-0000-7000-8000-000000000002";
    private const string VerId = "0194f7a0-0000-7000-8000-000000000003";

    private const string QuerySecret = "QUERYSECRET";
    private const string CookieSecret = "COOKIESECRET";
    private const string SetCookieSecret = "SETCOOKIESECRET";

    // What the three secrets look like in a dump: the query key and value, and both cookie values.
    private static readonly string[] Leaks = ["patient", QuerySecret, CookieSecret, SetCookieSecret];

    [Fact]
    public async Task A_request_span_holds_no_query_and_no_cookie()
    {
        await using var run = await Run(dropSensitive: true);

        using var response = await run.Send("/api/health?patient=" + QuerySecret, cookie: true);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var span = await run.ServerSpan("/api/health");
        Assert.Equal("/api/health", span.GetTagItem("url.path"));
        Assert.Null(span.GetTagItem("url.query"));
        AssertNoLeak(Dump(span));
    }

    [Fact]
    public async Task A_response_that_sets_a_cookie_leaves_no_cookie_in_the_span()
    {
        await using var run = await Run(dropSensitive: true);

        using var response = await run.Send("/api/sets-cookie", cookie: true);

        Assert.True(response.Headers.Contains("Set-Cookie")); // The test endpoint did set it.
        var span = await run.ServerSpan("/api/sets-cookie");
        AssertNoLeak(Dump(span));
        Assert.DoesNotContain(span.TagObjects, tag => tag.Key.Contains("cookie", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task No_log_entry_holds_the_query_or_the_cookie()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/health?patient=" + QuerySecret, cookie: true);
        await run.ServerSpan("/api/health");

        Assert.NotEmpty(run.Logs); // The check must not pass by finding nothing.
        AssertNoLeak(string.Join("\n", run.Logs.Select(Dump)));
    }

    [Fact]
    public async Task A_route_with_ids_gives_the_span_and_the_log_entry_the_ids_and_the_trace_context()
    {
        await using var run = await Run(dropSensitive: true);

        using var response = await run.Send($"/api/test/documents/{DocId}/versions/{VerId}", cookie: false);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var span = await run.ServerSpan("/api/test/documents/");
        Assert.Equal(UserId, span.GetTagItem("userId"));
        Assert.Equal(DocId, span.GetTagItem("docId"));
        Assert.Equal(VerId, span.GetTagItem("verId"));

        var entry = Assert.Single(run.Logs, log => Dump(log).Contains("ids test entry"));
        Assert.Equal(span.TraceId, entry.TraceId);
        var scope = Scope(entry);
        Assert.Equal(UserId, scope["userId"]);
        Assert.Equal(DocId, scope["docId"]);
        Assert.Equal(VerId, scope["verId"]);
    }

    [Fact]
    public async Task A_route_value_that_is_not_an_id_is_not_logged()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/test/documents/not-an-id/versions/" + VerId, cookie: false);

        var span = await run.ServerSpan("/api/test/documents/");
        Assert.Null(span.GetTagItem("docId"));
        Assert.Equal(VerId, span.GetTagItem("verId"));
        var entry = Assert.Single(run.Logs, log => Dump(log).Contains("ids test entry"));
        Assert.False(Scope(entry).ContainsKey("docId"));
    }

    [Fact]
    public async Task An_exception_gives_an_error_report_without_the_query_or_the_cookie()
    {
        await using var run = await Run(dropSensitive: true);

        using var response = await run.Send("/api/boom?patient=" + QuerySecret, cookie: true);

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        var span = await run.ServerSpan("/api/boom");
        // The exception handler catches it, so the error report is its log entry; any event on the span is checked too.
        AssertNoLeak(Dump(span));
        var errorLog = Assert.Single(run.Logs, log => log.Exception is not null);
        AssertNoLeak(Dump(errorLog));
        // The exception handler's entry is inside the scope, so it carries the ids too.
        Assert.Equal(UserId, Scope(errorLog)["userId"]);
        Assert.Equal(span.TraceId, errorLog.TraceId);
    }

    [Fact]
    public async Task The_checks_would_see_a_leak_when_nothing_is_dropped()
    {
        await using var run = await Run(dropSensitive: false);

        using var _ = await run.Send("/api/health?patient=" + QuerySecret, cookie: true);

        var span = await run.ServerSpan("/api/health");
        Assert.NotNull(span.GetTagItem("url.query"));
        Assert.Contains("patient", Dump(span));
        Assert.Contains(run.Logs, log => Dump(log).Contains(QuerySecret));
    }

    [Fact]
    public void Clean_removes_the_query_and_the_cookie_tags_and_cuts_a_url_at_the_query()
    {
        var activity = new Activity("test");
        activity.SetTag("url.query", "patient=" + QuerySecret);
        activity.SetTag("http.request.header.cookie", CookieSecret);
        activity.SetTag("http.response.header.set-cookie", SetCookieSecret);
        activity.SetTag("url.full", "https://example.test/api/x?patient=" + QuerySecret);
        activity.SetTag("url.path", "/api/x");
        Assert.Contains("patient", Dump(activity)); // The setup holds what the clean-up must remove.

        Telemetry.Clean(activity, drop: false);
        Assert.Contains(CookieSecret, Dump(activity)); // Dropping switched off: nothing removed.

        Telemetry.Clean(activity);
        AssertNoLeak(Dump(activity));
        Assert.Equal("https://example.test/api/x", activity.GetTagItem("url.full"));
        Assert.Equal("/api/x", activity.GetTagItem("url.path"));
    }

    [Fact]
    public async Task The_azure_monitor_path_drops_the_query_and_the_cookie_too()
    {
        await using var run = await Run(dropSensitive: true, azureMonitor: true);

        using var _ = await run.Send("/api/sets-cookie?patient=" + QuerySecret, cookie: true);

        var span = await run.ServerSpan("/api/sets-cookie");
        Assert.Null(span.GetTagItem("url.query"));
        AssertNoLeak(Dump(span));
        AssertNoLeak(string.Join("\n", run.Logs.Select(Dump)));
    }

    [Fact]
    public async Task Outside_development_a_missing_setting_stops_the_start()
    {
        var both = new Dictionary<string, string?>
        {
            [Telemetry.ConnectionStringSetting] = "InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=http://127.0.0.1:9/",
            [Telemetry.ClientIdSetting] = "00000000-0000-0000-0000-000000000000",
        };
        foreach (var missing in both.Keys)
        {
            var settings = both.Where(pair => pair.Key != missing).ToList();
            var error = Assert.Throws<InvalidOperationException>(() => BuildInProduction(settings));
            Assert.Contains(missing, error.Message);
        }

        // Both set: the start passes (the app is built, not started).
        await BuildInProduction(both).DisposeAsync();
    }

    [Fact]
    public async Task In_development_the_settings_are_not_required()
    {
        await using var app = ApiFactory.BuildApp(_ => { });
        Assert.NotNull(app);
    }

    [Fact]
    public async Task An_outgoing_call_span_is_cleaned_too()
    {
        await using var app = ApiFactory.BuildApp(_ => { });
        var options = app.Services.GetRequiredService<IOptionsMonitor<HttpClientTraceInstrumentationOptions>>().CurrentValue;
        using var request = new HttpRequestMessage();
        using var response = new HttpResponseMessage();

        var activity = new Activity("outgoing");
        activity.SetTag("url.full", "https://example.test/x?patient=" + QuerySecret);
        activity.SetTag("url.query", "patient=" + QuerySecret);
        options.EnrichWithHttpRequestMessage!(activity, request);
        options.EnrichWithHttpResponseMessage!(activity, response);

        AssertNoLeak(Dump(activity));
        Assert.Equal("https://example.test/x", activity.GetTagItem("url.full"));
    }

    private static WebApplication BuildInProduction(IEnumerable<KeyValuePair<string, string?>> settings) =>
        ApiApp.Build(
            ["--environment", Environments.Production],
            new ApiTestHooks
            {
                Configure = builder =>
                {
                    builder.WebHost.UseTestServer();
                    builder.Configuration.AddInMemoryCollection(settings);
                },
                Credential = new FakeCredential(),
                ConfigureAzureMonitor = options => options.DisableOfflineStorage = true,
            });

    /// <summary>A token at once, so that the exporter never asks a metadata endpoint.</summary>
    private sealed class FakeCredential : TokenCredential
    {
        public override AccessToken GetToken(TokenRequestContext requestContext, CancellationToken cancellationToken) =>
            new("fake", DateTimeOffset.UtcNow.AddHours(1));

        public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext requestContext, CancellationToken cancellationToken) =>
            ValueTask.FromResult(GetToken(requestContext, cancellationToken));
    }

    private static void AssertNoLeak(string dump)
    {
        foreach (var leak in Leaks)
        {
            Assert.DoesNotContain(leak, dump, StringComparison.OrdinalIgnoreCase);
        }
    }

    private static string Dump(Activity activity)
    {
        var text = new StringBuilder(activity.DisplayName).AppendLine(activity.StatusDescription);
        foreach (var tag in activity.TagObjects)
        {
            text.AppendLine($"{tag.Key}={tag.Value}");
        }

        foreach (var e in activity.Events)
        {
            text.AppendLine(e.Name);
            foreach (var tag in e.Tags)
            {
                text.AppendLine($"{tag.Key}={tag.Value}");
            }
        }

        return text.ToString();
    }

    private static string Dump(LogRecord log)
    {
        var text = new StringBuilder().AppendLine(log.Body).AppendLine(log.FormattedMessage).AppendLine(log.Exception?.ToString());
        foreach (var attribute in log.Attributes ?? [])
        {
            text.AppendLine($"{attribute.Key}={attribute.Value}");
        }

        foreach (var (key, value) in Scope(log))
        {
            text.AppendLine($"{key}={value}");
        }

        return text.ToString();
    }

    private static Dictionary<string, object?> Scope(LogRecord log)
    {
        var values = new Dictionary<string, object?>();
        log.ForEachScope(
            static (scope, state) =>
            {
                foreach (var item in scope)
                {
                    state[item.Key] = item.Value;
                }
            },
            values);
        return values;
    }

    private static async Task<Harness> Run(bool dropSensitive, bool azureMonitor = false)
    {
        var run = new Harness(dropSensitive, azureMonitor);
        await run.Start();
        return run;
    }

    /// <summary>The API with the in-memory exporters, and test routes that the real API does not have yet.</summary>
    private sealed class Harness : IAsyncDisposable
    {
        private readonly WebApplication _app;

        public Harness(bool dropSensitive, bool azureMonitor)
        {
            var settings = azureMonitor
                ? new[]
                {
                    // The real UseAzureMonitor path, with a key of zeros and an endpoint that refuses at once.
                    KeyValuePair.Create<string, string?>(
                        Telemetry.ConnectionStringSetting,
                        "InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=http://127.0.0.1:9/"),
                    KeyValuePair.Create<string, string?>(Telemetry.ClientIdSetting, "00000000-0000-0000-0000-000000000000"),
                }
                : [];
            _app = ApiApp.Build(
                ["--environment", Environments.Development],
                new ApiTestHooks
                {
                    Configure = builder =>
                    {
                        builder.WebHost.UseTestServer();
                        builder.Configuration.AddInMemoryCollection(settings);
                    },
                    BeforeEndpoints = MapTestRoutes,
                    TelemetryExporter = otel => otel
                        .WithTracing(tracing => tracing.AddInMemoryExporter(Spans))
                        .WithLogging(logging => logging.AddInMemoryExporter(Logs)),
                    DropSensitiveTelemetry = dropSensitive,
                    Credential = new FakeCredential(),
                    ConfigureAzureMonitor = options => options.DisableOfflineStorage = true,
                });
        }

        public List<Activity> Spans { get; } = [];

        public List<LogRecord> Logs { get; } = [];

        public Task Start() => _app.StartAsync();

        public async Task<HttpResponseMessage> Send(string path, bool cookie)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, path);
            if (cookie)
            {
                request.Headers.Add("Cookie", "__Host-baseline-session=" + CookieSecret);
            }

            return await _app.GetTestClient().SendAsync(request);
        }

        /// <summary>The server span ends after the response is sent, so wait for it.</summary>
        public async Task<Activity> ServerSpan(string pathStart)
        {
            for (var attempt = 0; attempt < 100; attempt++)
            {
                lock (Spans)
                {
                    var found = Spans.FirstOrDefault(span =>
                        span.Kind == ActivityKind.Server && ((span.GetTagItem("url.path") as string)?.StartsWith(pathStart) ?? false));
                    if (found is not null)
                    {
                        return found;
                    }
                }

                await Task.Delay(50);
            }

            throw new TimeoutException($"No server span for {pathStart}.");
        }

        public async ValueTask DisposeAsync() => await _app.DisposeAsync();

        private static void MapTestRoutes(WebApplication app)
        {
            // Stands in for sign-in (group 6), which sets the userId claim.
            app.Use((context, next) =>
            {
                context.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(Telemetry.UserIdClaimType, UserId)], "test"));
                return next(context);
            });
            var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Baseline.Tests");

            app.MapGet("/api/test/documents/{docId}/versions/{verId}", () =>
            {
                logger.LogInformation("ids test entry");
                return Results.Ok();
            });
            app.MapGet("/api/sets-cookie", (HttpContext context) =>
            {
                context.Response.Cookies.Append("__Host-baseline-session", SetCookieSecret);
                return Results.Ok();
            });
            app.MapGet("/api/boom", IResult () => throw new InvalidOperationException("boom"));
        }
    }
}
