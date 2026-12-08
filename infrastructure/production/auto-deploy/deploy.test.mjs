import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const bash = process.platform === 'win32' ? 'C:/Git/bin/bash.exe' : '/bin/bash';
const posix = (path) =>
  path.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`);
const revision = 'a'.repeat(40);
const contract = 'b'.repeat(64);
const digest = `sha256:${'c'.repeat(64)}`;
const request = [revision, digest, digest, contract];

// Execute the real control flow with external operations mocked. No real Docker,
// SSH, production environment file, registry, database or public URL is accessed.
function harness(mode = '', args = request, seed = {}) {
  const root = mkdtempSync(join(tmpdir(), 'electro-deploy-test-'));
  try {
    for (const dir of ['app', 'bin', 'state', 'config']) mkdirSync(join(root, dir));
    const file = (name, body) => writeFileSync(join(root, name), body, { mode: 0o700 });
    file('app/.env.production', '# synthetic test only\n');
    file('config/contract.sha256', `${contract}\n`);
    for (const [name, value] of Object.entries(seed)) file(`state/${name}`, value);
    const script = read('./deploy.sh')
      .replace('export PATH=/usr/sbin:/usr/bin:/sbin:/bin', 'export PATH="$MOCK_BIN:$PATH"')
      .replace('APP_DIR=/home/ubuntu/electro-dougaz', `APP_DIR='${posix(join(root, 'app'))}'`)
      .replace('STATE_DIR=/var/lib/electro-deploy', `STATE_DIR='${posix(join(root, 'state'))}'`)
      .replace('CONFIG_DIR=/etc/electro-deploy', `CONFIG_DIR='${posix(join(root, 'config'))}'`)
      .replace('[[ $EUID == 0 ]]', '[[ 0 == 0 ]]');
    file('deploy.sh', script);
    file('bin/sudo', '#!/usr/bin/env bash\nprintf "%s\\n" "$MOCK_CONTRACT"\n');
    file('bin/sleep', '#!/usr/bin/env bash\nexit 0\n');
    file('bin/install', '#!/usr/bin/env bash\nexit 0\n');
    file(
      'bin/cp',
      `#!/usr/bin/env bash
if [[ $MOCK_MODE == metadata && "$*" == *previous.json* ]]; then exit 1; fi
exec /usr/bin/cp "$@"
`
    );
    file('bin/flock', '#!/usr/bin/env bash\n[[ $MOCK_MODE != locked ]]\n');
    file(
      'bin/curl',
      `#!/usr/bin/env bash
if [[ $MOCK_MODE == public && -f $MOCK_ROOT/activated ]]; then printf 503; else printf 200; fi
`
    );
    file(
      'bin/docker',
      `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$MOCK_ROOT/calls"
case "$1" in
  compose)
    if [[ "$*" == *'ps -q'* ]]; then echo 'container-test'; fi
    if [[ "$*" == *'up -d'* ]]; then
      if [[ "$*" == *candidate-* ]]; then
        touch "$MOCK_ROOT/activated"
        [[ $MOCK_MODE != activate && $MOCK_MODE != rollback ]] || exit 1
      else
        [[ $MOCK_MODE != rollback ]] || exit 1
        rm -f "$MOCK_ROOT/activated"
      fi
    fi ;;
  inspect)
    if [[ "$*" == *Health.Status* ]]; then
      if [[ $MOCK_MODE == unhealthy ]]; then echo unhealthy; else echo healthy; fi
    else echo 'sha256:synthetic-old-image'; fi ;;
  pull) [[ $MOCK_MODE != pull ]] || exit 1 ;;
  image)
    if [[ $MOCK_MODE == revision ]]; then echo wrong; else echo "$MOCK_REVISION"; fi ;;
