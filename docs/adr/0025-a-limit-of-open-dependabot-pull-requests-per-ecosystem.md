# 25. A limit of open Dependabot pull requests per ecosystem

Date: 2026-12-05

## Status

Accepted. Replaces point 3 of [ADR-0021](0021-dependabot-pull-requests-without-live-evals.md) (at most four open at once). The rest of ADR-0021 stands.

## Context

ADR-0021 point 3 capped the open Dependabot pull requests at four in total and split them between pip, GitHub Actions and Docker. The UI adds npm ([ADR-0020](0020-dependency-updates-after-a-waiting-time.md) point 1), and the .NET API will add NuGet. Each new ecosystem would change the total, and the total is a value, not a decision: the decision is that each ecosystem has a small cap, so a monthly run cannot flood the review.

### Considered options

1. **Keep a total of four** and take a slot from pip for npm. The cap holds, but every new ecosystem takes a slot from another one, and pip would lose the slot that keeps its group of minor and patch updates apart from a major version.
2. **A cap per ecosystem, with no total.** Each `dependabot.yml` entry sets `open-pull-requests-limit`; the total follows from the entries.

## Decision

We choose option 2.

1. **Every Dependabot entry has its own small cap** of open pull requests for version updates. The values are set in `.github/dependabot.yml`, next to each entry; changing them is a code change.
2. **There is no total.** A new ecosystem adds its own entry and cap.

## Consequences

- npm joins with a cap of its own and pip keeps its two.
- The number of pull requests open at once grows by one for each new ecosystem. Each is still reviewed and merged by a person (ADR-0020 point 6).
