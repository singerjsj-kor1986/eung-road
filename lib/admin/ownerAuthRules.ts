import crypto from 'crypto';

/** 대표 로그인과 세션이 환경변수로 우회되지 않는지 판별합니다. 데이터베이스에 접근하지 않습니다. */

export type OwnerLookup = 'migrated' | 'unmigrated' | 'unavailable';

/** 전환 이후이거나 데이터베이스 상태를 확인하지 못하면 환경변수 비밀번호를 쓰지 않습니다. */
export function envLoginAllowed(lookup: OwnerLookup): boolean {
  return lookup === 'unmigrated';
}

export type OwnerPasswordSource = 'database' | 'env' | 'staff';

export function ownerPasswordSource(input: {
  migrated: boolean;
  loginId: string;
  ownerAccountId: string | null;
  envLoginId: string;
}): OwnerPasswordSource {
  const loginId = input.loginId.trim().toLowerCase();
  if (input.migrated) {
    if (input.ownerAccountId && loginId === input.ownerAccountId) return 'database';
    return 'staff';
  }
  if (input.envLoginId && loginId === input.envLoginId.trim().toLowerCase()) return 'env';
  return 'staff';
}

export function ownerSessionValid(input: {
  migrated: boolean;
  sessionVersion: number | null;
  storedVersion: number | null;
  sessionAccountId: string | null;
  ownerAccountId: string | null;
}): boolean {
  if (!input.sessionAccountId) return false;
  if (!input.migrated) return true;
  return input.sessionVersion !== null
    && input.storedVersion !== null
    && input.sessionVersion === input.storedVersion
    && input.sessionAccountId === input.ownerAccountId;
}

export function replacementPasswordError(sameAsCurrent: boolean, sameAsEnv: boolean): string | null {
  if (sameAsEnv) return '새 비밀번호는 기존 환경변수 비밀번호와 달라야 합니다.';
  if (sameAsCurrent) return '새 비밀번호는 현재 비밀번호와 달라야 합니다.';
  return null;
}

const RECOVERY_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

export function normalizeRecoveryCode(value: string): string {
  const compact = value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!/^[abcdefghijkmnpqrstuvwxyz23456789]{16}$/.test(compact)) {
    throw new Error('복구 코드를 확인하세요.');
  }
  return compact;
}

export function formatRecoveryCode(compact: string): string {
  return compact.match(/.{1,4}/g)?.join('-') ?? compact;
}

export function generateRecoveryCode(randomInt: (max: number) => number = defaultRandomInt): string {
  let compact = '';
  for (let index = 0; index < 16; index += 1) {
    compact += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  }
  return formatRecoveryCode(compact);
}

function defaultRandomInt(max: number): number {
  return crypto.randomInt(max);
}
