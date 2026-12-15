import { NextResponse } from 'next/server';
import { adminError } from '@/lib/admin/http';
import { clearLoginFailures, isLoginBlocked, loginClientKey, recordLoginFailure } from '@/lib/admin/loginAttempts';
import { authenticateDatabaseOwner, getOwnerState, OwnerAccountError } from '@/lib/admin/ownerAccount';
import { envLoginAllowed, ownerPasswordSource } from '@/lib/admin/ownerAuthRules';
import { authenticateDaily, DailyStoreError, dailyAccountTaken, staffAccountExists } from '@/lib/admin/dailyStore';
import { exclusiveLoginRole } from '@/lib/admin/loginRole';
import { authenticateStaff, StaffStoreError } from '@/lib/admin/staffStore';
import {
  assertSameOrigin,
  isAdminAuthConfigured,
  isOwnerLoginId,
  isSessionSecretConfigured,
  ownerLoginId,
  setEmployeeSession,
  setOwnerSession,
  verifyOwnerCredentials,
} from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

const INVALID = '아이디 또는 비밀번호가 올바르지 않습니다.';
const SHARED_ID = '같은 아이디가 다른 역할에도 있어 로그인할 수 없습니다.';

async function roleConflict(accountId: string, role: 'owner' | 'staff' | 'daily', ownerAccountId: string | null): Promise<boolean> {
  const owner = role === 'owner' || isOwnerLoginId(accountId) || (ownerAccountId !== null && accountId === ownerAccountId);
  const staff = role === 'staff' ? true : await staffAccountExists(accountId);
  const daily = role === 'daily' ? true : await dailyAccountTaken(accountId);
  return exclusiveLoginRole({ owner, staff, daily }) === 'conflict';
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '허용되지 않은 요청입니다.', 403);
  }

  if (!isSessionSecretConfigured()) {
    return adminError('관리자 인증 환경변수가 설정되지 않아 로그인할 수 없습니다.', 503);
  }

  const clientKey = loginClientKey(request);
  if (await isLoginBlocked(clientKey)) {
    return adminError('로그인 시도가 많습니다. 15분 뒤에 다시 시도하세요.', 429);
  }

  const body = (await request.json().catch(() => null)) as { loginId?: string; password?: string; remember?: boolean } | null;
  const loginId = body?.loginId ?? '';
  const password = body?.password ?? '';
  const remember = body?.remember === true;

  let lookup: 'migrated' | 'unmigrated' | 'unavailable' = 'unavailable';
  let ownerAccountId: string | null = null;
  try {
    const owner = await getOwnerState();
    lookup = owner.migrated ? 'migrated' : 'unmigrated';
    ownerAccountId = owner.migrated ? owner.accountId : null;
  } catch {
    lookup = 'unavailable';
  }

  if (lookup === 'migrated') {
    try {
      const result = await authenticateDatabaseOwner(loginId, password);
      if (result.matchedId && result.ok) {
        if (await roleConflict(result.accountId, 'owner', result.accountId)) return adminError(SHARED_ID, 409);
        await clearLoginFailures(clientKey);
        await setOwnerSession(result.accountId, result.sessionVersion, remember);
        return NextResponse.json({ ok: true, role: 'owner', name: '대표' });
      }
      if (result.matchedId && !result.ok) {
        await recordLoginFailure(clientKey);
        return adminError(INVALID, 401);
      }
    } catch (error) {
      if (error instanceof OwnerAccountError) return adminError(error.message, error.status);
      return adminError('대표 계정을 확인하지 못해 로그인할 수 없습니다.', 503);
    }
  } else if (lookup === 'unavailable') {
    // 데이터베이스 오류. 환경변수 비밀번호는 확인하지 않고 직원 로그인만 시도합니다.
  } else if (envLoginAllowed(lookup) && !isAdminAuthConfigured()) {
    return adminError('관리자 인증 환경변수가 설정되지 않아 로그인할 수 없습니다.', 503);
  } else if (envLoginAllowed(lookup) && ownerPasswordSource({
    migrated: false,
    loginId,
    ownerAccountId: null,
    envLoginId: ownerLoginId(),
  }) === 'env') {
    if (!verifyOwnerCredentials(loginId, password)) {
      await recordLoginFailure(clientKey);
      return adminError(INVALID, 401);
    }
    if (await roleConflict(loginId.trim().toLowerCase(), 'owner', null)) return adminError(SHARED_ID, 409);
    await clearLoginFailures(clientKey);
    await setOwnerSession(loginId, null, remember);
    return NextResponse.json({ ok: true, role: 'owner', name: '대표' });
  }

  if (lookup === 'migrated' && ownerAccountId && loginId.trim().toLowerCase() === ownerAccountId) {
    await recordLoginFailure(clientKey);
    return adminError(INVALID, 401);
  }

  try {
    const staff = await authenticateStaff(loginId, password);
    if (staff.ok) {
      if (await roleConflict(staff.accountId, 'staff', ownerAccountId)) return adminError(SHARED_ID, 409);
      await clearLoginFailures(clientKey);
      const role = staff.accessLevel === 'admin' ? 'bookkeeper' : 'employee';
      await setEmployeeSession({ ...staff, role, remember });
      return NextResponse.json({ ok: true, role, name: staff.name });
    }
    if (staff.pending) return adminError('권한 부여 대기 중입니다. 대표가 권한을 부여한 뒤 로그인할 수 있습니다.', 403);
    if (staff.inactive) return adminError('사용이 중지된 계정입니다. 대표 관리자에게 문의하세요.', 403);
    if (staff.found) {
      await recordLoginFailure(clientKey);
      return adminError(INVALID, 401);
    }
  } catch (error) {
    if (error instanceof StaffStoreError) return adminError(error.message, error.status);
    await recordLoginFailure(clientKey);
    return adminError(INVALID, 401);
  }

  try {
    const daily = await authenticateDaily(loginId, password);
    if (!daily.ok) {
      if (daily.inactive) return adminError('사용이 중지된 계정입니다. 대표 관리자에게 문의하세요.', 403);
      await recordLoginFailure(clientKey);
      return adminError(INVALID, 401);
    }
    if (await roleConflict(daily.accountId, 'daily', ownerAccountId)) return adminError(SHARED_ID, 409);
    await clearLoginFailures(clientKey);
    await setEmployeeSession({ ...daily, role: 'daily', remember });
    return NextResponse.json({ ok: true, role: 'daily', name: daily.name });
  } catch (error) {
    if (error instanceof DailyStoreError && error.status !== 503) return adminError(error.message, error.status);
    await recordLoginFailure(clientKey);
    return adminError(INVALID, 401);
  }
}
