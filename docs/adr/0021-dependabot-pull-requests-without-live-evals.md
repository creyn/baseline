# 21. Dependabot pull requests: at most four open, live evals only on demand

Date: 2026-11-29

## Status

Accepted. Changes the consequence of [ADR-0020](0020-dependency-updates-after-a-waiting-time.md) that a Dependabot pull request touching the extractor runs the live evals, and narrows point 2 of [ADR-0004](0004-serverless-hosting-and-operations.md) and point 2 of [ADR-0017](0017-catching-changes-on-the-ai-services.md) (live evals on pull requests that change the extractor, its contracts or the evals): pull requests opened by Dependabot are left out. The rest of those ADRs stands. Point 3 is replaced by [ADR-0025](0025-a-limit-of-open-dependabot-pull-requests-per-ecosystem.md): a cap per ecosystem, no total.

## Context

The first monthly Dependabot run under ADR-0020 (2026-11-27) opened six pull requests at once: one group of minor and patch updates and five major versions. Every one of them changed files the live evals watch, so each started a run of the live evals workflow. Two ran in full on the real Document Intelligence and Azure OpenAI (about 0.65 USD a run, ADR-0017). Four failed before any call, for reasons that need no live run to find:
- Pillow is pinned both in the extractor and in the synthetic document generator, and the live run installs both. Dependabot moved it in one folder per pull request, so neither could install (two pull requests).
- The group of minor updates moved httpx to 0.28, which removed an argument our pinned OpenAI client passes (the pin's own comment says so); the extractor's unit tests failed on the same error.
- The new pypdfium2 removed an attribute the generator reads; the generator's tests failed on the same error.

Every new commit Dependabot pushes (a rebase after another merge) starts one more run. With a dozen dependencies, most months would cost several runs that mostly repeat what the cheap checks say.

A Dependabot pull request is a proposal. Most of them are judged by the cheap checks (unit tests, offline evals, the generator's tests, CodeQL, Bicep) and by reading the release notes. A live run is worth its cost once per update, after the cheap checks are green, not on every push and rebase.

Facts checked in the [Dependabot options reference](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference) on 2026-11-29:
- `open-pull-requests-limit` caps the open pull requests for version updates of one entry; the default is 5. Security updates have their own fixed limit of 10 and are not affected.
- Whether the limit counts per folder when an entry lists several `directories`, or for the whole entry: not stated, to check on the next monthly run.
- `group-by: dependency-name` in a group makes one pull request for a dependency across all `directories` of the entry; version updates only.

### Considered options

1. **Keep it as it is** (every Dependabot pull request runs the live evals). The most checking, and a cost that grows with every major version and every rebase, mostly on pull requests the cheap checks already reject.
2. **Skip the live evals on Dependabot pull requests and run them on demand.** The cheap checks run as before; a person starts a live run on the branch when the change can affect extraction. The Monday run still catches what slips through within a week.
3. **Skip them and never run them for dependencies.** Cheapest, but a client library change reaches production checked only by the smoke test and the next Monday run.

For a library pinned in more than one folder, the options are one pull request per folder (closed and moved by hand, as on 2026-11-27) or `group-by: dependency-name`, which, per the options reference (checked 2026-11-29), makes one pull request for a dependency across all `directories` of an entry.

Checked against [docs/decision-criteria.md](../decision-criteria.md): no option touches the gates; the live evals use the synthetic documents only. Option 2 keeps the quality check where it matters and drops the cost where it does not.

## Decision

We choose option 2.

1. **The live evals skip pull requests whose author is Dependabot**, with a notice in the run. The author counts, not who started the run: a re-run, or a fix a person pushes to the same branch, is skipped too.
2. **On demand, once, before the merge:** a Dependabot pull request that changes `services/extractor/requirements.txt` or `evals/synthetic/requirements.txt` is merged only after a green live run on its last commit, started by hand on its branch when the cheap checks are green. The review of the pull request checks for it (the `reviewer` agent's checklist). A pull request that changes only `contracts/requirements.txt` or GitHub Actions needs none; a broken action in the live evals workflow then shows up in the Monday run or the next extractor pull request. The weekly Monday run and the runs on other pull requests stay as they are.
3. **At most four Dependabot pull requests are open at once** (starting values): two for pip, one for GitHub Actions and one for Docker. The limit counts pull requests, not their kind: the two pip pull requests are usually the group of minor and patch updates and one major version, but can be two majors. The rest wait until one is merged or closed. The check stays monthly.
4. **A major version comes as one pull request for all folders** (`group-by: dependency-name` on a group of major updates), so a library pinned in two folders (Pillow) moves in both at once.
5. **httpx stays below 0.28** until openai is raised by hand to 1.55.3 or later (its changelog, checked 2026-11-29: "compat with new httpx 0.28.0 release") or to a new major. Dependabot proposes only the newest openai, a major version, so the minor group never fixes this by itself.
6. **The pull requests of the first run** that failed, or that these rules replace, are closed; their updates come back in the next monthly run under these rules.

## Consequences

- A dependency update costs one live run, started by a person when the cheap checks are green, instead of a run on every push and rebase. A pull request that fails the cheap checks costs none. When two pip pull requests are open, merging one makes Dependabot rebase the other, and the rebased one needs one more run before its merge.
- Major versions arrive at most two at a time for pip and one at a time elsewhere, which keeps the review of their release notes (ADR-0020 point 3) small. With six majors waiting, the last one can come months later; a security update is not held back by the limit.
- `dependabot.yml` is checked by GitHub only once it is on main. After the merge, the Dependabot log shows whether the limits, the major group and the ignore entry were read as meant (to check on the next monthly run, with the per-folder question above, and whether the major group treats `Pillow` and `pillow` in the two folders as one dependency).
- Holding httpx back may also hold back a security update of it, if `ignore` applies to security updates (to check, as in ADR-0020).
