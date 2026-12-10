import crypto from 'crypto';
import { getSupabaseServerKey } from './repository';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

interface AttemptBucket {
  failures: number;
  resetAt: number;
}

const memoryAttempts = new Map<string, AttemptBucket>();
let sharedStoreAvailable: boolean | null = null;

export function loginClientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  const realIp = request.headers.get('x-real-ip')?.trim() ?? '';
  const raw = (forwarded || realIp || 'unknown').slice(0, 80);
  const secret = process.env.ADMIN_SESSION_SECRET ?? 'login';
  return crypto.createHash('sha256').update(`${secret}:${raw}`).digest('hex');
}

function memoryBucket(key: string): AttemptBucket | null {
  const bucket = memoryAttempts.get(key);
  if (!bucket) return null;
  if (bucket.resetAt <= Date.now()) {
    memoryAttempts.delete(key);
    return null;
  }
  return bucket;
}

async function sharedAttempt(action: 'status' | 'fail' | 'clear', key: string): Promise<boolean | null> {
  if (sharedStoreAvailable === false) return null;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const apiKey = getSupabaseServerKey();
  if (!base || !apiKey) return null;
  try {
    const response = await fetch(`${base}/rest/v1/rpc/admin_login_attempt`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_key: key, p_action: action }),
    });
    if (!response.ok) {
      if (response.status === 404) sharedStoreAvailable = false;
      return null;
    }
    sharedStoreAvailable = true;
    const data = (await response.json()) as { blocked?: boolean };
    return Boolean(data.blocked);
  } catch {
    return null;
  }
}

export async function isLoginBlocked(key: string): Promise<boolean> {
  const shared = await sharedAttempt('status', key);
  if (shared !== null) return shared;
  return (memoryBucket(key)?.failures ?? 0) >= MAX_FAILURES;
}

export async function recordLoginFailure(key: string): Promise<void> {
  const shared = await sharedAttempt('fail', key);
  if (shared !== null) return;
  const bucket = memoryBucket(key);
  if (!bucket) {
    memoryAttempts.set(key, { failures: 1, resetAt: Date.now() + WINDOW_MS });
    return;
  }
  bucket.failures += 1;
}

export async function clearLoginFailures(key: string): Promise<void> {
  memoryAttempts.delete(key);
  await sharedAttempt('clear', key);
}
