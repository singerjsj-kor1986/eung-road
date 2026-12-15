import { AdminActor } from './actor';
import { canEncryptDailyData, decryptAccountNumber, encryptAccountNumber } from './dailyCrypto';
import {
  attentionLabels,
  approvalAllowed,
  cleanDistance,
  cleanGps,
  collectReviewFlags,
  decideClock,
  elapsedMs,
  formatElapsed,
  formatKoreaTime,
  haversineMeters,
  koreaDateKey,
  locationFromClient,
  managerEditResult,
  maskAccount,
  ShiftStatus,
  statusAfterClose,
  summarizeMonth,
  type LocationResult,
  type MonthSummary,
} from './dailyRules';
import { reservedOwnerAccountId } from './ownerAccount';
import { getSupabaseServerKey, isFieldDatabaseConfigured } from './repository';
import { AdminSession, ownerLoginId } from './session';
import {
  hashPassword,
  normalizeAccountId,
  normalizeDisplayName,
  normalizePassword,
  verifyPassword,
} from './staffPolicy';
import { formatKoreanPhone } from './phone';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-\d{2}$/;
const SQL_HINT = '일용직 저장소가 없습니다. Supabase SQL Editor에서 supabase/daily-workers.sql 을 실행하세요. 기존 데이터는 바꾸지 않습니다.';
const WORKER_COLUMNS = 'id,account_id,display_name,status,session_version,phone,address,bank_name,account_holder,account_last4,created_at,disabled_at';

export class DailyStoreError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type DailyLoginResult =
  | { ok: true; staffId: string; accountId: string; name: string; sessionVersion: number }
  | { ok: false; inactive: boolean; found: boolean };

interface WorkerRow {
  id: string;
  account_id: string;
  display_name: string;
  status: 'active' | 'disabled';
  session_version: number;
  password_hash?: string;
  phone: string;
  address: string;
  bank_name: string;
  account_holder: string;
  account_cipher?: string;
  account_last4: string;
  created_at: string;
  disabled_at: string | null;
}

interface ShiftRow {
  id: string;
  worker_id: string;
  job_id: string | null;
  job_label: string;
  work_date: string;
  clock_in_at: string;
  clock_out_at: string | null;
  original_clock_in_at: string;
  original_clock_out_at: string | null;
  clock_in_lat: number | null;
  clock_in_lng: number | null;
  clock_in_accuracy_m: number | null;
  clock_in_location: LocationResult;
  clock_in_distance_m: number | null;
  clock_out_lat: number | null;
  clock_out_lng: number | null;
  clock_out_accuracy_m: number | null;
  clock_out_location: LocationResult | null;
  clock_out_distance_m: number | null;
  status: ShiftStatus;
  review_reasons: string;
  rejection_reason: string;
  approved_by: string;
  approved_at: string | null;
  updated_at: string;
}

export interface WorkerView {
  id: string;
  accountId: string;
  displayName: string;
  status: 'active' | 'disabled';
  phone: string;
  address: string;
  bankName: string;
  accountHolder: string;
  accountMask: string;
  confirmedDays: number;
}

export interface ShiftView {
  id: string;
  workerId: string;
  workerName: string;
  workDate: string;
  jobId: string | null;
  jobLabel: string;
  siteIds: string[];
  clockInAt: string;
  clockOutAt: string | null;
  originalClockInAt: string;
  originalClockOutAt: string | null;
  clockInLocation: LocationResult;
  clockOutLocation: LocationResult | null;
  clockInAccuracy: number | null;
  clockOutAccuracy: number | null;
  clockInLat: number | null;
  clockInLng: number | null;
  clockOutLat: number | null;
  clockOutLng: number | null;
  status: ShiftStatus;
  reviewReasons: string;
  attention: string[];
  rejectionReason: string;
  approvedBy: string;
  approvedAt: string | null;
  elapsedLabel: string;
  updatedAt: string;
  paidTime: false;
}

export interface ShiftEventView {
  id: string;
  actorAccountId: string;
  actorRole: string;
  action: string;
  beforeRecord: string;
  afterRecord: string;
  reason: string;
  createdAt: string;
}

let dummyPasswordHash: Promise<string> | null = null;

function assertUuid(value: string, label: string) {
  if (!UUID.test(value)) throw new DailyStoreError(`${label}가 올바르지 않습니다.`, 400);
}

function assertConfigured() {
  if (!isFieldDatabaseConfigured()) throw new DailyStoreError(SQL_HINT, 503);
}

