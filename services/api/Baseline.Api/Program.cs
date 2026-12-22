using Baseline.Api;
using Baseline.Api.Data;

// The migration job's second step, before the web app is built (design.md, "SQL").
if (args is [DatabaseUsersCommand.Name, ..])
{
    return DatabaseUsersCommand.Run();
}

ApiApp.Build(args).Run();
return 0;

// Lets the tests start the API (WebApplicationFactory<Program>).
public partial class Program;
