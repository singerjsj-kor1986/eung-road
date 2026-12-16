import { AdminActor } from './actor';
import { getSupabaseServerKey, isFieldDatabaseConfigured } from './repository';
import { ownerSessionValid } from './ownerAuthRules';
import { getOwnerState, reservedOwnerAccountId } from './ownerAccount';
import { AdminSession, ownerLoginId } from './session';
import {
  hashPassword,
  normalizeAccountId,
  normalizeDisplayName,
  normalizePassword,
  verifyPassword,
} from './staffPolicy';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAFF_MISSING = '직원 계정 저장소가 없습니다. Supabase SQL Editor에서 supabase/staff.sql 을 실행하세요.';
const MAX_STAFF = 100;
const ACCOUNT_COLUMNS = 'id,account_id,display_name,status,session_version,approved_at,disabled_at,created_at';
const ACCESS_SQL = '경리 권한을 저장하려면 Supabase SQL Editor에서 supabase/billing.sql 을 실행하세요. 기존 계정은 바꾸지 않습니다.';

export class StaffStoreError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface StaffAccount {
  id: string;
  accountId: string;
  displayName: string;
  status: 'pending' | 'active' | 'disabled';
  sessionVersion: number;
  approvedAt: string | null;
  disabledAt: string | null;
  createdAt: string | null;
  hireDate: string | null;
  accessLevel: 'staff' | 'admin';
  deletedAt: string | null;
  deletedByName: string;
}

interface StaffRow {
  id: string;
  account_id: string;
  display_name: string;
  status: StaffAccount['status'];
  session_version: number;
  password_hash?: string | null;
  approved_at?: string | null;
  disabled_at?: string | null;
  created_at?: string | null;
  hire_date?: string | null;
  access_level?: string | null;
  deleted_at?: string | null;
  deleted_by_name?: string | null;
}

export type StaffLoginResult =
  | { ok: true; staffId: string; accountId: string; name: string; sessionVersion: number; accessLevel: 'staff' | 'admin' }
  | { ok: false; inactive: boolean; pending: boolean; found: boolean };

let dummyPasswordHash: Promise<string> | null = null;
let accessColumn: boolean | null = null;
let deletedColumn: boolean | null = null;
let hireColumn: boolean | null = null;
const DELETE_SQL = '계정 삭제를 쓰려면 Supabase SQL Editor에서 supabase/phase3.sql 을 실행하세요. 기존 계정은 지우지 않습니다.';

async function accessColumnReady(): Promise<boolean> {
  if (accessColumn !== null) return accessColumn;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) {
    accessColumn = false;
    return false;
  }
  const response = await fetch(`${base}/rest/v1/staff_accounts?select=access_level&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  accessColumn = response.ok;
  return accessColumn;
}

function accessLevelOf(row: StaffRow): StaffAccount['accessLevel'] {
  return row.access_level === 'admin' ? 'admin' : 'staff';
}

function assertUuid(value: string) {
  if (!UUID.test(value)) throw new StaffStoreError('직원 식별자가 올바르지 않습니다.', 400);
}

function assertConfigured() {
  if (!isFieldDatabaseConfigured()) throw new StaffStoreError(STAFF_MISSING, 503);
}

async function staffRest(path: string, init: RequestInit = {}): Promise<Response> {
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
    if (body.includes('23505')) throw new StaffStoreError('이미 사용 중인 아이디입니다.', 409);
    if (body.includes('PGRST205') || body.includes('42P01') || body.includes('42703') || body.includes('does not exist')) {
      throw new StaffStoreError(STAFF_MISSING, 503);
    }
    throw new StaffStoreError('직원 계정을 처리하지 못했습니다.', 500);
  }
  return response;
}

function toAccount(row: StaffRow): StaffAccount {
  return {
    id: row.id,
    accountId: row.account_id,
    displayName: row.display_name,
    status: row.status,
    sessionVersion: row.session_version,
    approvedAt: row.approved_at ?? null,
    disabledAt: row.disabled_at ?? null,
    createdAt: row.created_at || null,
    hireDate: row.hire_date || null,
    accessLevel: accessLevelOf(row),
    deletedAt: row.deleted_at ?? null,
    deletedByName: row.deleted_by_name ?? '',
  };
}

async function reservedAccountId(accountId: string) {
  const ownerId = await reservedOwnerAccountId(ownerLoginId());
  if (ownerId && accountId === ownerId) {
    throw new StaffStoreError('대표 아이디와 같은 아이디는 사용할 수 없습니다.', 400);
  }
  const { dailyAccountTaken } = await import('./dailyStore');
  if (await dailyAccountTaken(accountId)) {
    throw new StaffStoreError('일용직 아이디와 같은 아이디는 사용할 수 없습니다.', 400);
  }
}

async function deletedColumnReady(): Promise<boolean> {
  if (deletedColumn !== null) return deletedColumn;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) {
    deletedColumn = false;
    return false;
  }
  const response = await fetch(`${base}/rest/v1/staff_accounts?select=deleted_at&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  deletedColumn = response.ok;
  return deletedColumn;
}

