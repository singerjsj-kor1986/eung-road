import { AdminActor } from './actor';
import { getSupabaseServerKey, isFieldDatabaseConfigured } from './repository';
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
  createdAt: string;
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
  created_at: string;
}

export type StaffLoginResult =
  | { ok: true; staffId: string; accountId: string; name: string; sessionVersion: number }
  | { ok: false; inactive: boolean };

let dummyPasswordHash: Promise<string> | null = null;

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
    createdAt: row.created_at,
  };
}

function reservedAccountId(accountId: string) {
  if (accountId === ownerLoginId()) {
    throw new StaffStoreError('대표 아이디와 같은 아이디는 사용할 수 없습니다.', 400);
  }
}

async function readStaff(filter: string, includePassword = false): Promise<StaffRow | null> {
  const columns = includePassword ? `${ACCOUNT_COLUMNS},password_hash` : ACCOUNT_COLUMNS;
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

export async function listStaffAccounts(): Promise<StaffAccount[]> {
  const response = await staffRest(`staff_accounts?select=${ACCOUNT_COLUMNS}&order=created_at.asc`, {
    headers: { Accept: 'application/json' },
  });
  const rows = (await response.json()) as StaffRow[];
  return rows.map(toAccount);
}

export async function getStaffById(id: string): Promise<StaffRow | null> {
  assertUuid(id);
  return readStaff(`id=eq.${id}`);
}

export async function actorFromSession(session: AdminSession): Promise<AdminActor | null> {
  if (session.role === 'owner') {
    if (!session.email) return null;
    return { role: 'owner', name: '대표', email: session.email, staffId: null, accountId: null };
  }
  if (!session.staffId || session.sessionVersion === null || !session.accountId) return null;
  const row = await getStaffById(session.staffId);
  if (!row || row.status !== 'active' || row.session_version !== session.sessionVersion) return null;
  if (row.account_id !== session.accountId) return null;
  return {
    role: 'employee',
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
    return { ok: false, inactive: false };
  }
  const row = await readStaff(`account_id=eq.${accountId}`, true);
  let candidate = password;
  try {
    candidate = normalizePassword(password);
  } catch {
    await rejectPassword(password);
    return { ok: false, inactive: false };
  }
  const matched = row?.password_hash ? await verifyPassword(candidate, row.password_hash) : false;
  if (!row?.password_hash || !matched) {
    if (!row?.password_hash) await rejectPassword(password);
    return { ok: false, inactive: false };
  }
  if (row.status !== 'active') return { ok: false, inactive: true };
  return {
    ok: true,
    staffId: row.id,
    accountId: row.account_id,
    name: row.display_name,
    sessionVersion: row.session_version,
  };
}

export async function createStaffAccount(displayName: string, accountId: string, password: string): Promise<StaffAccount> {
  const name = normalizeDisplayName(displayName);
  const id = normalizeAccountId(accountId);
  reservedAccountId(id);
  const secret = normalizePassword(password);
  const existing = await listStaffAccounts();
  if (existing.length >= MAX_STAFF) {
    throw new StaffStoreError('직원 계정은 100개까지 등록할 수 있습니다.', 400);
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
  input: { displayName: string; accountId: string; password?: string }
): Promise<StaffAccount> {
  const current = await getStaffById(id);
  if (!current) throw new StaffStoreError('직원 계정을 찾지 못했습니다.', 404);
  const name = normalizeDisplayName(input.displayName);
  const accountId = normalizeAccountId(input.accountId);
  reservedAccountId(accountId);
  const nextPassword = input.password ? normalizePassword(input.password) : '';
  const values: Record<string, unknown> = {
    display_name: name,
    account_id: accountId,
  };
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

export async function setStaffActive(id: string, active: boolean): Promise<StaffAccount> {
  const current = await getStaffById(id);
  if (!current) throw new StaffStoreError('직원 계정을 찾지 못했습니다.', 404);
  const row = await patchStaff(id, {
    status: active ? 'active' : 'disabled',
    disabled_at: active ? null : new Date().toISOString(),
    session_version: current.session_version + 1,
    approved_at: current.approved_at ?? new Date().toISOString(),
  });
  return toAccount(row);
}
