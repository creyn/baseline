#!/usr/bin/env python3
"""Claude Code PreToolUse hook: scan for personal data and secrets before an agent commits or pushes.

Claude Code passes the tool call as JSON on stdin. Exit code 2 blocks the call, and stderr is shown to the agent.
It scans every worktree of the repository (ADR-0022).
"""
import json
import os
import re
import subprocess
import sys

call = json.load(sys.stdin)
command = call.get("tool_input", {}).get("command", "")
scan = os.path.join(os.path.dirname(os.path.abspath(__file__)), "scan.py")

if re.search(r"\bgit\b.*\s--no-verify\b", command):
    print("Blocked: --no-verify skips the privacy scan. Fix the finding instead.", file=sys.stderr)
    sys.exit(2)

if re.search(r"\bgit\b.*\bcommit\b", command):
    mode = ["--staged"]
elif re.search(r"\bgit\b.*\bpush\b", command):
    mode = ["--diff", "origin/main"]
else:
    sys.exit(0)


def checkouts(start):
    """Every worktree of the repository at start: the main checkout and the developers' worktrees (ADR-0022).

    The command may commit in any of them (cd, git -C, a variable, an earlier cd), and its text does not say
    reliably which, so all of them are scanned."""
    listed = subprocess.run(["git", "worktree", "list", "--porcelain"], capture_output=True, text=True, cwd=start)
    paths = [line[len("worktree "):] for line in listed.stdout.splitlines() if line.startswith("worktree ")]
    return [p for p in paths if os.path.isdir(p)] or [start]


for folder in checkouts(call.get("cwd") or os.getcwd()):
    result = subprocess.run([sys.executable, scan, *mode], capture_output=True, text=True, cwd=folder)
    if result.returncode != 0:
        print("Blocked by the privacy scan:\n" + result.stderr, file=sys.stderr)
        sys.exit(2)
