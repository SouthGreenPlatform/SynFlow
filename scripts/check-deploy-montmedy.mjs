import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const helper = resolve(dirname(fileURLToPath(import.meta.url)), 'deploy-montmedy.sh');
// Keep the real executable and PATH, but do not inherit developer Git identity/configuration.
const cleanEnvironment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'SSH_ORIGINAL_COMMAND')
);
const gitEnvironment = {
    ...cleanEnvironment,
    LC_ALL: 'C',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Deployment fixture',
    GIT_AUTHOR_EMAIL: 'deploy@example.invalid',
    GIT_COMMITTER_NAME: 'Deployment fixture',
    GIT_COMMITTER_EMAIL: 'deploy@example.invalid',
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    GIT_TERMINAL_PROMPT: '0'
};

function run(command, args, cwd, env = gitEnvironment) {
    const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout: 20000 });
    assert.ifError(result.error);
    assert.equal(result.signal, null, `${command} terminated: ${result.stderr}`);
    return result;
}

function git(cwd, ...args) {
    const result = run('git', [
        '-c', 'commit.gpgSign=false',
        '-c', 'tag.gpgSign=false',
        '-c', 'core.hooksPath=/dev/null',
        '-c', 'core.fsmonitor=false',
        ...args
    ], cwd);
    assert.equal(result.status, 0, `git ${args.join(' ')}\n${result.stdout}${result.stderr}`);
    return result.stdout.trim();
}

function fixture(t) {
    const root = mkdtempSync(join(tmpdir(), 'synflow-deploy-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const remote = join(root, 'remote.git');
    const source = join(root, 'source');
    const checkout = join(root, 'checkout');
    git(root, 'init', '--bare', '--initial-branch=main', remote);
    git(root, 'init', '--initial-branch=main', source);
    writeFileSync(join(source, '.gitignore'), 'bank/\nnode_modules/\nmetrics.log\ntests/\nlocal-data/\n');
    writeFileSync(join(source, 'index.html'), 'initial site\n');
    git(source, 'add', '.');
    git(source, 'commit', '-m', 'Initial site');
    git(source, 'remote', 'add', 'origin', remote);
    git(source, 'push', 'origin', 'main');
    git(root, 'clone', remote, checkout);
    const initial = git(checkout, 'rev-parse', 'HEAD');
    return {
        root, remote, source, checkout, initial,
        publish(content = 'updated site\n') {
            writeFileSync(join(source, 'index.html'), content);
            git(source, 'add', 'index.html');
            git(source, 'commit', '-m', 'Update site');
            git(source, 'push', 'origin', 'main');
            return git(source, 'rev-parse', 'HEAD');
        },
        deploy(command, extraEnvironment = {}) {
            const env = { ...gitEnvironment, ...extraEnvironment };
            if (command !== undefined) env.SSH_ORIGINAL_COMMAND = command;
            return run('bash', [helper, checkout, remote], root, env);
        }
    };
}

function expectRefused(result) {
    assert.notEqual(result.status, 0, `Unexpected deployment success: ${result.stdout}`);
}

function assertUnchanged(f, sha = f.initial) {
    assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), sha);
    assert.equal(readFileSync(join(f.checkout, 'index.html'), 'utf8'), 'initial site\n');
}

