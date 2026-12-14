import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { isFieldDatabaseConfigured } from '@/lib/admin/repository';
import { completeFieldPhotoUpload } from '@/lib/admin/photos';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) return adminError('데이터베이스가 연결되지 않아 사진을 저장하지 않았습니다.', 503);

  try {
    const body = (await request.json()) as {
      photoId?: string;
      jobId?: string;
      phase?: string;
      memo?: string;
      capturedAt?: string;
      originalName?: string;
      hasPreview?: boolean;
      width?: number | null;
      height?: number | null;
    };
    const photo = await completeFieldPhotoUpload({
      photoId: String(body.photoId ?? ''),
      jobId: String(body.jobId ?? ''),
      phase: String(body.phase ?? ''),
      memo: String(body.memo ?? ''),
      capturedAt: String(body.capturedAt ?? ''),
      originalName: String(body.originalName ?? ''),
      hasPreview: Boolean(body.hasPreview),
      width: body.width ?? null,
      height: body.height ?? null,
      uploadedByStaffId: auth.actor.staffId,
    });
    return NextResponse.json({ ok: true, photo }, { status: 201 });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '사진을 저장하지 못했습니다.', 400);
  }
}
