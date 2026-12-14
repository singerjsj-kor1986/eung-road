import { NextResponse } from 'next/server';
import { AdminActor } from './actor';
import { assertSameOrigin, getAdminSession } from './session';
import { actorFromSession, StaffStoreError } from './staffStore';

export function adminError(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function resolveAdminActor(): Promise<{ actor: AdminActor | null; unavailable: string | null }> {
  const session = await getAdminSession();
  if (!session) return { actor: null, unavailable: null };
  try {
    const actor = await actorFromSession(session);
    return { actor, unavailable: null };
  } catch (error) {
    const message = error instanceof StaffStoreError ? error.message : '직원 인증을 확인하지 못했습니다.';
    return { actor: null, unavailable: message };
  }
}

async function authorize(request: Request): Promise<{ error: NextResponse; actor: null } | { error: null; actor: AdminActor }> {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return { error: adminError(error instanceof Error ? error.message : '허용되지 않은 요청입니다.', 403), actor: null };
  }

  const resolved = await resolveAdminActor();
  if (resolved.unavailable) return { error: adminError(resolved.unavailable, 503), actor: null };
  if (!resolved.actor) return { error: adminError('관리자 로그인이 필요합니다.', 401), actor: null };
  return { error: null, actor: resolved.actor };
}

export async function requireAdmin(request: Request) {
  const auth = await authorize(request);
  if (auth.error) return auth;
  if (auth.actor.role === 'daily') {
    return { error: adminError('일용직 계정은 현장관리에 접근할 수 없습니다.', 403), actor: null };
  }
  return auth;
}

export async function requireOwner(request: Request) {
  const auth = await authorize(request);
  if (auth.error) return auth;
  if (auth.actor.role !== 'owner') {
    return { error: adminError('대표 관리자만 직원 계정을 관리할 수 있습니다.', 403), actor: null };
  }
  return auth;
}

export async function requireDaily(request: Request) {
  const auth = await authorize(request);
  if (auth.error) return auth;
  if (auth.actor.role !== 'daily' || !auth.actor.staffId) {
    return { error: adminError('일용직 계정만 본인 출퇴근을 사용할 수 있습니다.', 403), actor: null };
  }
  const staffId: string = auth.actor.staffId;
  return { error: null, actor: { ...auth.actor, staffId } };
}

/** 대표와 경리. 일반 직원과 일용직은 화면과 API 모두에서 거절합니다. */
export async function requireManager(request: Request) {
  const auth = await authorize(request);
  if (auth.error) return auth;
  if (auth.actor.role !== 'owner' && auth.actor.role !== 'bookkeeper') {
    return { error: adminError('대금 관리와 경리 정보는 대표 또는 경리만 볼 수 있습니다.', 403), actor: null };
  }
  return auth;
}