async function dailyRest(path: string, init: RequestInit = {}): Promise<Response> {
  assertConfigured();
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(`${base}/rest/v1/${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = await response.text();
    if (body.includes('daily_workers_account_id')) throw new DailyStoreError('이미 사용 중인 아이디입니다.', 409);
    if (body.includes('daily_shifts_worker_day') || body.includes('daily_shifts_open')) {
      throw new DailyStoreError('같은 근무의 출퇴근이 이미 기록되어 있습니다.', 409);
    }
    if (body.includes('daily_shift_conflict')) {
      throw new DailyStoreError('다른 관리자가 먼저 처리했습니다. 다시 조회한 뒤 처리하세요.', 409);
    }
    if (body.includes('original_clock_locked')) {
      throw new DailyStoreError('최초 출퇴근 시각은 바꿀 수 없습니다.', 400);
    }
    if (body.includes('approved_shift_incomplete') || body.includes('daily_shifts_approved_check')) {
      throw new DailyStoreError('퇴근시간, 승인자, 승인 시각이 없으면 승인 완료로 저장할 수 없습니다.', 400);
    }
    if (body.includes('daily_shift_reason')) throw new DailyStoreError('사유를 입력하세요.', 400);
    if (body.includes('daily_shift_work_date') || body.includes('daily_shifts_work_date_check')) {
      throw new DailyStoreError('근무일은 확정된 출근 시각의 한국 날짜와 같아야 합니다.', 400);
    }
    if (body.includes('42501') || body.includes('permission denied')) {
      throw new DailyStoreError('추가 현장 연결을 저장하지 못했습니다. 최신 personnel.sql을 테스트 데이터베이스에 적용하세요.', 503);
    }
    if (body.includes('23505')) throw new DailyStoreError('이미 있는 기록입니다.', 409);
    if (body.includes('PGRST202') || body.includes('PGRST205') || body.includes('42P01') || body.includes('42703') || body.includes('does not exist')) {
      throw new DailyStoreError(SQL_HINT, 503);
    }
    throw new DailyStoreError('일용직 정보를 처리하지 못했습니다.', 500);
  }
  return response;
}

async function rejectPassword(password: string): Promise<void> {
  dummyPasswordHash ??= hashPassword('not-a-real-daily-password');
  await verifyPassword(password, await dummyPasswordHash);
}

export async function dailyAccountTaken(accountId: string): Promise<boolean> {
  try {
    const response = await dailyRest(
      `daily_workers?account_id=eq.${encodeURIComponent(accountId)}&select=id&limit=1`,
      { headers: { Accept: 'application/json' } },
    );
    const rows = (await response.json()) as { id: string }[];
    return rows.length > 0;
  } catch (error) {
    if (error instanceof DailyStoreError && error.status === 503) return false;
    throw error;
  }
}

export async function staffAccountExists(accountId: string): Promise<boolean> {
  assertConfigured();
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(
    `${base}/rest/v1/staff_accounts?account_id=eq.${encodeURIComponent(accountId)}&select=id&limit=1`,
    { cache: 'no-store', headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' } },
  );
  if (!response.ok) throw new DailyStoreError('직원 아이디와 겹치는지 확인하지 못했습니다.', 503);
  const rows = (await response.json()) as { id: string }[];
  return rows.length > 0;
}

async function assertAccountFree(accountId: string) {
  const migratedOwnerId = (await reservedOwnerAccountId(ownerLoginId())).trim().toLowerCase();
  const envOwnerId = ownerLoginId().trim().toLowerCase();
  if ((migratedOwnerId && accountId === migratedOwnerId) || (envOwnerId && accountId === envOwnerId)) {
    throw new DailyStoreError('대표 아이디와 같은 아이디는 사용할 수 없습니다.', 400);
  }
  if (await staffAccountExists(accountId)) throw new DailyStoreError('직원 아이디와 같은 아이디는 사용할 수 없습니다.', 400);
}

function toWorker(row: WorkerRow, confirmedDays = 0): WorkerView {
  return {
    id: row.id,
    accountId: row.account_id,
    displayName: row.display_name,
    status: row.status,
    phone: row.phone,
    address: row.address,
    bankName: row.bank_name,
    accountHolder: row.account_holder,
    accountMask: maskAccount(row.account_last4),
    confirmedDays,
  };
}

function monthBounds(month: string): { start: string; end: string } {
  const [year, mon] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` };
}

function farthestDistance(row: ShiftRow): number | null {
  const values = [cleanDistance(row.clock_in_distance_m), cleanDistance(row.clock_out_distance_m)]
    .filter((value): value is number => value != null);
  return values.length ? Math.max(...values) : null;
}

function toShift(row: ShiftRow, workerName: string, now: Date, includeGps: boolean, sites: { jobId: string; jobLabel: string }[] = []): ShiftView {
  const siteIds = [...new Set([row.job_id, ...sites.map((site) => site.jobId)].filter((id): id is string => Boolean(id)))];
  const labels = [...new Set([...row.job_label.split(' · '), ...sites.map((site) => site.jobLabel)].map((label) => label.trim()).filter(Boolean))];
  const elapsed = elapsedMs(row.clock_in_at, row.clock_out_at);
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName,
    workDate: row.work_date,
    jobId: row.job_id,
    jobLabel: labels.join(' · ') || row.job_label,
    siteIds,
    clockInAt: row.clock_in_at,
    clockOutAt: row.clock_out_at,
    originalClockInAt: row.original_clock_in_at,
    originalClockOutAt: row.original_clock_out_at,
    clockInLocation: row.clock_in_location,
    clockOutLocation: row.clock_out_location,
    clockInAccuracy: includeGps ? row.clock_in_accuracy_m : null,
    clockOutAccuracy: includeGps ? row.clock_out_accuracy_m : null,
    clockInLat: includeGps ? row.clock_in_lat : null,
    clockInLng: includeGps ? row.clock_in_lng : null,
    clockOutLat: includeGps ? row.clock_out_lat : null,
    clockOutLng: includeGps ? row.clock_out_lng : null,
    status: row.status,
    reviewReasons: row.review_reasons,
    attention: attentionLabels({
      stored: row.review_reasons,
      status: row.status,
      workDate: row.work_date,
      clockInAt: row.clock_in_at,
      clockOutAt: row.clock_out_at,
      now,
      clockInLocation: row.clock_in_location,
      clockOutLocation: row.clock_out_location,
      clockInAccuracy: row.clock_in_accuracy_m,
      clockOutAccuracy: row.clock_out_accuracy_m,
      distanceM: farthestDistance(row),
    }),
    rejectionReason: row.rejection_reason,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    elapsedLabel: formatElapsed(elapsed),
    updatedAt: row.updated_at,
    paidTime: false,
  };
}

