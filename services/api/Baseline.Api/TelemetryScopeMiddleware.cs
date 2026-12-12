using System.Collections;

namespace Baseline.Api;

/// <summary>
/// Opens a log scope for the request, so that every log entry carries <c>userId</c>, <c>docId</c> and <c>verId</c>.
/// The scope opens before routing and before sign-in, so it does not know the ids yet. It reads them when an
/// exporter reads the scope, which can be later than the entry, and at the latest it holds the ids as they are at the
/// end of the request. That also covers the exception handler's entry. After the request the context may be reused,
/// so the scope then serves a copy of the ids and never touches the context.
/// </summary>
internal sealed class TelemetryScopeMiddleware(RequestDelegate next, ILogger<TelemetryScopeMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        var scope = new IdsScope(context);
        using (logger.BeginScope(scope))
        {
            try
            {
                await next(context);
            }
            finally
            {
                scope.Freeze();
            }
        }
    }

    private sealed class IdsScope(HttpContext context) : IReadOnlyList<KeyValuePair<string, object?>>
    {
        // The context while the request runs, then the list of ids. One field, read once by each member.
        private volatile object _state = context;

        /// <summary>Called while the context is still ours, before the request ends.</summary>
        public void Freeze() => _state = Telemetry.Ids((HttpContext)_state).ToList();

        public int Count => Snapshot().Count;

        public KeyValuePair<string, object?> this[int index] => Snapshot()[index];

        public IEnumerator<KeyValuePair<string, object?>> GetEnumerator() => Snapshot().GetEnumerator();

        IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();

        public override string ToString() => string.Join(", ", Snapshot().Select(pair => $"{pair.Key}={pair.Value}"));

        private IReadOnlyList<KeyValuePair<string, object?>> Snapshot() =>
            _state is HttpContext live ? Telemetry.Ids(live).ToList() : (List<KeyValuePair<string, object?>>)_state;
    }
}
