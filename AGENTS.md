# AGENTS

Instructions for AI coding agents (Claude Code, Codex, Copilot and others) working in this repository. `CLAUDE.md` only imports this file.

## The project

Baseline keeps personal lab results, extracts them into structured data with AI, shows trends and answers questions with citations. It organises data and never diagnoses. Read [README.md](README.md), then the decisions in [docs/adr](docs/adr/README.md) and the use cases in [docs/sequences](docs/sequences/README.md).

## Never

1. **No real personal or health data in the repository.** No real lab results, names, PESEL numbers, addresses, e-mails, screenshots of real documents or their file names, not even masked. Use fictional data ("Jan Testowy", the public example PESEL in [tools/privacy/allowlist.txt](tools/privacy/allowlist.txt)).
2. **No keys, secrets or connection strings.** Services use Managed Identity.
3. **No `--no-verify`.** The privacy scan runs before every commit and push; fix the finding instead.
4. **No PDF, scan or photo of a document in the repository, not even a synthetic one.** The privacy scan cannot read binary files. Test documents are described in text in [evals/synthetic](evals/synthetic/README.md) and generated in CI. The only exception is the spike's sample PNG, rendered from the SVG next to it.
5. **No direct push to `main`.** Work on a branch (`feat/…`, `fix/…`) and open a pull request. The owner merges after CI is green.

## Gates every change must pass

