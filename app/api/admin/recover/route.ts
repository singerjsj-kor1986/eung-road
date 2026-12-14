import { adminError } from '@/lib/admin/http';
import { clearLoginFailures, isLoginBlocked, loginClientKey, recordLoginFailure } from '@/lib/admin/loginAttempts';
import { OwnerAccountError, recoverOwnerAccount } from '@/lib/admin/ownerAccount';
import { assertSameOrigin, isSessionSecretConfigured } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

const INVALID = '복구 코드 또는 계정 정보가 올바르지 않습니다.';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '허용되지 않은 요청입니다.', 403);
  }
  if (!isSessionSecretConfigured()) {
    return adminError('관리자 인증 환경변수가 설정되지 않아 복구할 수 없습니다.', 503);
  }
  const clientKey = loginClientKey(request);
  if (await isLoginBlocked(clientKey)) {
    return adminError('복구 시도가 많습니다. 15분 뒤에 다시 시도하세요.', 429);
  }
  try {
    const body = (await request.json()) as {
      recoveryCode?: string;
      accountId?: string;
      newPassword?: string;
      confirmPassword?: string;
    };
    const result = await recoverOwnerAccount({
      recoveryCode: String(body.recoveryCode ?? ''),
      accountId: String(body.accountId ?? ''),
      newPassword: String(body.newPassword ?? ''),
      confirmPassword: String(body.confirmPassword ?? ''),
    });
    await clearLoginFailures(clientKey);
    return Response.json({ ok: true, accountId: result.accountId, recoveryCode: result.recoveryCode });
  } catch (error) {
    if (error instanceof OwnerAccountError && (error.status === 401 || error.status === 404)) {
      await recordLoginFailure(clientKey);
      return adminError(INVALID, 401);
    }
    if (error instanceof OwnerAccountError) return adminError(error.message, error.status);
    await recordLoginFailure(clientKey);
    return adminError(INVALID, 401);
  }
}
