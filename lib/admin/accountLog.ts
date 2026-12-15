import { getSupabaseServerKey, isFieldDatabaseConfigured } from './repository';

export const ACCOUNT_SQL_HINT = '대표 계정 전환을 저장하려면 Supabase SQL Editor에서 supabase/owner-account.sql 을 실행하세요. 기존 직원, 현장, 사진, 시공 실적은 삭제되지 않습니다.';

export type AccountEventAction =
  | 'owner_migrated'
  | 'owner_id_changed'
  | 'owner_password_changed'
  | 'owner_recovery_rotated'
  | 'owner_recovered'
  | 'staff_created'
  | 'staff_updated'
  | 'staff_password_reset'
  | 'staff_disabled'
  | 'staff_enabled'
  | 'staff_deleted'
  | 'staff_restored'
  | 'staff_password_changed';

export interface AccountEvent {
  id: string;
  actorRole: 'owner' | 'employee' | 'recovery';
  actorAccountId: string;
  action: AccountEventAction;
  targetAccountId: string;
  createdAt: string;
}

function missingTable(body: string, status: number): boolean {
  return status === 404 || body.includes('PGRST205') || body.includes('42P01') || body.includes('does not exist');
}

async function accountRest(path: string, init: RequestInit = {}): Promise<{ ok: true; response: Response } | { ok: false; missing: boolean }> {
  if (!isFieldDatabaseConfigured()) return { ok: false, missing: true };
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
    return { ok: false, missing: missingTable(body, response.status) };
  }
  return { ok: true, response };
}

/** 비밀번호와 복구 코드는 받지 않습니다. 테이블이 없으면 기존 기능이 멈추지 않도록 건너뜁니다. */
export async function recordAccountEvent(event: {
  actorRole: AccountEvent['actorRole'];
  actorAccountId: string;
  action: AccountEventAction;
  targetAccountId: string;
}): Promise<void> {
  const result = await accountRest('account_events', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      actor_role: event.actorRole,
      actor_account_id: event.actorAccountId.slice(0, 80),
      action: event.action,
      target_account_id: event.targetAccountId.slice(0, 80),
    }),
  });
  if (!result.ok && !result.missing) {
    throw new Error('계정 변경 이력을 기록하지 못했습니다.');
  }
}

export async function listAccountEvents(limit = 20): Promise<AccountEvent[]> {
  const result = await accountRest(
    `account_events?select=id,actor_role,actor_account_id,action,target_account_id,created_at&order=created_at.desc&limit=${limit}`,
    { headers: { Accept: 'application/json' } }
  );
  if (!result.ok) return [];
  const rows = (await result.response.json()) as Array<{
    id: string;
    actor_role: AccountEvent['actorRole'];
    actor_account_id: string;
    action: AccountEventAction;
    target_account_id: string;
    created_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    actorRole: row.actor_role,
    actorAccountId: row.actor_account_id,
    action: row.action,
    targetAccountId: row.target_account_id,
    createdAt: row.created_at,
  }));
}
