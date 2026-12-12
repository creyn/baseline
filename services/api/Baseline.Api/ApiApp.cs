namespace Baseline.Api;

/// <summary>Builds the API: the pipeline in the order that gives every response its headers.</summary>
public static class ApiApp
{
    /// <param name="args">The command line arguments.</param>
    /// <param name="configure">A hook for tests, called before the app is built.</param>
    /// <param name="beforeEndpoints">A hook for tests, called after the shared middleware and before the endpoints.</param>
    public static WebApplication Build(
        string[] args,
        Action<WebApplicationBuilder>? configure = null,
        Action<WebApplication>? beforeEndpoints = null)
    {
        var builder = WebApplication.CreateBuilder(args);
        // No "Server: Kestrel" header.
        builder.WebHost.ConfigureKestrel(kestrel => kestrel.AddServerHeader = false);
        configure?.Invoke(builder);
        var app = builder.Build();

        // First, so that the headers are on every response, also a problem answer or a static file.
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
        beforeEndpoints?.Invoke(app);

        ApiRoutes.Map(app);
        UiRoutes.Map(app);
        return app;
    }
}