async function readWorker(filter: string, withPassword = false, withCipher = false): Promise<WorkerRow | null> {
  const extra = `${withPassword ? ',password_hash' : ''}${withCipher ? ',account_cipher' : ''}`;
  const response = await dailyRest(`daily_workers?${filter}&select=${WORKER_COLUMNS}${extra}&limit=1`, {
    headers: { Accept: 'application/json' },
  });
  const rows = (await response.json()) as WorkerRow[];
  return rows[0] ?? null;
}

async function readShift(id: string): Promise<ShiftRow | null> {
  assertUuid(id, '근무');
  const response = await dailyRest(`daily_shifts?id=eq.${id}&select=*&limit=1`, {
    headers: { Accept: 'application/json' },
  });
  const rows = (await response.json()) as ShiftRow[];
  return rows[0] ?? null;
}

async function workerNames(ids: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (ids.length === 0) return map;
  const unique = [...new Set(ids)];
  const response = await dailyRest(
    `daily_workers?id=in.(${unique.join(',')})&select=id,display_name`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await response.json()) as { id: string; display_name: string }[];
  rows.forEach((row) => map.set(row.id, row.display_name));
  return map;
}

async function loadShiftSites(shiftIds: string[]): Promise<Map<string, { jobId: string; jobLabel: string }[]>> {
  const ids = [...new Set(shiftIds.filter((id) => UUID.test(id)))];
  const grouped = new Map<string, { jobId: string; jobLabel: string }[]>();
  if (ids.length === 0) return grouped;
  const response = await dailyRest(
    `daily_shift_sites?shift_id=in.(${ids.join(',')})&select=shift_id,job_id,job_label&order=created_at.asc`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await response.json()) as { shift_id: string; job_id: string | null; job_label: string }[];
  rows.forEach((row) => {
    if (!row.job_id) return;
    const list = grouped.get(row.shift_id) ?? [];
    if (!list.some((item) => item.jobId === row.job_id)) list.push({ jobId: row.job_id, jobLabel: row.job_label });
    grouped.set(row.shift_id, list);
  });
  return grouped;
}

async function replaceShiftSites(shiftId: string, sites: { id: string; name: string }[]): Promise<void> {
  const existing = await dailyRest(
    `daily_shift_sites?shift_id=eq.${shiftId}&select=id,job_id`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await existing.json()) as { id: string; job_id: string | null }[];
  const wanted = new Set(sites.map((site) => site.id));
  const remove = rows.filter((row) => !row.job_id || !wanted.has(row.job_id)).map((row) => row.id);
  if (remove.length > 0) {
    await dailyRest(`daily_shift_sites?id=in.(${remove.join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  }
  const present = new Set(rows.map((row) => row.job_id).filter((id): id is string => Boolean(id)));
  const missing = sites.filter((site) => !present.has(site.id));
  if (missing.length === 0) return;
  await dailyRest('daily_shift_sites', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(missing.map((site) => ({ shift_id: shiftId, job_id: site.id, job_label: site.name.slice(0, 80) }))),
  });
}

async function jobPoint(jobId: string | null): Promise<{ id: string; name: string; lat: number | null; lng: number | null } | null> {
  if (!jobId) return null;
  assertUuid(jobId, '현장');
  assertConfigured();
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(
    `${base}/rest/v1/field_jobs?id=eq.${jobId}&select=id,site_name,latitude,longitude&limit=1`,
    { cache: 'no-store', headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' } },
  );
  if (!response.ok) throw new DailyStoreError('연결할 현장을 확인하지 못했습니다.', 503);
  const rows = (await response.json()) as { id: string; site_name: string; latitude: number | null; longitude: number | null }[];
  if (!rows[0]) return null;
  return { id: rows[0].id, name: rows[0].site_name, lat: rows[0].latitude, lng: rows[0].longitude };
}

function distanceToJob(lat: number | null, lng: number | null, job: { lat: number | null; lng: number | null } | null): number | null {
  if (!job || job.lat == null || job.lng == null || lat == null || lng == null) return null;
  return cleanDistance(haversineMeters(lat, lng, job.lat, job.lng));
}


function accountFields(accountNumber: string): { account_cipher: string; account_last4: string } {
  const digits = accountNumber.replace(/\D/g, '');
  if (!digits) return { account_cipher: '', account_last4: '' };
  if (!/^\d{6,20}$/.test(digits)) throw new DailyStoreError('계좌번호는 숫자 6~20자로 입력하세요.', 400);
  if (!canEncryptDailyData()) {
    throw new DailyStoreError('계좌번호를 저장하려면 서버 환경변수 DAILY_WORKER_DATA_KEY를 설정하세요. 평문으로는 저장하지 않습니다.', 503);
  }
  return { account_cipher: encryptAccountNumber(digits), account_last4: digits.slice(-4) };
}

function cleanText(value: string, max: number, label: string): string {
  const text = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (text.length > max || /[\u0000-\u001f]/.test(text)) throw new DailyStoreError(`${label}은 ${max}자 이내로 입력하세요.`, 400);
  return text;
}

function phoneOf(value: string): string {
  const formatted = formatKoreanPhone(value);
  if (formatted && !/^[0-9+\-\s]{8,20}$/.test(formatted)) throw new DailyStoreError('전화번호 형식을 확인하세요.', 400);
  return formatted;
}

export async function loadDailyActor(session: AdminSession): Promise<AdminActor | null> {
  if (session.role !== 'daily' || !session.staffId || session.sessionVersion === null || !session.accountId) return null;
  const row = await readWorker(`id=eq.${session.staffId}`);
  if (!row || row.status !== 'active' || row.session_version !== session.sessionVersion) return null;
  if (row.account_id !== session.accountId) return null;
  return { role: 'daily', name: row.display_name, email: null, staffId: row.id, accountId: row.account_id };
}

export async function authenticateDaily(loginId: string, password: string): Promise<DailyLoginResult> {
  let accountId = '';
  try {
    accountId = normalizeAccountId(loginId);
  } catch {
    await rejectPassword(password);
    return { ok: false, inactive: false, found: false };
  }
  const row = await readWorker(`account_id=eq.${encodeURIComponent(accountId)}`, true);
  let candidate = password;
  try {
    candidate = normalizePassword(password);
  } catch {
    await rejectPassword(password);
    return { ok: false, inactive: false, found: false };
  }
  const matched = row?.password_hash ? await verifyPassword(candidate, row.password_hash) : false;
  if (!row?.password_hash || !matched) {
    if (!row?.password_hash) await rejectPassword(password);
    return { ok: false, inactive: false, found: Boolean(row) };
  }
  if (row.status !== 'active') return { ok: false, inactive: true, found: true };
  return { ok: true, staffId: row.id, accountId: row.account_id, name: row.display_name, sessionVersion: row.session_version };
}

export async function changeOwnDailyPassword(workerId: string, currentPassword: string, newPassword: string, confirmPassword: string): Promise<void> {
  assertUuid(workerId, '계정');
  if (newPassword !== confirmPassword) throw new DailyStoreError('새 비밀번호 확인이 일치하지 않습니다.', 400);
  const current = await readWorker(`id=eq.${workerId}`, true);
  if (!current?.password_hash) throw new DailyStoreError('계정을 찾지 못했습니다.', 404);
  const currentSecret = normalizePassword(currentPassword);
  const nextSecret = normalizePassword(newPassword);
  if (!await verifyPassword(currentSecret, current.password_hash)) throw new DailyStoreError('현재 비밀번호가 올바르지 않습니다.', 401);
  if (await verifyPassword(nextSecret, current.password_hash)) throw new DailyStoreError('새 비밀번호는 현재 비밀번호와 달라야 합니다.', 400);
  await dailyRest(`daily_workers?id=eq.${workerId}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      password_hash: await hashPassword(nextSecret),
      session_version: current.session_version + 1,
      updated_at: new Date().toISOString(),
    }),
  });
}