async function hireColumnReady(): Promise<boolean> {
  if (hireColumn !== null) return hireColumn;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) {
    hireColumn = false;
    return false;
  }
  const response = await fetch(`${base}/rest/v1/staff_accounts?select=hire_date&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  hireColumn = response.ok;
  return hireColumn;
}

async function accountColumns(includePassword = false): Promise<string> {
  const access = (await accessColumnReady()) ? ',access_level' : '';
  const deleted = (await deletedColumnReady()) ? ',deleted_at,deleted_by_name' : '';
  const hire = (await hireColumnReady()) ? ',hire_date' : '';
  const columns = `${ACCOUNT_COLUMNS}${access}${deleted}${hire}`;
  return includePassword ? `${columns},password_hash` : columns;
}

async function readStaff(filter: string, includePassword = false): Promise<StaffRow | null> {
  const columns = await accountColumns(includePassword);
  const response = await staffRest(`staff_accounts?${filter}&select=${columns}`, {
    headers: { Accept: 'application/json' },
  });
  const rows = (await response.json()) as StaffRow[];
  return rows[0] ?? null;
}

async function rejectPassword(password: string): Promise<void> {
  dummyPasswordHash ??= hashPassword('not-a-real-staff-password');
  await verifyPassword(password, await dummyPasswordHash);
}

export async function listStaffAccounts(includeDeleted = false): Promise<StaffAccount[]> {
  const columns = await accountColumns();
  const response = await staffRest(`staff_accounts?select=${columns}&order=created_at.asc`, {
    headers: { Accept: 'application/json' },
  });
  const rows = (await response.json()) as StaffRow[];
  return rows.map(toAccount).filter((row) => includeDeleted ? Boolean(row.deletedAt) : !row.deletedAt);
}

export async function getStaffById(id: string): Promise<StaffRow | null> {
  assertUuid(id);
  return readStaff(`id=eq.${id}`);
}

export async function actorFromSession(session: AdminSession): Promise<AdminActor | null> {
  if (session.role === 'owner') {
    const owner = await getOwnerState();
    const sessionAccountId = session.accountId || session.email;
    const valid = ownerSessionValid({
      migrated: owner.migrated,
      sessionVersion: session.sessionVersion,
      storedVersion: owner.migrated ? owner.sessionVersion : null,
      sessionAccountId,
      ownerAccountId: owner.migrated ? owner.accountId : null,
    });
    if (!valid || !sessionAccountId) return null;
    const accountId = owner.migrated ? owner.accountId : sessionAccountId;
    return { role: 'owner', name: '대표', email: accountId, staffId: null, accountId };
  }
  if (session.role === 'daily') {
    const { loadDailyActor } = await import('./dailyStore');
    return loadDailyActor(session);
  }
  if (!session.staffId || session.sessionVersion === null || !session.accountId) return null;
  const row = await getStaffById(session.staffId);
  if (!row || row.deleted_at || row.status !== 'active' || row.session_version !== session.sessionVersion) return null;
  if (row.account_id !== session.accountId) return null;
  return {
    role: accessLevelOf(row) === 'admin' ? 'bookkeeper' : 'employee',
    name: row.display_name,
    email: null,
    staffId: row.id,
    accountId: row.account_id,
  };
}

export async function authenticateStaff(loginId: string, password: string): Promise<StaffLoginResult> {
  let accountId = '';
  try {
    accountId = normalizeAccountId(loginId);
  } catch {
    await rejectPassword(password);
    return { ok: false, inactive: false, pending: false, found: false };
  }
  const row = await readStaff(`account_id=eq.${accountId}`, true);
  let candidate = password;
  try {
    candidate = normalizePassword(password);
  } catch {
    await rejectPassword(password);
    return { ok: false, inactive: false, pending: false, found: false };
  }
  const matched = row?.password_hash ? await verifyPassword(candidate, row.password_hash) : false;
  if (row?.deleted_at) return { ok: false, inactive: true, pending: false, found: true };
  if (!row?.password_hash || !matched) {
    if (!row?.password_hash) await rejectPassword(password);
    return { ok: false, inactive: false, pending: false, found: Boolean(row) };
  }
  if (row.status === 'pending') return { ok: false, inactive: true, pending: true, found: true };
  if (row.status !== 'active') return { ok: false, inactive: true, pending: false, found: true };
  return {
    ok: true,
    staffId: row.id,
    accountId: row.account_id,
    name: row.display_name,
    sessionVersion: row.session_version,
    accessLevel: accessLevelOf(row),
  };
}

export async function createStaffAccount(
  displayName: string,
  accountId: string,
  password: string,
  accessLevel: StaffAccount['accessLevel'] = 'staff',
): Promise<StaffAccount> {
  const name = normalizeDisplayName(displayName);
  const id = normalizeAccountId(accountId);
  await reservedAccountId(id);
  const secret = normalizePassword(password);
  const existing = await listStaffAccounts();
  if (existing.length >= MAX_STAFF) {
    throw new StaffStoreError('직원 계정은 100개까지 등록할 수 있습니다.', 400);
  }
  if (!(await accessColumnReady())) {
    if (accessLevel === 'admin') throw new StaffStoreError(ACCESS_SQL, 503);
  }
  const response = await staffRest('staff_accounts', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      account_id: id,
      display_name: name,
      status: 'active',
      session_version: 1,
      password_hash: await hashPassword(secret),
      approved_at: new Date().toISOString(),
      ...((await accessColumnReady()) ? { access_level: accessLevel } : {}),
    }),
  });
  const rows = (await response.json()) as StaffRow[];
  return toAccount(rows[0]);
}

async function patchStaff(id: string, values: Record<string, unknown>): Promise<StaffRow> {
  assertUuid(id);
  const response = await staffRest(`staff_accounts?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation', Accept: 'application/json' },
    body: JSON.stringify({ ...values, updated_at: new Date().toISOString() }),
  });
  const rows = (await response.json()) as StaffRow[];
  if (!rows[0]) throw new StaffStoreError('직원 계정을 찾지 못했습니다.', 404);
  return rows[0];
}

