import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { isFieldDatabaseConfigured } from '@/lib/admin/repository';
import { listFieldPhotos, photoCounts, prepareFieldPhotoUpload } from '@/lib/admin/photos';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) return adminError('데이터베이스가 연결되지 않았습니다.', 503);

  try {
    const jobId = new URL(request.url).searchParams.get('jobId')?.trim() ?? '';
    if (!jobId) {
      const counts = await photoCounts();
      return NextResponse.json({ ok: true, counts });
    }
    const photos = await listFieldPhotos(jobId);
    return NextResponse.json({ ok: true, photos });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '현장 사진을 불러오지 못했습니다.', 400);
  }
}

/** 파일 본문은 받지 않습니다. 비공개 저장소로 직접 올릴 주소만 만듭니다. */
export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) return adminError('데이터베이스가 연결되지 않아 사진을 저장하지 않았습니다.', 503);
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('multipart/form-data')) {
    return adminError('사진 파일은 서버 함수를 거치지 않고 비공개 저장소로 직접 전송해야 합니다.', 413);
  }

  try {
    const body = (await request.json()) as {
      jobId?: string;
      phase?: string;
      memo?: string;
      capturedAt?: string;
      byteSize?: number;
      header?: string;
    };
    const prepared = await prepareFieldPhotoUpload({
      jobId: String(body.jobId ?? ''),
      phase: String(body.phase ?? ''),
      memo: String(body.memo ?? ''),
      capturedAt: String(body.capturedAt ?? ''),
      byteSize: Number(body.byteSize ?? 0),
      header: String(body.header ?? ''),
    });
    return NextResponse.json({ ok: true, ...prepared });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '사진 업로드를 시작하지 못했습니다.', 400);
  }
}
