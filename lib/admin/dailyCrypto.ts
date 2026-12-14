import crypto from 'crypto';

const KEY_NAME = 'DAILY_WORKER_DATA_KEY';
const PREVIOUS_KEY_NAME = 'DAILY_WORKER_DATA_KEY_PREVIOUS';

/**
 * 키는 32바이트 난수의 base64만 받습니다. 문장을 SHA-256으로 바꾸지 않습니다.
 * 암호문마다 crypto.randomBytes(12)로 nonce를 새로 만들고 암호문 안에 저장합니다.
 * 키 교체: 기존 키를 DAILY_WORKER_DATA_KEY_PREVIOUS에 옮기고, 새 난수 키를 DAILY_WORKER_DATA_KEY에 넣습니다.
 * 이후 저장분은 v2, 기존 저장분은 v1으로 읽습니다. 키 원문은 서버 환경변수에만 둡니다.
 */
function decodeKey(raw: string | undefined): Buffer | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  const base64url = text.includes('-') || text.includes('_');
  if (base64url ? !/^[A-Za-z0-9_-]+$/.test(text) : !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const key = Buffer.from(text, base64url ? 'base64url' : 'base64');
  if (key.length !== 32) return null;
  const canonical = key.toString(base64url ? 'base64url' : 'base64').replace(/=+$/, '');
  if (canonical !== text.replace(/=+$/, '')) return null;
  return key;
}

export function canEncryptDailyData(): boolean {
  return decodeKey(process.env[KEY_NAME]) !== null;
}

function currentKey(): Buffer {
  const key = decodeKey(process.env[KEY_NAME]);
  if (!key) {
    throw new Error('계좌번호를 저장하려면 DAILY_WORKER_DATA_KEY에 32바이트 난수의 base64 값을 설정하세요.');
  }
  return key;
}

function keyForVersion(version: string): Buffer {
  if (version === 'v2') return currentKey();
  const previous = decodeKey(process.env[PREVIOUS_KEY_NAME]);
  if (previous) return previous;
  return currentKey();
}

export function encryptAccountNumber(plain: string): string {
  const previous = decodeKey(process.env[PREVIOUS_KEY_NAME]);
  const version = previous ? 'v2' : 'v1';
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', currentKey(), nonce);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${version}.${nonce.toString('base64url')}.${tag.toString('base64url')}.${data.toString('base64url')}`;
}

export function decryptAccountNumber(stored: string): string {
  const [version, noncePart, tagPart, dataPart] = stored.split('.');
  if ((version !== 'v1' && version !== 'v2') || !noncePart || !tagPart || !dataPart) {
    throw new Error('계좌 암호문을 읽지 못했습니다.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyForVersion(version), Buffer.from(noncePart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataPart, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
