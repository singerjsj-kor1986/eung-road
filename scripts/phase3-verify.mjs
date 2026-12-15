import fs from 'node:fs';
import { assertSafeTarget } from './phase3-check.mjs';

const base = 'http://127.0.0.1:3001';
const TEST_HOST = 'ngcahbztjtnaqmhyfqye.supabase.co';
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

const testEnv = envFile('C:/Users/singe/eung-road/.env.test');
const accounts = envFile('C:/Users/singe/eung-road/.env.test.accounts');
let testHost = 'invalid';
try { testHost = new URL(testEnv.SUPABASE_URL || '').host; } catch { testHost = 'invalid'; }
if (testHost !== TEST_HOST || testHost !== target.liveHost) abort('verify-refused-database');

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
}

async function login(id, password) {
  const response = await fetch(`${base}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ loginId: id, password, remember: false }),
    redirect: 'manual',
  });
  await response.text();
  const cookie = (response.headers.getSetCookie?.() ?? []).find((item) => item.startsWith('eung_admin_session='))?.split(';')[0] ?? '';
  return { status: response.status, cookie };
}

async function api(path, cookie, options = {}) {
  const headers = new Headers(options.headers ?? {});
  if (cookie) headers.set('cookie', cookie);
  const method = String(options.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') headers.set('Origin', base);
  const started = performance.now();
  const response = await fetch(`${base}${path}`, { ...options, headers, redirect: 'manual' });
  const text = await response.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return { status: response.status, ms: Math.round(performance.now() - started), body, text };
}

function line(kind, workItem, quantity, unitPrice, note) {
  return { kind, workItem, spec: '', unit: kind === 'lump' ? '식' : 'EA', quantity, unitPrice, note };
}

const owner = await login(accounts.OWNER_ID, accounts.OWNER_PASSWORD);
record('owner-login', owner.status === 200 && Boolean(owner.cookie), { status: owner.status, session: Boolean(owner.cookie) });
if (!owner.cookie) abort('owner-login-failed');

const timings = {};
for (const path of ['/', '/admin/login', '/api/public/schedule', '/admin/billing', '/admin/personnel', '/api/admin/billing', '/api/admin/daily-shifts?counts=1']) {
  const hit = await api(path, path.startsWith('/api/admin') || path.startsWith('/admin/') && path !== '/admin/login' ? owner.cookie : '');
  timings[path] = { status: hit.status, ms: hit.ms };
}

const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
const siteName = `phase3검증${stamp}`;
const created = await api('/api/admin/jobs', owner.cookie, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    siteName,
    clientName: '검증',
    workDate: '2026-12-15',
    endDate: '2026-12-15',
    region: '경상북도 고령군 대가야읍',
    addressDetail: '경상북도 고령군 대가야읍',
    status: 'closed',
    workItems: ['paint'],
    isPublic: false,
  }),
});
const jobId = created.body?.job?.id ?? '';
record('create-closed-job', created.status === 201 && Boolean(jobId), { status: created.status, error: created.body?.error ?? '' });
if (!jobId) abort('job-not-created');

async function save(state, lines, adjustment, reason, expectedUpdatedAt) {
  return api('/api/admin/billing', owner.cookie, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'settlement',
      jobId,
      state,
      vatMode: 'exclusive',
      memo: '검증 메모',
      adjustment,
      correctionReason: reason,
      expectedUpdatedAt,
      lines,
    }),
  });
}

async function detail() {
  return api(`/api/admin/billing?job=${jobId}`, owner.cookie);
}

const first = await save('confirmed', [
  line('billable', '도색', 1, 1926440, '본공사'),
  line('reference', '참고물량', 2.5, 80000, '합산안함'),
], -6440, '', '');
const firstDetail = await detail();
const money = firstDetail.body?.settlement ?? {};
record('truncation-total', first.status === 200 && money.supply === 1920000 && money.vat === 192000 && money.total === 2112000, {
  status: first.status,
  error: first.body?.error ?? '',
  supply: money.supply,
  vat: money.vat,
  total: money.total,
  adjustment: money.adjustment,
});
const referenceKept = (money.lines ?? []).some((item) => item.kind === 'reference' && item.note === '합산안함');
record('reference-not-in-total', referenceKept && money.total === 2112000, { referenceKept, total: money.total });

const decimalSave = await save('confirmed', [
  line('billable', '도색', 1, 1926440, '본공사'),
  line('reference', '참고물량', 2.5, 80000, '합산안함'),
  line('billable', '소수점', 1.225, 4000, '소수'),
], -6440, '소수점 추가', money.updatedAt);
const decimalDetail = await detail();
const decimalLine = (decimalDetail.body?.settlement?.lines ?? []).find((item) => item.workItem === '소수점');
record('decimal-quantity', decimalSave.status === 200 && decimalLine?.quantity === 1.225 && decimalLine?.amount === 4900 && decimalDetail.body?.settlement?.total === 2117390, {
  status: decimalSave.status,
  error: decimalSave.body?.error ?? '',
  quantity: decimalLine?.quantity ?? null,
  amount: decimalLine?.amount ?? null,
  total: decimalDetail.body?.settlement?.total ?? null,
});

const edited = await save('confirmed', [
  line('billable', '도색', 1, 1926440, '수정비고'),
  line('reference', '참고물량', 2.5, 80000, '합산안함'),
  line('billable', '소수점', 1.225, 4000, '소수'),
], -6440, '비고 수정', decimalDetail.body?.settlement?.updatedAt);
const eventsResponse = await fetch(`${testEnv.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/job_lifecycle_events?job_id=eq.${jobId}&select=action,before_amount,after_amount,reason,actor_name,created_at&order=created_at.asc`, {
  headers: { apikey: testEnv.SUPABASE_SECRET_KEY, Authorization: `Bearer ${testEnv.SUPABASE_SECRET_KEY}`, Accept: 'application/json' },
});
const events = eventsResponse.ok ? await eventsResponse.json() : [];
const correction = events.filter((item) => item.action === 'settlement_correction');
record('history-after-confirm', edited.status === 200 && correction.some((item) => item.reason === '비고 수정' && item.before_amount === 2117390 && item.after_amount === 2117390 && item.actor_name && item.created_at), {
  status: edited.status,
  error: edited.body?.error ?? '',
  corrections: correction.length,
});

const invoiced = await api('/api/admin/billing', owner.cookie, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'invoice', jobId, amount: 2117390, billedOn: '2026-12-15', dueOn: '2026-12-20', memo: '검증 청구' }),
});
const paid = await api('/api/admin/billing', owner.cookie, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'payment', jobId, amount: 2117390, paidOn: '2026-12-15', memo: '검증 입금', requestId: crypto.randomUUID() }),
});
const collected = await detail();
const beforeAdd = collected.body?.summary ?? {};
const current = collected.body?.settlement ?? {};
const added = await save('confirmed', [
  ...((current.lines ?? []).map((item) => line(item.kind, item.workItem, item.quantity, item.unitPrice, item.note))),
  line('billable', '추가시공', 1, 10000, '추가'),
], -6440, '추가 시공', current.updatedAt);
const afterAdd = await detail();
record('add-after-collected', invoiced.status === 200 && paid.status === 200 && beforeAdd.status === 'collected' && added.status === 200 && afterAdd.body?.summary?.status !== 'collected' && afterAdd.body?.summary?.unbilled === 11000 && (afterAdd.body?.payments ?? []).length === 1, {
  invoice: invoiced.status,
  payment: paid.status,
  before: beforeAdd.status,
  add: added.status,
  addError: added.body?.error ?? '',
  after: afterAdd.body?.summary?.status ?? '',
  unbilled: afterAdd.body?.summary?.unbilled ?? null,
  payments: (afterAdd.body?.payments ?? []).length,
});

const raceLines = (afterAdd.body?.settlement?.lines ?? []).map((item) => line(item.kind, item.workItem, item.quantity, item.unitPrice, item.note));
const raceAt = afterAdd.body?.settlement?.updatedAt ?? '';
const [left, right] = await Promise.all([
  save('confirmed', raceLines, -6440, '동시 저장 가', raceAt),
  save('confirmed', raceLines.map((item, index) => index === 0 ? { ...item, note: '동시' } : item), -6440, '동시 저장 나', raceAt),
]);
const statuses = [left.status, right.status].sort();
record('concurrent-save', statuses[0] === 200 && statuses[1] === 400 && [left.body?.error, right.body?.error].some((item) => String(item ?? '').includes('먼저 정산')), {
  statuses,
  errors: [left.body?.error ?? '', right.body?.error ?? ''].filter(Boolean),
});

async function legacy(lines, reason) {
  const response = await fetch(`${testEnv.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/save_job_settlement`, {
    method: 'POST',
    headers: {
      apikey: testEnv.SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${testEnv.SUPABASE_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_job_id: jobId,
      p_state: 'confirmed',
      p_vat_mode: 'exclusive',
      p_memo: '검증 메모',
      p_lines: lines,
      p_reason: reason,
      p_actor_name: '이전앱',
    }),
  });
  const text = await response.text();
  return { status: response.status, error: text.includes('settlement_conflict') ? 'conflict' : text.slice(0, 180) };
}

const fresh = await detail();
const legacyLines = (fresh.body?.settlement?.lines ?? []).map((item) => ({
  work_item: item.workItem,
  spec: '',
  unit: item.unit,
  quantity: item.quantity,
  unit_price: item.unitPrice,
}));
const signature = (body) => `${(body?.settlement?.lines ?? []).map((item) => `${item.workItem}:${item.kind}:${item.note}:${item.quantity}`).join('|')}|${body?.settlement?.adjustment ?? ''}`;
const beforeLegacy = signature(fresh.body);
const reordered = [legacyLines[legacyLines.length - 1], ...legacyLines.slice(0, -1)].filter(Boolean);
const removed = legacyLines.slice(1);
const reorderCall = await legacy(reordered, '이전앱 순서');
const reorderDetail = await detail();
record('legacy-reorder-blocked', reorderCall.error.includes('settlement_legacy') && signature(reorderDetail.body) === beforeLegacy, {
  status: reorderCall.status,
  error: reorderCall.error,
});
const deleteCall = await legacy(removed, '이전앱 삭제');
const deleteDetail = await detail();
record('legacy-delete-blocked', deleteCall.error.includes('settlement_legacy') && signature(deleteDetail.body) === beforeLegacy, {
  status: deleteCall.status,
  error: deleteCall.error,
});

const twinLines = (deleteDetail.body?.settlement?.lines ?? []).map((item) => line(item.kind, item.workItem, item.quantity, item.unitPrice, item.note));
const twinSave = await save('confirmed', [
  ...twinLines,
  line('billable', '동일행', 3, 5000, '비고가'),
  line('reference', '동일행', 3, 5000, '비고나'),
], -6440, '동일 내용 다른 비고', deleteDetail.body?.settlement?.updatedAt ?? '');
const twinDetail = await detail();
const twins = (twinDetail.body?.settlement?.lines ?? []).filter((item) => item.workItem === '동일행');
record('identical-rows-kept-apart', twinSave.status === 200 && twins.length === 2 && twins[0]?.kind === 'billable' && twins[0]?.note === '비고가' && twins[1]?.kind === 'reference' && twins[1]?.note === '비고나', {
  status: twinSave.status,
  error: twinSave.body?.error ?? '',
  twins: twins.map((item) => `${item.kind}:${item.note}`),
});
const twinSignature = signature(twinDetail.body);
const swapped = (twinDetail.body?.settlement?.lines ?? []).map((item) => ({
  work_item: item.workItem,
  spec: '',
  unit: item.unit,
  quantity: item.quantity,
  unit_price: item.unitPrice,
}));
const firstTwin = swapped.findIndex((item) => item.work_item === '동일행');
const secondTwin = swapped.findIndex((item, index) => item.work_item === '동일행' && index !== firstTwin);
if (firstTwin >= 0 && secondTwin >= 0) {
  const moved = swapped[firstTwin];
  swapped[firstTwin] = swapped[secondTwin];
  swapped[secondTwin] = moved;
}
const swapCall = await legacy(swapped, '동일행 순서');
const swapDetail = await detail();
record('identical-rows-legacy-blocked', swapCall.error.includes('settlement_legacy') && signature(swapDetail.body) === twinSignature, {
  status: swapCall.status,
  error: swapCall.error,
});
const editedLines = (swapDetail.body?.settlement?.lines ?? []).map((item) => line(item.kind, item.workItem, item.quantity, item.unitPrice, item.workItem === '동일행' && item.note === '비고가' ? '비고다' : item.note));
const paymentsBefore = (swapDetail.body?.payments ?? []).length;
const invoiceBefore = swapDetail.body?.invoice?.amount ?? null;
const editedTwin = await save('confirmed', editedLines, -6440, '동일행 비고 수정', swapDetail.body?.settlement?.updatedAt ?? '');
const editedDetail = await detail();
const editedTwins = (editedDetail.body?.settlement?.lines ?? []).filter((item) => item.workItem === '동일행');
const historyResponse = await fetch(`${testEnv.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/job_lifecycle_events?job_id=eq.${jobId}&select=action,reason&order=created_at.asc`, {
  headers: { apikey: testEnv.SUPABASE_SECRET_KEY, Authorization: `Bearer ${testEnv.SUPABASE_SECRET_KEY}`, Accept: 'application/json' },
});
const history = historyResponse.ok ? await historyResponse.json() : [];
record('new-screen-edit-keeps-billing', editedTwin.status === 200 && editedTwins[0]?.note === '비고다' && editedTwins[1]?.note === '비고나' && editedTwins[1]?.kind === 'reference' && (editedDetail.body?.payments ?? []).length === paymentsBefore && editedDetail.body?.invoice?.amount === invoiceBefore && history.some((item) => item.reason === '비고 수정') && history.some((item) => item.reason === '동일행 비고 수정'), {
  status: editedTwin.status,
  error: editedTwin.body?.error ?? '',
  notes: editedTwins.map((item) => `${item.kind}:${item.note}`),
  payments: (editedDetail.body?.payments ?? []).length,
  invoice: editedDetail.body?.invoice?.amount ?? null,
});

const suffix = Math.random().toString(36).slice(2, 8);
const accountId = `p3${suffix}`.slice(0, 12);
const password = `Verify${suffix}9`;
const staff = await api('/api/admin/staff', owner.cookie, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ displayName: '검증직원', accountId, password, accessLevel: 'staff' }),
});
const staffId = staff.body?.staff?.id ?? '';
const renamed = await api(`/api/admin/staff/${staffId}`, owner.cookie, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'update', displayName: '검증직원수정', accountId, password: '', accessLevel: 'staff' }),
});
const staffLogin = await login(accountId, password);
const removedStaff = await api(`/api/admin/staff/${staffId}`, owner.cookie, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'delete' }),
});
const blocked = await api('/api/admin/session', staffLogin.cookie);
const restored = await api(`/api/admin/staff/${staffId}`, owner.cookie, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'restore' }),
});
const oldSession = await api('/api/admin/session', staffLogin.cookie);
const newLogin = await login(accountId, password);
const cleanup = await api(`/api/admin/staff/${staffId}`, owner.cookie, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'delete' }),
});
record('staff-edit-delete-restore', staff.status === 201 && renamed.status === 200 && staffLogin.status === 200 && removedStaff.status === 200 && blocked.status === 401 && restored.status === 200 && oldSession.status === 401 && newLogin.status === 200 && cleanup.status === 200, {
  create: staff.status,
  createError: staff.body?.error ?? '',
  rename: renamed.status,
  login: staffLogin.status,
  delete: removedStaff.status,
  deleteError: removedStaff.body?.error ?? '',
  sessionAfterDelete: blocked.status,
  restore: restored.status,
  oldSessionAfterRestore: oldSession.status,
  loginAfterRestore: newLogin.status,
  cleanup: cleanup.status,
});

const beforeCounts = await api('/api/admin/daily-shifts?counts=1', owner.cookie);
const queue = await api('/api/admin/daily-shifts?queue=1&month=2026-12', owner.cookie);
const pending = (queue.body?.shifts ?? []).find((item) => item.status === 'pending');
let approved = { status: 'skipped' };
if (pending) {
  approved = await api('/api/admin/daily-shifts', owner.cookie, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'approve', shiftId: pending.id, updatedAt: pending.updatedAt }),
  });
}
const afterCounts = await api('/api/admin/daily-shifts?counts=1', owner.cookie);
record('approval-count', beforeCounts.status === 200 && afterCounts.status === 200 && (!pending || (approved.status === 200 && afterCounts.body.total === beforeCounts.body.total - 1)), {
  before: beforeCounts.body?.total ?? null,
  after: afterCounts.body?.total ?? null,
  approved: approved.status,
  parts: { pending: beforeCounts.body?.pending, older: beforeCounts.body?.older, review: beforeCounts.body?.review },
});
const month = await api('/api/admin/daily-shifts?month=2026-12', owner.cookie);
record('month-summary', month.status === 200 && month.body?.summary && Number.isInteger(month.body.summary.confirmedDays), {
  status: month.status,
  confirmedDays: month.body?.summary?.confirmedDays ?? null,
  approved: month.body?.summary?.approved ?? null,
  pending: month.body?.summary?.pending ?? null,
});

console.log(JSON.stringify({ target: { pid: target.pid, liveHost: target.liveHost }, siteName, timings, results }, null, 2));
