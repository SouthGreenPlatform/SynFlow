#!/usr/bin/env bash
set -euo pipefail

fail() {
    printf 'Deployment refused: %s\n' "$1" >&2
    exit 1
}

[[ $# -eq 2 ]] || fail 'expected checkout path and repository URL.'
checkout=$1
repository_url=$2
command_pattern='^deploy ([0-9a-f]{40})$'
[[ ${SSH_ORIGINAL_COMMAND-} =~ $command_pattern ]] || fail 'expected exactly deploy followed by a lowercase 40-character SHA.'
requested_sha=${BASH_REMATCH[1]}

# Neither user-wide settings nor inherited Git overrides may redirect this checkout.
unset GIT_CONFIG GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT GIT_DIR GIT_WORK_TREE \
    GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES \
    GIT_COMMON_DIR GIT_NAMESPACE GIT_SHALLOW_FILE
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_SYSTEM=/dev/null GIT_CONFIG_GLOBAL=/dev/null
export GIT_TERMINAL_PROMPT=0 GIT_ASKPASS=/bin/false SSH_ASKPASS=/bin/false
export LC_ALL=C

git_command=(git
    -c core.hooksPath=/dev/null
    -c core.fsmonitor=false
    -c credential.helper=
    -c core.askPass=/bin/false
    -c protocol.ext.allow=never
    -c submodule.recurse=false
    -c merge.autoStash=false
    -c maintenance.auto=false
    -c gc.auto=0
    -c fetch.writeCommitGraph=false
)

cd -- "$checkout"
git_dir=$("${git_command[@]}" rev-parse --absolute-git-dir)
exec 9>"$git_dir/synflow-deploy.lock"
flock -x 9

branch=$("${git_command[@]}" symbolic-ref --quiet --short HEAD) || fail 'checkout must be on main.'
[[ $branch == main ]] || fail 'checkout must be on main.'
"${git_command[@]}" diff --quiet --no-ext-diff --ignore-submodules=none -- || fail 'tracked worktree has local modifications.'
"${git_command[@]}" diff --cached --quiet --no-ext-diff --ignore-submodules=none -- || fail 'index has local modifications.'

"${git_command[@]}" fetch --no-tags --no-recurse-submodules -- "$repository_url" refs/heads/main
fetched_sha=$("${git_command[@]}" rev-parse --verify FETCH_HEAD)
[[ $fetched_sha == "$requested_sha" ]] || fail 'requested SHA does not match fetched main.'
"${git_command[@]}" merge --ff-only --no-edit --no-overwrite-ignore "$requested_sha"
deployed_sha=$("${git_command[@]}" rev-parse --verify HEAD)
[[ $deployed_sha == "$requested_sha" ]] || fail 'actual HEAD does not match requested SHA; local commits were preserved.'
printf 'Deployed HEAD: %s\n' "$deployed_sha"
