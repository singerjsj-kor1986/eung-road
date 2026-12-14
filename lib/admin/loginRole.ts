export type LoginIdentity = 'owner' | 'staff' | 'daily' | 'conflict' | 'none';

/** 같은 아이디가 두 역할 이상이면 어느 역할로도 로그인하지 않습니다. */
export function exclusiveLoginRole(input: { owner: boolean; staff: boolean; daily: boolean }): LoginIdentity {
  const matches = Number(input.owner) + Number(input.staff) + Number(input.daily);
  if (matches > 1) return 'conflict';
  if (input.owner) return 'owner';
  if (input.staff) return 'staff';
  if (input.daily) return 'daily';
  return 'none';
}
