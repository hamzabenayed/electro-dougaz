import { pathToFileURL } from 'node:url';

export function databaseUrl(env) {
  if (!env.POSTGRES_PASSWORD || env.POSTGRES_PASSWORD.length < 32)
    throw new Error('A generated database password (32+ characters) is required');
  if (!['electro', 'postgres'].includes(env.PGUSER)) throw new Error('Invalid database role');
  const url = new URL('postgresql://postgres:5432/electro_dougaz');
  url.username = env.PGUSER;
  url.password = encodeURIComponent(env.POSTGRES_PASSWORD);
  return url.toString();
}

export const entrypoints = {
  api: '/app/api/dist/main.js',
  migrate: '/app/database/dist/migrate.js',
  admin: '/app/create-admin.mjs'
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = entrypoints[process.argv[2]];
  if (!target) throw new Error('Choose api, migrate or admin');
  process.env.DATABASE_URL = databaseUrl(process.env);
  // Keep the secret out of process arguments and browser builds.
  await import(pathToFileURL(target).href);
}