esac
exit 0
`
    );
    const result = spawnSync(bash, [posix(join(root, 'deploy.sh')), ...args], {
      encoding: 'utf8',
      timeout: 15000,
      env: {
        ...process.env,
        MOCK_BIN: posix(join(root, 'bin')),
        MOCK_ROOT: posix(root),
        MOCK_MODE: mode,
        MOCK_REVISION: revision,
        MOCK_CONTRACT: mode === 'dirty' ? 'd'.repeat(64) : contract
      }
    });
    if (result.error) throw result.error;
    const get = (name) =>
      existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8') : null;
    return {
      ...result,
      calls: get('calls') ?? '',
      current: get('state/current.json'),
      previous: get('state/previous.json'),
      failed: get('state/FAILED'),
      progress: get('state/IN_PROGRESS')
    };
  } finally {
    // Only this newly-created test directory, never project/production paths.
    assert.ok(resolve(root).startsWith(resolve(tmpdir())));
    assert.ok(root.includes('electro-deploy-test-'));
    rmSync(root, { recursive: true, force: true });
  }
}

test('deployment shell files parse and use LF line endings', () => {
  for (const name of ['deploy.sh', 'ssh-command.sh', 'contract.sh']) {
    assert.ok(!read(`./${name}`).includes('\r'));
    const result = spawnSync(bash, ['-n'], { input: read(`./${name}`), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
});

test('compatibility fingerprint tracks migration contents and names, not application code', () => {
  const root = mkdtempSync(join(tmpdir(), 'electro-contract-test-'));
  try {
    mkdirSync(join(root, 'apps/shared/migrations'), { recursive: true });
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
    };
    git('init', '--quiet');
    const migration = join(root, 'apps/shared/migrations/one.sql');
    writeFileSync(migration, 'SELECT 1;\n');
    writeFileSync(join(root, 'app.ts'), 'export const app = 1;\n');
    git('add', '.');
    const hash = () => {
      const result = spawnSync(
        bash,
        [posix(fileURLToPath(new URL('./contract.sh', import.meta.url)))],
        {
          cwd: root,
          encoding: 'utf8'
        }
      );
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout.trim(), /^[a-f0-9]{64}$/);
      return result.stdout.trim();
    };
    const initial = hash();
    writeFileSync(join(root, 'app.ts'), 'export const app = 2;\n');
    assert.equal(hash(), initial);
    writeFileSync(migration, 'SELECT 2;\n');
    assert.notEqual(hash(), initial);
    writeFileSync(migration, 'SELECT 1;\n');
    writeFileSync(join(root, 'apps/shared/migrations/two.sql'), 'SELECT 1;\n');
    git('add', '.');
    assert.notEqual(hash(), initial);
  } finally {
    assert.ok(resolve(root).startsWith(resolve(tmpdir())));
    assert.ok(root.includes('electro-contract-test-'));
    rmSync(root, { recursive: true, force: true });
  }
});

test('successful deployment uses digests, preserves rollback images and records state', () => {
  const result = harness();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.current, /ghcr.io\/hamzabenayed\/electro-dougaz\/api@sha256:/);
  assert.match(result.previous, /electro-dougaz-api:rollback-/);
  assert.match(result.calls, /--no-deps --no-build --pull never --wait/);
  assert.doesNotMatch(result.calls, /(?:^|\s)(build|migrate|down|prune|postgres)(?:\s|$)/m);
  assert.equal(result.progress, null);
});

test('invalid deployment input is rejected before Docker operations', () => {
  for (const args of [
    [],
    ['main', digest, digest, contract],
    [revision, `${digest};whoami`, digest, contract],
    [revision, digest, digest, '../bad']
  ]) {
    const result = harness('', args);
    assert.notEqual(result.status, 0);
    assert.equal(result.calls, '');
  }
});

test('unapproved migrations/infrastructure and dirty local configuration cannot deploy', () => {
  for (const result of [
    harness('', [revision, digest, digest, 'd'.repeat(64)]),
    harness('dirty')
  ]) {
    assert.notEqual(result.status, 0);
    assert.equal(result.calls, '');
  }
});

test('locks and interrupted or failed deployments require operator review', () => {
  for (const result of [
    harness('locked'),
    harness('', request, { FAILED: 'review' }),
    harness('', request, { IN_PROGRESS: 'interrupted' })
  ]) {
    assert.notEqual(result.status, 0);
    assert.equal(result.calls, '');
  }
});

test('preflight health, download and revision failures leave existing containers untouched', () => {
  for (const mode of ['unhealthy', 'pull', 'revision']) {
    const result = harness(mode);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.calls, /up -d/);
    assert.equal(result.current, null);
  }
});

test('activation and public health failures restore old images and report failure', () => {
  for (const mode of ['activate', 'public']) {
    const result = harness(mode);
    assert.notEqual(result.status, 0);
    assert.equal((result.calls.match(/up -d/g) ?? []).length, 2);
    assert.match(result.stderr, /Previous application images restored/);
    assert.equal(result.current, null);
    assert.equal(result.failed, null);
    assert.equal(result.progress, null);
  }
});

test('failed rollback blocks later automatic deployments', () => {
  const result = harness('rollback');
  assert.notEqual(result.status, 0);
  assert.match(result.failed, /Recovery failed/);
  assert.ok(result.progress);
});

test('metadata write failure restores containers but blocks deployment until reconciliation', () => {
  const result = harness('metadata');
  assert.notEqual(result.status, 0);
  assert.equal((result.calls.match(/up -d/g) ?? []).length, 2);
  assert.match(result.failed, /release metadata needs reconciliation/);
  assert.ok(result.progress);
});

test('failed activation preserves the last successful release metadata', () => {
  const current = '{"services":{"api":{"image":"previous-api"}}}';
  const result = harness('activate', request, { 'current.json': current });
  assert.notEqual(result.status, 0);
  assert.equal(result.current, current);
});

test('SSH entrypoint rejects arbitrary commands without invoking sudo', () => {
  for (const command of [
    '',
    'bash',
    `deploy ${request.join(' ')}; id`,
    `deploy ${request.join(' ')}\nwhoami`
  ]) {
    const result = spawnSync(bash, ['-c', read('./ssh-command.sh')], {
      encoding: 'utf8',
      env: { ...process.env, SSH_ORIGINAL_COMMAND: command }
    });
    assert.equal(result.status, 64, result.stderr);
  }
});

test('workflow gates deployment behind tests, smoke checks and explicit activation', () => {
  const workflow = read('../../../.github/workflows/deploy.yml');
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /vars.AUTO_DEPLOY_ENABLED == 'true'/);
  assert.match(workflow, /needs: build/);
  assert.match(workflow, /pnpm test:deployment:smoke/);
  assert.ok(workflow.indexOf('pnpm test:deployment:smoke') < workflow.indexOf('docker push'));
  assert.match(workflow, /StrictHostKeyChecking=yes/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /pull_request_target|StrictHostKeyChecking=no|ssh-keyscan/);
  for (const action of workflow.matchAll(/uses: (\S+)/g)) assert.match(action[1], /@[a-f0-9]{40}$/);
});
