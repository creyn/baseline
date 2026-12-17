#!/usr/bin/env bash
# Builds, tests or restores .NET on the small development machine (AGENTS.md, ".NET on the small machine").
#
#   tools/dotnet-local.sh test services/api/Baseline.Api.Tests
#   tools/dotnet-local.sh lock services/api   # writes packages.lock.json; only when a task adds or changes a package
#   tools/dotnet-local.sh ef services/api/Baseline.Api migrations add Initial   # the EF tool: build, then dotnet-ef --no-build
#   (ef adds --project <project> and --no-build for you: do not pass them)
#
# One build at a time: a second call waits for the lock (at most 30 minutes) instead of running next to the first, because
# two builds on 4 GB without swap make the kernel kill a process. One build process, no build servers
# left running, and the restore only from packages.lock.json. At the end it prints the memory the build
# used (its largest process) and whether the kernel killed a process meanwhile.
set -euo pipefail

DOTNET="${DOTNET:-$HOME/.dotnet/dotnet}"
LOCK="${BASELINE_DOTNET_LOCK:-$HOME/.cache/baseline-dotnet.lock}"

usage() {
  echo "usage: $0 build|test|restore|lock [dotnet arguments...] | ef <project> <dotnet-ef arguments...> (--project and --no-build are added for you)" >&2
  exit 2
}

[ $# -ge 1 ] || usage
command="$1"
shift
case "$command" in
  build | test | restore | lock | ef) ;;
  *) usage ;;
esac
if [ "$command" = ef ]; then
  [ $# -ge 2 ] || usage
  # Absolute, because the tool runs in the repository (its manifest is .config/dotnet-tools.json).
  efproject="$(realpath -m "$1")"
  shift
fi

# Locked mode without any lock file would not restrict the restore, so refuse until one exists.
# BASELINE_REPO exists only for the script's tests; agents never set it.
repo="${BASELINE_REPO:-$(cd "$(dirname "$0")/.." && pwd)}"
if ! git -C "$repo" rev-parse --git-dir >/dev/null 2>&1; then
  echo "dotnet-local: $repo is not a Git repository." >&2
  exit 3
fi
if [ "$command" != lock ] && [ -z "$(git -C "$repo" ls-files --cached --others --exclude-standard '*packages.lock.json')" ]; then
  echo "dotnet-local: no packages.lock.json in the repository; run '$0 lock <project>' first." >&2
  exit 3
fi

mkdir -p "$(dirname "$LOCK")"
exec 9>"$LOCK"
WAIT="${BASELINE_DOTNET_WAIT:-1800}"
if ! [[ $WAIT =~ ^[0-9]+$ ]]; then
  echo "dotnet-local: BASELINE_DOTNET_WAIT must be a number of seconds." >&2
  exit 2
fi
if ! flock -n 9; then
  echo "dotnet-local: another .NET build is running; waiting for it (at most $WAIT s)." >&2
  if ! flock -w "$WAIT" 9; then
    echo "dotnet-local: the other build still runs after $WAIT s; it may hang. Giving up." >&2
    exit 4
  fi
fi

# The cgroup of this session (cgroup v2). This machine's kernel (5.15) has no memory.peak, so the
# peak comes from /usr/bin/time: the largest single process (MSBuild, or the testhost of dotnet test),
# not the sum. oom_kill counts the processes the kernel killed.
cgroup="/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup 2>/dev/null || true)"
oom_kills() {
  awk '$1 == "oom_kill" { n = $2 } END { print (n == "" ? "?" : n) }' "$cgroup/memory.events" 2>/dev/null || echo "?"
}
oom_before="$(oom_kills)"

shutdown_servers() {
  "$DOTNET" build-server shutdown >/dev/null 2>&1 9>&- || true
  echo "dotnet-local: oom_kill before $oom_before, after $(oom_kills)." >&2
}
trap shutdown_servers EXIT

flags=(-m:1 -nodeReuse:false -p:UseSharedCompilation=false)

# The children do not inherit the lock (9>&-): a process left behind must not hold it.
timed() {
  if [ -x /usr/bin/time ]; then
    /usr/bin/time -f "dotnet-local: the largest process used at most %M KB" "$DOTNET" "$@" 9>&-
  else
    echo "dotnet-local: peak memory unknown: install the time package." >&2
    "$DOTNET" "$@" 9>&-
  fi
}

case "$command" in
  lock)
    timed restore "${flags[@]}" --use-lock-file --force-evaluate "$@"
    ;;
  ef)
    # Build with the same flags and the locked restore, then run the pinned tool on that build. The tool
    # starts MSBuild itself for the project's metadata, so node reuse is off for it too.
    export MSBUILDDISABLENODEREUSE=1 DOTNET_CLI_USE_MSBUILD_SERVER=0
    cd "$repo"
    timed tool restore
    timed build "${flags[@]}" -p:RestoreLockedMode=true "$efproject"
    timed tool run dotnet-ef "$@" --project "$efproject" --no-build
    ;;
  *)
    timed "$command" "${flags[@]}" -p:RestoreLockedMode=true "$@"
    ;;
esac
