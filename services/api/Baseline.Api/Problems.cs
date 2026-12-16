using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http.Features;

namespace Baseline.Api;

/// <summary>RFC 9457 problem details (contract schema <c>Problem</c>). Never a detail about the cause.</summary>
public static class Problems
{
    // The contract uses about:blank where the status says it all.
    private const string Blank = "about:blank";

    public static IResult NotFound() =>
        Results.Problem(type: Blank, title: "Not found", statusCode: StatusCodes.Status404NotFound);

    public static Task WriteServerError(HttpContext context)
    {
        // The instrumentation does not see an exception that the handler catches, so the span is marked here.
        if (context.Features.Get<IExceptionHandlerFeature>()?.Error is { } error
            && context.Features.Get<IHttpActivityFeature>()?.Activity is { } activity)
        {
            Telemetry.MarkError(activity, error);
        }

        return Results.Problem(
                type: Blank,
                title: "An error in the API",
                statusCode: StatusCodes.Status500InternalServerError)
            .ExecuteAsync(context);
    }
}
