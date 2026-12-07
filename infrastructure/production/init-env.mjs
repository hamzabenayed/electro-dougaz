import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function productionEnvironment(domain, email) {
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))
    throw new Error('Provide a plain lowercase domain without https:// or www.');
  if (domain.startsWith('www.')) throw new Error('Use the domain without www.');
  if (!/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(email))
    throw new Error('Provide a valid contact email');
  return [
    `DOMAIN=${domain}`,
    `ACME_EMAIL=${email}`,
    'IMAGE_TAG=local',
    `POSTGRES_PASSWORD=${randomBytes(32).toString('hex')}`,
    `POSTGRES_APP_PASSWORD=${randomBytes(32).toString('hex')}`,
    'BOXLY_ENABLED=false',
    'BOXLY_API_KEY=',
    'BOXLY_COD_MODE=order_total',
    'BOXLY_TRACKING_ENABLED=true',
    'BOXLY_TRACKING_INTERVAL_SECONDS=300',
    'DELIVERY_FEE_MILLIMES=8000',
    ''
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , domain, email] = process.argv;
  if (!domain || !email) throw new Error('Usage: init-env.mjs DOMAIN CONTACT_EMAIL');
  await writeFile('.env.production', productionEnvironment(domain, email), {
    flag: 'wx',
    mode: 0o600
  });
  console.log(
    'Created .env.production with private, random credentials. Existing files are never overwritten.'
  );
}
