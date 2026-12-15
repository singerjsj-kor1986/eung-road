import { NextResponse } from 'next/server';
import { adminError, requireOwner } from '@/lib/admin/http';
import { issueSignupCode, listSignupCodes, PersonnelError, revokeSignupCode } from '@/lib/admin/personnel';

export const dynamic = 'force-dynamic';

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : '가입코드를 처리하지 못했습니다.';
  const status = error instanceof PersonnelError ? error.status : 400;
  return adminError(message, status);
}

export async function GET(request: Request) {
  const auth = await requireOwner(request);
  if (auth.error) return auth.error;
  try {
    return NextResponse.json({ ok: true, codes: await listSignupCodes() });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  const auth = await requireOwner(request);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => null) as { days?: number; id?: string; action?: string } | null;
  try {
    if (body?.action === 'revoke') {
      await revokeSignupCode(String(body.id ?? ''));
      return NextResponse.json({ ok: true });
    }
    const issued = await issueSignupCode(Number(body?.days ?? 7), auth.actor?.name ?? '대표');
    return NextResponse.json({ ok: true, ...issued });
  } catch (error) {
    return fail(error);
  }
}
