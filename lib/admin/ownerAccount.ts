import { ACCOUNT_SQL_HINT, recordAccountEvent } from './accountLog';
import {
  generateRecoveryCode,
  normalizeRecoveryCode,
  replacementPasswordError,
} from './ownerAuthRules';
import { getSupabaseServerKey, isFieldDatabaseConfigured } from './repository';
import { matchesEnvPassword } from './session';
import {
  hashPassword,
  normalizeAccountId,
  normalizePassword,
  verifyPassword,
} from './staffPolicy';

export class OwnerAccountError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type OwnerState =
  | { migrated: false; storageReady: false }
  | { migrated: false; storageReady: true }
  | { migrated: true; storageReady: true; accountId: string; sessionVersion: number };

interface OwnerRow {
  account_id: string;
  password_hash: string;
  recovery_code_hash: string;
  session_version: number;
}

function missingTable(body: string, status: number): boolean {
  return status === 404 || body.includes('PGRST205') || body.includes('42P01') || body.includes('42703') || body.includes('does not exist');
}

async function ownerRest(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isFieldDatabaseConfigured()) throw new OwnerAccountError(ACCOUNT_SQL_HINT, 503);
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
    if (missingTable(body, response.status)) throw new OwnerAccountError(ACCOUNT_SQL_HINT, 503);
    if (body.includes('23505')) throw new OwnerAccountError('이미 사용 중인 아이디입니다.', 409);
    throw new OwnerAccountError('대표 계정을 처리하지 못했습니다.', 500);
  }
  return response;
}

async function readOwnerRow(): Promise<OwnerRow | null | 'missing'> {
  if (!isFieldDatabaseConfigured()) return 'missing';
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(`${base}/rest/v1/owner_account?select=account_id,password_hash,recovery_code_hash,session_version&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    const body = await response.text();
    if (missingTable(body, response.status)) return 'missing';
    throw new OwnerAccountError('대표 계정을 확인하지 못했습니다.', 500);
  }
  const rows = (await response.json()) as OwnerRow[];
  return rows[0] ?? null;
}

export async function getOwnerState(): Promise<OwnerState> {
  const row = await readOwnerRow();
  if (row === 'missing') return { migrated: false, storageReady: false };
  if (!row) return { migrated: false, storageReady: true };
  return {
    migrated: true,
    storageReady: true,
    accountId: row.account_id,
    sessionVersion: row.session_version,
  };
}

export async function reservedOwnerAccountId(envLoginId: string): Promise<string> {
  const state = await getOwnerState();
  return state.migrated ? state.accountId : envLoginId;
}

async function assertAccountAvailable(accountId: string) {
  const response = await ownerRest(`staff_accounts?select=account_id&account_id=eq.${encodeURIComponent(accountId)}`, {
    headers: { Accept: 'application/json' },
  });
  const rows = (await response.json()) as Array<{ account_id: string }>;
  if (rows.length > 0) throw new OwnerAccountError('이미 사용 중인 아이디입니다.', 409);
}

function confirmPassword(password: string, confirmation: string) {
  if (password !== confirmation) throw new OwnerAccountError('새 비밀번호 확인이 일치하지 않습니다.', 400);
}

async function rejectReusedPassword(nextPassword: string, currentHash: string | null) {
  const sameAsEnv = matchesEnvPassword(nextPassword);
  const sameAsCurrent = currentHash ? await verifyPassword(nextPassword, currentHash) : false;
  const message = replacementPasswordError(sameAsCurrent, sameAsEnv);
  if (message) throw new OwnerAccountError(message, 400);
}

export async function migrateOwnerAccount(input: {
  currentPassword: string;
  accountId: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ accountId: string; recoveryCode: string }> {
  const state = await getOwnerState();
  if (!state.storageReady) throw new OwnerAccountError(ACCOUNT_SQL_HINT, 503);
  if (state.migrated) throw new OwnerAccountError('대표 계정은 이미 데이터베이스로 전환되어 있습니다.', 409);
  if (!matchesEnvPassword(input.currentPassword)) {
    throw new OwnerAccountError('현재 비밀번호가 올바르지 않습니다.', 401);
  }
  const accountId = normalizeAccountId(input.accountId);
  const nextPassword = normalizePassword(input.newPassword);
  confirmPassword(nextPassword, input.confirmPassword);
  await rejectReusedPassword(nextPassword, null);
  await assertAccountAvailable(accountId);
  const recoveryCode = generateRecoveryCode();
  await ownerRest('owner_account', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      singleton: true,
      account_id: accountId,
      display_name: '대표',
      password_hash: await hashPassword(nextPassword),
      recovery_code_hash: await hashPassword(normalizeRecoveryCode(recoveryCode)),
      session_version: 1,
    }),
  });
  await recordAccountEvent({
    actorRole: 'owner',
    actorAccountId: accountId,
    action: 'owner_migrated',
    targetAccountId: accountId,
  });
  return { accountId, recoveryCode };
}

export async function authenticateDatabaseOwner(loginId: string, password: string): Promise<
  | { matchedId: false }
  | { matchedId: true; ok: false }
  | { matchedId: true; ok: true; accountId: string; sessionVersion: number }
> {
  const row = await readOwnerRow();
  if (row === 'missing' || !row) return { matchedId: false };
  let accountId = '';
  try {
    accountId = normalizeAccountId(loginId);
  } catch {
    return { matchedId: false };
  }
  if (accountId !== row.account_id) return { matchedId: false };
  let candidate = password;
  try {
    candidate = normalizePassword(password);
  } catch {
    return { matchedId: true, ok: false };
  }
  const matched = await verifyPassword(candidate, row.password_hash);
  if (!matched) return { matchedId: true, ok: false };
  return { matchedId: true, ok: true, accountId: row.account_id, sessionVersion: row.session_version };
}

export async function changeOwnerCredentials(input: {
  currentPassword: string;
  accountId: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ accountId: string; passwordChanged: boolean; idChanged: boolean }> {
  const row = await readOwnerRow();
  if (row === 'missing') throw new OwnerAccountError(ACCOUNT_SQL_HINT, 503);
  if (!row) throw new OwnerAccountError('대표 계정을 먼저 데이터베이스로 전환하세요.', 409);
  let current = '';
  try {
    current = normalizePassword(input.currentPassword);
  } catch {
    throw new OwnerAccountError('현재 비밀번호가 올바르지 않습니다.', 401);
  }
  if (!await verifyPassword(current, row.password_hash)) {
    throw new OwnerAccountError('현재 비밀번호가 올바르지 않습니다.', 401);
  }
  const nextAccountId = input.accountId.trim() ? normalizeAccountId(input.accountId) : row.account_id;
  const wantsPassword = input.newPassword.length > 0 || input.confirmPassword.length > 0;
  if (nextAccountId === row.account_id && !wantsPassword) {
    throw new OwnerAccountError('바꿀 아이디 또는 새 비밀번호를 입력하세요.', 400);
  }
  const values: Record<string, unknown> = { updated_at: new Date().toISOString(), session_version: row.session_version + 1 };
  if (nextAccountId !== row.account_id) {
    await assertAccountAvailable(nextAccountId);
    values.account_id = nextAccountId;
  }
  if (wantsPassword) {
    const nextPassword = normalizePassword(input.newPassword);
    confirmPassword(nextPassword, input.confirmPassword);
    await rejectReusedPassword(nextPassword, row.password_hash);
    values.password_hash = await hashPassword(nextPassword);
  }
  await ownerRest(`owner_account?account_id=eq.${encodeURIComponent(row.account_id)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(values),
  });
  if (nextAccountId !== row.account_id) {
    await recordAccountEvent({ actorRole: 'owner', actorAccountId: nextAccountId, action: 'owner_id_changed', targetAccountId: nextAccountId });
  }
  if (wantsPassword) {
    await recordAccountEvent({ actorRole: 'owner', actorAccountId: nextAccountId, action: 'owner_password_changed', targetAccountId: nextAccountId });
  }
  return { accountId: nextAccountId, passwordChanged: wantsPassword, idChanged: nextAccountId !== row.account_id };
}

