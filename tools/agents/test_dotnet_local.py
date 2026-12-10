"""Tests of tools/dotnet-local.sh with a fake dotnet: one build at a time, the flags, the shutdown."""
import os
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
        self.log = os.path.join(self.dir, 'log')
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

    def test_passes_the_flags_and_shuts_the_build_servers_down(self):
        process = self.run_script('test', 'Some.Tests')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, err)
        first, *rest = self.lines()
        self.assertEqual(first[2:], ['test', '-m:1', '-nodeReuse:false', '-p:UseSharedCompilation=false',
                                     '-p:RestoreLockedMode=true', 'Some.Tests'])
        self.assertIn(['build-server', 'shutdown'], [line[2:4] for line in rest])
        self.assertIn('oom_kill before', err)

    def test_a_second_build_waits_for_the_first(self):
        first = self.run_script('build')
        time.sleep(0.1)
        second = self.run_script('build')
        _, err = second.communicate(timeout=30)
        first.communicate(timeout=30)
        self.assertIn('waiting', err)
        starts_and_ends = [line[0] for line in self.lines() if line[2:3] == ['build']]
        # start, end of the first build, then start, end of the second: never two starts in a row.
        self.assertEqual(starts_and_ends, ['start', 'end', 'start', 'end'])

    def test_refuses_another_command(self):
        process = self.run_script('run')
        process.communicate(timeout=30)
        self.assertEqual(process.returncode, 2)


if __name__ == '__main__':
    unittest.main()
