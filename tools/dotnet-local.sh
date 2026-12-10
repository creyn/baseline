#!/usr/bin/env bash
# Builds, tests or restores .NET on the small development machine (AGENTS.md, ".NET on the small machine").
#
#   tools/dotnet-local.sh test services/api/Baseline.Api.Tests
#
# One build at a time: a second call waits for the lock instead of running next to the first, because
# two builds on 4 GB without swap make the kernel kill a process. One build process, no build servers
# left running, and the restore only from packages.lock.json. At the end it prints the memory the build
# used and whether the kernel killed a process meanwhile.
set -euo pipefail

DOTNET="${DOTNET:-$HOME/.dotnet/dotnet}"
LOCK="${BASELINE_DOTNET_LOCK:-$HOME/.cache/baseline-dotnet.lock}"

usage() {
  echo "usage: $0 build|test|restore [dotnet arguments...]" >&2
  exit 2
}

[ $# -ge 1 ] || usage
command="$1"
shift
case "$command" in
  build | test | restore) ;;
  *) usage ;;
esac

mkdir -p "$(dirname "$LOCK")"
exec 9>"$LOCK"
if ! flock -n 9; then
  echo "dotnet-local: another .NET build is running; waiting for it." >&2
  flock 9
fi

# The cgroup of this session. Kernels before 6.x have no memory.peak, so the build's own peak comes
# from /usr/bin/time; oom_kill counts the processes the kernel killed in the cgroup.
cgroup="/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup 2>/dev/null || true)"
oom_kills() { awk '$1 == "oom_kill" { print $2 }' "$cgroup/memory.events" 2>/dev/null || echo "?"; }
oom_before="$(oom_kills)"

shutdown_servers() {
  "$DOTNET" build-server shutdown >/dev/null 2>&1 || true
  echo "dotnet-local: oom_kill before $oom_before, after $(oom_kills)." >&2
}
trap shutdown_servers EXIT

flags=(-m:1 -nodeReuse:false -p:UseSharedCompilation=false -p:RestoreLockedMode=true)
if [ -x /usr/bin/time ]; then
  /usr/bin/time -f "dotnet-local: maximum resident set size %M KB" "$DOTNET" "$command" "${flags[@]}" "$@"
else
  "$DOTNET" "$command" "${flags[@]}" "$@"
fi
