import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const base = 'http://127.0.0.1:3001';
const TEST_HOST = 'ngcahbztjtnaqmhyfqye.supabase.co';
const PRODUCTION_HOST = 'qagzslakyowskbquafce.supabase.co';
const FORBIDDEN = ['qagzslakyowskbquafce', 'xn--hq1by0wqkfgnb9yh.com', '주차장도색.com', 'localhost:3000', '127.0.0.1:3000'];

function abort(reason) {
  console.error(JSON.stringify({ aborted: true, reason }));
  process.exit(2);
}

function hostFromFile(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const line = text.split(/\n/).map((item) => item.trim()).find((item) => item.startsWith('SUPABASE_URL='));
  if (!line) return 'missing';
  let raw = line.slice('SUPABASE_URL='.length).trim();
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) raw = raw.slice(1, -1);
  try {
    return new URL(raw).host;
  } catch {
    return 'invalid';
  }
}

function powershell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).trim();
}

function listenerPid() {
  const pid = powershell("(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -First 1 -ExpandProperty OwningProcess)");
  if (!/^\d+$/.test(pid)) abort('port-3001-not-listening');
  return pid;
}

function processChain(pid) {
  const chain = [];
  let current = pid;
  for (let depth = 0; depth < 6 && current && current !== '0'; depth += 1) {
    const command = powershell(`(Get-CimInstance Win32_Process -Filter "ProcessId=${current}").CommandLine`);
    const parent = powershell(`(Get-CimInstance Win32_Process -Filter "ProcessId=${current}").ParentProcessId`);
    chain.push(command);
    current = parent;
  }
  return chain;
}

function liveSupabaseHost(pid) {
  const command = String.raw`
$procId = ${pid}
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class Phase3Env {
  [StructLayout(LayoutKind.Sequential)]
  public struct PBI {
    public IntPtr Reserved1;
    public IntPtr PebBaseAddress;
    public IntPtr Reserved2_0;
    public IntPtr Reserved2_1;
    public IntPtr UniqueProcessId;
    public IntPtr InheritedFromUniqueProcessId;
  }
  [DllImport("ntdll.dll")] public static extern int NtQueryInformationProcess(IntPtr h, int c, ref PBI i, int l, out int r);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(int a, bool i, int p);
  [DllImport("kernel32.dll")] public static extern bool ReadProcessMemory(IntPtr h, IntPtr a, byte[] b, int s, out IntPtr r);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  public static string ReadUrl(int processId) {
    IntPtr handle = OpenProcess(0x0410, false, processId);
    if (handle == IntPtr.Zero) return "unreadable";
    try {
      PBI info = new PBI();
      int returned;
      if (NtQueryInformationProcess(handle, 0, ref info, Marshal.SizeOf(typeof(PBI)), out returned) != 0) return "unreadable";
      byte[] pointer = new byte[8];
      IntPtr read;
      if (!ReadProcessMemory(handle, info.PebBaseAddress + 0x20, pointer, 8, out read)) return "unreadable";
      long parameters = BitConverter.ToInt64(pointer, 0);
      if (!ReadProcessMemory(handle, new IntPtr(parameters + 0x80), pointer, 8, out read)) return "unreadable";
      long environment = BitConverter.ToInt64(pointer, 0);
      byte[] block = new byte[262144];
      if (!ReadProcessMemory(handle, new IntPtr(environment), block, block.Length, out read)) return "unreadable";
      string text = Encoding.Unicode.GetString(block, 0, (int)read);
      foreach (string entry in text.Split('\0')) {
        if (entry.StartsWith("SUPABASE_URL=")) {
          string value = entry.Substring("SUPABASE_URL=".Length);
          try { return new Uri(value).Host; } catch { return "invalid"; }
        }
      }
      return "missing";
    } finally { CloseHandle(handle); }
  }
}
"@
[Phase3Env]::ReadUrl($procId)
`;
  return powershell(command).split(/\r?\n/).pop()?.trim() ?? 'unreadable';
}

export function assertSafeTarget() {
  if (base !== 'http://127.0.0.1:3001') abort('base-not-localhost-3001');
  if (FORBIDDEN.some((item) => base.includes(item))) abort('base-matches-production');
  const testFileHost = hostFromFile('C:/Users/singe/eung-road/.env.test');
  const productionFileHost = hostFromFile('C:/Users/singe/eung-road/.env.local');
  if (testFileHost !== TEST_HOST) abort('env-test-is-not-test-project');
  if (productionFileHost === TEST_HOST) abort('env-local-unexpectedly-matches-test');
  const pid = listenerPid();
  const chain = processChain(pid).join('\n');
  if (!chain.includes('scripts/dev-test.mjs') || !chain.includes('--port') || !chain.includes('3001')) abort('port-3001-was-not-started-by-dev-test');
  if (chain.includes('--port 3000') || chain.includes('--port=3000')) abort('target-process-uses-port-3000');
  const liveHost = liveSupabaseHost(pid);
  if (liveHost !== TEST_HOST) abort(`live-database-is-${liveHost}`);
  if (liveHost === PRODUCTION_HOST || liveHost === productionFileHost || liveHost.includes('qagzslakyowskbquafce')) abort('live-database-is-production');
  const ownHost = process.env.SUPABASE_URL ? (() => { try { return new URL(process.env.SUPABASE_URL).host; } catch { return 'invalid'; } })() : '';
  if (ownHost === PRODUCTION_HOST) abort('checker-inherited-production-env');
  return { pid, liveHost, testFileHost };
}

