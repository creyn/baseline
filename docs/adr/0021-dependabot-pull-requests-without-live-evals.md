# 21. Dependabot pull requests: at most four open, live evals only on demand

Date: 2026-11-29

## Status

Accepted. Changes the consequence of [ADR-0020](0020-dependency-updates-after-a-waiting-time.md) that a Dependabot pull request touching the extractor runs the live evals, and narrows point 2 of [ADR-0017](0017-catching-changes-on-the-ai-services.md) (live evals on pull requests that change the extractor, its contracts or the evals): pull requests opened by Dependabot are left out. The rest of both stands.

## Context

The first monthly Dependabot run under ADR-0020 (2026-11-27) opened six pull requests at once: one group of minor and patch updates and five major versions. Every one of them changed files the live evals watch, so each started a run of the live evals workflow. Two ran in full on the real Document Intelligence and Azure OpenAI (about 0.65 USD a run, ADR-0017). Four failed before any call, for reasons that need no live run to find:
- Pillow is pinned both in the extractor and in the synthetic document generator, and the live run installs both. Dependabot moved it in one folder per pull request, so neither could install (two pull requests).
- The group of minor updates moved httpx to 0.28, which removed an argument our pinned OpenAI client passes (the pin's own comment says so); the extractor's unit tests failed on the same error.
- The new pypdfium2 removed an attribute the generator reads; the generator's tests failed on the same error.

Every new commit Dependabot pushes (a rebase after another merge) starts one more run. With a dozen dependencies, most months would cost several runs that mostly repeat what the cheap checks say.

A Dependabot pull request is a proposal. Most of them are judged by the cheap checks (unit tests, offline evals, the generator's tests, CodeQL, Bicep) and by reading the release notes. A live run is worth its cost when the change can move the extraction quality: a new version of the OpenAI or Azure client, or of the libraries that draw the synthetic documents.

Facts checked in the [Dependabot options reference](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference) on 2026-11-29:
- `open-pull-requests-limit` caps the open pull requests for version updates of one entry; the default is 5. Security updates have their own fixed limit of 10 and are not affected.
- Whether the limit counts per folder when an entry lists several `directories`, or for the whole entry: not stated, to check on the next monthly run.

### Considered options

1. **Keep it as it is** (every Dependabot pull request runs the live evals). The most checking, and a cost that grows with every major version and every rebase, mostly on pull requests the cheap checks already reject.
2. **Skip the live evals on Dependabot pull requests and run them on demand.** The cheap checks run as before; a person starts a live run on the branch when the change can affect extraction. The Monday run still catches what slips through within a week.
3. **Skip them and never run them for dependencies.** Cheapest, but a client library change reaches production checked only by the smoke test and the next Monday run.

Checked against [docs/decision-criteria.md](../decision-criteria.md): no option touches the gates; the live evals use the synthetic documents only. Option 2 keeps the quality check where it matters and drops the cost where it does not.

## Decision

We choose option 2.

1. **The live evals skip pull requests whose author is Dependabot**, with a notice in the run. The author counts, not who started the run: a re-run, or a fix a person pushes to the same branch, is skipped too.
2. **On demand:** the live evals workflow is started by hand on the branch of the pull request when the review needs it, as a rule for any update of the extractor's dependencies or of the synthetic document generator. The weekly Monday run and the runs on other pull requests stay as they are.
3. **At most four Dependabot pull requests are open at once** (starting values): two for pip (the group of minor and patch updates and one major version), one for GitHub Actions and one for Docker. The rest wait until one is merged or closed. The check stays monthly.
4. **httpx stays below 0.28** until the OpenAI client is updated to a version that works with it; Dependabot ignores newer httpx versions until then.

## Consequences

- A live run on a dependency update costs a decision instead of happening by itself. If nobody starts it, a regression from a dependency shows up in the next Monday run or in the smoke test after the deployment.
- Major versions arrive one at a time per ecosystem, which matches the review of their release notes that ADR-0020 point 3 asks for. With six majors waiting, the last one can come months later; a security update is not held back by the limit.
- A library pinned in two folders (Pillow today) comes as one pull request per folder, and neither installs alone in the live run. Such a pair is closed and moved in one pull request by hand. It also counts twice against the pip limit if the limit is counted per folder (to check, see above).
- Holding httpx back may also hold back a security update of it, if `ignore` applies to security updates (to check, as in ADR-0020).
