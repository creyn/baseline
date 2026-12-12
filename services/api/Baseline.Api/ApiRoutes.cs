namespace Baseline.Api;

public static class ApiRoutes
{
    // The contract's servers entry is /api, so its paths are without this prefix.
    public const string Prefix = "/api";

    // Any other call under /api. It answers 404 and is not a call of the contract.
    public const string CatchAllPattern = Prefix + "/{**rest}";

    public static void Map(IEndpointRouteBuilder app)
    {
        app.MapGet($"{Prefix}/health", () => Results.Ok(new HealthResponse("ok")));

        // Last and least specific: any other call under /api is a problem, never index.html.
        app.Map(CatchAllPattern, () => Problems.NotFound());
    }
}

/// <summary>The contract's <c>HealthResponse</c>.</summary>
public sealed record HealthResponse(string Status);
