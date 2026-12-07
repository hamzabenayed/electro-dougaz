import { createInterface } from 'node:readline/promises';

if (!process.stdin.isTTY || !process.stdout.isTTY)
  throw new Error('Run the admin tool interactively; never pass passwords on the command line');

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const email = (await prompt.question('Admin email: ')).trim().toLowerCase();
const displayName = (await prompt.question('Display name: ')).trim() || 'Administrateur';
prompt.close();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid email');

function secret(label) {
  process.stdout.write(label);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const cleanup = () => {
      process.stdin.off('data', receive);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
    };
    const receive = (bytes) => {
      for (const character of bytes.toString('utf8')) {
        if (character === '\u0003') {
          cleanup();
          reject(new Error('Cancelled'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') value = value.slice(0, -1);
        else if (character >= ' ') value += character;
      }
    };
    process.stdin.on('data', receive);
  });
}

const password = await secret('Admin password (12+ characters, hidden): ');
const confirmation = await secret('Confirm password: ');
if (password.length < 12 || password !== confirmation)
  throw new Error('Passwords must match and contain 12+ characters');
process.env.ADMIN_EMAIL = email;
process.env.ADMIN_DISPLAY_NAME = displayName;
process.env.ADMIN_PASSWORD = password;
// This is the existing provisioning operation; rerunning resets the matching account.
await import('/app/api/dist/scripts/create-admin.js');
