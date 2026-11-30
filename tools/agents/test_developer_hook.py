import json
import os
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from developer_hook import blocked  # noqa: E402


class Blocked(unittest.TestCase):
    def test_blocks_commits_push_and_gh(self):
        for command in ["git push", "git push origin feat/x", "git -C . push", "cd repo && git commit -m x",
                        "git -c user.name=x commit -m y", "git merge main", "git cherry-pick abc",
                        "git revert HEAD", "git rebase main", "git am < p", "git pull",
                        "gh pr create", "gh", "echo x; gh api repos", "/usr/bin/gh pr list", "(gh pr view)",
                        "sh -c 'git push'", 'bash -c "git commit -m x"', '"gh" pr create',
                        "FOO=1 git push", "sudo git push", "xargs gh pr close", "git -c alias.x=push x",
                        "git status && git push", "echo 'unbalanced",
                        "if true; then git push; fi", "for x in a; do gh pr list; done", "{ git push; }",
                        "! git push", 'bash -lc "git push"', "bash -ec 'git commit -m x'", "env -i git push",
                        "sudo -u x git push", "command -p git push", "timeout 60 git push", "nice git push",
                        "eval git push", "echo `gh pr list`", "git -calias.x=push x",
                        "git config alias.ci commit && git ci", "git commit-tree abc", "git branch -f main x"]:
            with self.subTest(command=command):
                self.assertIsNotNone(blocked(command))

    def test_allows_normal_work(self):
        for command in ["git status", "git diff origin/main", "git log --oneline", "git add -A",
                        "git stash push -m x", "git log --grep commit", "git log -S commit",
                        'git log --format="%h commit"', "git grep commit", "git show HEAD",
                        "cat tools/push/x", "git add services/commit.py", "git diff -- services/push/a.py",
                        "python3 -m unittest discover -s tools/privacy", "grep -rn high .", "ls ghost",
                        "echo pushed", "npm run gh", "git -C . status"]:
            with self.subTest(command=command):
                self.assertIsNone(blocked(command))


class Main(unittest.TestCase):
    def run_hook(self, stdin):
        return subprocess.run([sys.executable, os.path.join(HERE, "developer_hook.py")],
                              input=stdin, capture_output=True, text=True)

    def test_exit_code_2_and_message_when_blocked(self):
        result = self.run_hook(json.dumps({"tool_input": {"command": "git push"}}))
        self.assertEqual(result.returncode, 2)
        self.assertIn("git push", result.stderr)

    def test_exit_code_0_when_allowed(self):
        result = self.run_hook(json.dumps({"tool_input": {"command": "git status"}}))
        self.assertEqual(result.returncode, 0)

    def test_no_command_is_allowed(self):
        self.assertEqual(self.run_hook(json.dumps({})).returncode, 0)

    def test_unreadable_input_is_blocked(self):
        self.assertEqual(self.run_hook("not json").returncode, 2)


if __name__ == "__main__":
    unittest.main()
