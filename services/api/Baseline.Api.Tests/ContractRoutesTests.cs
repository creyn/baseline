using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Baseline.Api.Tests;

/// <summary>
/// Task 3.4: every route the API maps under /api is a path and a method of contracts/api.v1.openapi.json.
/// The reverse check (every operation of the contract is mapped) comes as the routes are built:
/// until then the contract lists calls that are not built yet, so it would fail today.
/// </summary>
public sealed partial class ContractRoutesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public void Every_mapped_route_under_api_is_in_the_contract()
    {
        var mapped = MappedOperations(factory.Services.GetServices<EndpointDataSource>());

        Assert.NotEmpty(mapped); // The check must not pass by finding nothing.
        Assert.Empty(NotInContract(mapped));
    }

    [Fact]
    public async Task The_check_reports_a_route_that_is_not_in_the_contract()
    {
        await using var app = ApiFactory.BuildApp(app => app.MapGet("/api/not-in-the-contract", () => "x"));

        var mapped = MappedOperations(((IEndpointRouteBuilder)app).DataSources);

        Assert.Equal(["GET /api/not-in-the-contract"], NotInContract(mapped));
    }

    private static List<string> NotInContract(HashSet<string> mapped)
    {
        var contract = ContractOperations();
        return mapped.Where(route => !contract.Contains(route)).Order().ToList();
    }

    private static HashSet<string> MappedOperations(IEnumerable<EndpointDataSource> sources) =>
        sources
            .SelectMany(source => source.Endpoints)
            .OfType<RouteEndpoint>()
            .Where(IsUnderApi)
            // Only the one catch-all of the API, which answers 404; another catch-all would be reported.
            .Where(endpoint => endpoint.RoutePattern.RawText != ApiRoutes.CatchAllPattern)
            .SelectMany(endpoint =>
            {
                var methods = endpoint.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? [];
                Assert.NotEmpty(methods); // A route with no method would match every call.
                return methods.Select(method => $"{method} {Normalize(endpoint.RoutePattern.RawText!)}");
            })
            .ToHashSet(StringComparer.Ordinal);

    private static bool IsUnderApi(RouteEndpoint endpoint) =>
        endpoint.RoutePattern.RawText!.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
        || endpoint.RoutePattern.RawText.Equals("/api", StringComparison.OrdinalIgnoreCase);

    // "/api/documents/{docId:guid}" and "/api/documents/{docId}" are the same path.
    private static string Normalize(string route) => ConstraintRegex().Replace(route, "{$1}");

    [GeneratedRegex(@"\{(\w+)(?::[^}]*)?\}")]
    private static partial Regex ConstraintRegex();

    private static readonly string[] HttpMethodNames = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

    private static HashSet<string> ContractOperations()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "contracts", "api.v1.openapi.json");
        using var contract = JsonDocument.Parse(File.ReadAllText(path));
        var root = contract.RootElement;
        var prefix = root.GetProperty("servers")[0].GetProperty("url").GetString()!.TrimEnd('/');
        Assert.Equal(ApiRoutes.Prefix, prefix);

        var operations = new HashSet<string>(StringComparer.Ordinal);
        foreach (var pathItem in root.GetProperty("paths").EnumerateObject())
        {
            foreach (var operation in pathItem.Value.EnumerateObject())
            {
                // Other keys of a path item, such as "parameters", are not operations.
                if (HttpMethodNames.Contains(operation.Name))
                {
                    operations.Add($"{operation.Name.ToUpperInvariant()} {prefix}{pathItem.Name}");
                }
            }
        }

        return operations;
    }
}
