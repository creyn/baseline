"""Tests of tools/dotnet-local.sh with a fake dotnet: one build at a time, the flags, the shutdown."""
import os
import shutil
import stat
import subprocess
import tempfile
import time
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'dotnet-local.sh')

FAKE = '''#!/bin/sh
echo "start $$ $*" >> "$LOG"
[ "$1" = build-server ] || sleep 0.5
echo "end $$ $1" >> "$LOG"
'''


class DotnetLocal(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        self.log = os.path.join(self.dir, 'log')
        open(self.log, 'w').close()
        fake = os.path.join(self.dir, 'dotnet')
        with open(fake, 'w') as f:
            f.write(FAKE)
        os.chmod(fake, os.stat(fake).st_mode | stat.S_IEXEC)
        self.env = dict(os.environ, DOTNET=fake, LOG=self.log,
                        BASELINE_DOTNET_LOCK=os.path.join(self.dir, 'lock'))

    def run_script(self, *args):
        return subprocess.Popen(['bash', SCRIPT, *args], env=self.env,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

    def lines(self):
        with open(self.log) as f:
            return [line.split() for line in f]

    def has_lock_files(self):
        listed = subprocess.run(['git', 'ls-files', '*packages.lock.json'], capture_output=True, text=True,
                                cwd=os.path.dirname(SCRIPT))
        return bool(listed.stdout.strip())

    def test_lock_writes_the_lock_file_without_locked_mode(self):
        process = self.run_script('lock', 'Some.Project')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, err)
        self.assertEqual(self.lines()[0][2:], ['restore', '-m:1', '-nodeReuse:false', '-p:UseSharedCompilation=false',
                                               '--use-lock-file', '--force-evaluate', 'Some.Project'])

    def test_refuses_to_build_before_any_lock_file_exists(self):
        if self.has_lock_files():
            self.skipTest('the repository has lock files')
        process = self.run_script('build')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 3)
        self.assertIn('lock', err)
        self.assertEqual(self.lines(), [])

    def test_a_second_call_waits_for_the_first(self):
        first = self.run_script('lock')
        deadline = time.time() + 10
        while not self.lines() and time.time() < deadline:
            time.sleep(0.02)
        second = self.run_script('lock')
        _, err = second.communicate(timeout=30)
        first.communicate(timeout=30)
        self.assertIn('waiting', err)
        starts_and_ends = [line[0] for line in self.lines() if line[2:3] == ['restore']]
        # Never two starts in a row: the second restore begins after the first ends.
        self.assertEqual(starts_and_ends, ['start', 'end', 'start', 'end'])

    def test_shuts_the_build_servers_down_and_reports_kills(self):
        process = self.run_script('lock')
        _, err = process.communicate(timeout=30)
        self.assertIn(['build-server', 'shutdown'], [line[2:4] for line in self.lines()])
        self.assertIn('oom_kill before', err)

    def test_refuses_another_command(self):
        process = self.run_script('run')
        process.communicate(timeout=30)
        self.assertEqual(process.returncode, 2)


if __name__ == '__main__':
    unittest.main()
