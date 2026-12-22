#!/bin/sh
# The migration job (design.md, "SQL"): the EF Core bundle, then the database users. The first failure stops it.
# ConnectionStrings__Sql, DatabaseUsers__Api__Name, DatabaseUsers__Api__ClientId, DatabaseUsers__Sweeper__Name and
# DatabaseUsers__Sweeper__ClientId come from the job's environment. Nothing is printed from them here.
# A free serverless database may be paused: the first connection fails while it resumes, so the bundle is tried
# again (each migration runs in its own transaction, and an applied one is skipped). 5 tries, 30 s apart: starting values.
set -eu
tries=0
until /app/efbundle --connection "$ConnectionStrings__Sql"; do
    tries=$((tries + 1))
    if [ "$tries" -ge 5 ]; then
        echo "The migrations failed $tries times." >&2
        exit 1
    fi
    echo "The migrations failed; trying again in 30 s (the database may be resuming)." >&2
    sleep 30
done
exec dotnet /app/Baseline.Api.dll database-users
