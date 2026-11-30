import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from developer_hook import blocked  # noqa: E402


class DeveloperHook(unittest.TestCase):
    def test_blocks_push_commit_and_gh(self):
        for command in ["git push", "git push origin feat/x", "git -C . push", "cd repo && git commit -m x",
                        "gh pr create", "gh", "echo x; gh api repos", "/usr/bin/gh pr list", "(gh pr view)",
                        "git -c user.name=x commit -m y"]:
            with self.subTest(command=command):
                self.assertIsNotNone(blocked(command))

    def test_allows_other_commands(self):
        for command in ["git status", "git diff origin/main", "git log --oneline", "git add -A",
                        "python3 -m unittest discover -s tools/privacy", "grep -rn high .",
                        "ls ghost", "git stash", "echo pushed"]:
            with self.subTest(command=command):
                self.assertIsNone(blocked(command))


if __name__ == "__main__":
    unittest.main()
