---
name: tdd
description: Test-driven development for new behaviour and bug fixes in this repository. Use when a task adds behaviour or fixes a bug, or mentions red-green or test-first.
---

<!-- Adapted from github.com/mattpocock/skills, skills/engineering/tdd at commit de544d8daf3a6da0c6e55fee8b0c136bef0b1b8e (MIT, see LICENSE). A copy, not updated automatically. -->

# Test-driven development

TDD is the red → green loop. This skill says what makes the tests worth keeping: what a good test is, where tests go, the anti-patterns and the rules of the loop. Every section applies on every cycle.

Use the project's words in test names: the domain terms are in [docs/data-model.md](../../../docs/data-model.md). Respect the ADRs in `docs/adr` for the area you touch.

## What a good test is

A test checks behaviour through a public interface, not implementation details. The code may change completely; the test should not. A good test reads like a specification: "an upload with a region beyond the page is refused" says what the system does, and it survives a refactor because it does not depend on the inside.

See [tests.md](tests.md) for examples and [mocking.md](mocking.md) for what to fake.

## Seams: where tests go

A **seam** is the public boundary a test works at: the interface where behaviour is observed without reaching inside. Tests live at seams, never against internals.

**Test only at the seams the lead named.** The lead writes the seams under test in the developer's task, each with a line on what it catches and what it misses. A developer does not add tests at other seams without the lead's agreement: ask in the report under "Open questions". A developer cannot ask during the task, because the report ends its run: if the task names no seams, test only at the public interface of the change and list the seams you propose in the report.

## Anti-patterns

- **Coupled to the implementation:** fakes our own collaborators, tests private methods, or checks through a side channel (querying the database instead of using the interface). The sign: the test breaks on a refactor although the behaviour did not change.
- **Tautological:** the expected value is computed the way the code computes it, so the test passes by construction and can never disagree with the code. Expected values come from an independent source: a known literal, a worked example, the spec, a shared case file such as `contracts/manifest_cases.json`.
- **Horizontal slices:** all tests first, then all code. Such tests check imagined behaviour and the shape of things. Work in **vertical slices**: one test, one implementation, repeat; each test answers what the last cycle taught you.

## Rules of the loop

- **Red before green.** Write the failing test first and see it fail, then only enough code to pass it. No speculative features. Where red cannot be seen locally (a .NET build the task does not allow, an `*.IntegrationTests` project that runs in CI only), say so in the report; the lead watches the test in CI.
- **One slice at a time.** One seam, one test, one minimal implementation per cycle.
- **A negative check where a test guards a rule.** When a test proves that something never happens (a leak, a call without sign-in that succeeds), show once that it fails when the rule is broken.
- **Refactor while green, only in what this task touched.** After each green, clean up the code and the tests you wrote or changed in this task: duplication, names, structure. The tests stay green and the behaviour does not change. Code outside the task is not yours to refactor: list what you would change under "Open questions", and the lead decides whether it becomes a task. The reviewer judges the whole change and proposes larger refactors as separate tasks.
