# Installation 

This document describes Docker installation and the native Apache deployment on montmedy.

## Docker

**Requirements**

- [Docker](https://docs.docker.com/get-docker/) version 20.x or higher


**Pulling the Docker image**

Before running SynFlow, you must first download the corresponding Docker image from the registry. This is done using the docker pull command. It ensures that you have the latest version of the image locally before launching the container.

```bash
docker pull ghcr.io/southgreenplatform/synflow:latest
``` 

**Run the application**

```bash

docker run -d --name synflow -p 8080:80 -e SNAKEMAKE_CORES=4 ghcr.io/southgreenplatform/synflow:latest

```
Then open your browser and navigate to:

```
http://localhost:8080
```

Nginx is the public façade: it serves the interface and relays uploads, downloads, and Socket.IO traffic to the internal Node.js service. Port `3031` is not published. Set `SNAKEMAKE_CORES` to choose the number of local Snakemake cores.

If you want to modify the list shown in the Existing file section, you can create a JSON configuration file as illustrated in the example:
```json
[
    { "organism": "Test", "url": "https://hpc.cirad.fr/bank/banana/synflow/" },
    { "organism": "Grapevine", "url": "https://hpc.cirad.fr/bank/vitis/Synflow/" }
]
```
In the Docker command, you need to add a CONFIG_FILE_PATH environment variable using the -e option and mount the new volume using the -v option.
```bash
docker run -d --name synflow -p 8080:80 -v  $(pwd)/config.json:/data/config.json -e CONFIG_FILE_PATH=/data/config.json -e SNAKEMAKE_CORES=4 ghcr.io/southgreenplatform/synflow:latest
```

**Updating the interface**

Deploy the frontend assets from the same revision, including the `.mjs` modules. Misnamed `.out` support requires the updated `src/js/form.js`, `src/js/process.js` and `src/js/out-import.mjs`; updating only the parser does not enable filename correction.

For Docker deployments, use an image containing the updated code and recreate the container with your existing configuration and data volumes. Restarting a container based on an older image does not install the new frontend. After deployment, reload the browser without cache. If filename correction is still missing, check the JavaScript files actually served by the site.

## Native Apache deployment on montmedy

The existing Apache installation serves <https://dev-visusnp.southgreen.fr/synflow/> directly from `/opt/projects/VisuSNP/htdocs/synflow` (canonical path `/opt/www/VisuSNP/htdocs/synflow`). This is a Git checkout of `main`, not a Docker installation. Frontend deployment requires no package installation, Node service, container, or Apache restart. The independent Docker and Pages workflows remain unchanged.

GitHub-hosted runners must be allowed to reach `montmedy.cirad.fr` (`195.221.175.11`) on TCP port `22`. Arrange this access with the CIRAD network administrators before relying on automatic deployment. The official GitHub Actions source ranges are published in the `actions` field of <https://api.github.com/meta> and change over time; an allowlist must be maintained rather than opening SSH to all addresses. A connection timeout from GitHub can be an upstream network restriction even when SSH works from an administrator's workstation and the server has no local firewall rules. Do not disable SSH host-key verification or modify Apache to work around that restriction.

### One-time administrator setup

Install `scripts/deploy-montmedy.sh` as `/usr/local/libexec/synflow-deploy`, owned by root with mode `0755`. Keep this installed helper outside the checkout: deployed repository content must not be able to replace the SSH forced command. Install reviewed helper updates explicitly; pulling the repository does not update the installed helper. The host needs Bash, Git and `flock`; the SSH user `summo` needs write access to the existing checkout and its Git metadata, not deployment-time sudo.

Generate a dedicated OpenSSH deployment key for SynFlow. Do not reuse or replace the existing GitLab key. Add its public key to `summo`'s SSH authorized keys with the `restrict` option and this exact forced command:

```text
/usr/local/libexec/synflow-deploy /opt/projects/VisuSNP/htdocs/synflow https://github.com/SouthGreenPlatform/SynFlow.git
```

The authorized-key options must be `restrict,command="..."`, with the command above inside the quotes, followed by the generated public key. This key must not grant an interactive shell, forwarding, PTY access, or arbitrary commands. The helper accepts only the SSH original command `deploy ` followed by exactly 40 lowercase hexadecimal SHA characters; it never evaluates that command as shell code.

Create the GitHub Actions environment **montmedy**, restrict deployment branches to **main**, and leave required reviewers disabled for automatic deployment. Configure these environment settings:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `MONTMEDY_SSH_KEY` | Complete dedicated OpenSSH private key, including header/footer and line breaks |
| Variable | `MONTMEDY_HOST` | `montmedy.cirad.fr` |
| Variable | `MONTMEDY_USER` | `summo` |
| Variable | `MONTMEDY_KNOWN_HOSTS` | Verified single public ed25519 host-key line for `montmedy.cirad.fr` |
| Variable | `MONTMEDY_URL` | `https://dev-visusnp.southgreen.fr/synflow` |

Use the independently verified host key already recorded in the administrator's `~/.ssh/vizigo_montmedy_known_hosts`; do not trust a fresh network scan without verification. The workflow pins this key and fails on a mismatch. For host-key rotation, verify the replacement through a trusted channel before updating the variable. Rotate the dedicated deployment key by replacing the environment secret and corresponding restricted authorized-key entry; remove the retired entry. Never put private keys in the repository or logs.

### Automatic deployment and safety

`.github/workflows/deploy-montmedy.yml` runs native `node --test` tests with Node 22, without dependency installation, followed by `node --test scripts/check-deploy-montmedy.mjs` on Ubuntu. The latter exercises the deployment helper against temporary Git repositories and requires Linux with real `flock`; it remains outside the normal portable Node suite. Pull requests targeting `main` run verification only. Successful pushes to `main`, or manual runs on `main`, may deploy through the restricted `montmedy` environment. Deploy jobs share the `synflow-montmedy` concurrency group and do not cancel an in-progress deployment.

The runner checks out the requested revision without persisted GitHub credentials. SSH uses a private temporary directory under `RUNNER_TEMP`, a pinned `known_hosts`, no interactive authentication or agent fallback, and an exit trap to remove the key and temporary files. It sends exactly `deploy $GITHUB_SHA`; neither the private key nor the GitHub token is sent to the server.

The root-owned helper locks the checkout, requires branch `main` and a clean tracked worktree/index, and fetches `refs/heads/main` from the fixed public GitHub URL without tags or submodules. It requires the fetched tip to equal the requested SHA, then performs only a fast-forward merge and prints the deployed HEAD. Git authentication prompts, repository hooks and fsmonitor are disabled. No repository code is executed during this update.

There is no reset, clean, stash, forced checkout or automatic overwrite of local changes. Existing untracked/ignored `bank/`, `node_modules/`, `metrics.log`, `tests/` and local data remain in place; a conflicting untracked path causes Git to refuse the merge. Tracked configuration belongs in normal Git history and is preserved by fast-forward updates. If tracked files are modified or staged locally, deployment fails until an administrator safely reconciles them. Divergent history and non-`main` checkouts also fail rather than discarding work.

After SSH succeeds, the workflow fetches `index.html`, `src/js/form.js`, `src/js/process.js` and `src/js/out-import.mjs` from the public URL with the commit SHA as a cache-busting query parameter. Each response must succeed and match the checked-out file byte-for-byte using `cmp`. This detects stale or mixed frontend assets; an HTTP or byte mismatch fails the deployment job even if Git has already advanced. There is no automatic rollback or retry.

### Manual runs and failures

In GitHub **Actions → Deploy montmedy → Run workflow**, select **main** to deploy its current revision after verification. A run dispatched on another branch cannot deploy. Re-running a successful run is safe only while its SHA remains the current remote `main` tip; the helper accepts that already-deployed SHA idempotently. If `main` has moved, an older or queued run fails the exact-tip check by design: run the workflow on current `main` instead. GitHub concurrency does not guarantee queue order or retain every pending deployment.

Inspect the failed step before rerunning. For SSH failures, check environment configuration, the restricted key entry and verified host key; never disable host-key checking. For Git failures, inspect the server branch, tracked/index changes and history without resetting or cleaning data. Resolve legitimate changes through normal reviewed Git commits. For HTTP failures, inspect the public URL, Apache mapping and caching: a successful SSH step alone does not establish that the correct interface is being served. Reload the browser without cache after a successful deployment.

**Support**

If you encounter issues, feel free to open an [Issue on GitHub](https://github.com/SouthGreenPlatform/SynFlow/issues).