function rejectResidentPayload(body: object) {
  if ('residentNumber' in body && String((body as { residentNumber?: unknown }).residentNumber ?? '').trim()) {
    throw new DailyStoreError('주민등록번호는 법적 처리 근거를 확인하기 전까지 저장하지 않습니다.', 400);
  }
}

export async function listDailyWorkers(month: string): Promise<WorkerView[]> {
  if (!MONTH.test(month)) throw new DailyStoreError('월 선택이 올바르지 않습니다.', 400);
  const response = await dailyRest('daily_workers?select=' + WORKER_COLUMNS + '&order=display_name.asc', {
    headers: { Accept: 'application/json' },
  });
  const workers = (await response.json()) as WorkerRow[];
  const bounds = monthBounds(month);
  const shifts = await dailyRest(
    `daily_shifts?work_date=gte.${bounds.start}&work_date=lte.${bounds.end}&status=eq.approved&select=worker_id,work_date`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await shifts.json()) as { worker_id: string; work_date: string }[];
  const days = new Map<string, Set<string>>();
  rows.forEach((row) => {
    const set = days.get(row.worker_id) ?? new Set<string>();
    set.add(row.work_date);
    days.set(row.worker_id, set);
  });
  return workers.map((row) => toWorker(row, days.get(row.id)?.size ?? 0));
}

export async function createDailyWorker(input: {
  displayName: string;
  accountId: string;
  password: string;
  phone: string;
  address: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  active: boolean;
  residentNumber?: string;
}): Promise<WorkerView> {
  rejectResidentPayload(input);
  const name = normalizeDisplayName(input.displayName);
  const accountId = normalizeAccountId(input.accountId);
  await assertAccountFree(accountId);
  const secret = normalizePassword(input.password);
  const account = accountFields(input.accountNumber);
  const response = await dailyRest('daily_workers', {
    method: 'POST',
    headers: { Prefer: 'return=representation', Accept: 'application/json' },
    body: JSON.stringify({
      account_id: accountId,
      display_name: name,
      password_hash: await hashPassword(secret),
      status: input.active ? 'active' : 'disabled',
      session_version: 1,
      phone: phoneOf(input.phone),
      address: cleanText(input.address, 200, '주소'),
      bank_name: cleanText(input.bankName, 40, '은행명'),
      account_holder: cleanText(input.accountHolder, 40, '예금주'),
      ...account,
      disabled_at: input.active ? null : new Date().toISOString(),
    }),
  });
  const rows = (await response.json()) as WorkerRow[];
  return toWorker(rows[0]);
}

