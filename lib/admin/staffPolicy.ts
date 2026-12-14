import crypto from 'crypto';
import { promisify } from 'util';

const ACCOUNT_ID = /^[a-z][a-z0-9-]{2,31}$/;
const scryptAsync = promisify(crypto.scrypt);

export function normalizeAccountId(value: string): string {
  const accountId = value.normalize('NFKC').trim().toLowerCase();
  if (!ACCOUNT_ID.test(accountId)) {
    throw new Error('아이디는 영문 소문자로 시작하고, 영문·숫자·하이픈 3~32자로 입력하세요.');
  }
  return accountId;
}

export function normalizeDisplayName(value: string): string {
  const name = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 40 || /[\u0000-\u001f]/.test(name)) {
    throw new Error('이름은 40자 이내로 입력하세요.');
  }
  return name;
}

export function normalizePassword(value: string): string {
  const password = value.normalize('NFKC');
  if (password !== value.trim() || password.length < 4 || password.length > 64 || /[\u0000-\u001f]/.test(password)) {
    throw new Error('비밀번호는 4자 이상 64자 이하로 입력하세요.');
  }
  return password;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = (await scryptAsync(password, salt, 32)) as Buffer;
  return `scrypt$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltPart, hashPart] = stored.split('$');
  if (scheme !== 'scrypt' || !saltPart || !hashPart) return false;
  try {
    const salt = Buffer.from(saltPart, 'base64url');
    const expected = Buffer.from(hashPart, 'base64url');
    if (salt.length < 16 || expected.length < 16) return false;
    const actual = (await scryptAsync(password, salt, expected.length)) as Buffer;
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
