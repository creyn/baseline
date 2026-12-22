using System.Diagnostics;
using System.Reflection;
using Microsoft.AspNetCore.Http.Features;
using OpenTelemetry;
using OpenTelemetry.Logs;

namespace Baseline.Api;

/// <summary>
/// Tags the request's activity with <c>userId</c>, <c>docId</c> and <c>verId</c>, where they apply.
/// It runs after routing, so the route values are known, and after sign-in (group 6 puts it there),
/// so the user is known. The activity is the request's own, from the hosting feature, not <c>Activity.Current</c>:
/// a middleware before this one may have started a child activity. A log entry written later on the request's
/// activity gets the same ids from <see cref="LogIdsProcessor"/>.
/// </summary>
internal sealed class TelemetryIdsMiddleware(RequestDelegate next)
{
    public Task InvokeAsync(HttpContext context)
    {
        if (context.Features.Get<IHttpActivityFeature>()?.Activity is { } activity)
        {
            foreach (var (key, value) in Telemetry.Ids(context))
            {
                activity.SetTag(key, value);
            }
        }

        return next(context);
    }
}

/// <summary>
/// Copies the ids from the request's activity to the log record, on the thread that writes the entry.
/// An exporter reads the record later, on another thread, when the request may be over, so the ids must be in the record.
/// </summary>
internal sealed class LogIdsProcessor : BaseProcessor<LogRecord>
{
    public override void OnEnd(LogRecord data)
    {
        var ids = new List<KeyValuePair<string, object?>>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        // The entry may be written inside a child activity of the request's.
        for (var activity = Activity.Current; activity is not null; activity = activity.Parent)
        {
            foreach (var key in Telemetry.IdKeys)
            {
                if (activity.GetTagItem(key) is string id && seen.Add(key))
                {
                    ids.Add(new(key, id));
                }
            }
        }

        if (ids.Count == 0)
        {
            return;
        }

        var attributes = new List<KeyValuePair<string, object?>>(data.Attributes ?? []);
        attributes.AddRange(ids.Where(id => !attributes.Exists(a => a.Key == id.Key)));
        data.Attributes = attributes;
    }
}

/// <summary>
/// Removes exception messages from a log record. An exception message can quote its input: <c>int.Parse</c>
/// does, and the input can be a lab value. The exception becomes one that keeps the type name and the stack trace
/// and has no message, and the real type goes to the attribute <c>exception.original_type</c>. The messages of
/// the whole chain (inner and aggregated exceptions) are taken out of the entry's text and string attributes, and an
/// attribute whose value is an exception becomes its type name. Must run before the exporter.
/// Known gap: this matches strings. A message put into a value in another form (cut, upper-cased, formatted) is not found,
/// so code must never put an exception message into a log value or a template argument.
/// </summary>
internal sealed class ExceptionMessageProcessor : BaseProcessor<LogRecord>
{
    public const string OriginalTypeKey = "exception.original_type";

    private const string Removed = "[message removed]";

    // Below this length a message (for example "no") would mangle ordinary words, so only a whole value matches.
    private const int MinimumLengthToSearch = 4;

    public override void OnEnd(LogRecord data)
    {
        var messages = new List<string>();
        var main = data.Exception is { } exception and not ExceptionWithoutMessage ? exception : null;
        if (main is not null)
        {
            Collect(main, messages);
        }

        var values = (data.Attributes ?? []).Select(pair => pair.Value).OfType<Exception>().ToList();
        foreach (var value in values)
        {
            Collect(value, messages);
        }

        if (main is null && values.Count == 0)
        {
            return;
        }

        messages = [.. messages.Where(message => message.Length > 0).Distinct().OrderByDescending(message => message.Length)];
        if (main is not null)
        {
            data.Exception = new ExceptionWithoutMessage(main.GetType().FullName ?? "Exception", main.StackTrace);
        }

        data.Body = Scrub(data.Body, messages);
        data.FormattedMessage = Scrub(data.FormattedMessage, messages);
        var attributes = (data.Attributes ?? [])
            .Select(pair => pair.Value switch
            {
                Exception value => new KeyValuePair<string, object?>(pair.Key, value.GetType().FullName),
                string text => new KeyValuePair<string, object?>(pair.Key, Scrub(text, messages)),
                _ => pair,
            })
            .ToList();
        if (main is not null)
        {
            attributes.Add(new(OriginalTypeKey, main.GetType().FullName));
        }

        data.Attributes = attributes;
    }

