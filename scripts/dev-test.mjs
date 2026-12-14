import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const testUrl = 'https://ngcahbztjtnaqmhyfqye.supabase.co';
const filePath = path.join(root, '.env.test');
if (!fs.existsSync(filePath)) {
  console.error('missing-env-test');
  process.exit(1);
}

const values = {};
const text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
for (const line of text.split(/\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const splitAt = trimmed.indexOf('=');
  if (splitAt <= 0) continue;
  const key = trimmed.slice(0, splitAt).trim();
  let value = trimmed.slice(splitAt + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  values[key] = value;
}

const isolated = [
  'SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'ADMIN_LOGIN_ID',
  'ADMIN_PASSWORD',
  'ADMIN_EMAIL',
  'ADMIN_SESSION_SECRET',
  'DAILY_WORKER_DATA_KEY',
  'DAILY_WORKER_DATA_KEY_PREVIOUS',
  'KMA_API_KEY',
  'NAVER_SEARCH_CLIENT_ID',
  'NAVER_SEARCH_CLIENT_SECRET',
  'NAVER_MAP_CLIENT_ID',
  'NAVER_MAP_CLIENT_SECRET',
  'NEXT_PUBLIC_NAVER_MAP_CLIENT_ID',
  'VERCEL_OIDC_TOKEN',
];

const url = (values.SUPABASE_URL || '').replace(/\/$/, '');
if (url !== testUrl) {
  console.error('refused-not-test-project');
  process.exit(1);
}

const env = { ...process.env, EUNG_DIST_DIR: '.next-test' };
for (const key of isolated) env[key] = values[key] ?? '';
console.log(`test-dev http://localhost:3001 secret-set=${Boolean(env.SUPABASE_SECRET_KEY)}`);

const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'dev', '--port', '3001'], {
  cwd: root,
  env,
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code ?? 0));