import { pathToFileURL } from 'node:url';

async function main() {
const target = assertSafeTarget();
const accounts = Object.fromEntries(
  fs.readFileSync('C:/Users/singe/eung-road/.env.test.accounts', 'utf8')
    .split(/\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index), line.slice(index + 1)];
    }),
);

function withSameOrigin(options = {}) {
  const method = String(options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers ?? {});
  if (method !== 'GET' && method !== 'HEAD') headers.set('Origin', base);
  return { ...options, headers };
}

async function timed(path, options = {}) {
  const url = new URL(path, base);
  if (url.origin !== base) abort('request-left-localhost-3001');
  const address = url.toString();
  if (FORBIDDEN.some((item) => address.includes(item))) abort('request-matches-production');
  const started = performance.now();
  const response = await fetch(address, { ...withSameOrigin(options), redirect: 'manual' });
  const location = response.headers.get('location') ?? '';
  if (FORBIDDEN.some((item) => location.includes(item))) abort('redirect-to-production');
  const text = await response.text();
  return { path, status: response.status, ms: Math.round(performance.now() - started), text };
}

async function login(idKey, passwordKey) {
  const url = new URL('/api/admin/login', base);
  if (url.origin !== base || FORBIDDEN.some((item) => url.toString().includes(item))) abort('login-target-refused');
  const response = await fetch(url, withSameOrigin({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ loginId: accounts[idKey], password: accounts[passwordKey], remember: false }),
    redirect: 'manual',
  }));
  const location = response.headers.get('location') ?? '';
  if (FORBIDDEN.some((item) => location.includes(item))) abort('redirect-to-production');
  await response.text();
  const setCookie = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie().join('; ')
    : (response.headers.get('set-cookie') ?? '');
  if (FORBIDDEN.some((item) => setCookie.includes(item))) abort('cookie-points-at-production');
  const cookie = setCookie.split(';').map((item) => item.trim()).find((item) => item.startsWith('eung_admin_session=')) ?? '';
  return { status: response.status, cookie, hasSession: Boolean(cookie) };
}

const open = [];
for (const path of ['/', '/admin/login', '/api/public/schedule']) open.push(await timed(path));

const owner = await login('OWNER_ID', 'OWNER_PASSWORD');
const field = await login('FIELD_ID', 'FIELD_PASSWORD');
if (!owner.cookie || owner.status !== 200) abort(`owner-login-failed:${owner.status}:session=${owner.hasSession}`);
const ownerHeaders = { cookie: owner.cookie };
const calls = [];
for (const path of ['/admin/personnel', '/admin/account', '/admin/billing', '/admin/daily', '/api/admin/staff', '/api/admin/personnel', '/api/admin/daily-shifts?counts=1', '/api/admin/billing']) {
  calls.push(await timed(path, { headers: ownerHeaders }));
}

const staffCall = calls.find((item) => item.path === '/api/admin/staff');
const staffBody = JSON.parse(staffCall?.text || '{}');
const first = staffBody.staff?.[0];
let update = { status: 'skipped' };
let deleted = { status: 'skipped' };
if (first) {
  const started = performance.now();
  const response = await timed(`/api/admin/staff/${first.id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: owner.cookie },
    body: JSON.stringify({
      action: 'update',
      displayName: first.displayName,
      accountId: first.accountId,
      password: '',
      accessLevel: first.accessLevel,
    }),
  });
  const updateBody = JSON.parse(response.text || '{}');
  update = { status: response.status, ms: Math.round(performance.now() - started), error: updateBody.error ?? '' };
  const remove = await timed(`/api/admin/staff/${first.id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: owner.cookie },
    body: JSON.stringify({ action: 'delete' }),
  });
  const removeBody = JSON.parse(remove.text || '{}');
  deleted = { status: remove.status, error: removeBody.error ?? '' };
  if (remove.status >= 200 && remove.status < 300) {
    const restore = await timed(`/api/admin/staff/${first.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: owner.cookie },
      body: JSON.stringify({ action: 'restore' }),
    });
    deleted.restored = restore.status;
  }
}

const blocked = await timed('/api/admin/staff', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie: field.cookie },
  body: JSON.stringify({ displayName: 'blocked', accountId: 'blockeduser', password: 'blockeduser1', accessLevel: 'admin' }),
});
const counts = JSON.parse(calls.find((item) => item.path.startsWith('/api/admin/daily-shifts'))?.text || '{}');
const billing = JSON.parse(calls.find((item) => item.path === '/api/admin/billing')?.text || '{}');
const paint = (billing.jobs ?? []).some((job) => job.siteName === '영양페인트' && job.settlementTotal === 1210000);
if (paint) abort('test-server-returned-production-settlement');

console.log(JSON.stringify({
  target: { base, pid: target.pid, liveHost: target.liveHost },
  open: open.map(({ path, status, ms }) => ({ path, status, ms })),
  ownerLogin: owner.status,
  fieldLogin: field.status,
  pages: calls.map(({ path, status, ms }) => ({ path, status, ms })),
  staffCount: staffBody.staff?.length ?? null,
  update,
  deleted,
  fieldCreateStatus: blocked.status,
  counts: { pending: counts.pending, older: counts.older, review: counts.review, total: counts.total, error: counts.error ?? '' },
  billingJobs: billing.jobs?.length ?? null,
  productionSettlementSeen: paint,
}, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