export async function rotateOwnerRecoveryCode(currentPassword: string): Promise<string> {
  const row = await readOwnerRow();
  if (row === 'missing') throw new OwnerAccountError(ACCOUNT_SQL_HINT, 503);
  if (!row) throw new OwnerAccountError('대표 계정을 먼저 데이터베이스로 전환하세요.', 409);
  const current = normalizePassword(currentPassword);
  if (!await verifyPassword(current, row.password_hash)) {
    throw new OwnerAccountError('현재 비밀번호가 올바르지 않습니다.', 401);
  }
  const recoveryCode = generateRecoveryCode();
  await ownerRest(`owner_account?account_id=eq.${encodeURIComponent(row.account_id)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      recovery_code_hash: await hashPassword(normalizeRecoveryCode(recoveryCode)),
      updated_at: new Date().toISOString(),
    }),
  });
  await recordAccountEvent({
    actorRole: 'owner',
    actorAccountId: row.account_id,
    action: 'owner_recovery_rotated',
    targetAccountId: row.account_id,
  });
  return recoveryCode;
}

export async function recoverOwnerAccount(input: {
  recoveryCode: string;
  accountId: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ accountId: string; recoveryCode: string }> {
  const row = await readOwnerRow();
  if (row === 'missing') throw new OwnerAccountError(ACCOUNT_SQL_HINT, 503);
  if (!row) throw new OwnerAccountError('전환된 대표 계정이 없어 복구할 수 없습니다.', 404);
  let code = '';
  try {
    code = normalizeRecoveryCode(input.recoveryCode);
  } catch {
    throw new OwnerAccountError('복구 코드 또는 계정 정보가 올바르지 않습니다.', 401);
  }
  if (!await verifyPassword(code, row.recovery_code_hash)) {
    throw new OwnerAccountError('복구 코드 또는 계정 정보가 올바르지 않습니다.', 401);
  }
  const nextAccountId = input.accountId.trim() ? normalizeAccountId(input.accountId) : row.account_id;
  const nextPassword = normalizePassword(input.newPassword);
  confirmPassword(nextPassword, input.confirmPassword);
  await rejectReusedPassword(nextPassword, row.password_hash);
  if (nextAccountId !== row.account_id) await assertAccountAvailable(nextAccountId);
  const recoveryCode = generateRecoveryCode();
  await ownerRest(`owner_account?account_id=eq.${encodeURIComponent(row.account_id)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      account_id: nextAccountId,
      password_hash: await hashPassword(nextPassword),
      recovery_code_hash: await hashPassword(normalizeRecoveryCode(recoveryCode)),
      session_version: row.session_version + 1,
      updated_at: new Date().toISOString(),
    }),
  });
  await recordAccountEvent({
    actorRole: 'recovery',
    actorAccountId: nextAccountId,
    action: 'owner_recovered',
    targetAccountId: nextAccountId,
  });
  return { accountId: nextAccountId, recoveryCode };
}
