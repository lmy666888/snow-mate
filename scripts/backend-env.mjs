// Writes the local Supabase address and publishable key for the app. Never writes a secret key.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const out = execFileSync('pnpm', ['-s', 'exec', 'supabase', 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const status = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
const host = new URL(status.API_URL).hostname;
if (host !== '127.0.0.1' && host !== 'localhost') throw new Error('Not a local Supabase');
writeFileSync('apps/mobile/.env.local', `EXPO_PUBLIC_SUPABASE_URL=${status.API_URL}\nEXPO_PUBLIC_SUPABASE_KEY=${status.PUBLISHABLE_KEY}\n`);
console.log('Wrote apps/mobile/.env.local for', status.API_URL);
