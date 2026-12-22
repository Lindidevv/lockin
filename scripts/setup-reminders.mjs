// Makes the keys for the daily reminder and puts them where they are needed, without showing them.
//   node scripts/setup-reminders.mjs --local   into .dev.vars, for trying it on this PC
//   node scripts/setup-reminders.mjs --live    into the Pages site, then deploys the timer Worker with the same secret
// Run --live once. New keys mean every device has to turn its reminder on again.
import { execSync } from 'node:child_process';
import { webcrypto as crypto } from 'node:crypto';
import fs from 'node:fs';

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const secrets = {
  VAPID_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url'),
  VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d,
  CRON_SECRET: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),
};
const run = (cmd, input, cwd) => execSync(cmd, { input, cwd, stdio: [input ? 'pipe' : 'inherit', 'inherit', 'inherit'] });

if (process.argv.includes('--local')) {
  const had = fs.existsSync('.dev.vars') ? fs.readFileSync('.dev.vars', 'utf8') : '';
  if (had.includes('VAPID_PUBLIC_KEY=')) throw new Error('.dev.vars already has reminder keys');
  fs.writeFileSync('.dev.vars', `${had.trimEnd()}\n${Object.entries(secrets).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
  console.log('Added to .dev.vars');
} else if (process.argv.includes('--live')) {
  for (const [name, value] of Object.entries(secrets)) run(`npx wrangler pages secret put ${name} --project-name lockin`, value);
  run('npx wrangler deploy', undefined, 'workers/reminders');
  run('npx wrangler secret put CRON_SECRET', secrets.CRON_SECRET, 'workers/reminders');
  console.log('Done. The keys start working with the next deploy of the site.');
} else console.log('Say --local or --live');
