using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Baseline.Api.Data;

/// <summary>
/// Lets the EF tool create the context (migrations, the bundle) without starting the API. It names no server:
/// the tool gets the connection from its own arguments, for example <c>--connection</c> of <c>migrations bundle</c>
/// and <c>database update</c>. No connection string is kept in the repository.
/// </summary>
internal sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<BaselineDbContext>
{
    public BaselineDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<BaselineDbContext>().UseSqlServer().Options);
}
