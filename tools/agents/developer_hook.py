#!/usr/bin/env python3
"""Claude Code PreToolUse hook of the developer subagent: no commits, no push, no GitHub CLI.

The lead agent reviews the developer's work, commits it and opens the pull request (ADR-0022).
Claude Code passes the tool call as JSON on stdin. Exit code 2 blocks the call, and stderr is shown to the agent.
This is a guard against mistakes, not a security boundary: it reads the command text only. It fails closed:
a command it cannot read is blocked.
"""
import json
import os
import re
import shlex
import sys

# Git subcommands that create commits or talk to the remote.
GIT_BLOCKED = {"commit", "push", "merge", "cherry-pick", "revert", "rebase", "am", "pull"}
# Git options that take a separate value before the subcommand.
GIT_VALUE_OPTIONS = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"}
SHELLS = {"sh", "bash", "zsh", "dash"}
WRAPPERS = {"sudo", "env", "command", "exec", "nohup", "time", "xargs"}


def segments(command):
    """The simple commands in a command line, split at ; & | and newlines, as token lists."""
    lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|()\n")
    lexer.whitespace_split = True
    lexer.whitespace = " \t\r"
    part = []
    for token in lexer:
        if token and set(token) <= set(";&|()\n"):
            if part:
                yield part
            part = []
        else:
            part.append(token)
    if part:
        yield part


def check(tokens):
    """The name of the blocked action in one simple command, or None."""
    i = 0
    while i < len(tokens) and (re.match(r"^\w+=", tokens[i]) or os.path.basename(tokens[i]) in WRAPPERS):
        i += 1
    if i >= len(tokens):
        return None
    name = os.path.basename(tokens[i])
    if name == "gh":
        return "the GitHub CLI"
    if name in SHELLS and "-c" in tokens[i + 1:]:
        script = tokens[tokens.index("-c", i + 1) + 1:]
        return blocked(script[0]) if script else None
    if name != "git":
        return None
    i += 1
    while i < len(tokens) and tokens[i].startswith("-"):
        option = tokens[i]
        i += 2 if option in GIT_VALUE_OPTIONS else 1
        if option == "-c" and i - 1 < len(tokens) and re.search(r"^alias\.", tokens[i - 1]):
            return "git aliases"
    if i < len(tokens) and tokens[i] in GIT_BLOCKED:
        return f"git {tokens[i]}"
    return None


def blocked(command):
    """The name of the blocked action, or None."""
    try:
        parts = list(segments(command))
    except ValueError:  # unbalanced quotes: we cannot tell what runs
        return "a command the hook cannot read"
    for tokens in parts:
        what = check(tokens)
        if what:
            return what
    return None


def main():
    try:
        call = json.load(sys.stdin)
        what = blocked(call.get("tool_input", {}).get("command", ""))
    except Exception:  # fail closed
        what = "a tool call the hook cannot read"
    if what:
        print(f"Blocked: developers do not use {what}. Leave the changes uncommitted in the worktree "
              "and report them to the lead, who commits, pushes and opens the pull request.", file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
