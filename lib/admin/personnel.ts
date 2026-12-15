import crypto from 'crypto';
import { encryptAccountNumber, decryptAccountNumber, canEncryptDailyData } from './dailyCrypto';
import { createDailyWorker, dailyAccountTaken, staffAccountExists } from './dailyStore';
import { getSupabaseServerKey } from './repository';
import { hashPassword, normalizeAccountId, normalizeDisplayName, normalizePassword } from './staffPolicy';
import { reservedOwnerAccountId } from './ownerAccount';
import { ownerLoginId } from './session';

export const PERSONNEL_SQL_HINT = '인사관리를 쓰려면 Supabase SQL Editor에서 supabase/personnel.sql 을 실행하세요. 기존 계정과 근무 기록은 삭제되지 않습니다.';

const CODE_DAYS = new Set([1, 3, 7, 14, 30]);

export class PersonnelError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function restBase() {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) throw new PersonnelError('데이터베이스가 연결되지 않았습니다.', 503);
  return { base, key };
}

async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  const { base, key } = restBase();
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
    if (body.includes('PGRST205') || body.includes('42P01') || body.includes('42703') || body.includes('staff_signup_codes') || body.includes('does not exist')) {
      throw new PersonnelError(PERSONNEL_SQL_HINT, 503);
    }
    if (body.includes('23505')) throw new PersonnelError('이미 사용 중인 아이디입니다.', 409);
    throw new PersonnelError('인사 정보를 저장하지 못했습니다.', 500);
  }
  return response;
}

function codeHash(code: string): string {
  return crypto.createHash('sha256').update(code.normalize('NFKC').trim().toUpperCase()).digest('hex');
}

function newCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

function clean(value: unknown, limit: number, label: string): string {
  const text = String(value ?? '').normalize('NFKC').trim();
  if (text.length > limit) throw new PersonnelError(`${label}은 ${limit}자 이내로 입력하세요.`, 400);
  return text;
}

function signupPassword(value: string): string {
  const password = normalizePassword(value);
  if (password.length < 8 || password.length > 72) {
    throw new PersonnelError('비밀번호는 8자 이상 72자 이하로 입력하세요.', 400);
  }
  return password;
}

export async function accountAvailable(accountId: string): Promise<boolean> {
  const id = normalizeAccountId(accountId);
  const ownerId = (await reservedOwnerAccountId(ownerLoginId())).trim().toLowerCase();
  if ((ownerId && id === ownerId) || id === ownerLoginId()) return false;
  if (await staffAccountExists(id)) return false;
  if (await dailyAccountTaken(id)) return false;
  return true;
}

export async function issueSignupCode(days: number, actorName: string): Promise<{ code: string; expiresAt: string }> {
  if (!CODE_DAYS.has(days)) throw new PersonnelError('유효기간은 1일, 3일, 7일, 14일, 30일 중에서 선택하세요.', 400);
  const code = newCode();
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  await rest('staff_signup_codes', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      code_hash: codeHash(code),
      expires_at: expiresAt,
      created_by_name: actorName.slice(0, 80),
    }),
  });
  return { code, expiresAt };
}

export async function listSignupCodes(): Promise<Array<{ id: string; expiresAt: string; usedAt: string | null; revokedAt: string | null; createdAt: string }>> {
  const response = await rest('staff_signup_codes?select=id,expires_at,used_at,revoked_at,created_at&order=created_at.desc&limit=50');
  const rows = await response.json() as Array<{ id: string; expires_at: string; used_at: string | null; revoked_at: string | null; created_at: string }>;
  return rows.map((row) => ({
    id: row.id,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  }));
}

export async function revokeSignupCode(id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new PersonnelError('가입코드를 찾지 못했습니다.', 404);
  const response = await rest(`staff_signup_codes?id=eq.${id}&used_at=is.null&revoked_at=is.null`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ revoked_at: new Date().toISOString() }),
  });
  const rows = await response.json() as unknown[];
  if (!rows.length) throw new PersonnelError('사용했거나 이미 취소된 가입코드입니다.', 409);
}

export async function registerAccount(input: {
  kind: 'staff' | 'daily';
  name: string;
  accountId: string;
  password: string;
  passwordConfirm: string;
  phone: string;
  address: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  signupCode?: string;
}): Promise<void> {
  if (input.password !== input.passwordConfirm) throw new PersonnelError('비밀번호 확인이 일치하지 않습니다.', 400);
  const password = signupPassword(input.password);
  const accountId = normalizeAccountId(input.accountId);
  const name = normalizeDisplayName(input.name);
  if (!(await accountAvailable(accountId))) throw new PersonnelError('이미 사용 중인 아이디입니다.', 409);
  if (!canEncryptDailyData()) throw new PersonnelError('계좌번호를 저장할 암호화 키가 없습니다.', 503);
  const phone = clean(input.phone, 20, '연락처');
  const address = clean(input.address, 200, '주소');
  const bankName = clean(input.bankName, 40, '은행명');
  const holder = clean(input.accountHolder, 40, '예금주');
  const digits = String(input.accountNumber ?? '').replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 20) throw new PersonnelError('계좌번호를 확인하세요.', 400);
  if (input.kind === 'daily') {
    await createDailyWorker({
      displayName: name,
      accountId,
      password,
      phone,
      address,
      bankName,
      accountNumber: digits,
      accountHolder: holder,
      active: true,
    });
    return;
  }
  const code = clean(input.signupCode, 16, '가입코드');
  if (code.length < 8) throw new PersonnelError('직원 가입코드를 입력하세요.', 400);
  const cipher = encryptAccountNumber(digits);
  await signupRpc({
    p_account_id: accountId,
    p_display_name: name,
    p_password_hash: await hashPassword(password),
    p_phone: phone,
    p_address: address,
    p_bank_name: bankName,
    p_account_holder: holder,
    p_account_cipher: cipher,
    p_account_last4: digits.slice(-4),
    p_code_hash: codeHash(code),
  });
}