export async function updateStaffAccount(
  id: string,
  input: { displayName: string; accountId: string; password?: string; accessLevel?: StaffAccount['accessLevel'] }
): Promise<StaffAccount> {
  const current = await getStaffById(id);
  if (!current) throw new StaffStoreError('직원 계정을 찾지 못했습니다.', 404);
  const name = normalizeDisplayName(input.displayName);
  const accountId = normalizeAccountId(input.accountId);
  await reservedAccountId(accountId);
  const nextPassword = input.password ? normalizePassword(input.password) : '';
  const values: Record<string, unknown> = {
    display_name: name,
    account_id: accountId,
  };
  if (input.accessLevel && input.accessLevel !== accessLevelOf(current)) {
    if (!(await accessColumnReady())) throw new StaffStoreError(ACCESS_SQL, 503);
    values.access_level = input.accessLevel;
    values.session_version = current.session_version + 1;
  }
  if (nextPassword || accountId !== current.account_id) {
    values.session_version = current.session_version + 1;
  }
  if (nextPassword) {
    values.password_hash = await hashPassword(nextPassword);
    if (current.status !== 'disabled') {
      values.status = 'active';
      values.approved_at = current.approved_at ?? new Date().toISOString();
      values.disabled_at = null;
    }
  }
  return toAccount(await patchStaff(id, values));
}

