# The API's image: the API and the UI build in one container (openspec/changes/add-first-import, design "The API").
# Built from the repository root, because it needs web/ and contracts/:
#   docker build -f services/api/Dockerfile .

# The UI. Node 22, as web/.nvmrc. The UI's tests import the contracts, so the build needs them too.
FROM node:22-slim AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/index.html web/tsconfig.json web/vite.config.ts ./
COPY web/src ./src
COPY contracts/api.v1.openapi.json /src/contracts/
COPY contracts/examples /src/contracts/examples
RUN npm run build

# The API. The restore uses the lock file only: a package or version it does not list fails the build.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src/services/api
COPY services/api/Directory.Build.props ./
COPY services/api/Baseline.Api/Baseline.Api.csproj services/api/Baseline.Api/packages.lock.json ./Baseline.Api/
RUN dotnet restore Baseline.Api/Baseline.Api.csproj --locked-mode
COPY services/api/Baseline.Api ./Baseline.Api
RUN dotnet publish Baseline.Api/Baseline.Api.csproj -c Release --no-restore -o /out
COPY --from=web /src/web/dist /out/wwwroot

FROM mcr.microsoft.com/dotnet/aspnet:10.0

# Links the GitHub package to the repository, so the workflow's token can push new versions.
LABEL org.opencontainers.image.source=https://github.com/creyn/baseline

WORKDIR /app
COPY --from=build /out ./

# No root at run time. The image defines APP_UID (the user "app") and listens on port 8080.
USER $APP_UID

ENTRYPOINT ["dotnet", "Baseline.Api.dll"]