test('fast-forwards exactly main, preserves ignored/untracked data, and is idempotent without running hooks or fsmonitor', (t) => {
    const f = fixture(t);
    const data = new Map([
        ['bank/sample.dat', Buffer.from([0, 1, 255, 10])],
        ['node_modules/local/data', Buffer.from('installed locally\n')],
        ['metrics.log', Buffer.from('local metrics\n')],
        ['tests/local.txt', Buffer.from('local tests\n')],
        ['local-data/future.txt', Buffer.from('future local data\n')],
        ['local-note.txt', Buffer.from('untracked, not ignored\n')]
    ]);
    for (const [name, content] of data) {
        mkdirSync(dirname(join(f.checkout, name)), { recursive: true });
        writeFileSync(join(f.checkout, name), content);
    }
    const hooks = join(f.root, 'hooks');
    const hookMarker = join(f.root, 'hook-ran');
    const monitorMarker = join(f.root, 'fsmonitor-ran');
    mkdirSync(hooks);
    writeFileSync(join(hooks, 'post-merge'), `#!/bin/sh\nprintf ran > '${hookMarker}'\n`, { mode: 0o755 });
    const monitor = join(f.root, 'monitor');
    writeFileSync(monitor, `#!/bin/sh\nprintf ran > '${monitorMarker}'\nexit 1\n`, { mode: 0o755 });
    git(f.checkout, 'config', 'core.hooksPath', hooks);
    git(f.checkout, 'config', 'core.fsmonitor', monitor);
    const sha = f.publish();
    // A configured origin is not the trusted deployment URL.
    git(f.checkout, 'remote', 'set-url', 'origin', join(f.root, 'nonexistent.git'));
    for (let attempt = 0; attempt < 2; attempt++) {
        const result = f.deploy(`deploy ${sha}`);
        assert.equal(result.status, 0, result.stdout + result.stderr);
        assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), sha);
        assert.equal(readFileSync(join(f.checkout, 'index.html'), 'utf8'), 'updated site\n');
        for (const [name, content] of data) assert.deepEqual(readFileSync(join(f.checkout, name)), content);
        assert.equal(existsSync(hookMarker), false);
        assert.equal(existsSync(monitorMarker), false);
    }
});

test('rejects missing, malformed, injected and extra SSH commands without executing them', (t) => {
    const f = fixture(t);
    const sha = f.publish();
    const marker = join(f.root, 'injected-command');
    const commands = [
        undefined, '', 'sh', 'deploy', `deploy ${sha.slice(1)}`, `deploy ${sha}0`,
        `deploy ${'A'.repeat(40)}`, `deploy ${'g'.repeat(40)}`,
        ` deploy ${sha}`, `deploy  ${sha}`, `deploy\t${sha}`, `deploy ${sha} `,
        `deploy ${sha}\n`, `deploy ${sha}\ntrue`, `deploy ${sha} extra`,
        `deploy ${sha}; touch '${marker}'`, `$(touch '${marker}')`,
        `deploy ${sha} && touch '${marker}'`
    ];
    for (const command of commands) {
        expectRefused(f.deploy(command));
        assertUnchanged(f);
        assert.equal(existsSync(marker), false);
    }
});

test('refuses tracked worktree changes without modifying local files or the index', (t) => {
    const f = fixture(t);
    const sha = f.publish();
    writeFileSync(join(f.checkout, 'index.html'), 'local worktree edits\n');
    const status = git(f.checkout, 'status', '--porcelain');
    expectRefused(f.deploy(`deploy ${sha}`));
    assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), f.initial);
    assert.equal(readFileSync(join(f.checkout, 'index.html'), 'utf8'), 'local worktree edits\n');
    assert.equal(git(f.checkout, 'status', '--porcelain'), status);
    assert.equal(git(f.checkout, 'show', ':index.html'), 'initial site');
});

test('refuses staged changes without modifying local files or the index', (t) => {
    const f = fixture(t);
    const sha = f.publish();
    writeFileSync(join(f.checkout, 'index.html'), 'staged local edits\n');
    git(f.checkout, 'add', 'index.html');
    const status = git(f.checkout, 'status', '--porcelain');
    expectRefused(f.deploy(`deploy ${sha}`));
    assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), f.initial);
    assert.equal(readFileSync(join(f.checkout, 'index.html'), 'utf8'), 'staged local edits\n');
    assert.equal(git(f.checkout, 'show', ':index.html'), 'staged local edits');
    assert.equal(git(f.checkout, 'status', '--porcelain'), status);
});