export async function updateDailyWorker(id: string, input: {
  displayName: string;
  accountId: string;
  password?: string;
  phone: string;
  address: string;
  bankName: string;
  accountNumber?: string;
  accountHolder: string;
  residentNumber?: string;
}): Promise<WorkerView> {
  rejectResidentPayload(input);
  assertUuid(id, '계정');
  const current = await readWorker(`id=eq.${id}`);
  if (!current) throw new DailyStoreError('일용직 계정을 찾지 못했습니다.', 404);
  const accountId = normalizeAccountId(input.accountId);
  if (accountId !== current.account_id) await assertAccountFree(accountId);
  const values: Record<string, unknown> = {
    display_name: normalizeDisplayName(input.displayName),
    account_id: accountId,
    phone: phoneOf(input.phone),
    address: cleanText(input.address, 200, '주소'),
    bank_name: cleanText(input.bankName, 40, '은행명'),
    account_holder: cleanText(input.accountHolder, 40, '예금주'),
    updated_at: new Date().toISOString(),
  };
  if (input.password) {
    values.password_hash = await hashPassword(normalizePassword(input.password));
    values.session_version = current.session_version + 1;
  }
  if (accountId !== current.account_id) values.session_version = current.session_version + 1;
  if (input.accountNumber != null && input.accountNumber.trim()) Object.assign(values, accountFields(input.accountNumber));
  const response = await dailyRest(`daily_workers?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation', Accept: 'application/json' },
    body: JSON.stringify(values),
  });
  const rows = (await response.json()) as WorkerRow[];
  return toWorker(rows[0]);
}

export async function setDailyWorkerActive(id: string, active: boolean): Promise<WorkerView> {
  assertUuid(id, '계정');
  const current = await readWorker(`id=eq.${id}`);
  if (!current) throw new DailyStoreError('일용직 계정을 찾지 못했습니다.', 404);
  const response = await dailyRest(`daily_workers?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation', Accept: 'application/json' },
    body: JSON.stringify({
      status: active ? 'active' : 'disabled',
      disabled_at: active ? null : new Date().toISOString(),
      session_version: current.session_version + 1,
      updated_at: new Date().toISOString(),
    }),
  });
  const rows = (await response.json()) as WorkerRow[];
  return toWorker(rows[0]);
}

export async function revealAccountNumber(workerId: string, actor: AdminActor, purpose: string): Promise<string> {
  assertUuid(workerId, '계정');
  const text = cleanText(purpose, 80, '조회 목적');
  if (text.length < 2) throw new DailyStoreError('조회 목적을 입력하세요.', 400);
  if (!actor.accountId || (actor.role !== 'owner' && actor.role !== 'bookkeeper')) {
    throw new DailyStoreError('계좌번호는 대표 또는 경리만 볼 수 있습니다.', 403);
  }
  const row = await readWorker(`id=eq.${workerId}`, false, true);
  if (!row) throw new DailyStoreError('일용직 계정을 찾지 못했습니다.', 404);
  if (!row.account_cipher) throw new DailyStoreError('저장된 계좌번호가 없습니다.', 404);
  await dailyRest('daily_privacy_views', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      worker_id: workerId,
      actor_account_id: actor.accountId,
      actor_role: actor.role,
      purpose: text,
    }),
  });
  return decryptAccountNumber(row.account_cipher);
}

async function openShift(workerId: string): Promise<ShiftRow | null> {
  const response = await dailyRest(
    `daily_shifts?worker_id=eq.${workerId}&clock_out_at=is.null&status=eq.working&select=*&limit=1`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await response.json()) as ShiftRow[];
  return rows[0] ?? null;
}

async function shiftOnDate(workerId: string, workDate: string): Promise<ShiftRow | null> {
  const response = await dailyRest(
    `daily_shifts?worker_id=eq.${workerId}&work_date=eq.${workDate}&select=*&limit=1`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await response.json()) as ShiftRow[];
  return rows[0] ?? null;
}

function readPunch(body: {
  latitude?: unknown;
  longitude?: unknown;
  accuracy?: unknown;
  location?: unknown;
}) {
  const gps = cleanGps(body.latitude, body.longitude, body.accuracy);
  const location = locationFromClient(body.location, gps);
  if (location !== 'ok') return { latitude: null, longitude: null, accuracy: null, location };
  return { ...gps, location };
}