    private static void Collect(Exception exception, List<string> messages)
    {
        messages.Add(exception.Message);
        if (exception is AggregateException aggregate)
        {
            foreach (var inner in aggregate.InnerExceptions)
            {
                Collect(inner, messages);
            }
        }
        else if (exception.InnerException is { } next)
        {
            Collect(next, messages);
        }
    }

    private static string? Scrub(string? text, List<string> messages)
    {
        if (string.IsNullOrEmpty(text))
        {
            return text;
        }

        foreach (var message in messages)
        {
            text = message.Length >= MinimumLengthToSearch
                ? text.Replace(message, Removed, StringComparison.Ordinal)
                : text == message ? Removed : text;
        }

        return text;
    }
}

/// <summary>
/// On every span: keeps the Error status but clears its description, and drops the message and the stack from
/// <c>exception</c> events (the type stays). Both can hold an exception message, and so a lab value.
/// The runtime itself records such an event on a failed HTTP call, so this cannot be left to our own code.
/// An event cannot be changed or removed through the public API, so the span's event list is emptied through its
/// private field and the events are added again without the two tags. The field is that of .NET 10 (global.json);
/// a test fails if the field is not found, and the API refuses to start (Telemetry.RequireEventsField).
/// </summary>
internal sealed class ActivityExceptionProcessor : BaseProcessor<Activity>
{
    private const string EventsFieldName = "_events";

    private static readonly FieldInfo? Events =
        typeof(Activity).GetField(EventsFieldName, BindingFlags.Instance | BindingFlags.NonPublic);

    /// <summary>
    /// Null when the type has the field this processor empties: an instance field, of a type that can be null.
    /// Otherwise what is wrong, so that the start is refused instead of leaving exception messages in spans.
    /// A changed meaning of the field cannot be seen here.
    /// </summary>
    internal static string? CheckEventsField(Type activityType)
    {
        var field = activityType.GetField(EventsFieldName, BindingFlags.Instance | BindingFlags.NonPublic);
        if (field is null)
        {
            return $"{activityType.FullName} has no instance field {EventsFieldName}.";
        }

        return field.FieldType.IsValueType && Nullable.GetUnderlyingType(field.FieldType) is null
            ? $"The field {EventsFieldName} is of type {field.FieldType.FullName}, which cannot be emptied with null."
            : null;
    }

    public override void OnEnd(Activity data)
    {
        if (data.Status == ActivityStatusCode.Error && data.StatusDescription is not null)
        {
            data.SetStatus(ActivityStatusCode.Error);
        }

        if (!data.Events.Any(e => e.Name == "exception"))
        {
            return;
        }

        var events = data.Events.ToList();
        Events!.SetValue(data, null);
        foreach (var activityEvent in events)
        {
            if (activityEvent.Name != "exception")
            {
                data.AddEvent(activityEvent);
                continue;
            }

            var tags = new ActivityTagsCollection(activityEvent.Tags.Where(tag => tag.Key is not ("exception.message" or "exception.stacktrace")));
            data.AddEvent(new ActivityEvent(activityEvent.Name, activityEvent.Timestamp, tags));
        }
    }
}

/// <summary>
/// An exception whose message is the original's type name and stack trace, and nothing else of it. The Azure Monitor
/// exporter reads the type from the object, the message from <c>Message</c> and builds the stack from the object itself,
/// so the original stack can only travel in the message. A stack trace has method and type names, no values.
/// </summary>
internal sealed class ExceptionWithoutMessage(string typeName, string? stackTrace)
    : Exception(typeName + (stackTrace is null ? "" : Environment.NewLine + stackTrace))
{
    public override string ToString() => Message;
}