async function signupRpc(args: Record<string, unknown>): Promise<void> {
  const { base, key } = restBase();
  const response = await fetch(`${base}/rest/v1/rpc/register_staff_signup`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (response.ok) return;
  const body = await response.text();
  if (body.includes('PGRST202') || body.includes('42883') || body.includes('42703') || body.includes('does not exist')) {
    throw new PersonnelError(PERSONNEL_SQL_HINT, 503);
  }
  if (body.includes('23505')) throw new PersonnelError('이미 사용 중인 아이디입니다.', 409);
  if (body.includes('signup_code') || body.includes('signup_pending')) {
    throw new PersonnelError('가입코드가 없거나 만료되었거나 이미 사용되었습니다.', 400);
  }
  if (body.includes('signup_account')) throw new PersonnelError('가입 정보를 확인하세요.', 400);
  throw new PersonnelError('가입을 저장하지 못했습니다.', 500);
}

export async function listPersonnel(): Promise<Array<Record<string, unknown>>> {
  const [staffResponse, dailyResponse] = await Promise.all([
    rest('staff_accounts?select=id,account_id,display_name,status,phone,address,bank_name,account_holder,account_last4,resident_last,hire_date,leave_date,access_level&order=display_name.asc'),
    rest('daily_workers?select=id,account_id,display_name,status,phone,address,bank_name,account_holder,account_last4,resident_last,hire_date,leave_date&order=display_name.asc'),
  ]);
  const staff = await staffResponse.json() as Array<Record<string, unknown>>;
  const daily = await dailyResponse.json() as Array<Record<string, unknown>>;
  return [
    ...staff.map((row) => ({ ...row, kind: 'staff' })),
    ...daily.map((row) => ({ ...row, kind: 'daily' })),
  ];
}

export async function setEmployment(input: {
  kind: 'staff' | 'daily';
  id: string;
  active: boolean;
  leaveDate?: string;
  actorName: string;
  reason: string;
}): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) throw new PersonnelError('계정을 찾지 못했습니다.', 404);
  const reason = clean(input.reason, 200, '사유');
  if (reason.length < 2) throw new PersonnelError('사유를 2자 이상 입력하세요.', 400);
  const table = input.kind === 'staff' ? 'staff_accounts' : 'daily_workers';
  const currentResponse = await rest(`${table}?id=eq.${input.id}&select=status,session_version,leave_date`);
  const current = (await currentResponse.json() as Array<{ status: string; session_version: number; leave_date: string | null }>)[0];
  if (!current) throw new PersonnelError('계정을 찾지 못했습니다.', 404);
  const leaveDate = input.active ? null : (input.leaveDate || new Date().toISOString().slice(0, 10));
  await rest(`${table}?id=eq.${input.id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      status: input.active ? 'active' : 'disabled',
      leave_date: leaveDate,
      disabled_at: input.active ? null : new Date().toISOString(),
      session_version: current.session_version + 1,
      updated_at: new Date().toISOString(),
    }),
  });
  await rest('personnel_events', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      subject_kind: input.kind,
      subject_id: input.id,
      action: input.active ? 'rehire' : 'leave',
      reason,
      actor_name: input.actorName.slice(0, 80),
      before_detail: `${current.status}|${current.leave_date ?? ''}`,
      after_detail: `${input.active ? 'active' : 'disabled'}|${leaveDate ?? ''}`,
    }),
  });
}

export async function revealSecret(input: {
  kind: 'staff' | 'daily';
  id: string;
  field: 'account' | 'resident';
  actorName: string;
}): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) throw new PersonnelError('계정을 찾지 못했습니다.', 404);
  const table = input.kind === 'staff' ? 'staff_accounts' : 'daily_workers';
  const column = input.field === 'account' ? 'account_cipher' : 'resident_cipher';
  const response = await rest(`${table}?id=eq.${input.id}&select=${column}`);
  const row = (await response.json() as Array<Record<string, string>>)[0];
  const stored = row?.[column] ?? '';
  if (!stored) throw new PersonnelError('등록된 정보가 없습니다.', 404);
  await rest('personnel_privacy_views', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      subject_kind: input.kind,
      subject_id: input.id,
      field_name: input.field,
      actor_name: input.actorName.slice(0, 80),
    }),
  });
  return decryptAccountNumber(stored);
}