export async function clockDaily(workerId: string, action: 'in' | 'out', body: {
  latitude?: unknown;
  longitude?: unknown;
  accuracy?: unknown;
  location?: unknown;
}): Promise<ShiftView> {
  assertUuid(workerId, '계정');
  const worker = await readWorker(`id=eq.${workerId}`);
  if (!worker || worker.status !== 'active') throw new DailyStoreError('사용 중인 일용직 계정이 아닙니다.', 403);
  const now = new Date();
  const today = koreaDateKey(now);
  const open = await openShift(workerId);
  const todayRow = await shiftOnDate(workerId, today);
  const decision = decideClock({ hasOpen: Boolean(open), closedToday: Boolean(todayRow?.clock_out_at), action });
  if (decision === 'already-in') throw new DailyStoreError('이미 출근했습니다. 퇴근 체크만 할 수 있습니다.', 409);
  if (decision === 'already-done') throw new DailyStoreError('오늘은 출퇴근 체크를 마쳤습니다.', 409);
  if (decision === 'need-in') throw new DailyStoreError('출근 전이므로 퇴근 체크를 할 수 없습니다.', 409);
  const punch = readPunch(body);
  if (decision === 'in') {
    const response = await dailyRest('daily_shifts', {
      method: 'POST',
      headers: { Prefer: 'return=representation', Accept: 'application/json' },
      body: JSON.stringify({
        worker_id: workerId,
        work_date: today,
        clock_in_at: now.toISOString(),
        original_clock_in_at: now.toISOString(),
        updated_at: now.toISOString(),
        clock_in_lat: punch.latitude,
        clock_in_lng: punch.longitude,
        clock_in_accuracy_m: punch.accuracy,
        clock_in_location: punch.location,
        status: 'working',
      }),
    });
    const rows = (await response.json()) as ShiftRow[];
    return toShift(rows[0], worker.display_name, now, false);
  }
  const current = open;
  if (!current) throw new DailyStoreError('출근 기록이 없습니다.', 409);
  const job = await jobPoint(current.job_id);
  const outDistance = distanceToJob(punch.latitude, punch.longitude, job);
  const inDistance = current.clock_in_distance_m ?? distanceToJob(current.clock_in_lat, current.clock_in_lng, job);
  const elapsed = elapsedMs(current.clock_in_at, now.toISOString());
  const flags = collectReviewFlags({
    clockInLocation: current.clock_in_location,
    clockOutLocation: punch.location,
    clockInAccuracy: current.clock_in_accuracy_m,
    clockOutAccuracy: punch.accuracy,
    distanceM: farthestDistance({ ...current, clock_in_distance_m: inDistance, clock_out_distance_m: outDistance } as ShiftRow),
    elapsed,
    missingOut: false,
  });
  const response = await dailyRest(
    `daily_shifts?id=eq.${current.id}&clock_out_at=is.null&status=eq.working&updated_at=eq.${encodeURIComponent(current.updated_at)}`,
    {
    method: 'PATCH',
    headers: { Prefer: 'return=representation', Accept: 'application/json' },
    body: JSON.stringify({
      clock_out_at: now.toISOString(),
      original_clock_out_at: now.toISOString(),
      clock_out_lat: punch.latitude,
      clock_out_lng: punch.longitude,
      clock_out_accuracy_m: punch.accuracy,
      clock_out_location: punch.location,
      clock_in_distance_m: inDistance,
      clock_out_distance_m: outDistance,
      status: statusAfterClose(flags),
      review_reasons: flags.join(' · '),
      updated_at: now.toISOString(),
    }),
  });
  const rows = (await response.json()) as ShiftRow[];
  if (!rows[0]) {
    const latest = await readShift(current.id);
    if (!latest) throw new DailyStoreError('근무 기록을 찾지 못했습니다.', 404);
    if (latest.clock_out_at) return toShift(latest, worker.display_name, now, false);
    if (latest.status === 'rejected') throw new DailyStoreError('반려된 출근에는 퇴근 시각을 만들지 않습니다.', 409);
    throw new DailyStoreError('다른 처리가 먼저 반영되었습니다. 다시 조회한 뒤 퇴근하세요.', 409);
  }
  return toShift(rows[0], worker.display_name, now, false);
}

export async function currentDailyShift(workerId: string): Promise<ShiftView | null> {
  assertUuid(workerId, '계정');
  const worker = await readWorker(`id=eq.${workerId}`);
  if (!worker) return null;
  const now = new Date();
  const open = await openShift(workerId);
  const row = open ?? await shiftOnDate(workerId, koreaDateKey(now));
  return row ? toShift(row, worker.display_name, now, false) : null;
}

export async function listOwnShifts(workerId: string): Promise<ShiftView[]> {
  assertUuid(workerId, '계정');
  const worker = await readWorker(`id=eq.${workerId}`);
  if (!worker) return [];
  const response = await dailyRest(
    `daily_shifts?worker_id=eq.${workerId}&select=*&order=work_date.desc&limit=120`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await response.json()) as ShiftRow[];
  const now = new Date();
  return rows.map((row) => toShift(row, worker.display_name, now, false));
}

async function loadShifts(filter: string): Promise<ShiftRow[]> {
  const response = await dailyRest(`daily_shifts?${filter}&select=*&order=work_date.desc,clock_in_at.desc&limit=500`, {
    headers: { Accept: 'application/json' },
  });
  return (await response.json()) as ShiftRow[];
}

function rank(status: ShiftStatus): number {
  if (status === 'review') return 0;
  if (status === 'pending') return 1;
  if (status === 'working') return 2;
  if (status === 'rejected') return 3;
  return 4;
}

export async function listManagedShifts(input: {
  month: string;
  name?: string;
  status?: string;
  queue?: boolean;
}): Promise<{ shifts: ShiftView[]; summary: MonthSummary; counts: { pending: number; review: number; working: number } }> {
  if (!MONTH.test(input.month)) throw new DailyStoreError('월 선택이 올바르지 않습니다.', 400);
  const bounds = monthBounds(input.month);
  const monthRows = await loadShifts(`work_date=gte.${bounds.start}&work_date=lte.${bounds.end}`);
  const queueRows = input.queue ? await loadShifts('status=in.(working,pending,review)') : [];
  const merged = new Map<string, ShiftRow>();
  [...monthRows, ...queueRows].forEach((row) => merged.set(row.id, row));
  const names = await workerNames([...merged.values()].map((row) => row.worker_id));
  const sites = await loadShiftSites([...merged.values()].map((row) => row.id));
  const now = new Date();
  let shifts = [...merged.values()].map((row) => toShift(row, names.get(row.worker_id) ?? '', now, true, sites.get(row.id) ?? []));
  const needle = (input.name ?? '').trim();
  if (needle) shifts = shifts.filter((row) => row.workerName.includes(needle));
  if (input.status && input.status !== 'all') shifts = shifts.filter((row) => row.status === input.status);
  shifts.sort((a, b) => rank(a.status) - rank(b.status) || b.workDate.localeCompare(a.workDate));
  const summary = summarizeMonth(monthRows.map((row) => ({
    workerId: row.worker_id,
    workDate: row.work_date,
    status: row.status,
    elapsed: elapsedMs(row.clock_in_at, row.clock_out_at),
  })), input.month);
  const counts = {
    pending: shifts.filter((row) => row.status === 'pending').length,
    review: shifts.filter((row) => row.status === 'review' || (row.status === 'working' && row.attention.length > 0)).length,
    working: shifts.filter((row) => row.status === 'working').length,
  };
  return { shifts, summary, counts };
}

