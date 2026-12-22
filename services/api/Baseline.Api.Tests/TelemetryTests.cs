using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Claims;
using System.Text;
using Azure.Core;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Console;
using Microsoft.Extensions.Options;
using OpenTelemetry;
using OpenTelemetry.Instrumentation.Http;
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
    // Nothing listens on port 9: a connection is refused at once.
    private const string Refusing = "http://127.0.0.1:9/";
    private const string HealthValue = "18,5 mmol/l";
    private const string BindSecret = "BINDSECRET";

    private static readonly ActivitySource TestSource = new("Baseline.Tests");
    private const string CookieSecret = "COOKIESECRET";
    private const string SetCookieSecret = "SETCOOKIESECRET";

    // What the three secrets look like in a dump: the query key and value, and both cookie values.
    private static string ConnectionString(string endpoint) =>
        $"InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint={endpoint}";

    private static readonly string[] Leaks = ["patient", QuerySecret, CookieSecret, SetCookieSecret, "18,5", "19,5", "20,5", "21,5", BindSecret];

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
        var ids = Attributes(entry);
        Assert.Equal(UserId, ids["userId"]);
        Assert.Equal(DocId, ids["docId"]);
        Assert.Equal(VerId, ids["verId"]);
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
        Assert.False(Attributes(entry).ContainsKey("docId"));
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
        // The exception handler's entry runs on the request's activity, so it carries the ids too.
        Assert.Equal(UserId, Attributes(errorLog)["userId"]);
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
            [Telemetry.ConnectionStringSetting] = ConnectionString(Refusing),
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

    [Fact]
    public async Task An_exception_message_that_quotes_a_lab_value_reaches_no_span_and_no_log_record()
    {
        await using var run = await Run(dropSensitive: true);

        using var response = await run.Send("/api/format-error", cookie: false);

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        var span = await run.ServerSpan("/api/format-error");
        var errorLog = Assert.Single(run.Logs, log => log.Exception is not null);
        // The type and the stack stay, so that the error can be found; the message is gone.
        Assert.Contains("FormatException", errorLog.Exception!.ToString());
        Assert.Contains("MapTestRoutes", errorLog.Exception.ToString());
        AssertNoLeak(Dump(span));
        AssertNoLeak(string.Join("\n", run.Logs.Select(Dump)));
    }

    [Fact]
    public async Task The_checks_would_see_an_exception_message_when_nothing_is_dropped()
    {
        await using var run = await Run(dropSensitive: false);

        using var _ = await run.Send("/api/format-error", cookie: false);
        await run.ServerSpan("/api/format-error");

        Assert.Contains(run.Logs, log => Dump(log).Contains("18,5"));
    }

    [Fact]
    public async Task The_server_span_of_a_handled_exception_has_the_type_and_the_error_status_and_no_message()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/format-error", cookie: false);

        var span = await run.ServerSpan("/api/format-error");
        Assert.Equal("System.FormatException", span.GetTagItem("exception.type"));
        Assert.Equal(ActivityStatusCode.Error, span.Status);
        Assert.Null(span.StatusDescription);
        AssertNoLeak(Dump(span));
    }

    [Fact]
    public async Task A_span_keeps_the_error_status_and_loses_the_exception_message_stack_and_description()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/span-error", cookie: false);

        var span = await run.Span(candidate => candidate.DisplayName == "failing work");
        Assert.Equal(ActivityStatusCode.Error, span.Status);
        Assert.Null(span.StatusDescription);
        var exception = Assert.Single(span.Events, e => e.Name == "exception");
        Assert.Equal("System.FormatException", exception.Tags.Single(tag => tag.Key == "exception.type").Value);
        AssertNoLeak(Dump(span));
    }

    [Fact]
    public async Task The_checks_would_see_the_span_exception_message_when_nothing_is_dropped()
    {
        await using var run = await Run(dropSensitive: false);

        using var _ = await run.Send("/api/span-error", cookie: false);

        var span = await run.Span(candidate => candidate.DisplayName == "failing work");
        Assert.Contains("18,5", Dump(span));
    }

    [Fact]
    public async Task A_failed_call_to_another_service_leaves_no_message_on_its_span()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/call-out", cookie: false);

        var span = await run.Span(candidate => candidate.Kind == ActivityKind.Client);
        Assert.Equal(ActivityStatusCode.Error, span.Status);
        Assert.Null(span.StatusDescription);
        Assert.DoesNotContain("refused", Dump(span), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task The_messages_of_inner_and_aggregated_exceptions_reach_no_log_record()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/inner-error", cookie: false);
        using var __ = await run.Send("/api/aggregate-error", cookie: false);
        await run.ServerSpan("/api/aggregate-error");

        Assert.Equal(2, run.Logs.Count(log => log.Exception is not null));
        AssertNoLeak(string.Join("\n", run.Logs.Select(Dump)));
    }

    [Fact]
    public async Task An_exception_given_as_a_log_value_becomes_its_type_name()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/exception-as-value", cookie: false);
        await run.ServerSpan("/api/exception-as-value");

        var entry = Assert.Single(run.Logs, log => Dump(log).Contains("value entry"));
        Assert.Equal("System.FormatException", Attributes(entry)["Problem"]);
        AssertNoLeak(Dump(entry));
    }

    [Fact]
    public async Task A_short_exception_message_is_removed_only_where_it_is_the_whole_value()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/short-message", cookie: false);
        await run.ServerSpan("/api/short-message");

        var entry = Assert.Single(run.Logs, log => Dump(log).Contains("Nothing known"));
        Assert.Equal("Nothing known: {Word}", entry.Body); // "no" inside "Nothing" and "known" is not touched.
        Assert.Equal("[message removed]", Attributes(entry)["Word"]);
    }

    [Fact]
    public async Task A_log_record_of_an_exception_keeps_the_original_type_in_an_attribute()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send("/api/format-error", cookie: false);
        await run.ServerSpan("/api/format-error");

        var entry = Assert.Single(run.Logs, log => log.Exception is not null);
        Assert.Equal("System.FormatException", Attributes(entry)["exception.original_type"]);
    }

    [Fact]
    public async Task A_value_that_fails_to_bind_does_not_reach_a_log_even_at_trace_level()
    {
        var settings = new Dictionary<string, string?>
        {
            ["Logging:OpenTelemetry:LogLevel:Default"] = "Trace",
            ["Logging:LogLevel:Default"] = "Trace",
        };
        await using var run = await Run(dropSensitive: true, settings: settings);

        using var response = await run.Send("/api/bind?n=" + BindSecret, cookie: false);
        await run.ServerSpan("/api/bind");

        Assert.NotEqual(HttpStatusCode.OK, response.StatusCode); // In Development a failed bind is an exception.
        Assert.NotEmpty(run.Logs);
        AssertNoLeak(string.Join("\n", run.Logs.Select(Dump)));
    }

    [Fact]
    public async Task The_checks_would_see_a_value_that_fails_to_bind_when_nothing_is_dropped()
    {
        var settings = new Dictionary<string, string?>
        {
            ["Logging:OpenTelemetry:LogLevel:Default"] = "Trace",
            ["Logging:LogLevel:Default"] = "Trace",
        };
        await using var run = await Run(dropSensitive: false, settings: settings);

        using var _ = await run.Send("/api/bind?n=" + BindSecret, cookie: false);
        await run.ServerSpan("/api/bind");

        Assert.Contains(run.Logs, log => Dump(log).Contains(BindSecret));
    }

    [Fact]
    public async Task A_child_activity_of_an_earlier_middleware_does_not_catch_the_ids()
    {
        await using var run = await Run(dropSensitive: true);

        using var _ = await run.Send($"/api/test/documents/{DocId}/versions/{VerId}", cookie: false);

        var server = await run.ServerSpan("/api/test/documents/");
        var child = await run.Span(candidate => candidate.DisplayName == "test child");
        Assert.Equal(DocId, server.GetTagItem("docId"));
        Assert.Equal(UserId, server.GetTagItem("userId"));
        Assert.Null(child.GetTagItem("docId"));
    }

    [Fact]
    public async Task A_logging_rule_for_the_provider_in_the_configuration_does_not_bring_back_the_query()
    {
        var settings = new Dictionary<string, string?>
        {
            ["Logging:OpenTelemetry:LogLevel:Default"] = "Information",
            ["Logging:LogLevel:Default"] = "Trace",
        };
        await using var run = await Run(dropSensitive: true, settings: settings);

        using var _ = await run.Send("/api/health?patient=" + QuerySecret, cookie: false);
        await run.ServerSpan("/api/health");

        Assert.NotEmpty(run.Logs);
        AssertNoLeak(string.Join("\n", run.Logs.Select(Dump)));
    }

    [Fact]
    public async Task Outside_development_no_log_goes_to_the_console()
    {
        await using var run = await Run(dropSensitive: true, environment: Environments.Production);

        Assert.DoesNotContain(run.LoggerProviders, provider => provider is ConsoleLoggerProvider);
        Assert.Contains(run.LoggerProviders, provider => provider is OpenTelemetryLoggerProvider);
    }

    [Fact]
    public async Task The_processors_that_change_a_record_or_a_span_stand_before_the_azure_monitor_exporter()
    {
        // The batch exporter keeps a reference to what it gets and reads it later, so the payload alone cannot show
        // the order: a processor that ran late would still be seen in time. So the order is read from the providers.
        // Checked with OpenTelemetry 1.15.3 and Azure.Monitor.OpenTelemetry.AspNetCore 1.6.0: the exporter is the
        // BatchLogRecordExportProcessor, last in the list of the logs, and for the spans the last entry, a
        // CompositeProcessor. A new version may rename them or its internals: then this test fails with the list,
        // and the names are checked again.
        await using var run = await Run(dropSensitive: true, azureMonitor: true);

        var logs = run.ProcessorNames<LoggerProvider>();
        AssertBefore(logs, [nameof(LogIdsProcessor), nameof(ExceptionMessageProcessor)], "BatchLogRecordExportProcessor");
        var spans = run.ProcessorNames<TracerProvider>();
        AssertBefore(spans, [nameof(ActivityExceptionProcessor)], "CompositeProcessor`1");
    }

    private static void AssertBefore(List<string> names, string[] ours, string exporter)
    {
        var list = string.Join(", ", names);
        var exporterAt = names.IndexOf(exporter);
        Assert.True(exporterAt >= 0, list);
        foreach (var name in ours)
        {
            var at = names.IndexOf(name);
            Assert.True(at >= 0 && at < exporterAt, list);
        }
    }

    [Fact]
    public async Task What_azure_monitor_receives_holds_no_query_no_cookie_and_no_exception_message()
    {
        using var ingestion = new IngestionListener();
        await using var run = await Run(dropSensitive: true, azureMonitor: true, ingestion: ingestion.Endpoint);

        using var _ = await run.Send($"/api/test/documents/{DocId}/versions/{VerId}?patient={QuerySecret}", cookie: true);
        using var __ = await run.Send("/api/sets-cookie", cookie: true);
        using var ___ = await run.Send("/api/format-error?patient=" + QuerySecret, cookie: true);
        await run.ServerSpan("/api/format-error");
        run.Flush();

        var payload = ingestion.Payload();
        Assert.Contains(DocId, payload); // The check must not pass by finding nothing.
        // Only the exception entry has these.
        Assert.Contains("\"exceptions\"", payload);
        Assert.Contains("MapTestRoutes", payload);
        Assert.Contains("FormatException", payload);
        Assert.Empty(ingestion.Errors);
        AssertNoLeak(payload);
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

    private static Dictionary<string, object?> Attributes(LogRecord log) =>
        (log.Attributes ?? []).ToDictionary(pair => pair.Key, pair => pair.Value);

    private static async Task<Harness> Run(
        bool dropSensitive,
        bool azureMonitor = false,
        string ingestion = Refusing,
        Dictionary<string, string?>? settings = null,
        string environment = "Development")
    {
        var run = new Harness(dropSensitive, azureMonitor, ingestion, settings ?? [], environment);
        await run.Start();
        return run;
    }

    /// <summary>The API with the in-memory exporters, and test routes that the real API does not have yet.</summary>
    private sealed class Harness : IAsyncDisposable
    {
        private readonly WebApplication _app;

        public Harness(bool dropSensitive, bool azureMonitor, string ingestion, Dictionary<string, string?> extra, string environment)
        {
            var settings = new Dictionary<string, string?>(extra);
            if (azureMonitor)
            {
                // The real UseAzureMonitor path, with a key of zeros. The endpoint refuses at once, or is a test listener.
                settings[Telemetry.ConnectionStringSetting] = ConnectionString(ingestion);
                settings[Telemetry.ClientIdSetting] = "00000000-0000-0000-0000-000000000000";
            }

            if (environment != Environments.Development)
            {
                // Outside Development the API wants both settings.
                settings.TryAdd(Telemetry.ConnectionStringSetting, ConnectionString(Refusing));
                settings.TryAdd(Telemetry.ClientIdSetting, "00000000-0000-0000-0000-000000000000");
            }

            _app = ApiApp.Build(
                ["--environment", environment],
                new ApiTestHooks
                {
                    Configure = builder =>
                    {
                        builder.WebHost.UseTestServer();
                        builder.Configuration.AddInMemoryCollection(settings);
                    },
                    BeforeEndpoints = MapTestRoutes,
                    TelemetryExporter = otel => otel
                        .WithTracing(tracing => tracing.AddSource(TestSource.Name).AddInMemoryExporter(Spans))
                        .WithLogging(logging => logging.AddInMemoryExporter(Logs)),
                    DropSensitiveTelemetry = dropSensitive,
                    Credential = new FakeCredential(),
                    ConfigureAzureMonitor = options =>
                    {
                        options.DisableOfflineStorage = true;
                        // Azure.Core sends a bearer token only over https, and the test listener is plain http.
                        // The token is not what is checked here.
                        if (ingestion != Refusing)
                        {
                            options.Credential = null;
                        }
                    },
                });
        }

        public List<Activity> Spans { get; } = [];

        public List<LogRecord> Logs { get; } = [];

        /// <summary>The processors of a provider, in the order they run. Read from the SDK's internals: no public member lists them.</summary>
        public List<string> ProcessorNames<TProvider>()
            where TProvider : notnull
        {
            const BindingFlags all = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
            static object? Member(object owner, string name) =>
                owner.GetType().GetProperty(name, all)?.GetValue(owner) ?? owner.GetType().GetField(name, all)?.GetValue(owner);

            var root = Member(_app.Services.GetRequiredService<TProvider>(), "Processor")
                ?? throw new InvalidOperationException("The SDK has no Processor member.");
            var names = new List<string>();
            if (root.GetType().Name.StartsWith("CompositeProcessor", StringComparison.Ordinal))
            {
                for (var node = Member(root, "Head"); node is not null; node = Member(node, "Next"))
                {
                    names.Add(Member(node, "Value")!.GetType().Name);
                }
            }
            else
            {
                names.Add(root.GetType().Name);
            }

            return names;
        }

        public Task Start() => _app.StartAsync();

        /// <summary>Sends what the batch exporters hold, now.</summary>
        public void Flush()
        {
            Assert.True(_app.Services.GetRequiredService<TracerProvider>().ForceFlush(10_000));
            Assert.True(_app.Services.GetRequiredService<LoggerProvider>().ForceFlush(10_000));
        }

        public IEnumerable<ILoggerProvider> LoggerProviders => _app.Services.GetServices<ILoggerProvider>();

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
        public Task<Activity> ServerSpan(string pathStart) =>
            Span(span => span.Kind == ActivityKind.Server && ((span.GetTagItem("url.path") as string)?.StartsWith(pathStart) ?? false));

        public async Task<Activity> Span(Func<Activity, bool> match)
        {
            for (var attempt = 0; attempt < 100; attempt++)
            {
                lock (Spans)
                {
                    var found = Spans.FirstOrDefault(match);
                    if (found is not null)
                    {
                        return found;
                    }
                }

                await Task.Delay(50);
            }

            throw new TimeoutException("No such span.");
        }

        public async ValueTask DisposeAsync() => await _app.DisposeAsync();

        private static void MapTestRoutes(WebApplication app)
        {
            // Stands in for sign-in (group 6), which sets the userId claim.
            // It also opens a child activity, as a middleware of the real API may: the ids must go to the request's activity.
            app.Use(async (context, next) =>
            {
                context.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(Telemetry.UserIdClaimType, UserId)], "test"));
                using var child = TestSource.StartActivity("test child");
                await next(context);
            });
            var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Baseline.Tests");

            app.MapGet("/api/test/documents/{docId}/versions/{verId}", () =>
            {
                logger.LogInformation("ids test entry");
                return Results.Ok();
            });
            app.MapGet("/api/sets-cookie", (HttpContext context) =>
            {
                context.Response.Cookies.Append("__Host-baseline-session", SetCookieSecret, new CookieOptions { Secure = true, HttpOnly = true });
                return Results.Ok();
            });
            app.MapGet("/api/span-error", () =>
            {
                using var work = TestSource.StartActivity("failing work");
                var error = new FormatException("The input string '" + HealthValue + "' was not in a correct format.");
                work?.AddException(error);
                work?.SetStatus(ActivityStatusCode.Error, error.Message);
                return Results.Ok();
            });
            app.MapGet("/api/call-out", async () =>
            {
                using var client = new HttpClient();
                try
                {
                    await client.GetAsync(Refusing);
                }
                catch (HttpRequestException)
                {
                    // The failed call is the point.
                }

                return Results.Ok();
            });
            app.MapGet("/api/inner-error", IResult () =>
                throw new InvalidOperationException("outer 21,5", new FormatException("inner " + HealthValue)));
            app.MapGet("/api/aggregate-error", IResult () =>
                throw new AggregateException(new FormatException("a " + HealthValue), new ArgumentException("b 19,5")));
            app.MapGet("/api/exception-as-value", () =>
            {
                logger.LogWarning("value entry {Problem}", new FormatException("c 20,5"));
                return Results.Ok();
            });
            app.MapGet("/api/short-message", () =>
            {
                logger.LogError(new InvalidOperationException("no"), "Nothing known: {Word}", "no");
                return Results.Ok();
            });
            app.MapGet("/api/bind", (int n) => Results.Ok(n));
            app.MapGet("/api/boom", IResult () => throw new InvalidOperationException("boom"));
            // A parse error quotes its input: here a lab value, which is health data.
            app.MapGet("/api/format-error", IResult () => throw new FormatException("The input string '" + HealthValue + "' was not in a correct format."));
        }
    }

    /// <summary>A local stand-in for the Application Insights ingestion endpoint: it keeps every body it is sent.</summary>
    private sealed class IngestionListener : IDisposable
    {
        private readonly HttpListener _listener = new();
        private readonly List<string> _bodies = [];
        private readonly List<string> _errors = [];

        public IngestionListener()
        {
            // A free port is only free until someone else takes it: try a few times.
            for (var attempt = 1; ; attempt++)
            {
                var probe = new TcpListener(IPAddress.Loopback, 0);
                probe.Start();
                var port = ((IPEndPoint)probe.LocalEndpoint).Port;
                probe.Stop();
                var prefix = $"http://127.0.0.1:{port}/";
                try
                {
                    _listener.Prefixes.Clear();
                    _listener.Prefixes.Add(prefix);
                    _listener.Start();
                    Endpoint = prefix;
                    break;
                }
                catch (HttpListenerException) when (attempt < 5)
                {
                    // The port was taken meanwhile.
                }
            }

            _ = Task.Run(Loop);
        }

        public string Endpoint { get; }

        /// <summary>The errors of the loop. A test asserts there are none.</summary>
        public IReadOnlyList<string> Errors
        {
            get
            {
                lock (_errors)
                {
                    return [.. _errors];
                }
            }
        }

        /// <summary>Everything received so far, as text.</summary>
        public string Payload()
        {
            lock (_bodies)
            {
                return string.Join("\n", _bodies);
            }
        }

        public void Dispose() => _listener.Close();

        private async Task Loop()
        {
            while (_listener.IsListening)
            {
                try
                {
                    var context = await _listener.GetContextAsync();
                    await using var raw = new MemoryStream();
                    await context.Request.InputStream.CopyToAsync(raw);
                    raw.Position = 0;
                    var gzip = context.Request.Headers["Content-Encoding"] == "gzip";
                    using var reader = new StreamReader(gzip ? new GZipStream(raw, CompressionMode.Decompress) : raw);
                    var body = await reader.ReadToEndAsync();
                    lock (_bodies)
                    {
                        _bodies.Add(body);
                    }

                    var answer = Encoding.UTF8.GetBytes("""{"itemsReceived":1,"itemsAccepted":1,"errors":[]}""");
                    context.Response.ContentType = "application/json";
                    await context.Response.OutputStream.WriteAsync(answer);
                    context.Response.Close();
                }
                catch (Exception error) when (!_listener.IsListening)
                {
                    _ = error; // Closed by Dispose: the end of the loop, not an error.
                    return;
                }
                catch (Exception error)
                {
                    lock (_errors)
                    {
                        _errors.Add(error.GetType().Name);
                    }
                }
            }
        }
    }
}

