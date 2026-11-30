#!/usr/bin/env python3
"""Claude Code PreToolUse hook of the developer subagent: no commit, no push, no GitHub CLI.

The lead agent reviews the developer's work, commits it and opens the pull request (ADR-0021).
Claude Code passes the tool call as JSON on stdin. Exit code 2 blocks the call, and stderr is shown to the agent.
This is a guard against mistakes, not a security boundary: it matches the command text only.
"""
import json
import re
import sys

# A command word: at the start, or after a separator, a subshell or a path.
START = r"(?:^|[\s;&|(`/])"
RULES = [
    (START + r"gh(?:\s|$)", "the GitHub CLI"),
    (START + r"git\b[^;&|\n]*\s(?:push|commit)\b", "git commit and git push"),
]


def blocked(command):
    """The name of the blocked action, or None."""
    for pattern, what in RULES:
        if re.search(pattern, command):
            return what
    return None


def main():
    call = json.load(sys.stdin)
    what = blocked(call.get("tool_input", {}).get("command", ""))
    if what:
        print(f"Blocked: developers do not use {what}. Leave the changes in the worktree "
              "and report them to the lead, who commits, pushes and opens the pull request.", file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
