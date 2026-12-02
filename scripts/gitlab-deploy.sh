#!/usr/bin/env bash
# Called only by the protected Montmedy shell-runner job. Its resource group
# remains held until both the deployment proof and GitHub publication finish.
set +x
set -euo pipefail

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}

: "${CI_COMMIT_BRANCH:?Missing branch}"
: "${CI_DEFAULT_BRANCH:?Missing default branch}"
: "${CI_COMMIT_REF_PROTECTED:?Missing branch protection state}"
: "${CI_PIPELINE_SOURCE:?Missing pipeline source}"
: "${CI_COMMIT_SHA:?Missing commit SHA}"
[[ "$CI_COMMIT_BRANCH" == main && "$CI_DEFAULT_BRANCH" == main &&
   "$CI_COMMIT_REF_PROTECTED" == true ]] || fail 'Deployment requires protected default branch main.'
[[ "$CI_PIPELINE_SOURCE" == push || "$CI_PIPELINE_SOURCE" == web ]] ||
    fail 'Deployment requires a push or manual web pipeline.'
[[ "$CI_COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]] || fail 'Invalid deployment commit SHA.'
cd -- "$(git rev-parse --show-toplevel)"
[[ "$(git rev-parse --verify HEAD)" == "$CI_COMMIT_SHA" ]] ||
    fail 'Checkout does not match the requested deployment commit.'

: "${MONTMEDY_SSH_KEY_B64:?Missing deployment private key}"
: "${GITHUB_SYNC_SSH_KEY_B64:?Missing GitHub publication private key}"
: "${MONTMEDY_HOST:?Missing deployment host}"
: "${MONTMEDY_HOST_KEY_ALIAS:?Missing deployment host-key alias}"
: "${MONTMEDY_USER:?Missing deployment user}"
: "${MONTMEDY_KNOWN_HOSTS:?Missing pinned deployment host key}"
: "${MONTMEDY_URL:?Missing public deployment URL}"
: "${GITHUB_KNOWN_HOSTS:?Missing pinned GitHub host key}"
: "${GITHUB_REPOSITORY_URL:?Missing GitHub repository URL}"
[[ "$MONTMEDY_HOST" == 127.0.0.1 &&
   "$MONTMEDY_HOST_KEY_ALIAS" == montmedy.cirad.fr &&
   "$MONTMEDY_USER" == summo ]] || fail 'Deployment SSH must use the authorized loopback target.'
[[ "${MONTMEDY_URL%/}" == https://dev-visusnp.southgreen.fr/synflow ]] ||
    fail 'Unexpected public deployment URL.'
[[ "$GITHUB_REPOSITORY_URL" == ssh://git@ssh.github.com:443/SouthGreenPlatform/SynFlow.git ]] ||
    fail 'Unexpected GitHub publication target.'

umask 077
deploy_tmp=$(mktemp -d "${TMPDIR:-/tmp}/synflow-deploy.XXXXXXXX")
trap 'rm -rf -- "$deploy_tmp"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
printf '%s' "$MONTMEDY_SSH_KEY_B64" | base64 --decode > "$deploy_tmp/montmedy_key"
printf '%s' "$GITHUB_SYNC_SSH_KEY_B64" | base64 --decode > "$deploy_tmp/github_key"
unset MONTMEDY_SSH_KEY_B64 GITHUB_SYNC_SSH_KEY_B64
printf '%s\n' "$MONTMEDY_KNOWN_HOSTS" > "$deploy_tmp/montmedy_known_hosts"
printf '%s\n' "$GITHUB_KNOWN_HOSTS" > "$deploy_tmp/github_known_hosts"

ssh -F /dev/null -T -p 22 \
    -i "$deploy_tmp/montmedy_key" \
    -o IdentityAgent=none \
    -o IdentitiesOnly=yes \
    -o BatchMode=yes \
    -o StrictHostKeyChecking=yes \
    -o "UserKnownHostsFile=$deploy_tmp/montmedy_known_hosts" \
    -o GlobalKnownHostsFile=/dev/null \
    -o "HostKeyAlias=$MONTMEDY_HOST_KEY_ALIAS" \
    -o ConnectTimeout=15 \
    -o ForwardAgent=no \
    -o ForwardX11=no \
    -o ClearAllForwardings=yes \
    -l "$MONTMEDY_USER" \
    -- "$MONTMEDY_HOST" "deploy $CI_COMMIT_SHA"

for asset in index.html src/js/form.js src/js/process.js src/js/out-import.mjs; do
    curl --fail --silent --show-error --location --max-time 30 \
        "${MONTMEDY_URL%/}/${asset}?commit=${CI_COMMIT_SHA}" \
        --output "$deploy_tmp/public_asset"
    cmp -- "$asset" "$deploy_tmp/public_asset"
    printf 'Verified public bytes: %s\n' "$asset"
done

# A wrapper keeps paths (including whitespace) out of shell interpolation in
# GIT_SSH_COMMAND and overrides any inherited Git SSH configuration or agent.
cat > "$deploy_tmp/github-ssh" <<'SSH'
#!/bin/bash
set -euo pipefail
exec ssh -F /dev/null -T -p 443 \
    -i "$SYNFLOW_SSH_DIR/github_key" \
    -o IdentityAgent=none \
    -o IdentitiesOnly=yes \
    -o BatchMode=yes \
    -o StrictHostKeyChecking=yes \
    -o "UserKnownHostsFile=$SYNFLOW_SSH_DIR/github_known_hosts" \
    -o GlobalKnownHostsFile=/dev/null \
    -o ConnectTimeout=15 \
    -o ForwardAgent=no \
    -o ForwardX11=no \
    -o ClearAllForwardings=yes \
    "$@"
SSH
export SYNFLOW_SSH_DIR="$deploy_tmp"
export GIT_SSH_COMMAND='exec /bin/bash "$SYNFLOW_SSH_DIR/github-ssh"'
export GIT_SSH_VARIANT=ssh
export GIT_TERMINAL_PROMPT=0
# Push only the deployed commit. An ordinary non-fast-forward rejection is a
# failure: GitHub-only commits must be reconciled manually, never overwritten.
git -c core.hooksPath=/dev/null -c core.fsmonitor=false push \
    "$GITHUB_REPOSITORY_URL" "$CI_COMMIT_SHA:refs/heads/main"
printf 'Published deployed commit %s to GitHub main.\n' "$CI_COMMIT_SHA"
