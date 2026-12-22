#!/bin/sh
# The migration job (design.md, "SQL"): the EF Core bundle, then the database users. The first failure stops it.
# ConnectionStrings__Sql, DatabaseUsers__Api__Name, DatabaseUsers__Api__ClientId, DatabaseUsers__Sweeper__Name and
# DatabaseUsers__Sweeper__ClientId come from the job's environment. Nothing is printed from them here.
set -eu
./efbundle --connection "$ConnectionStrings__Sql"
exec dotnet Baseline.Api.dll database-users
