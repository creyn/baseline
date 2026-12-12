namespace Baseline.Api;

/// <summary>Serves index.html for every path of the UI, so its routes work on reload.</summary>
public static class UiRoutes
{
    // The paths of the API and of sign-in. They are never the UI's.
    private static readonly string[] Reserved = ["/api", "/signin", "/signout", "/signin-oidc"];

    public static void Map(IEndpointRouteBuilder app) =>
        app.MapFallback(async (HttpContext context, IWebHostEnvironment env) =>
        {
            var file = env.WebRootFileProvider.GetFileInfo("index.html");
            if (IsReserved(context.Request.Path) || IsFile(context.Request.Path) || !file.Exists || !IsGetOrHead(context.Request.Method))
            {
                await Problems.NotFound().ExecuteAsync(context);
                return;
            }

            // The page names the hashed files of a build, so a browser must ask again for it.
            context.Response.Headers.CacheControl = IndexCacheControl;
            context.Response.ContentType = "text/html; charset=utf-8";
            await context.Response.SendFileAsync(file);
        });

    public const string IndexCacheControl = "no-cache";

    // A missing file of the build (a script, a style, a font) is a 404, not a page of HTML.
    private static bool IsFile(PathString path) => Path.HasExtension(path.Value);

    private static bool IsReserved(PathString path) =>
        Reserved.Any(prefix => path.StartsWithSegments(prefix));

    private static bool IsGetOrHead(string method) =>
        HttpMethods.IsGet(method) || HttpMethods.IsHead(method);
}
