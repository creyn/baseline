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
        # An empty repository of its own, so the tests do not depend on this one's lock files.
        self.repo = os.path.join(self.dir, 'repo')
        os.mkdir(self.repo)
        subprocess.run(['git', 'init', '-q', self.repo], check=True)
        self.env = dict(os.environ, DOTNET=fake, LOG=self.log, BASELINE_REPO=self.repo,
                        BASELINE_DOTNET_LOCK=os.path.join(self.dir, 'lock'))

    def run_script(self, *args):
        return subprocess.Popen(['bash', SCRIPT, *args], env=self.env,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

    def lines(self):
        with open(self.log) as f:
            return [line.split() for line in f]

    def add_lock_file(self):
        project = os.path.join(self.repo, 'Some.Tests')
        os.mkdir(project)
        open(os.path.join(project, 'packages.lock.json'), 'w').close()
        subprocess.run(['git', '-C', self.repo, 'add', '.'], check=True)

    def test_lock_writes_the_lock_file_without_locked_mode(self):
        process = self.run_script('lock', 'Some.Project')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, err)
        self.assertEqual(self.lines()[0][2:], ['restore', '-m:1', '-nodeReuse:false', '-p:UseSharedCompilation=false',
                                               '--use-lock-file', '--force-evaluate', 'Some.Project'])

    def test_refuses_to_build_before_any_lock_file_exists(self):
        process = self.run_script('build')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 3)
        self.assertIn('lock', err)
        self.assertEqual(self.lines(), [])

    def test_builds_in_locked_mode_once_a_lock_file_exists(self):
        self.add_lock_file()
        process = self.run_script('test', 'Some.Tests')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, err)
        self.assertEqual(self.lines()[0][2:], ['test', '-m:1', '-nodeReuse:false', '-p:UseSharedCompilation=false',
                                               '-p:RestoreLockedMode=true', 'Some.Tests'])

    def test_an_untracked_lock_file_counts(self):
        project = os.path.join(self.repo, 'Some.Tests')
        os.mkdir(project)
        open(os.path.join(project, 'packages.lock.json'), 'w').close()
        process = self.run_script('build', 'Some.Tests')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, err)
        self.assertEqual(self.lines()[0][2], 'build')

    def test_a_lock_file_in_an_ignored_folder_does_not_count(self):
        with open(os.path.join(self.repo, '.gitignore'), 'w') as f:
            f.write('obj/\n')
        folder = os.path.join(self.repo, 'Some.Tests', 'obj')
        os.makedirs(folder)
        open(os.path.join(folder, 'packages.lock.json'), 'w').close()
        process = self.run_script('build', 'Some.Tests')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 3)
        self.assertEqual(self.lines(), [])

    def test_gives_up_when_the_other_build_does_not_end(self):
        self.env['BASELINE_DOTNET_WAIT'] = '0'
        ready = os.path.join(self.dir, 'ready')
        holder = subprocess.Popen(['flock', self.env['BASELINE_DOTNET_LOCK'], 'sh', '-c', 'touch "$1"; sleep 30', 'sh', ready])
        self.addCleanup(holder.wait, 30)
        self.addCleanup(holder.kill)
        deadline = time.time() + 10
        while not os.path.exists(ready) and time.time() < deadline:
            time.sleep(0.02)
        process = self.run_script('lock')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 4)
        self.assertIn('Giving up', err)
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

    def test_ef_builds_first_then_runs_the_tool_without_building(self):
        self.add_lock_file()
        process = self.run_script('ef', 'Some.Project', 'migrations', 'add', 'Initial')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, err)
        project = os.path.realpath('Some.Project')
        started = [line[2:] for line in self.lines() if line[0] == 'start' and line[2] != 'build-server']
        self.assertEqual(started, [
            ['tool', 'restore'],
            ['build', '-m:1', '-nodeReuse:false', '-p:UseSharedCompilation=false', '-p:RestoreLockedMode=true', project],
            ['tool', 'run', 'dotnet-ef', 'migrations', 'add', 'Initial', '--project', project, '--no-build'],
        ])

    def test_ef_runs_in_the_repository_so_the_tool_manifest_is_found(self):
        self.add_lock_file()
        self.env['PWD_LOG'] = os.path.join(self.dir, 'pwd')
        fake = self.env['DOTNET']
        with open(fake, 'a') as f:
            f.write('if [ "$1" = tool ]; then pwd -P >> "$PWD_LOG"; fi\n')
        process = self.run_script('ef', 'Some.Project', 'dbcontext', 'info')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, err)
        with open(self.env['PWD_LOG']) as f:
            self.assertEqual({line.strip() for line in f}, {os.path.realpath(self.repo)})

    def test_ef_refuses_before_any_lock_file_exists(self):
        process = self.run_script('ef', 'Some.Project', 'migrations', 'list')
        _, err = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 3)
        self.assertEqual(self.lines(), [])

    def test_ef_without_a_project_is_a_usage_error(self):
        self.add_lock_file()
        process = self.run_script('ef')
        process.communicate(timeout=30)
        self.assertEqual(process.returncode, 2)
        self.assertEqual(self.lines(), [])

    def test_ef_stops_when_the_build_fails(self):
        self.add_lock_file()
        fake = self.env['DOTNET']
        with open(fake, 'a') as f:
            f.write('[ "$1" = build ] && exit 1\n')
        process = self.run_script('ef', 'Some.Project', 'migrations', 'list')
        process.communicate(timeout=30)
        self.assertNotEqual(process.returncode, 0)
        self.assertNotIn(['tool', 'run'], [line[2:4] for line in self.lines() if line[0] == 'start'])

    def test_refuses_another_command(self):
        process = self.run_script('run')
        process.communicate(timeout=30)
        self.assertEqual(process.returncode, 2)


if __name__ == '__main__':
    unittest.main()
