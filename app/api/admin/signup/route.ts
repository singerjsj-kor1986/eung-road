import { NextResponse } from 'next/server';
import { adminError } from '@/lib/admin/http';
import { isLoginBlocked, loginClientKey, recordLoginFailure } from '@/lib/admin/loginAttempts';
import { accountAvailable, PersonnelError, registerAccount } from '@/lib/admin/personnel';
import { assertSameOrigin } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const accountId = new URL(request.url).searchParams.get('accountId') ?? '';
  try {
    const available = await accountAvailable(accountId);
    return NextResponse.json({ ok: true, available });
  } catch (error) {
    const message = error instanceof Error ? error.message : '아이디를 확인하지 못했습니다.';
    const status = error instanceof PersonnelError ? error.status : 400;
    return adminError(message, status);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '허용되지 않은 요청입니다.', 403);
  }
  const clientKey = `signup:${loginClientKey(request)}`;
  if (await isLoginBlocked(clientKey)) return adminError('가입 시도가 많습니다. 15분 뒤에 다시 시도하세요.', 429);
  const body = await request.json().catch(() => null) as {
    kind?: string;
    name?: string;
    accountId?: string;
    password?: string;
    passwordConfirm?: string;
    phone?: string;
    address?: string;
    bankName?: string;
    accountNumber?: string;
    accountHolder?: string;
    signupCode?: string;
  } | null;
  if (body?.kind !== 'staff' && body?.kind !== 'daily') return adminError('가입 유형을 선택하세요.', 400);
  try {
    await registerAccount({
      kind: body.kind,
      name: body.name ?? '',
      accountId: body.accountId ?? '',
      password: body.password ?? '',
      passwordConfirm: body.passwordConfirm ?? '',
      phone: body.phone ?? '',
      address: body.address ?? '',
      bankName: body.bankName ?? '',
      accountNumber: body.accountNumber ?? '',
      accountHolder: body.accountHolder ?? '',
      signupCode: body.signupCode,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    await recordLoginFailure(clientKey);
    const message = error instanceof Error ? error.message : '가입하지 못했습니다.';
    const status = error instanceof PersonnelError ? error.status : 400;
    return adminError(message, status);
  }
}
