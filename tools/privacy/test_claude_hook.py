import json
import os
import subprocess
import sys
import tempfile
import unittest

HOOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "claude_hook.py")
SKIP = "--no-" + "verify"  # split, so that this file does not trip the hook it tests


def run(command, cwd=None):
    call = {"tool_input": {"command": command}}
    if cwd:
        call["cwd"] = cwd
    return subprocess.run([sys.executable, HOOK], input=json.dumps(call), capture_output=True, text=True, cwd=cwd)


def git(*args):
    subprocess.run(["git", *args], check=True, capture_output=True)


class ClaudeHook(unittest.TestCase):
    def test_skipping_the_hook_is_blocked(self):
        self.assertEqual(run(f"git commit {SKIP} -m x").returncode, 2)

    def test_other_commands_pass_without_a_scan(self):
        self.assertEqual(run("ls").returncode, 0)

    def test_every_worktree_is_scanned(self):
        # A commit in a developer's worktree (ADR-0022) is scanned, however the command reaches it.
        with tempfile.TemporaryDirectory() as tmp:
            main, tree = os.path.join(tmp, "main"), os.path.join(tmp, "tree")
            git("init", "-q", "-b", "main", main)
            git("-C", main, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q",
                "--allow-empty", "-m", "start")
            git("-C", main, "worktree", "add", "-q", "-b", "work", tree)
            for command in ["git commit -m x", f"cd {tree} && git commit -m x", 'cd "$TREE"; git commit -m x']:
                with self.subTest(command=command, staged="nothing"):
                    self.assertEqual(run(command, cwd=main).returncode, 0)
            with open(os.path.join(tree, "a.txt"), "w") as f:
                f.write("jan@" + "poczta-testowa.pl\n")  # a fictional address the scan must find
            git("-C", tree, "add", "a.txt")
            for command in ["git commit -m x", f"cd {tree} && git commit -m x", 'cd "$TREE"; git commit -m x']:
                with self.subTest(command=command, staged="an address"):
                    self.assertEqual(run(command, cwd=main).returncode, 2)


if __name__ == "__main__":
    unittest.main()
