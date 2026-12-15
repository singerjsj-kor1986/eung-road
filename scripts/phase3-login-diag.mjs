import crypto from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { assertSafeTarget } from './phase3-check.mjs';

const TEST_HOST = 'ngcahbztjtnaqmhyfqye.supabase.co';
const scryptAsync = promisify(crypto.scrypt);
const target = assertSafeTarget();

function envFile(file) {
  return Object.fromEntries(
    fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#')).map((line) => {
      const index = line.indexOf('=');
      let value = line.slice(index + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      return [line.slice(0, index), value];
    }),
  );
}

function abort(reason) {
  console.error(JSON.stringify({ aborted: true, reason }));
  process.exit(2);
}

async function verifyPassword(password, stored) {
  const [scheme, saltPart, hashPart] = stored.split('$');
  if (scheme !== 'scrypt' || !saltPart || !hashPart) return false;
  const salt = Buffer.from(saltPart, 'base64url');
  const expected = Buffer.from(hashPart, 'base64url');
  const actual = await scryptAsync(password, salt, expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

const accounts = envFile('C:/Users/singe/eung-road/.env.test.accounts');
const testEnv = envFile('C:/Users/singe/eung-road/.env.test');
let testHost = 'invalid';
try { testHost = new URL(testEnv.SUPABASE_URL || '').host; } catch { testHost = 'invalid'; }
if (testHost !== TEST_HOST || testHost !== target.liveHost) abort('diag-refused-database');

const response = await fetch(`${testEnv.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/owner_account?select=account_id,session_version,password_hash&limit=1`, {
  headers: { apikey: testEnv.SUPABASE_SECRET_KEY, Authorization: `Bearer ${testEnv.SUPABASE_SECRET_KEY}`, Accept: 'application/json' },
});
const bodyText = await response.text();
let rows = [];
let readError = '';
if (!response.ok) readError = response.status === 404 || bodyText.includes('PGRST205') || bodyText.includes('42P01') ? 'table-missing' : 'read-failed';
else rows = JSON.parse(bodyText);
const row = rows[0] ?? null;
const ownerId = accounts.OWNER_ID ?? '';
const ownerPassword = accounts.OWNER_PASSWORD ?? '';
const account = {
  readable: response.ok,
  readError,
  rowExists: Boolean(row),
  idMatchesAccountFile: Boolean(row && ownerId && row.account_id === ownerId.trim().toLowerCase()),
  idMatchesServerEnv: Boolean(row && testEnv.ADMIN_LOGIN_ID && row.account_id === testEnv.ADMIN_LOGIN_ID.trim().toLowerCase()),
  accountFileMatchesServerEnvId: Boolean(ownerId && testEnv.ADMIN_LOGIN_ID && ownerId.trim().toLowerCase() === testEnv.ADMIN_LOGIN_ID.trim().toLowerCase()),
  passwordMatchesAccountFile: row ? await verifyPassword(ownerPassword, row.password_hash) : false,
  passwordFileMatchesServerEnv: Boolean(ownerPassword && testEnv.ADMIN_PASSWORD && ownerPassword === testEnv.ADMIN_PASSWORD),
  sessionVersionPositive: Boolean(row && Number.isInteger(row.session_version) && row.session_version > 0),
  idShapeValid: /^[a-z][a-z0-9-]{2,31}$/.test(ownerId.trim().toLowerCase()),
  passwordLengthValid: ownerPassword.length >= 4 && ownerPassword.length <= 64 && ownerPassword === ownerPassword.trim(),
};

function cookieFlags(headers) {
  const cookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  const session = cookies.find((item) => item.startsWith('eung_admin_session=')) ?? '';
  const parts = session.split(';').slice(1).map((item) => item.trim().toLowerCase());
  return {
    issued: Boolean(session),
    httpOnly: parts.includes('httponly'),
    secure: parts.includes('secure'),
    sameSite: parts.find((item) => item.startsWith('samesite='))?.split('=')[1] ?? '',
    domainSet: parts.some((item) => item.startsWith('domain=')),
    path: parts.find((item) => item.startsWith('path='))?.split('=')[1] ?? '',
  };
}

async function attempt(originBase, origin) {
  if (!/^http:\/\/(127\.0\.0\.1|localhost):3001$/.test(originBase)) abort('login-host-refused');
  const headers = { 'Content-Type': 'application/json' };
  if (origin) headers.Origin = origin;
  const response = await fetch(`${originBase}/api/admin/login`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ loginId: ownerId, password: ownerPassword, remember: false }),
    redirect: 'manual',
  });
  const text = await response.text();
  let error = '';
  try { error = JSON.parse(text).error ?? ''; } catch { error = ''; }
  const flags = cookieFlags(response.headers);
  let sessionStatus = null;
  if (flags.issued) {
    const sessionCookie = (typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []).find((item) => item.startsWith('eung_admin_session='))?.split(';')[0] ?? '';
    const session = await fetch(`${originBase}/api/admin/session`, { headers: { cookie: sessionCookie } });
    const otherBase = originBase.includes('127.0.0.1') ? 'http://localhost:3001' : 'http://127.0.0.1:3001';
    const other = await fetch(`${otherBase}/api/admin/session`, { headers: { cookie: sessionCookie } });
    sessionStatus = { sameHost: session.status, otherHostWhenCookieIsSent: other.status };
    await session.text();
    await other.text();
  }
  return { originBase, origin: origin || 'absent', status: response.status, error, cookie: flags, sessionStatus };
}

const attempts = [];
for (const [originBase, origin] of [
  ['http://127.0.0.1:3001', ''],
  ['http://127.0.0.1:3001', 'http://127.0.0.1:3001'],
  ['http://127.0.0.1:3001', 'http://localhost:3001'],
  ['http://localhost:3001', ''],
  ['http://localhost:3001', 'http://localhost:3001'],
  ['http://localhost:3001', 'http://127.0.0.1:3001'],
]) attempts.push(await attempt(originBase, origin));

console.log(JSON.stringify({ target: { pid: target.pid, liveHost: target.liveHost }, account, attempts }, null, 2));
