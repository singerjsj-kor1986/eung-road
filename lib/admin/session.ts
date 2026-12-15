import crypto from 'crypto';
import { cookies } from 'next/headers';
import { AdminRole } from './actor';

const COOKIE_NAME = 'eung_admin_session';
const DEFAULT_MAX_AGE_SECONDS = 60 * 60 * 12;
const REMEMBER_MANAGER_SECONDS = 60 * 60 * 24 * 7;
const REMEMBER_FIELD_SECONDS = 60 * 60 * 24 * 30;

export function sessionLifetime(role: AdminRole, remember: boolean): number {
  if (!remember) return DEFAULT_MAX_AGE_SECONDS;
  return role === 'owner' || role === 'bookkeeper' ? REMEMBER_MANAGER_SECONDS : REMEMBER_FIELD_SECONDS;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdminSession {
  role: AdminRole;
  name: string;
  exp: number;
  email: string | null;
  staffId: string | null;
  accountId: string | null;
  sessionVersion: number | null;
}

export function ownerLoginId(): string {
  return (process.env.ADMIN_LOGIN_ID || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
}

export function isSessionSecretConfigured(): boolean {
  return (process.env.ADMIN_SESSION_SECRET ?? '').length >= 16;
}

export function isAdminAuthConfigured(): boolean {
  const loginId = ownerLoginId();
  const password = process.env.ADMIN_PASSWORD ?? '';
  return loginId.length >= 3 && password.length >= 4 && isSessionSecretConfigured();
}

export function matchesEnvPassword(password: string): boolean {
  const expected = process.env.ADMIN_PASSWORD ?? '';
  if (expected.length < 4 || password.length < 4) return false;
  return safeEqual(password, expected);
}

function digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value).digest();
}

function safeEqual(left: string, right: string): boolean {
  return crypto.timingSafeEqual(digest(left), digest(right));
}

export function verifyOwnerCredentials(loginId: string, password: string): boolean {
  if (!isAdminAuthConfigured()) return false;
  const idOk = safeEqual(loginId.trim().toLowerCase(), ownerLoginId());
  const passwordOk = safeEqual(password, process.env.ADMIN_PASSWORD ?? '');
  return idOk && passwordOk;
}

export function isOwnerLoginId(loginId: string): boolean {
  if (!isAdminAuthConfigured()) return false;
  return safeEqual(loginId.trim().toLowerCase(), ownerLoginId());
}

function sign(payload: string): string {
  return crypto
    .createHmac('sha256', process.env.ADMIN_SESSION_SECRET!)
    .update(payload)
    .digest('base64url');
}

interface SessionPayload {
  role?: AdminRole;
  email?: string;
  name?: string;
  staffId?: string;
  accountId?: string;
  sessionVersion?: number;
  exp: number;
}

export function createSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

export function readSessionToken(token: string | undefined): AdminSession | null {
  if (!token || !isSessionSecretConfigured()) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature || !safeEqual(signature, sign(payload))) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionPayload;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (parsed.role === 'employee' || parsed.role === 'bookkeeper' || parsed.role === 'daily') {
      if (!parsed.staffId || !UUID.test(parsed.staffId)) return null;
      if (!parsed.accountId || !/^[a-z][a-z0-9-]{2,31}$/.test(parsed.accountId)) return null;
      if (!Number.isInteger(parsed.sessionVersion) || (parsed.sessionVersion ?? 0) < 1) return null;
      if (!parsed.name?.trim()) return null;
      return {
        role: parsed.role,
        name: parsed.name.trim(),
        exp: parsed.exp,
        email: null,
        staffId: parsed.staffId,
        accountId: parsed.accountId,
        sessionVersion: parsed.sessionVersion ?? null,
      };
    }
    if (parsed.role && parsed.role !== 'owner') return null;
    if (!parsed.email || typeof parsed.email !== 'string') return null;
    const accountId = (parsed.accountId || parsed.email).trim().toLowerCase();
    return {
      role: 'owner',
      name: '대표',
      exp: parsed.exp,
      email: accountId,
      staffId: null,
      accountId,
      sessionVersion: Number.isInteger(parsed.sessionVersion) ? parsed.sessionVersion ?? null : null,
    };
  } catch {
    return null;
  }
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const jar = await cookies();
  return readSessionToken(jar.get(COOKIE_NAME)?.value);
}

async function writeSession(token: string, maxAge: number): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  });
}

export async function setOwnerSession(loginId: string, sessionVersion: number | null = null, remember = false): Promise<void> {
  const accountId = loginId.trim().toLowerCase();
  const maxAge = sessionLifetime('owner', remember);
  await writeSession(createSessionToken({
    role: 'owner',
    email: accountId,
    accountId,
    name: '대표',
    ...(sessionVersion ? { sessionVersion } : {}),
    exp: Date.now() + maxAge * 1000,
  }), maxAge);
}

export async function setEmployeeSession(input: {
  staffId: string;
  accountId: string;
  name: string;
  sessionVersion: number;
  role?: 'employee' | 'bookkeeper' | 'daily';
  remember?: boolean;
}): Promise<void> {
  const role = input.role === 'bookkeeper' ? 'bookkeeper' : input.role === 'daily' ? 'daily' : 'employee';
  const maxAge = sessionLifetime(role, input.remember === true);
  await writeSession(createSessionToken({
    role,
    staffId: input.staffId,
    accountId: input.accountId,
    name: input.name.trim(),
    sessionVersion: input.sessionVersion,
    exp: Date.now() + maxAge * 1000,
  }), maxAge);
}

export async function clearAdminSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  if (!origin) {
    if (request.method === 'GET' || request.method === 'HEAD') return;
    throw new Error('요청 출처를 확인할 수 없습니다.');
  }
  const host = request.headers.get('host');
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new Error('요청 출처를 확인할 수 없습니다.');
  }
  if (!host || originHost !== host) {
    throw new Error('허용되지 않은 요청입니다.');
  }
}
