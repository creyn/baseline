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

# Git subcommands that create commits, move refs or talk to the remote.
GIT_BLOCKED = {"commit", "push", "merge", "cherry-pick", "revert", "rebase", "am", "pull", "commit-tree", "update-ref"}
# Git options that take a separate value before the subcommand.
GIT_VALUE_OPTIONS = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"}
SHELLS = {"sh", "bash", "zsh", "dash"}
# Commands that run the command after them; their own options are skipped.
WRAPPERS = {"sudo", "env", "command", "exec", "nohup", "time", "xargs", "timeout", "nice", "stdbuf"}
# Wrapper options that take a separate value.
WRAPPER_VALUE_OPTIONS = {"-u", "-g", "-s", "-k", "-n", "-o", "-e", "-I", "-L", "-P"}
# Shell words that may stand before a command.
KEYWORDS = {"if", "then", "elif", "else", "do", "while", "until", "!", "{", "}", "fi", "done", "time"}
SEPARATORS = set(";&|()\n`")


def segments(command):
    """The simple commands in a command line, split at ; & | ( ) ` and newlines, as token lists."""
    lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|()\n`")
    lexer.whitespace_split = True
    lexer.whitespace = " \t\r"
    part = []
    for token in lexer:
        if token and set(token) <= SEPARATORS:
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
    while i < len(tokens):
        word = os.path.basename(tokens[i])
        if tokens[i] in KEYWORDS or re.match(r"^\w+=", tokens[i]):
            i += 1
        elif word in WRAPPERS:
            i += 1
            while i < len(tokens) and tokens[i].startswith("-"):
                i += 2 if tokens[i] in WRAPPER_VALUE_OPTIONS else 1
            if word == "timeout" and i < len(tokens) and re.match(r"^[\d.]+[smhd]?$", tokens[i]):
                i += 1
        else:
            break
    if i >= len(tokens):
        return None
    name = os.path.basename(tokens[i])
    rest = tokens[i + 1:]
    if name == "gh":
        return "the GitHub CLI"
    if name == "eval":
        return blocked(" ".join(rest))
    if name in SHELLS:
        for j, option in enumerate(rest):
            if re.match(r"^-[a-z]*c[a-z]*$", option):  # -c, -lc, -ec ...
                return blocked(rest[j + 1]) if j + 1 < len(rest) else None
        return None
    if name != "git":
        return None
    j = 0
    while j < len(rest) and rest[j].startswith("-"):
        option = rest[j]
        value = rest[j + 1] if option in GIT_VALUE_OPTIONS and j + 1 < len(rest) else option
        if option.startswith("-c") and "alias." in value:
            return "git aliases"
        j += 2 if option in GIT_VALUE_OPTIONS else 1
    if j >= len(rest):
        return None
    sub = rest[j]
    if sub in GIT_BLOCKED:
        return f"git {sub}"
    if sub == "config" and any(t.startswith("alias.") for t in rest[j + 1:]):
        return "git aliases"
    if sub == "branch" and any(t in ("-f", "--force", "-M", "-C") for t in rest[j + 1:]):
        return "git branch --force"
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