export async function deleteStaffAccount(id: string, actorName: string): Promise<StaffAccount> {
  if (!(await deletedColumnReady())) throw new StaffStoreError(DELETE_SQL, 503);
  const current = await getStaffById(id);
  if (!current) throw new StaffStoreError('직원 계정을 찾지 못했습니다.', 404);
  await reservedAccountId(current.account_id);
  if (current.deleted_at) throw new StaffStoreError('이미 삭제된 계정입니다.', 400);
  return toAccount(await patchStaff(id, {
    status: 'disabled',
    disabled_at: new Date().toISOString(),
    deleted_at: new Date().toISOString(),
    deleted_by_name: actorName.slice(0, 80),
    session_version: current.session_version + 1,
  }));
}

export async function restoreStaffAccount(id: string): Promise<StaffAccount> {
  if (!(await deletedColumnReady())) throw new StaffStoreError(DELETE_SQL, 503);
  const current = await getStaffById(id);
  if (!current?.deleted_at) throw new StaffStoreError('삭제된 계정이 아닙니다.', 404);
  await reservedAccountId(current.account_id);
  return toAccount(await patchStaff(id, {
    status: 'active',
    approved_at: current.approved_at ?? new Date().toISOString(),
    disabled_at: null,
    deleted_at: null,
    deleted_by_name: '',
    session_version: current.session_version + 1,
  }));
}

export async function passwordMatchesStaff(staffId: string, password: string): Promise<boolean> {
  assertUuid(staffId);
  const row = await readStaff(`id=eq.${staffId}`, true);
  if (!row?.password_hash) return false;
  try {
    return await verifyPassword(normalizePassword(password), row.password_hash);
  } catch {
    return false;
  }
}

export async function changeOwnStaffPassword(staffId: string, currentPassword: string, newPassword: string, confirmPassword: string): Promise<void> {
  assertUuid(staffId);
  if (newPassword !== confirmPassword) throw new StaffStoreError('새 비밀번호 확인이 일치하지 않습니다.', 400);
  const current = await readStaff(`id=eq.${staffId}`, true);
  if (!current?.password_hash) throw new StaffStoreError('직원 계정을 찾지 못했습니다.', 404);
  let currentSecret = '';
  let nextSecret = '';
  try {
    currentSecret = normalizePassword(currentPassword);
    nextSecret = normalizePassword(newPassword);
  } catch (error) {
    throw new StaffStoreError(error instanceof Error ? error.message : '비밀번호를 확인하세요.', 400);
  }
  if (!await verifyPassword(currentSecret, current.password_hash)) {
    throw new StaffStoreError('현재 비밀번호가 올바르지 않습니다.', 401);
  }
  if (await verifyPassword(nextSecret, current.password_hash)) {
    throw new StaffStoreError('새 비밀번호는 현재 비밀번호와 달라야 합니다.', 400);
  }
  await patchStaff(staffId, {
    password_hash: await hashPassword(nextSecret),
    session_version: current.session_version + 1,
  });
}

export async function setStaffActive(id: string, active: boolean, actorName = ''): Promise<StaffAccount> {
  const current = await getStaffById(id);
  if (!current) throw new StaffStoreError('직원 계정을 찾지 못했습니다.', 404);
  const row = await patchStaff(id, {
    status: active ? 'active' : 'disabled',
    disabled_at: active ? null : new Date().toISOString(),
    session_version: current.session_version + 1,
    approved_at: current.approved_at ?? new Date().toISOString(),
  });
  if (active && current.status === 'pending') {
    try {
      await staffRest('personnel_events', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          subject_kind: 'staff',
          subject_id: id,
          action: 'grant',
          reason: '권한 부여',
          actor_name: actorName.slice(0, 80),
          before_detail: 'pending',
          after_detail: 'active',
        }),
      });
    } catch {
      // 인사 이력 테이블이 없어도 권한 부여는 유지합니다.
    }
  }
  return toAccount(row);
}
