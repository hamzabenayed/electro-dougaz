import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { productionEnvironment } from './init-env.mjs';
import { databaseUrl, entrypoints } from './runtime.mjs';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

test('initialization generates independent strong credentials without enabling delivery', () => {
  const first = productionEnvironment('shop.example', 'owner@example.com');
  const second = productionEnvironment('shop.example', 'owner@example.com');
  const credentials = first.match(/POSTGRES(?:_APP)?_PASSWORD=([a-f0-9]{64})/g);
  assert.equal(credentials.length, 2);
  assert.notEqual(credentials[0].split('=')[1], credentials[1].split('=')[1]);
  assert.notEqual(first, second);
  assert.match(first, /^BOXLY_ENABLED=false$/m);
  assert.match(first, /^BOXLY_COD_MODE=order_total$/m);
  assert.doesNotMatch(first, /ADMIN_PASSWORD|DATABASE_URL/);
});

test('initialization rejects configuration injection and malformed hostnames', () => {
  for (const domain of [
    'https://shop.example',
    'www.shop.example',
    'shop.example\nEVIL=1',
    '-shop.example',
    'shop..example',
    '*.example'
  ]) {
    assert.throws(() => productionEnvironment(domain, 'owner@example.com'));
  }
  for (const email of [
    'owner@example.com\nEVIL=1',
    'a b@example.com',
    'invalid',
    '{$SECRET}@example.com'
  ]) {
    assert.throws(() => productionEnvironment('shop.example', email));
  }
  assert.match(read('./init-env.mjs'), /flag: 'wx',\s+mode: 0o600/);
});

test('database URL encodes reserved characters and never changes the private host', () => {
  const password = 'unique-synthetic-test-password-@:/?#%&+';
  const parsed = new URL(databaseUrl({ PGUSER: 'electro', POSTGRES_PASSWORD: password }));
  assert.equal(parsed.hostname, 'postgres');
  assert.equal(parsed.username, 'electro');
  assert.equal(decodeURIComponent(parsed.password), password);
  assert.equal(parsed.pathname, '/electro_dougaz');
  assert.equal(parsed.search, '');
  assert.equal(parsed.hash, '');
  assert.throws(() => databaseUrl({ PGUSER: 'electro', POSTGRES_PASSWORD: 'short' }));
  assert.throws(() => databaseUrl({ PGUSER: 'unknown', POSTGRES_PASSWORD: password }));
  assert.deepEqual(Object.keys(entrypoints).sort(), ['admin', 'api', 'migrate']);
});

test('only the TLS edge publishes ports; data and certificate volumes persist', () => {
  const compose = read('../../docker-compose.production.yml');
  assert.equal((compose.match(/^    ports:/gm) || []).length, 1);
  assert.match(compose, /ports: \['80:80', '443:443'\]/);
  assert.match(compose, /database:\s+internal: true/);
  for (const name of ['postgres-data', 'media-data', 'caddy-data', 'caddy-config'])
    assert.match(compose, new RegExp(`^  ${name}:`, 'm'));
  assert.match(compose, /postgres-data:\/var\/lib\/postgresql\n/);
  assert.doesNotMatch(
    compose,
    /docker\.sock|privileged:|network_mode: host|ADMIN_PASSWORD|env_file:/
  );
  assert.match(compose, /BOXLY_ENABLED: \$\{BOXLY_ENABLED:-false\}/);
  assert.match(compose, /POSTGRES_PASSWORD: \$\{POSTGRES_APP_PASSWORD:\?/);
});

test('non-superuser application role receives access to future migration tables', () => {
  const sql = read('./init-app-role.sh');
  assert.match(sql, /CREATE ROLE electro LOGIN PASSWORD :'app_password'/);
  assert.doesNotMatch(sql, /SUPERUSER|CREATEDB|CREATEROLE/);
  assert.match(sql, /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public/);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO electro/);
  assert.match(sql, /GRANT USAGE, SELECT ON SEQUENCES TO electro/);
  assert.ok(!sql.includes('\r'), 'Linux init script must use LF line endings');
});

test('HTTPS identity survives both proxies and admin requests route to Next', () => {
  const caddy = read('./Caddyfile');
  const nginx = read('../nginx/production.conf');
  assert.match(caddy, /header_up X-Real-IP \{remote_host\}/);
  assert.match(caddy, /header_up X-Forwarded-For \{remote_host\}/);
  assert.match(caddy, /redir https:\/\/\{\$DOMAIN\}\{uri\} permanent/);
  assert.match(nginx, /proxy_set_header X-Forwarded-Proto https;/);
  assert.match(nginx, /proxy_set_header Host \$http_host;/);
  assert.match(nginx, /location \/api\/admin\/\s*\{[^}]*proxy_pass \$web;/);
  assert.match(nginx, /location \/api\/\s*\{[^}]*proxy_pass \$api;/);
  assert.match(nginx, /location = \/api\/admin\/auth\/login\s*\{[^}]*zone=login/);
  assert.match(nginx, /location = \/api\/v1\/admin\/auth\/login\s*\{[^}]*zone=login/);
  assert.match(nginx, /proxy_next_upstream off/);
  assert.match(nginx, /access_log off/);
});

test('builds use the lockfile, non-root app runtimes and standalone static assets', () => {
  const dockerfile = read('../../Dockerfile');
  assert.match(dockerfile, /pnpm@10\.18\.1/);
  assert.match(dockerfile, /install --frozen-lockfile/);
  assert.doesNotMatch(dockerfile, /--legacy/);
  assert.match(read('../../pnpm-workspace.yaml'), /injectWorkspacePackages: true/);
  assert.match(dockerfile, /NEXT_PUBLIC_API_BASE_URL=\/api\/v1/);
  assert.equal((dockerfile.match(/^USER node$/gm) || []).length, 2);
  assert.match(dockerfile, /apps\/web\/\.next\/standalone/);
  assert.match(dockerfile, /apps\/web\/\.next\/static/);
  assert.match(dockerfile, /\/source\/public\/ \.\/public\//);
  assert.match(dockerfile, /apps\/shared\/migrations\/ \/app\/migrations/);
  assert.doesNotMatch(dockerfile, /ARG .*PASSWORD|ARG .*KEY|COPY .*\.env/);
  assert.match(read('../../.dockerignore'), /\*\*\/\.env\*/);
  assert.match(read('../../.gitignore'), /\.env\.\*/);
  assert.deepEqual(JSON.parse(read('../../apps/api/package.json')).files, ['dist']);
  assert.match(read('./create-admin.mjs'), /setRawMode\(true\)/);
});