export async function approvalCounts(today: string) {
  const response = await dailyRest(
    'daily_shifts?status=in.(working,pending,review)&select=status,work_date,clock_in_at,clock_out_at,review_reasons,clock_in_location,clock_out_location,clock_in_accuracy_m,clock_out_accuracy_m,clock_in_distance_m,clock_out_distance_m&limit=500',
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await response.json()) as Array<{
    status: ShiftStatus;
    work_date: string;
    clock_in_at: string;
    clock_out_at: string | null;
    review_reasons: string;
    clock_in_location: LocationResult;
    clock_out_location: LocationResult | null;
    clock_in_accuracy_m: number | null;
    clock_out_accuracy_m: number | null;
    clock_in_distance_m: number | null;
    clock_out_distance_m: number | null;
  }>;
  const now = new Date();
  let pending = 0;
  let older = 0;
  let review = 0;
  rows.forEach((row) => {
    const distance = [cleanDistance(row.clock_in_distance_m), cleanDistance(row.clock_out_distance_m)]
      .filter((value): value is number => value != null);
    const attention = attentionLabels({
      stored: row.review_reasons ?? '',
      status: row.status,
      workDate: row.work_date,
      clockInAt: row.clock_in_at,
      clockOutAt: row.clock_out_at,
      now,
      clockInLocation: row.clock_in_location,
      clockOutLocation: row.clock_out_location,
      clockInAccuracy: row.clock_in_accuracy_m,
      clockOutAccuracy: row.clock_out_accuracy_m,
      distanceM: distance.length ? Math.max(...distance) : null,
    });
    if (row.status === 'pending' && row.work_date === today) pending += 1;
    if (row.status === 'pending' && row.work_date < today) older += 1;
    if (row.status === 'review' || attention.length > 0) review += 1;
  });
  return { pending, older, review, total: pending + older + review };
}

export async function shiftEvents(shiftId: string): Promise<ShiftEventView[]> {
  assertUuid(shiftId, '근무');
  const response = await dailyRest(
    `daily_shift_events?shift_id=eq.${shiftId}&select=id,actor_account_id,actor_role,action,before_record,after_record,reason,created_at&order=created_at.asc`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await response.json()) as {
    id: string;
    actor_account_id: string;
    actor_role: string;
    action: string;
    before_record: string;
    after_record: string;
    reason: string;
    created_at: string;
  }[];
  return rows.map((row) => ({
    id: row.id,
    actorAccountId: row.actor_account_id,
    actorRole: row.actor_role,
    action: row.action,
    beforeRecord: row.before_record,
    afterRecord: row.after_record,
    reason: row.reason,
    createdAt: row.created_at,
  }));
}

function assertManager(actor: AdminActor): { accountId: string; role: 'owner' | 'bookkeeper' } {
  if (!actor.accountId || (actor.role !== 'owner' && actor.role !== 'bookkeeper')) {
    throw new DailyStoreError('근무 승인은 대표 또는 경리만 할 수 있습니다.', 403);
  }
  return { accountId: actor.accountId, role: actor.role };
}

async function commitShift(
  row: ShiftRow,
  actor: AdminActor,
  action: 'edit' | 'approve' | 'reject' | 'supplement',
  changes: Record<string, unknown>,
  reason: string,
  expectedUpdatedAt?: string,
): Promise<ShiftRow> {
  const manager = assertManager(actor);
  if ('original_clock_in_at' in changes || 'original_clock_out_at' in changes) {
    throw new DailyStoreError('최초 출퇴근 시각은 바꿀 수 없습니다.', 400);
  }
  if ((action === 'edit' || action === 'supplement') && changes.clock_in_at) {
    const clockIn = new Date(String(changes.clock_in_at));
    if (String(changes.work_date ?? '') !== koreaDateKey(clockIn)) {
      throw new DailyStoreError('근무일은 확정된 출근 시각의 한국 날짜와 같아야 합니다.', 400);
    }
  }
  const response = await dailyRest('rpc/daily_shift_commit', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: JSON.stringify({
      p_shift_id: row.id,
      p_expected_updated_at: expectedUpdatedAt?.trim() || row.updated_at,
      p_actor_account_id: manager.accountId,
      p_actor_role: manager.role,
      p_action: action,
      p_changes: changes,
      p_reason: reason,
    }),
  });
  return (await response.json()) as ShiftRow;
}

function requireReason(reason: string): string {
  const text = cleanText(reason, 200, '사유');
  if (!text) throw new DailyStoreError('사유를 입력하세요.', 400);
  return text;
}

export async function approveShift(id: string, actor: AdminActor, expectedUpdatedAt?: string): Promise<void> {
  const row = await readShift(id);
  if (!row) throw new DailyStoreError('근무 기록을 찾지 못했습니다.', 404);
  const approvedAt = new Date().toISOString();
  const approvedBy = actor.accountId ?? '';
  if (!approvalAllowed({ clockOutAt: row.clock_out_at, approvedBy, approvedAt })) {
    throw new DailyStoreError('퇴근시간, 승인자, 승인 시각이 없으면 승인 완료로 저장할 수 없습니다.', 400);
  }
  if (row.status === 'approved') return;
  await commitShift(row, actor, 'approve', {
    status: 'approved',
    approved_by: approvedBy,
    approved_at: approvedAt,
    rejection_reason: '',
  }, '', expectedUpdatedAt);
}