The gates G1 to G6 are defined once, in [docs/decision-criteria.md](docs/decision-criteria.md#gates). Read them before any change. In short: nothing unmasked reaches AI, EU only, every user sees only their own data, only approved results are read, deletion reaches every store, no secrets.

## How to work

- **Decisions:** every architecture decision is an ADR in `docs/adr` with considered options. Accepted ADRs are never edited, only superseded. An ADR records the decision, not the values the project picks (amounts, thresholds, capacities, starting values): they live in the code, for example Bicep parameters, and in the runbook ([infra/README.md](infra/README.md)); the ADR names the parameter. An ADR states rules, not the resources and operations that carry them out. Write "every service that bills per call or per token", not their names. A changed value or a new resource is then a code change, not a new ADR. Results of manual checks go in the runbook, not in the ADR. Facts about a provider (its prices, limits and features) stay in the ADR, checked and dated (Design review, point 5). The rule applies to new ADRs; accepted ones keep their values until they are superseded.
- **Specs first:** a feature starts as an OpenSpec change proposal (`openspec/changes/…`) before code.
- **Diagrams:** generated from `tools/diagrams`. Edit the scripts, never the SVG files, and commit the SVG files `npm run build` makes; CI fails when they differ. The figures of ADR-0005 are frozen as the record of that decision and are neither generated nor edited ([docs/adr/0005/README.md](docs/adr/0005/README.md)).
- **Failure handling:** every message receiver is idempotent (Service Bus Basic has no duplicate detection). Status changes are forward-only (`UPDATE … WHERE status = …`). No database transaction spans an external call.
- **Tests run in CI.** Development happens on a small VPS (4 GB of memory, one CPU, no swap) without Docker, so the pipeline is the build. Keep tests runnable without Azure (emulators in containers).
- **.NET on the small machine.** CI stays the build ([ADR-0014](docs/adr/0014-development-with-ai-agents.md), point 3); a local .NET build is only quick feedback before a push. The SDK is in `~/.dotnet`, not on the `PATH`. A build may take 1 to 1.5 GB next to the agents' sessions (an estimate of 2026-12-10; the script prints the measured peak), so:
  - Only one agent builds or tests .NET at a time, the lead included. The lead gives .NET tasks one after another, or names in the task the one developer who may build; the script's lock is the safeguard, not the plan.
  - Build, test and restore only through [tools/dotnet-local.sh](tools/dotnet-local.sh) (`tools/dotnet-local.sh test <project>`). It holds a lock, so a second build waits, at most 30 minutes, instead of running next to the first; it builds in one process with no build servers left running, shuts them down at the end, and prints the peak memory of the build's largest process and the processes the kernel killed meanwhile.
  - Packages come only from the lock file. The first .NET project adds `Directory.Build.props` with `RestorePackagesWithLockFile` and commits each `packages.lock.json`; the script and CI restore in locked mode, so a restore cannot fetch a package or a version the lock file does not list, and the script refuses to build before any lock file exists. Such a restore is allowed for agents. `tools/dotnet-local.sh lock <project>` writes or updates a lock file without locked mode: only in a task that adds or changes a package, and the lead reviews the lock file's diff like code.
  - Migrations are made by the EF tool, never by hand: `tools/dotnet-local.sh ef services/api/Baseline.Api migrations add <Name> --output-dir Data/Migrations`. It builds under the same lock and flags, then runs `dotnet-ef` (pinned in [.config/dotnet-tools.json](.config/dotnet-tools.json)) with `--no-build`; the tool is the one exception to "only from the lock file", because a tool manifest has no lock, so the lead reviews a change of the manifest like a lock file's diff. `migrations remove` needs a database, so delete the migration's files instead.
  - Locally, only the unit test projects (`*.Tests`). Tests that need containers, emulators or a database live in separate `*.IntegrationTests` projects and run in CI only.
- **Workflows:** every action is pinned to a full commit SHA, with its version in a comment (`uses: owner/action@<sha> # v1.2.3`). Dependabot proposes new pins and dependencies every month, after a waiting time, majors one by one, a small limit of open pull requests per ecosystem; security updates come at once. Live evals skip Dependabot pull requests; one that changes the extractor's or the generator's requirements needs a green run started by hand before the merge ([ADR-0021](docs/adr/0021-dependabot-pull-requests-without-live-evals.md)). Nothing is merged automatically: a Dependabot pull request gets CI, a review and the owner's merge like any other ([ADR-0020](docs/adr/0020-dependency-updates-after-a-waiting-time.md)). CodeQL runs on every pull request ([ADR-0013](docs/adr/0013-application-security-baseline.md), point 6).
- **Team:** the lead agent gives each task to a `developer` subagent, at most three at once, reviews the result, commits, pushes and opens the pull request ([ADR-0022](docs/adr/0022-a-lead-agent-and-developer-subagents.md)). The task names the seams to test, each with a line on what it catches and what it misses; the developer works test-first with the [tdd skill](.claude/skills/tdd/SKILL.md).
- **Review:** before opening a pull request, run the `reviewer` subagent on the branch.
- **Pull request descriptions** follow [.github/pull_request_template.md](.github/pull_request_template.md): the sections What, Why and Checks, then Merge Danger (from the `pr` skill of github.com/mattpocock/skills, credited there to Dex Horthy, HumanLayer):
  - **Door:** one-way or two-way, that is, whether the merge can be undone easily (a revert) or not (a migration that drops data, a deleted blob, a published contract), with a sentence when it is not obvious.
  - **Blast radius:** one word (for example none, CI, API, UI, data), and the possible effects of a bad merge if there are any.
- **Language:** everything in the repository is in English, in plain, short sentences. The only exception is the text the family sees in the UI, including the consent text: it is Polish and lives in the UI's locale files ([ADR-0002](docs/adr/0002-languages-dotnet-python-and-typescript.md)).

## Design review

Before a design change (an ADR, a diagram, a use case) is shown to the owner or goes into a pull request:

1. **Review it twice.** First as an architect: check the gates, the ADRs against each other and the ADRs against the diagrams. Then as the tech lead of a team that must build it: check that nobody has to guess. Look for the data model, the message and API contracts, migrations, deployment, security, alerts and tests.
2. **Follow each document, result, user and message through its life.** Create it, read it, change it, delete it, retry it, run it twice at once, and delete it while it is in use. For a service that scales to zero, ask what wakes it up. For background work, ask on whose behalf it runs, because Row-Level Security depends on it.
3. **After every decision, look for what the old version left behind** in the ADRs, the diagrams, [docs/use-cases.md](docs/use-cases.md) (including costs), README.md and this file.
4. **Fix every finding of the `reviewer` subagent**, or explain in the pull request why it stays.
5. **Check facts in the documentation before they go into an ADR:** prices, limits and which features are available. Write the date of the check next to the fact. Mark what is not checked yet as "to check", and numbers without a source as "starting values".

## Tools in this repository

| Tool | What it does |
|---|---|
| [tools/privacy/scan.py](tools/privacy/scan.py) | Finds valid PESEL numbers, e-mail addresses, secrets and deny-listed words. Used by the Git hook, the Claude Code hook and CI. It never prints what it found, only where. |
| [.claude/settings.json](.claude/settings.json) | Claude Code hook: runs the scan before an agent commits or pushes, and blocks `--no-verify`. |
| [.githooks/pre-commit](.githooks/pre-commit) | The same scan for people. Enable once per clone: `git config core.hooksPath .githooks`. |
| [.claude/agents/reviewer.md](.claude/agents/reviewer.md) | Review subagent: privacy, gates, ADRs, failure handling, tests, code quality. |
| [.claude/agents/developer.md](.claude/agents/developer.md) | Developer subagent: one task in its own worktree, reads the documentation through MCP first, reports to the lead. A hook ([tools/agents/developer_hook.py](tools/agents/developer_hook.py)) blocks commit, push and the GitHub CLI. |
| [.claude/skills/tdd](.claude/skills/tdd/SKILL.md) | Test-driven development: good tests, seams, what to fake, the red → green loop. A copy of an MIT skill with its source and licence; not updated automatically. |
| [tools/dotnet-local.sh](tools/dotnet-local.sh) | Builds, tests or restores .NET on the development machine: one build at a time behind a lock, one build process, locked restore, build servers shut down, peak memory of the largest process printed; `ef` runs the pinned EF tool after a build. Tested with a fake `dotnet` in `tools/agents`. |
| [contracts/](contracts/README.md) | JSON Schemas of the messages and blobs between services, with examples and the text blob checks. Every service tests what it sends against them. |
| [infra/](infra/README.md) | Bicep of every Azure resource, deployed by `.github/workflows/deploy.yml` with a smoke test ([ADR-0019](docs/adr/0019-deployment-with-bicep-and-a-smoke-test.md)). |
| [tools/docs-mcp/server.py](tools/docs-mcp/server.py) | Local MCP server with the project documentation: ADRs, gates, use cases, search. Read-only: documentation files that Git does not ignore. Claude Code starts it from [.mcp.json](.mcp.json) in the repository folder. |

Running the tests:

```sh
python3 -m unittest discover -s tools/privacy
python3 -m unittest discover -s tools/docs-mcp
python3 -m unittest discover -s tools/agents
python3 -m unittest discover -s contracts        # needs contracts/requirements.txt; CI has it
python3 -m unittest discover -s services/extractor -t services/extractor   # adapters need its requirements.txt; CI has it
python3 -m unittest discover -s evals/synthetic   # the generator tests need requirements.txt; CI has it
python3 -m unittest discover -s evals/extraction  # offline evals: fake AI services, every metric 100%
python3 -m unittest discover -s tools/smoke       # the smoke test's own parts; needs the extractor's requirements
node --test 'spikes/**/*.test.mjs'   # the quotes are needed on Node 22
(cd web && npm ci && npm run lint && npm run typecheck && npm test && npm run build)   # the UI; Node 22
tools/dotnet-local.sh test services/api/Baseline.Api.Tests   # .NET; see ".NET on the small machine"
```
