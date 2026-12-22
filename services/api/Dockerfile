# The API's image: the API and the UI build in one container (openspec/changes/add-first-import, design "The API").
# Built from the repository root, because it needs web/ and contracts/:
#   docker build -f services/api/Dockerfile .

# The UI. Node 22, as web/.nvmrc. The UI's tests import the contracts, so the build needs them too.
FROM node:22-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/index.html web/tsconfig.json web/vite.config.ts ./
COPY web/src ./src
COPY contracts/api.v1.openapi.json /src/contracts/
COPY contracts/examples /src/contracts/examples
RUN npm run build

# Every base image is named by its tag, for Dependabot, and its digest, so that a build cannot change under us.
# The API. The restore uses the lock file only: a package or version it does not list fails the build.
FROM mcr.microsoft.com/dotnet/sdk:10.0@sha256:75e4e163eab3277548a21815b44d3ac4aef3ecfd86150ab7543ba9074555dc2e AS build
WORKDIR /src/services/api
COPY services/api/Directory.Build.props ./
COPY services/api/Baseline.Api/Baseline.Api.csproj services/api/Baseline.Api/packages.lock.json ./Baseline.Api/
RUN dotnet restore Baseline.Api/Baseline.Api.csproj --locked-mode
COPY services/api/Baseline.Api ./Baseline.Api
RUN dotnet publish Baseline.Api/Baseline.Api.csproj -c Release --no-restore -o /out

# The migration bundle, in its own stage, so the API's image neither builds it nor needs the EF tool. Framework-
# dependent, so it runs on the aspnet image. The EF tool comes from the tool manifest (a pinned version; a manifest
# has no lock file). To check in the CI log: whether the bundle's generated project restores packages outside the
# lock file; if so, it is a second exception next to the tool manifest. The publish above has built Release, so
# --no-build finds it.
FROM build AS bundle
COPY .config/dotnet-tools.json /src/.config/
RUN dotnet tool restore \
    && dotnet ef migrations bundle --project Baseline.Api/Baseline.Api.csproj --configuration Release --no-build --output /bundle/efbundle --force

# The migration job: the EF bundle, then the database users (design.md, "SQL"). Not the default target.
FROM mcr.microsoft.com/dotnet/aspnet:10.0@sha256:48d998547a4ababd526e52f9d11420393ca8671648025978813ec7f46feae8b4 AS migrate
LABEL org.opencontainers.image.source=https://github.com/creyn/baseline
WORKDIR /app
COPY --from=build /out ./
COPY --from=bundle /bundle/efbundle ./efbundle
COPY --chmod=755 services/api/migrate.sh ./migrate.sh
USER $APP_UID
ENTRYPOINT ["/app/migrate.sh"]

FROM mcr.microsoft.com/dotnet/aspnet:10.0@sha256:48d998547a4ababd526e52f9d11420393ca8671648025978813ec7f46feae8b4

# Links the GitHub package to the repository, so the workflow's token can push new versions.
LABEL org.opencontainers.image.source=https://github.com/creyn/baseline

WORKDIR /app
COPY --from=build /out ./
COPY --from=web /src/web/dist ./wwwroot

# No root at run time. The image defines APP_UID (the user "app") and listens on port 8080.
USER $APP_UID

ENTRYPOINT ["dotnet", "Baseline.Api.dll"]