/// <summary>Task 5.1: the span processor that empties the events of an Activity uses a private field of .NET 10.</summary>
public sealed class ActivityEventsFieldTests
{
    [Fact]
    public void The_field_of_the_running_runtime_is_found()
    {
        Assert.Null(ActivityExceptionProcessor.CheckEventsField(typeof(Activity)));
    }

    [Fact]
    public void A_renamed_field_is_reported_with_the_name_that_was_expected()
    {
        var problem = ActivityExceptionProcessor.CheckEventsField(typeof(EventsRenamed));

        Assert.NotNull(problem);
        Assert.Contains("_events", problem);
    }

    [Fact]
    public void A_field_of_a_value_type_cannot_be_emptied_with_null_and_is_reported()
    {
        Assert.NotNull(ActivityExceptionProcessor.CheckEventsField(typeof(EventsAsInt)));
    }

    [Fact]
    public void A_static_field_of_that_name_is_not_the_events_of_an_instance()
    {
        Assert.NotNull(ActivityExceptionProcessor.CheckEventsField(typeof(EventsStatic)));
    }

    [Fact]
    public void The_start_is_refused_when_the_check_finds_a_problem()
    {
        var error = Assert.Throws<InvalidOperationException>(() => Telemetry.RequireEventsField(typeof(EventsRenamed)));

        Assert.Contains("_events", error.Message);
    }

    private sealed class EventsRenamed
    {
#pragma warning disable CS0169
        private object? _items;
#pragma warning restore CS0169
    }

    private sealed class EventsAsInt
    {
#pragma warning disable CS0169
        private int _events;
#pragma warning restore CS0169
    }

    private sealed class EventsStatic
    {
#pragma warning disable CS0169
        private static object? _events;
#pragma warning restore CS0169
    }
}
