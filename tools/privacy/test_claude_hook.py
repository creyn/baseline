import json
import os
import subprocess
import sys
import tempfile
import unittest

HOOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "claude_hook.py")
SKIP = "--no-" + "verify"  # split, so that this file does not trip the hook it tests


def run(command):
    return subprocess.run([sys.executable, HOOK], input=json.dumps({"tool_input": {"command": command}}),
                          capture_output=True, text=True)


class ClaudeHook(unittest.TestCase):
    def test_skipping_the_hook_is_blocked(self):
        self.assertEqual(run(f"git commit {SKIP} -m x").returncode, 2)

    def test_other_commands_pass_without_a_scan(self):
        self.assertEqual(run("ls").returncode, 0)

    def test_the_target_folder_is_scanned(self):
        # A commit in another checkout (a developer's worktree) is scanned there too.
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run(["git", "init", "-q", tmp], check=True)
            with open(os.path.join(tmp, "a.txt"), "w") as f:
                f.write("jan@" + "poczta-testowa.pl\n")  # a fictional address the scan must find
            subprocess.run(["git", "-C", tmp, "add", "a.txt"], check=True)
            self.assertEqual(run(f"cd {tmp} && git commit -m x").returncode, 2)
            self.assertEqual(run(f"git -C {tmp} commit -m x").returncode, 2)


if __name__ == "__main__":
    unittest.main()