test('refuses stale and arbitrary SHAs even when a stale commit is already available', (t) => {
    const f = fixture(t);
    f.publish();
    for (const sha of [f.initial, '0'.repeat(40)]) {
        expectRefused(f.deploy(`deploy ${sha}`));
        assertUnchanged(f);
        assert.equal(git(f.checkout, 'status', '--porcelain'), '');
    }
});

test('refuses divergent main without losing a clean local commit', (t) => {
    const f = fixture(t);
    writeFileSync(join(f.checkout, 'local.txt'), 'local committed data\n');
    git(f.checkout, 'add', 'local.txt');
    git(f.checkout, 'commit', '-m', 'Local-only commit');
    const localSha = git(f.checkout, 'rev-parse', 'HEAD');
    const sha = f.publish();
    expectRefused(f.deploy(`deploy ${sha}`));
    assertUnchanged(f, localSha);
    assert.equal(readFileSync(join(f.checkout, 'local.txt'), 'utf8'), 'local committed data\n');
    assert.equal(git(f.checkout, 'status', '--porcelain'), '');
});

test('refuses clean main ahead of source without losing its commit or ignored data', (t) => {
    const f = fixture(t);
    writeFileSync(join(f.checkout, 'local.txt'), 'local committed data\n');
    git(f.checkout, 'add', 'local.txt');
    git(f.checkout, 'commit', '-m', 'Local-only commit ahead of source');
    const localSha = git(f.checkout, 'rev-parse', 'HEAD');
    mkdirSync(join(f.checkout, 'bank'));
    const data = Buffer.from([0, 1, 255, 10]);
    writeFileSync(join(f.checkout, 'bank', 'sample.dat'), data);
    assert.equal(git(f.checkout, 'status', '--porcelain'), '');
    assert.equal(git(f.checkout, 'merge-base', localSha, f.initial), f.initial);
    assert.notEqual(localSha, f.initial);
    expectRefused(f.deploy(`deploy ${f.initial}`));
    assertUnchanged(f, localSha);
    assert.equal(git(f.checkout, 'symbolic-ref', '--short', 'HEAD'), 'main');
    assert.equal(git(f.checkout, 'show', 'HEAD:local.txt'), 'local committed data');
    assert.equal(readFileSync(join(f.checkout, 'local.txt'), 'utf8'), 'local committed data\n');
    assert.deepEqual(readFileSync(join(f.checkout, 'bank', 'sample.dat')), data);
    assert.equal(git(f.checkout, 'status', '--porcelain'), '');
    assert.equal(git(f.source, 'rev-parse', 'HEAD'), f.initial);
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/main'), f.initial);
});

test('refuses non-main and detached checkouts', (t) => {
    const f = fixture(t);
    const sha = f.publish();
    git(f.checkout, 'switch', '-c', 'other');
    expectRefused(f.deploy(`deploy ${sha}`));
    assertUnchanged(f);
    assert.equal(git(f.checkout, 'symbolic-ref', '--short', 'HEAD'), 'other');
    git(f.checkout, 'switch', '--detach', f.initial);
    expectRefused(f.deploy(`deploy ${sha}`));
    assertUnchanged(f);
});

test('refuses incoming tracked files that would overwrite ignored local data', (t) => {
    const f = fixture(t);
    mkdirSync(join(f.checkout, 'bank'));
    writeFileSync(join(f.checkout, 'bank', 'sample.dat'), 'irreplaceable local data\n');
    mkdirSync(join(f.source, 'bank'));
    writeFileSync(join(f.source, 'bank', 'sample.dat'), 'incoming tracked data\n');
    git(f.source, 'add', '--force', 'bank/sample.dat');
    git(f.source, 'commit', '-m', 'Track a previously ignored file');
    git(f.source, 'push', 'origin', 'main');
    const sha = git(f.source, 'rev-parse', 'HEAD');
    expectRefused(f.deploy(`deploy ${sha}`));
    assertUnchanged(f);
    assert.equal(readFileSync(join(f.checkout, 'bank', 'sample.dat'), 'utf8'), 'irreplaceable local data\n');
    assert.equal(git(f.checkout, 'status', '--porcelain'), '');
});
