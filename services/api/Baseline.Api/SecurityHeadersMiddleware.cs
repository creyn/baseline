namespace Baseline.Api;

/// <summary>
/// The headers of ADR-0013, point 2, on every response. They are set when the response starts,
/// so they also cover an answer made by the exception handler.
/// </summary>
public sealed class SecurityHeadersMiddleware(RequestDelegate next)
{
    // Tesseract.js needs WebAssembly, hence 'wasm-unsafe-eval'. No inline scripts, no third-party origins.
    public const string ContentSecurityPolicy =
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; " +
        "img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'";

    // One year. The value is a choice of this change; ADR-0013 names the header only.
    public const string StrictTransportSecurity = "max-age=31536000";

    public Task InvokeAsync(HttpContext context)
    {
        context.Response.OnStarting(static state =>
        {
            var context = (HttpContext)state;
            var headers = context.Response.Headers;
            headers["Content-Security-Policy"] = ContentSecurityPolicy;
            headers["Strict-Transport-Security"] = StrictTransportSecurity;
            headers["X-Content-Type-Options"] = "nosniff";
            headers["Referrer-Policy"] = "no-referrer";
            if (HoldsUserData(context.Request.Path))
            {
                headers.CacheControl = "no-store";
            }

            return Task.CompletedTask;
        }, context);
        return next(context);
    }

    // Every call under /api may hold health data, except the health check.
    private static bool HoldsUserData(PathString path) =>
        path.StartsWithSegments("/api") && !path.Equals("/api/health", StringComparison.OrdinalIgnoreCase);
}
