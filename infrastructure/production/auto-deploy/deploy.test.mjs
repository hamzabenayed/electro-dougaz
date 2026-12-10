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
      .replace('/usr/local/libexec/electro-backup', posix(join(root, 'bin/backup')))
      .replace('[[ $EUID == 0 ]]', '[[ 0 == 0 ]]');
    file('deploy.sh', script);
    file('bin/sudo', '#!/usr/bin/env bash\nprintf "%s\\n" "$MOCK_CONTRACT"\n');
    file('bin/sleep', '#!/usr/bin/env bash\nexit 0\n');
    file('bin/install', '#!/usr/bin/env bash\nexit 0\n');
    file(
      'bin/backup',
      '#!/usr/bin/env bash\necho backup >> "$MOCK_ROOT/calls"\n[[ $MOCK_MODE != backup-fail ]]\n'
    );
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
    if [[ "$*" == *MIGRATION_MODE=plan* ]]; then
      [[ $MOCK_MODE != plan-fail ]] || exit 1
      if [[ $MOCK_MODE == plan-invalid ]]; then echo invalid; exit 0; fi
      count=0
      if [[ $MOCK_MODE == migration* || $MOCK_MODE == backup-fail ]]; then count=1; fi
      printf 'plan %s %s\\n' "$count" "$MOCK_CONTRACT"
    fi
    if [[ "$*" == *MIGRATION_MODE=auto* && $MOCK_MODE == migration-fail ]]; then exit 1; fi
    if [[ "$*" == *'ps -q'* ]]; then echo 'container-test'; fi
    if [[ "$*" == *'up -d'* ]]; then
      if [[ "$*" == *candidate-* ]]; then
        touch "$MOCK_ROOT/activated"
        [[ $MOCK_MODE != activate && $MOCK_MODE != rollback && $MOCK_MODE != migration-activate ]] || exit 1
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
  for (const name of ['deploy.sh', 'ssh-command.sh', 'contract.sh', 'backup.sh', 'install.sh']) {
    assert.ok(!read(`./${name}`).includes('\r'));
    const result = spawnSync(bash, ['-n'], { input: read(`./${name}`), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
});

test('infrastructure fingerprint excludes normal migrations but pins ledger and engine', () => {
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
    writeFileSync(join(root, 'apps/shared/migrations/_ledger.sql'), 'SELECT 1;\n');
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
    assert.equal(hash(), initial);
    writeFileSync(migration, 'SELECT 1;\n');
    writeFileSync(join(root, 'apps/shared/migrations/two.sql'), 'SELECT 1;\n');
    git('add', '.');
    assert.equal(hash(), initial);
    writeFileSync(join(root, 'apps/shared/migrations/_ledger.sql'), 'SELECT 2;\n');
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
  assert.doesNotMatch(result.calls, /(?:^|\s)(build|down|prune|postgres)(?:\s|$)/m);
  assert.match(result.calls, /MIGRATION_MODE=plan/);
  assert.doesNotMatch(result.calls, /MIGRATION_MODE=auto|^backup$/m);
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

test('unapproved infrastructure and dirty local configuration cannot deploy', () => {
  for (const result of [
    harness('', [revision, digest, digest, 'd'.repeat(64)]),
    harness('dirty')
  ]) {
    assert.notEqual(result.status, 0);
    assert.equal(result.calls, '');
  }
});

test('reviewed pending migrations run only after backup, before application activation', () => {
  const result = harness('migration');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.calls.indexOf('MIGRATION_MODE=plan') < result.calls.indexOf('\nbackup\n'));
  assert.ok(result.calls.indexOf('\nbackup\n') < result.calls.indexOf('MIGRATION_MODE=auto'));
  assert.ok(result.calls.indexOf('MIGRATION_MODE=auto') < result.calls.indexOf('up -d'));
  assert.match(result.calls, /-f .*migrate-.*json run --rm --no-deps -T/);
  assert.equal(result.progress, null);
});
test('failed/invalid plans and failed backups never apply SQL or replace containers', () => {
  for (const mode of ['plan-fail', 'plan-invalid', 'backup-fail']) {
    const result = harness(mode);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.calls, /MIGRATION_MODE=auto|up -d/);
    assert.equal(result.failed, null);
  }
});
test('uncertain migration failures block retries without restoring the database', () => {
  const result = harness('migration-fail');
  assert.notEqual(result.status, 0);
  assert.ok(result.progress);
  assert.match(result.failed, /Database was NOT restored/);
  assert.doesNotMatch(result.calls, /up -d|pg_restore/);
});
test('activation failure after migration restores app images but requires schema review', () => {
  const result = harness('migration-activate');
  assert.notEqual(result.status, 0);
  assert.match(result.failed, /Database was NOT restored/);
  assert.ok(result.progress);
  assert.equal((result.calls.match(/up -d/g) ?? []).length, 2);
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
  assert.match(workflow, /TEST_MIGRATION_DATABASE_URL/);
  assert.match(workflow, /pnpm --filter @electro\/database test/);
  assert.ok(workflow.indexOf('pnpm test:deployment:smoke') < workflow.indexOf('docker push'));
  assert.match(workflow, /StrictHostKeyChecking=yes/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /pull_request_target|StrictHostKeyChecking=no|ssh-keyscan/);
  for (const action of workflow.matchAll(/uses: (\S+)/g)) assert.match(action[1], /@[a-f0-9]{40}$/);
});

function backupHarness(mode, { terminal = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'electro-backup-test-'));
  try {
    for (const dir of ['app', 'bin', 'backups']) mkdirSync(join(root, dir));
    const file = (name, content) => writeFileSync(join(root, name), content, { mode: 0o700 });
    file(
      'backup.sh',
      read('./backup.sh')
        .replace('export PATH=/usr/sbin:/usr/bin:/sbin:/bin', 'export PATH="$MOCK_BIN:$PATH"')
        .replace('APP_DIR=/home/ubuntu/electro-dougaz', `APP_DIR='${posix(join(root, 'app'))}'`)
        .replace(
          'BACKUP_DIR=/var/lib/electro-deploy/backups',
          `BACKUP_DIR='${posix(join(root, 'backups'))}'`
        )
        .replace('$EUID == 0', '0 == 0')
    );
    file('bin/install', '#!/usr/bin/env bash\nexit 0\n');
    if (!terminal)
      file(
        'bin/timeout',
        '#!/usr/bin/env bash\n[[ $1 == --kill-after=10s && $2 =~ ^(60|600)$ ]] || exit 76\nshift 2\nexec "$@"\n'
      );
    file(
      'bin/df',
      '#!/usr/bin/env bash\necho "Filesystem 1024-blocks Used Available Capacity Mounted"\nif [[ $MOCK_MODE == space ]]; then echo "disk 999 998 1 99% /"; else echo "disk 999999999 1 999999998 1% /"; fi\n'
    );
    file(
      'bin/docker',
      `#!/usr/bin/env bash
echo "$*" >> "$MOCK_ROOT/calls"
# Fail before reading: a regression must fail, not suspend the test's process group.
[[ ! -t 0 ]] || { echo 'Backup command inherited a terminal' >&2; exit 77; }
if [[ "$*" != *pg_restore* ]]; then
  [[ "$*" == *'exec -T --interactive=false'* ]] || exit 78
  [[ $(cat) == '' ]] || exit 79
fi
if [[ "$*" == *pg_database_size* ]]; then echo 4096; exit 0; fi
if [[ "$*" == *pg_dump* ]]; then
  [[ $MOCK_MODE != dump ]] || exit 1
  [[ $MOCK_MODE != empty ]] || exit 0
  printf 'synthetic-archive'; exit 0
fi
if [[ "$*" == *pg_restore* ]]; then
  [[ $MOCK_MODE != corrupt ]] || exit 1
  [[ "$*" == *'exec -T --interactive=true'* ]] || exit 78
  [[ $(cat) == synthetic-archive ]] || exit 79
fi
`
    );
    const scriptPath = posix(join(root, 'backup.sh'));
    const shellQuote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
    const executable = terminal ? 'script' : bash;
    const args = terminal
      ? ['-q', '-e', '-c', `${shellQuote(bash)} ${shellQuote(scriptPath)} test-backup`, '/dev/null']
      : [scriptPath, 'test-backup'];
    const result = spawnSync(executable, args, {
      encoding: 'utf8',
      input: terminal ? '' : 'terminal-input-must-not-reach-database-commands\n',
      timeout: 15000,
      env: {
        ...process.env,
        MOCK_BIN: posix(join(root, 'bin')),
        MOCK_ROOT: posix(root),
        MOCK_MODE: mode
      }
    });
    if (result.error) throw result.error;
    return {
      ...result,
      archive: existsSync(join(root, 'backups/test-backup.dump')),
      checksum: existsSync(join(root, 'backups/test-backup.dump.sha256')),
      calls: readFileSync(join(root, 'calls'), 'utf8')
    };
  } finally {
    assert.ok(resolve(root).startsWith(resolve(tmpdir())) && root.includes('electro-backup-test-'));
    rmSync(root, { recursive: true, force: true });
  }
}
test('backups require disk headroom, a nonempty dump and successful full archive decoding', () => {
  const success = backupHarness('');
  assert.equal(success.status, 0, success.stderr);
  assert.ok(success.archive && success.checksum);
  assert.match(success.calls, /pg_restore --file=\/dev\/null/);
  assert.doesNotMatch(success.calls, /pg_restore.*(?:--dbname|-d )/);
  assert.match(success.calls, /exec -T --interactive=false postgres pg_dump/);
  assert.match(
    success.stdout,
    /Checking database size[\s\S]*Creating database backup[\s\S]*Validating database backup[\s\S]*Validated local database backup/
  );
  for (const mode of ['space', 'dump', 'empty', 'corrupt']) {
    const failure = backupHarness(mode);
    assert.notEqual(failure.status, 0);
    assert.equal(failure.archive, false);
    assert.equal(failure.checksum, false);
  }
});

