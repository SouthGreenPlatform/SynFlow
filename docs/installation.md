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

When changing `src/css/style.css`, refresh the content fingerprint in its `index.html` stylesheet link (`?v=…`) so browsers request the updated styles instead of reusing an older cached version.

For Docker deployments, use an image containing the updated code and recreate the container with your existing configuration and data volumes. Restarting a container based on an older image does not install the new frontend. After deployment, reload the browser without cache. If filename correction is still missing, check the JavaScript files actually served by the site.

## Native Apache deployment on montmedy

The existing Apache installation serves <https://dev-visusnp.southgreen.fr/synflow/> directly from `/opt/projects/VisuSNP/htdocs/synflow` (canonical path `/opt/www/VisuSNP/htdocs/synflow`). This is a Git checkout of `main`, not a Docker installation. Frontend deployment requires no package installation, Node service, container, or Apache restart. The independent Docker and Pages workflows remain unchanged.

### Canonical source and publication policy

The canonical repository is the **private** [DataViz GitLab project](https://gitlab.cirad.fr/agap/bioinformatics/dataviz/SynFlow) (project `1915`). Work and review changes there. Its protected default branch is `main`; force pushes are disabled. The older `droc/SynFlow` project is not used or modified by this deployment.

After verification and native deployment, GitLab CI publishes the **same commit** from `main` to the public [GitHub repository](https://github.com/SouthGreenPlatform/SynFlow). Private project visibility does **not** make `main` private: its code and reachable commit history become public. Never merge confidential content or credentials into `main`. Other branches and tags are not published. This is an ordinary one-way CI push, not GitLab repository mirroring; there is no force push, branch deletion, history rewrite, or automatic merge of GitHub-only changes. Existing GitHub Docker and Pages workflows remain unchanged; GitHub no longer deploys montmedy.

### One-time administrator setup

Deployment runs on montmedy because GitHub-hosted runners cannot reach its SSH port. Register a **project-only** runner in the existing `gitlab-runner` service on montmedy, with the shell executor running as unprivileged `gitlab-runner`. Use the unique tag `synflow-deploy-montmedy`, lock it to project `1915`, disable untagged jobs, and restrict it to protected refs (`access_level=ref_protected`). Do not change the existing runners `115` and `124`. Verification instead uses shared instance runners with the explicit `node:22-bookworm` image, including real Git and Linux `flock`; no project dependencies are installed. The shell deployment job has no Docker image.

Install the reviewed `scripts/deploy-montmedy.sh` as `/usr/local/libexec/synflow-deploy`, owned by root with mode `0755`. Keep this helper outside the checkout: deployed repository content must not replace the SSH forced command. The host needs Bash, Git and `flock`; `summo:visusnp` owns the existing checkout, and `summo` needs write access to its files and Git metadata, not deployment-time sudo. Pulling the repository does not update the installed helper: explicitly install each reviewed helper revision as root before relying on its new guards.

Use **three separate SSH key pairs**, each dedicated to this project:

1. **CI → montmedy forced command:** store the private key in `MONTMEDY_SSH_KEY_B64`. Add only its public key to `summo`'s authorized keys, restricted to loopback with `from="127.0.0.1,::1",restrict,command="..."`. The fixed command inside those quotes is:

   ```text
   /usr/local/libexec/synflow-deploy /opt/projects/VisuSNP/htdocs/synflow ssh://git@gitlab.cirad.fr:2022/agap/bioinformatics/dataviz/SynFlow.git
   ```

   This key grants no interactive shell, forwarding, PTY, arbitrary commands or sudo. The helper accepts only `deploy ` followed by exactly 40 lowercase hexadecimal SHA characters and never evaluates it as shell code.
2. **Server → private GitLab fetch:** keep a separate read-only deploy private key in `summo`'s private `.ssh` directory. Add its public key only to project `1915` with write access disabled (`can_push=false`). Configure the server checkout's **local** `core.sshCommand` to use that identity and a verified GitLab host-key pin for `[gitlab.cirad.fr]:2022`, with strict host-key checking and no agent/config fallback. The helper intentionally retains this local configuration while disabling global/system Git configuration. This key is not a CI variable and does not grant GitHub access. Do not put an API token or PAT in the fetch URL.
3. **CI → public GitHub publication:** add a separate repository-write deploy public key to `SouthGreenPlatform/SynFlow` and store its private key in `GITHUB_SYNC_SSH_KEY_B64`. It authorizes only this repository, not a GitHub account or the server shell. Publication uses `ssh.github.com` on port `443`.

Create the GitLab environment **montmedy** (development tier) with the public site URL. Keep `main` protected and allow only authorized Maintainers to push/merge; the runner and script also require a protected default-branch pipeline. Configure these **protected**, environment-scoped (`montmedy`) CI/CD variables. Disable variable expansion (`raw=true`); both base64 private-key variables must be masked and hidden.

| Variable | Value |
| --- | --- |
| `MONTMEDY_SSH_KEY_B64` | Base64-encoded complete dedicated CI → montmedy private key |
| `GITHUB_SYNC_SSH_KEY_B64` | Base64-encoded complete dedicated GitHub repository-write private key |
| `MONTMEDY_HOST` | `127.0.0.1` |
| `MONTMEDY_HOST_KEY_ALIAS` | `montmedy.cirad.fr` |
| `MONTMEDY_USER` | `summo` |
| `MONTMEDY_KNOWN_HOSTS` | Verified public host-key line for `montmedy.cirad.fr` |
| `MONTMEDY_URL` | `https://dev-visusnp.southgreen.fr/synflow` |
| `GITHUB_KNOWN_HOSTS` | `[ssh.github.com]:443` followed by the official verified GitHub ed25519 host key |
| `GITHUB_REPOSITORY_URL` | `ssh://git@ssh.github.com:443/SouthGreenPlatform/SynFlow.git` |

Use the independently verified montmedy host key already recorded in the administrator's `~/.ssh/vizigo_montmedy_known_hosts`. Verify GitLab and GitHub pins through trusted channels as well; do not trust an unverified fresh network scan. Verify host-key rotations before updating any pin. Rotate each private key and its corresponding restricted public-key entry separately, removing retired entries. Never put private keys in the repository or logs; base64 is encoding, not encryption.

### Automatic deployment and safety

`.gitlab-ci.yml` verifies branch pushes, manual branch pipelines and merge requests. It runs `node --test` and `node --test scripts/check-deploy-montmedy.mjs` with Node 22. The latter uses temporary isolated Git repositories and requires Linux with real `flock`; it remains outside normal portable Node test discovery. Only successful **protected default-branch `main` push or manual web pipelines** may deploy and publish; merge requests and other branches run verification only.

One bounded deployment-and-publication job uses tag `synflow-deploy-montmedy` and resource group `synflow-montmedy` for the **whole transaction**, without interrupting an active deployment. `GIT_DEPTH=0` preserves complete history. `scripts/gitlab-deploy.sh` requires its variables, validates the protected default branch and lowercase SHA, and checks that the current checkout matches `CI_COMMIT_SHA`. It decodes the two CI keys into a private temporary directory under `TMPDIR` or `/tmp` with `umask 077`, removing it on exit or cancellation.

SSH connects to `summo@127.0.0.1` using the pinned `HostKeyAlias=montmedy.cirad.fr`, strict verification and an explicit known-hosts file. Both SSH connections use their own identity, no user SSH config, agent, global known-hosts or forwarding fallback, batch authentication and a finite connection timeout. The loopback connection sends exactly `deploy $CI_COMMIT_SHA`, not a shell command assembled from untrusted input.

The root-owned helper locks the checkout, requires branch `main` and a clean tracked worktree/index, and fetches only `refs/heads/main` from its fixed private GitLab URL without tags or submodules. It requires the fetched tip to equal the requested SHA, runs `merge --ff-only --no-edit --no-overwrite-ignore`, then reads actual HEAD and requires it to equal the requested SHA before reporting success. This last check also refuses a clean local `main` **ahead** of GitLab: merging an ancestor alone can succeed without deploying the requested revision. Authentication prompts, repository hooks and fsmonitor are disabled; no repository code is executed during the update.

There is no reset, clean, stash, forced checkout or automatic overwrite of local changes. Existing untracked/ignored `bank/`, `node_modules/`, `metrics.log`, `tests/` and local data remain in place; a conflicting incoming tracked path causes Git to refuse the merge. Tracked configuration belongs in normal Git history and is preserved by fast-forward updates. Modified/staged tracked files, a non-`main` checkout, divergent history or local commits ahead of the requested SHA cause failure without discarding the local work.

After SSH succeeds, CI fetches `index.html`, `src/js/form.js`, `src/js/process.js` and `src/js/out-import.mjs` from the public URL with the commit SHA as a cache-busting query parameter. Each request uses `curl --fail --silent --show-error --location --max-time 30`; responses must match the checkout byte-for-byte using `cmp`. Only then does CI push exactly `CI_COMMIT_SHA` to GitHub `refs/heads/main` using the separate key and pinned host. No private branches or tags are pushed. HTTP failures, asset mismatches and GitHub push refusals fail the job even if montmedy already advanced. There is no automatic rollback or retry.

### Manual runs and failures

In the **DataViz GitLab project → Build → Pipelines → New pipeline** (or **Run pipeline**), select **main** and run the pipeline. Verification must pass before deployment/publication. Selecting another branch cannot deploy. Re-running a successful pipeline is safe only while its SHA remains the current GitLab `main` tip; the helper accepts that already-deployed SHA idempotently. If `main` has moved, an older or queued pipeline fails the exact-tip check by design: run a new pipeline on current `main`. Do not assume resource-group scheduling follows commit order.

Inspect the failed step before rerunning. For SSH failures, check runner eligibility, protected/environment-scoped variables, the restricted key entry and the relevant verified host pin; never disable host-key checking. For fetch failures, check the separate server-side GitLab read-only deploy key and checkout-local SSH configuration. For merge/HEAD failures, inspect the server branch, tracked/index changes and history without resetting or cleaning data. Preserve legitimate local commits and reconcile them through reviewed GitLab commits.

If GitHub `main` contains commits absent from the source history, its normal push fails instead of overwriting them. Fetch and inspect both histories in a maintainer checkout, reconcile legitimate GitHub-only changes into GitLab through normal reviewed commits (a merge can preserve both histories), then run a new pipeline on the resulting protected `main`. Do not force push, reset the server or enable bidirectional synchronization. Deployment can already have succeeded when publication fails; inspect both stages rather than assuming rollback.

For HTTP failures, inspect the public URL, Apache mapping and caching: successful SSH alone does not establish that the correct interface is served. Reload the browser without cache after a successful deployment.

**Support**

If you encounter issues, feel free to open an [Issue on GitHub](https://github.com/SouthGreenPlatform/SynFlow/issues).