export async function rejectShift(id: string, actor: AdminActor, reason: string, expectedUpdatedAt?: string): Promise<void> {
  const row = await readShift(id);
  if (!row) throw new DailyStoreError('근무 기록을 찾지 못했습니다.', 404);
  const text = requireReason(reason);
  await commitShift(row, actor, 'reject', {
    status: 'rejected',
    rejection_reason: text,
    approved_by: '',
    approved_at: null,
  }, text, expectedUpdatedAt);
}

export async function bulkApproveNormal(actor: AdminActor, month: string): Promise<number> {
  if (!MONTH.test(month)) throw new DailyStoreError('월 선택이 올바르지 않습니다.', 400);
  const bounds = monthBounds(month);
  const rows = await loadShifts(`work_date=gte.${bounds.start}&work_date=lte.${bounds.end}&status=eq.pending`);
  const targets = rows.filter((row) => row.clock_out_at && !row.review_reasons);
  for (const row of targets) await approveShift(row.id, actor);
  return targets.length;
}

export async function editShift(id: string, actor: AdminActor, input: {
  reason: string;
  clockInAt?: string;
  clockOutAt?: string;
  jobId?: string | null;
  jobIds?: string[];
  expectedUpdatedAt?: string;
}): Promise<void> {
  const row = await readShift(id);
  if (!row) throw new DailyStoreError('근무 기록을 찾지 못했습니다.', 404);
  const reason = requireReason(input.reason);
  const clockIn = input.clockInAt ? new Date(input.clockInAt) : new Date(row.clock_in_at);
  const clockOut = input.clockOutAt ? new Date(input.clockOutAt) : (row.clock_out_at ? new Date(row.clock_out_at) : null);
  if (Number.isNaN(clockIn.getTime()) || (clockOut && Number.isNaN(clockOut.getTime()))) {
    throw new DailyStoreError('근무시간 형식이 올바르지 않습니다.', 400);
  }
  if (clockOut && clockOut < clockIn) throw new DailyStoreError('퇴근 시각은 출근 시각보다 빠를 수 없습니다.', 400);
  const requested = input.jobIds ?? (input.jobId === undefined ? undefined : [input.jobId].filter((value): value is string => Boolean(value)));
  const uniqueIds = requested === undefined
    ? undefined
    : [...new Set(requested.map((value) => value.trim()).filter(Boolean))];
  if (uniqueIds && uniqueIds.length > 12) throw new DailyStoreError('하루에 연결할 현장은 12개까지입니다.', 400);
  if (uniqueIds?.some((value) => !UUID.test(value))) throw new DailyStoreError('연결할 현장을 찾지 못했습니다.', 404);
  const linked = uniqueIds === undefined ? null : await Promise.all(uniqueIds.map((value) => jobPoint(value)));
  if (linked?.some((job) => !job)) throw new DailyStoreError('연결할 현장을 찾지 못했습니다.', 404);
  const jobId = linked ? (linked[0]?.id ?? null) : (input.jobId === undefined ? row.job_id : input.jobId || null);
  const job = linked ? (linked[0] ?? null) : await jobPoint(jobId);
  if (jobId && !job) throw new DailyStoreError('연결할 현장을 찾지 못했습니다.', 404);
  if (linked) await replaceShiftSites(id, linked.slice(1).filter((item): item is { id: string; name: string; lat: number | null; lng: number | null } => Boolean(item)));
  const inDistance = distanceToJob(row.clock_in_lat, row.clock_in_lng, job);
  const outDistance = distanceToJob(row.clock_out_lat, row.clock_out_lng, job);
  const elapsed = clockOut ? clockOut.getTime() - clockIn.getTime() : null;
  const flags = collectReviewFlags({
    clockInLocation: row.clock_in_location,
    clockOutLocation: row.clock_out_location,
    clockInAccuracy: row.clock_in_accuracy_m,
    clockOutAccuracy: row.clock_out_accuracy_m,
    distanceM: farthestDistance({ ...row, clock_in_distance_m: inDistance, clock_out_distance_m: outDistance }),
    elapsed,
    missingOut: !clockOut && koreaDateKey(new Date()) > koreaDateKey(clockIn),
  });
  const supplemented = !row.original_clock_out_at && Boolean(clockOut);
  const edited = managerEditResult(Boolean(clockOut), flags);
  await commitShift(row, actor, supplemented ? 'supplement' : 'edit', {
    clock_in_at: clockIn.toISOString(),
    clock_out_at: clockOut ? clockOut.toISOString() : null,
    work_date: koreaDateKey(clockIn),
    job_id: job?.id ?? null,
    job_label: (linked ? linked.map((item) => item?.name ?? '').filter(Boolean).join(' · ') : (job?.name || row.job_label)).slice(0, 80),
    clock_in_distance_m: inDistance,
    clock_out_distance_m: outDistance,
    review_reasons: flags.join(' · '),
    status: edited.status,
    approved_by: edited.approvedBy,
    approved_at: edited.approvedAt,
  }, reason, input.expectedUpdatedAt);
}

export function shiftsToCsv(shifts: ShiftView[]): string {
  const header = ['이름', '근무일', '현장', '출근', '퇴근', '경과시간(휴게 미차감, 유급시간 아님)', '상태'];
  const lines = shifts
    .filter((row) => row.status === 'approved')
    .map((row) => [row.workerName, row.workDate, row.jobLabel, formatKoreaTime(row.clockInAt), formatKoreaTime(row.clockOutAt), row.elapsedLabel, '승인 완료']);
  return `\uFEFF${[header, ...lines].map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')}`;
}

export { summarizeMonth };