test(
  'Linux terminal: backup disconnects terminal input under real timeout and preserves archive stdin',
  { skip: process.platform !== 'linux' },
  () => {
    const result = backupHarness('', { terminal: true });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(result.archive && result.checksum);
  }
);

function installHarness(mode = '') {
  const root = mkdtempSync(join(tmpdir(), 'electro-install-test-'));
  try {
    for (const dir of [
      'app/infrastructure/production/auto-deploy',
      'bin',
      'state',
      'config',
      'libexec',
      'sbin'
    ])
      mkdirSync(join(root, dir), { recursive: true });
    const file = (name, content) => writeFileSync(join(root, name), content, { mode: 0o700 });
    let script = read('./install.sh')
      .replace('export PATH=/usr/sbin:/usr/bin:/sbin:/bin', 'export PATH="$MOCK_BIN:$PATH"')
      .replace('APP_DIR=/home/ubuntu/electro-dougaz', `APP_DIR='${posix(join(root, 'app'))}'`)
      .replace('STATE_DIR=/var/lib/electro-deploy', `STATE_DIR='${posix(join(root, 'state'))}'`)
      .replace('CONFIG_DIR=/etc/electro-deploy', `CONFIG_DIR='${posix(join(root, 'config'))}'`)
      .replaceAll('/usr/local/libexec', posix(join(root, 'libexec')))
      .replace('/usr/local/sbin/electro-deploy', posix(join(root, 'sbin/electro-deploy')))
      .replace('$EUID == 0', '0 == 0');
    file('install.sh', script);
    for (const name of ['deploy.sh', 'ssh-command.sh'])
      file(`app/infrastructure/production/auto-deploy/${name}`, '#!/usr/bin/env bash\nexit 0\n');
    file(
      'app/infrastructure/production/auto-deploy/contract.sh',
      '#!/usr/bin/env bash\necho "$MOCK_CONTRACT"\n'
    );
    file(
      'app/infrastructure/production/auto-deploy/backup.sh',
      '#!/usr/bin/env bash\necho backup >> "$MOCK_ROOT/calls"\n[[ $MOCK_MODE != backup ]]\n'
    );
    file('bin/flock', '#!/usr/bin/env bash\n[[ $MOCK_MODE != lock ]]\n');
    file(
      'bin/install',
      '#!/usr/bin/env bash\nif [[ $1 == -d ]]; then exit 0; fi\n[[ $MOCK_MODE != install ]] || exit 1\nexec /usr/bin/cp "${@: -2:1}" "${@: -1}"\n'
    );
    file(
      'bin/sudo',
      `#!/usr/bin/env bash
if [[ "$*" == *'git status'* ]]; then [[ $MOCK_MODE != dirty ]] || echo dirty; exit 0; fi
if [[ "$*" == *'git rev-parse'* ]]; then echo "$MOCK_REVISION"; exit 0; fi
shift 2
exec "$@"
`
    );
    file(
      'bin/docker',
      `#!/usr/bin/env bash
echo "$*" >> "$MOCK_ROOT/calls"
if [[ "$*" == *'ps -q'* ]]; then echo container; fi
if [[ "$*" == *Health.Status* ]]; then echo healthy; fi
if [[ "$*" == *RepoDigests* ]]; then echo 'ghcr.io/hamzabenayed/electro-dougaz/api@${digest}'; fi
if [[ "$*" == *org.opencontainers.image.revision* ]]; then echo "$MOCK_REVISION"; fi
if [[ "$*" == *MIGRATION_MODE=baseline* && $MOCK_MODE == baseline ]]; then exit 1; fi
if [[ "$*" == *MIGRATION_MODE=plan* ]]; then
  [[ $MOCK_MODE != plan ]] || exit 1
  echo "plan 1 $MOCK_CONTRACT"
fi
`
    );
    const result = spawnSync(bash, [posix(join(root, 'install.sh'))], {
      encoding: 'utf8',
      timeout: 15000,
      env: {
        ...process.env,
        MOCK_BIN: posix(join(root, 'bin')),
        MOCK_ROOT: posix(root),
        MOCK_MODE: mode,
        MOCK_REVISION: revision,
        MOCK_CONTRACT: contract
      }
    });
    if (result.error) throw result.error;
    return {
      ...result,
      approved: existsSync(join(root, 'config/contract.sha256')),
      failed: existsSync(join(root, 'state/FAILED')),
      progress: existsSync(join(root, 'state/IN_PROGRESS')),
      calls: existsSync(join(root, 'calls')) ? readFileSync(join(root, 'calls'), 'utf8') : ''
    };
  } finally {
    assert.ok(
      resolve(root).startsWith(resolve(tmpdir())) && root.includes('electro-install-test-')
    );
    rmSync(root, { recursive: true, force: true });
  }
}
test('installer backs up, baselines legacy history, validates plan, then approves infrastructure', () => {
  const result = installHarness();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.approved);
  assert.equal(result.progress, false);
  assert.equal(result.failed, false);
  assert.ok(result.calls.indexOf('\nbackup\n') < result.calls.indexOf('MIGRATION_MODE=baseline'));
  assert.ok(
    result.calls.indexOf('MIGRATION_MODE=baseline') < result.calls.indexOf('MIGRATION_MODE=plan')
  );
  assert.doesNotMatch(result.calls, /up -d|MIGRATION_MODE=auto/);
});
test('installer failures cannot approve infrastructure or switch running services', () => {
  for (const mode of ['dirty', 'lock', 'backup', 'baseline', 'plan', 'install']) {
    const result = installHarness(mode);
    assert.notEqual(result.status, 0, mode);
    assert.equal(result.approved, false);
    assert.doesNotMatch(result.calls, /up -d|MIGRATION_MODE=auto/);
    if (['baseline', 'plan', 'install'].includes(mode)) assert.ok(result.failed && result.progress);
  }
});
