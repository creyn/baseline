# 22. A lead agent and developer subagents, each in its own worktree

Date: 2026-11-30

## Status

Accepted. Extends [ADR-0014](0014-development-with-ai-agents.md) (development with AI coding agents): how the agents share the work. The rest of ADR-0014 stands.

## Context

ADR-0014 lets agents write the code, push to working branches and open pull requests, with a review subagent before each pull request. Until now one agent session did everything, one task at a time. Many tasks are small and independent (an alert in Bicep, a dependency update with a code fix), and could be written at the same time.

Two agents writing in the same folder would overwrite each other's files. Every commit and push must pass the privacy scan and the review, so the number of agents that can push should stay small.

Facts checked in the [Claude Code subagent documentation](https://code.claude.com/docs/en/sub-agents) on 2026-11-30:
- A subagent file in `.claude/agents/` takes `model`, `tools`, `disallowedTools`, `isolation: worktree`, `mcpServers` and `hooks` in its front matter.
- With `isolation: worktree` each subagent gets its own Git worktree, based on the default branch. A worktree without changes can be removed at once; one with changes stays until a periodic cleanup.
- `disallowedTools` cannot block one Bash command: an entry like `Bash(git push *)` removes the whole Bash tool. A permission deny rule in the settings also applies to the main session. A `PreToolUse` hook in the subagent's own front matter applies to that subagent only.
- Subagents inherit the MCP tools of the main session.
- The documentation says a new subagent file is picked up within a few seconds. In a running session on 2026-11-30 it was not; it was found after the session was resumed.

### Considered options

1. **One agent does everything** (as today). Simple, one task at a time.
2. **A lead agent and developer subagents in worktrees.** The lead plans, gives each developer one task, reviews the result, commits, pushes and opens the pull request. Developers write code and tests in their own worktree, and cannot commit, push or use the GitHub CLI.
3. **Several equal agents, each pushing its own branch.** The most parallel, but every agent needs push rights and the GitHub token, and nobody reviews before the push.

Checked against [docs/decision-criteria.md](../decision-criteria.md): the gates do not change; the privacy scan still runs before every commit and push, now only in the lead's session. Option 3 multiplies the places that can push to a public repository.

## Decision

We choose option 2.

1. **The lead agent** is the only one that commits, pushes and opens pull requests. It runs the `reviewer` subagent before each pull request, as before.
2. **Developer subagents** ([.claude/agents/developer.md](../../.claude/agents/developer.md)) work in their own worktree (`isolation: worktree`), at most three at once.
3. **A hook in the developer's definition** ([tools/agents/developer_hook.py](../../tools/agents/developer_hook.py)) blocks `git commit`, `git push` and the GitHub CLI. It matches the command text, so it guards against mistakes, not against an agent that tries to get around it; the lead's review and the owner's merge stay the controls.
4. **Developers start from the project documentation** through the MCP server of ADR-0014 point 6 (gates, ADRs, specs) and end with a fixed report: what changed, files, the documentation they read, the tests they ran and open questions.
5. **Developers run on a smaller model** (Sonnet) than the lead and the reviewer; the task description, the review and CI make up for it. A starting choice, changed if the reviews show it is not enough.

## Consequences

- Independent tasks are written at the same time; the lead's review becomes the narrow point.
- A developer cannot run the tests that need packages this server does not have; CI runs them on the lead's pull request, as for all code (ADR-0014 point 3).
- Worktrees live in `.claude/worktrees/`, which Git ignores.
- A change to `developer.md` may need the session to be resumed before it takes effect.
