// Opt-in integration test: prebuilt images + local Docker, never a live VPS.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const project = `electro-smoke-${randomBytes(8).toString('hex')}`;
const root = fileURLToPath(new URL('../../', import.meta.url));
const env = {
  ...process.env,
  DOMAIN: 'shop.example',
  ACME_EMAIL: 'owner@example.com',
  IMAGE_TAG: process.env.SMOKE_IMAGE_TAG || 'local',
  POSTGRES_PASSWORD: randomBytes(32).toString('hex'),
  POSTGRES_APP_PASSWORD: randomBytes(32).toString('hex'),
  BOXLY_ENABLED: 'false',
  BOXLY_API_KEY: ''
};
const prefix = [
  'compose',
  '--project-name',
  project,
  '--env-file',
  '.env.production.example',
  '-f',
  'docker-compose.production.yml'
];

function compose(args, { input, quiet = false } = {}) {
  const result = spawnSync('docker', [...prefix, ...args], {
    cwd: root,
    env,
    input,
    encoding: 'utf8',
    timeout: 600_000,
    maxBuffer: 4 * 1024 * 1024,
    stdio: ['pipe', quiet ? 'pipe' : 'inherit', 'inherit']
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `Docker operation failed: ${args[0]}`);
  return result.stdout?.trim();
}

// Only remove resources under this fresh, random test project, never shared data.
assert.match(project, /^electro-smoke-[a-f0-9]{16}$/);
assert.equal(compose(['ps', '--all', '--quiet'], { quiet: true }), '');
console.log(`Isolated deployment smoke test: ${project}`);
try {
  compose(['config', '--quiet']);
  compose(['up', '-d', '--wait', 'postgres']);
  compose(['run', '--rm', '-T', 'migrate']);
  compose(['run', '--rm', '-T', 'migrate']); // Repeat migrations must be safe.
  const plan = compose(['run', '--rm', '--no-deps', '-T', '-e', 'MIGRATION_MODE=plan', 'migrate'], {
    quiet: true
  });
  assert.match(plan, /^plan 0 [a-f0-9]{64}$/);
  compose([
    'run',
    '--rm',
    '--no-deps',
    '-T',
    '-e',
    'MIGRATION_MODE=auto',
    '-e',
    `MIGRATION_PLAN_SHA256=${plan.split(' ')[2]}`,
    'migrate'
  ]);
  // Exercise the actual PostgreSQL image's archive format and a full restore in
  // this disposable project only. Never restore over the production database.
  compose([
    'exec',
    '-T',
    'postgres',
    'sh',
    '-eu',
    '-c',
    `
    psql -X -U postgres -d electro_dougaz -v ON_ERROR_STOP=1 -c "CREATE TABLE backup_probe(value text); INSERT INTO backup_probe VALUES('synthetic');"
    pg_dump -U postgres -d electro_dougaz --format=custom --file=/tmp/smoke-backup.dump
    pg_restore --file=/dev/null /tmp/smoke-backup.dump
    createdb -U postgres electro_smoke_restore
    pg_restore --exit-on-error -U postgres -d electro_smoke_restore /tmp/smoke-backup.dump
    test "$(psql -X -U postgres -d electro_smoke_restore -Atc 'SELECT value FROM backup_probe')" = synthetic
    dropdb -U postgres electro_smoke_restore
    psql -X -U postgres -d electro_dougaz -v ON_ERROR_STOP=1 -c 'DROP TABLE backup_probe'
    rm /tmp/smoke-backup.dump
  `
  ]);
  compose(['up', '-d', '--no-build', '--wait', 'api', 'web', 'nginx']);
  compose(['exec', '-T', 'nginx', 'nginx', '-t']);
  compose([
    'run',
    '--rm',
    '--no-deps',
    '-T',
    'caddy',
    'caddy',
    'validate',
    '--config',
    '/etc/caddy/Caddyfile'
  ]);

  // Script travels over stdin; no credentials are printed or placed in argv.
  compose(['exec', '-T', 'api', 'node', '--input-type=module'], {
    input: `
    import assert from 'node:assert/strict';
    import { Pool } from 'pg';
    import { databaseUrl } from '/app/runtime.mjs';
    import { hashPassword } from '/app/api/dist/modules/auth/password.js';
    import { writeFile, readFile, unlink } from 'node:fs/promises';
    import { request } from 'node:http';
    // Node 24 fetch discards an overridden Host. Native HTTP lets this private
    // test emulate the real public hostname without changing DNS or publishing ports.
    function requestUrl(url, options = {}) {
      return new Promise((resolve, reject) => {
        const req = request(url, options, response => {
          const chunks = [];
          response.on('data', chunk => chunks.push(chunk));
          response.on('error', reject);
          response.on('end', () => {
            const headers = new Headers();
            for (const [key, value] of Object.entries(response.headers)) {
              if (value === undefined) continue;
              for (const item of Array.isArray(value) ? value : [value]) headers.append(key, item);
            }
            resolve(new Response(response.statusCode === 204 ? null : Buffer.concat(chunks), {
              status: response.statusCode, headers
            }));
          });
        });
        req.on('error', reject);
        req.setTimeout(15000, () => req.destroy(new Error('Smoke request timed out')));
        req.end(options.body);
      });
    }
    const pool = new Pool({ connectionString: databaseUrl(process.env) });
    try {
      const { rows } = await pool.query("SELECT current_user AS name, rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname=current_user");
      assert.equal(rows[0].name, 'electro');
      assert.equal(rows[0].rolsuper, false);
      assert.equal(rows[0].rolcreatedb, false);
      assert.equal(rows[0].rolcreaterole, false);
      await assert.rejects(pool.query('CREATE TABLE public.forbidden_smoke_test(id int)'), { code: '42501' });
      await assert.rejects(pool.query('UPDATE schema_migrations SET checksum=checksum'), { code: '42501' });
      for (const table of ['products', 'orders', 'admin_users']) {
        const result = await pool.query('SELECT count(*)::int AS count FROM ' + table);
        assert.equal(result.rows[0].count, 0, 'Fresh database must contain no demo data');
      }
      await pool.query('BEGIN');
      await pool.query("INSERT INTO admin_users(email,display_name,password_hash,role) VALUES ('smoke@example.com','Smoke test','not-a-real-hash','owner')");
      await pool.query('ROLLBACK');
      assert.equal(process.getuid(), 1000);
      assert.equal(process.env.BOXLY_ENABLED, 'false');
      await writeFile('/app/media/.deployment-smoke', 'persistent upload storage');
      assert.equal(await readFile('/app/media/.deployment-smoke', 'utf8'), 'persistent upload storage');
      await unlink('/app/media/.deployment-smoke');
      for (const path of ['/api/v1/health/ready', '/api/v1/categories', '/api/v1/products']) {
        const response = await requestUrl('http://nginx' + path, { headers: { Host: 'shop.example' } });
        assert.equal(response.status, 200, path);
      }
      for (const path of ['/', '/admin/connexion']) {
        const response = await requestUrl('http://nginx' + path, { headers: { Host: 'shop.example' } });
        assert.equal(response.status, 200, path);
      }
      const denied = await requestUrl('http://nginx/api/admin/auth/login', {
        method: 'POST', headers: { Host: 'shop.example', Origin: 'https://attacker.example', 'Content-Type': 'application/json', 'X-Admin-Request': '1' },
        body: JSON.stringify({ email: 'smoke@example.com', password: 'synthetic-invalid-password' })
      });
      assert.equal(denied.status, 403, 'Cross-origin admin request must be blocked');
      const password = 'synthetic-container-test-only';
      await pool.query("INSERT INTO admin_users(email,display_name,password_hash,role) VALUES ($1,$2,$3,'owner')", ['smoke@example.com', 'Smoke test', await hashPassword(password)]);
      const headers = { Host: 'shop.example', Origin: 'https://shop.example', 'X-Admin-Request': '1' };
      const login = await requestUrl('http://nginx/api/admin/auth/login', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'smoke@example.com', password, rememberMe: true })
      });
      assert.equal(login.status, 200, 'Same-origin HTTPS login through Nginx');
      const cookie = login.headers.get('set-cookie') || '';
      assert.ok(cookie.startsWith('__Host-electro-admin-session='), 'Production cookie name');
      for (const flag of ['Secure', 'HttpOnly', 'SameSite=strict', 'Max-Age='])
        assert.ok(cookie.toLowerCase().includes(flag.toLowerCase()), 'Missing secure or persistent cookie attribute');
      const body = await login.json();
      assert.equal(body.token, undefined, 'Bearer token must not be sent to browser JavaScript');
      headers.Cookie = cookie.split(';')[0];
      const me = await requestUrl('http://nginx/api/admin/auth/me', { headers });
      assert.equal(me.status, 200, 'Admin session reaches private API');
      const logout = await requestUrl('http://nginx/api/admin/auth/logout', { method: 'POST', headers });
      assert.equal(logout.status, 204);
      const expired = await requestUrl('http://nginx/api/admin/auth/me', { headers });
      assert.equal(expired.status, 401, 'Logged-out session must be revoked');
      console.log('Fresh schema, limited DB role, storage, routing, CSRF and secure-session checks passed.');
    } finally { await pool.end(); }
  `
  });
  console.log(
    'Deployment smoke test passed. Public TLS and interactive admin setup still require VPS checks.'
  );
} finally {
  compose(['down', '--volumes', '--remove-orphans']);
}
