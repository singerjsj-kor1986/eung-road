import fs from 'node:fs';
import { assertSafeTarget } from './phase3-check.mjs';

const base = 'http://127.0.0.1:3001';
const target = assertSafeTarget();
if (target.liveHost !== 'ngcahbztjtnaqmhyfqye.supabase.co') {
  console.error(JSON.stringify({ aborted: true, reason: 'not-test-host' }));
  process.exit(2);
}
const accounts = Object.fromEntries(
  fs.readFileSync('C:/Users/singe/eung-road/.env.test.accounts', 'utf8')
    .split(/\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
);
const login = await fetch(`${base}/api/admin/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: base },
  body: JSON.stringify({ loginId: accounts.OWNER_ID, password: accounts.OWNER_PASSWORD, remember: false }),
});
await login.text();
const cookie = (login.headers.getSetCookie?.() ?? []).find((item) => item.startsWith('eung_admin_session='))?.split(';')[0] ?? '';
if (login.status !== 200 || !cookie) {
  console.error(JSON.stringify({ aborted: true, reason: `login-${login.status}` }));
  process.exit(2);
}
const paths = ['/', '/admin/login', '/admin/billing', '/admin/personnel', '/api/public/schedule', '/api/admin/billing', '/api/admin/daily-shifts?counts=1'];
const rows = [];
for (const path of paths) {
  const samples = [];
  for (let index = 0; index < 3; index += 1) {
    const started = performance.now();
    const response = await fetch(`${base}${path}`, {
      headers: path.startsWith('/api/admin') || path.startsWith('/admin/') && path !== '/admin/login' ? { cookie } : {},
    });
    await response.arrayBuffer();
    samples.push({ status: response.status, ms: Math.round(performance.now() - started) });
  }
  rows.push({ path, samples });
}
console.log(JSON.stringify({ label: process.argv[2] ?? 'timing', host: target.liveHost, rows }, null, 2));
