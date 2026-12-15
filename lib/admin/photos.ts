import { detectImage, PHOTO_BYTE_LIMIT, readCapturedDate } from './imageFile';
import { assertJobMutable, getSupabaseServerKey } from './repository';
import { FieldPhoto, PhotoPhase } from './types';

const BUCKET = 'field-photos';
const PHASES = new Set<PhotoPhase>(['before', 'during', 'after']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/(original\.(jpg|png|webp|heic)|preview\.jpg)$/i;

interface PhotoRow {
  id: string;
  job_id: string;
  storage_path: string;
  preview_path?: string | null;
  caption: string | null;
  phase?: PhotoPhase | null;
  captured_at?: string | null;
  content_type?: string | null;
  byte_size?: number | null;
  width?: number | null;
  height?: number | null;
  original_name?: string | null;
  sort_order?: number | null;
  uploaded_by_staff_id?: string | null;
  created_at: string;
}

interface PackedPhoto {
  v: 1;
  phase: PhotoPhase;
  memo: string;
  capturedAt: string | null;
  previewPath: string | null;
  contentType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  originalName: string;
  sortOrder: number;
}

let columnMode: boolean | null = null;
let photoStaffReady = false;

function assertUuid(value: string, label: string) {
  if (!UUID.test(value)) throw new Error(`${label}가 올바르지 않습니다.`);
}

function asPhase(value: unknown): PhotoPhase {
  return PHASES.has(value as PhotoPhase) ? (value as PhotoPhase) : 'after';
}

function parsePacked(caption: string | null): PackedPhoto | null {
  if (!caption?.startsWith('{"v":1')) return null;
  try {
    const parsed = JSON.parse(caption) as Partial<PackedPhoto>;
    if (parsed.v !== 1) return null;
    return {
      v: 1,
      phase: asPhase(parsed.phase),
      memo: typeof parsed.memo === 'string' ? parsed.memo : '',
      capturedAt: typeof parsed.capturedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.capturedAt) ? parsed.capturedAt : null,
      previewPath: typeof parsed.previewPath === 'string' ? parsed.previewPath : null,
      contentType: typeof parsed.contentType === 'string' ? parsed.contentType : 'image/jpeg',
      byteSize: typeof parsed.byteSize === 'number' ? parsed.byteSize : 0,
      width: typeof parsed.width === 'number' ? parsed.width : null,
      height: typeof parsed.height === 'number' ? parsed.height : null,
      originalName: typeof parsed.originalName === 'string' ? parsed.originalName : '',
      sortOrder: typeof parsed.sortOrder === 'number' ? parsed.sortOrder : 0,
    };
  } catch {
    return null;
  }
}

function rowToPhoto(row: PhotoRow): FieldPhoto {
  const packed = parsePacked(row.caption);
  if (packed) {
    return {
      id: row.id,
      jobId: row.job_id,
      phase: packed.phase,
      memo: packed.memo,
      capturedAt: packed.capturedAt,
      uploadedAt: row.created_at,
      contentType: packed.contentType,
      byteSize: packed.byteSize,
      width: packed.width,
      height: packed.height,
      originalName: packed.originalName,
      sortOrder: packed.sortOrder,
      uploadedByStaffId: typeof row.uploaded_by_staff_id === 'string' ? row.uploaded_by_staff_id : null,
    };
  }
  return {
    id: row.id,
    jobId: row.job_id,
    phase: asPhase(row.phase),
    memo: row.caption ?? '',
    capturedAt: row.captured_at?.slice(0, 10) ?? null,
    uploadedAt: row.created_at,
    contentType: row.content_type || 'image/jpeg',
    byteSize: row.byte_size ?? 0,
    width: row.width ?? null,
    height: row.height ?? null,
    originalName: row.original_name ?? '',
    sortOrder: row.sort_order ?? 0,
    uploadedByStaffId: typeof row.uploaded_by_staff_id === 'string' ? row.uploaded_by_staff_id : null,
  };
}

function previewOf(row: PhotoRow): string | null {
  return parsePacked(row.caption)?.previewPath ?? row.preview_path ?? null;
}

async function rest(path: string, init: RequestInit = {}, tolerateMissing = false): Promise<Response> {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) throw new Error('데이터베이스가 연결되지 않았습니다.');
  const response = await fetch(`${base}/rest/v1/${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = await response.text();
    if (tolerateMissing && (body.includes('42703') || body.includes('does not exist'))) {
      return new Response('[]', { status: 200, headers: { 'x-photo-schema': 'legacy' } });
    }
    throw new Error('현장 사진을 처리하지 못했습니다.');
  }
  return response;
}

async function supportsPhotoStaff(): Promise<boolean> {
  if (photoStaffReady) return true;
  const response = await rest('field_photos?select=uploaded_by_staff_id&limit=1', { headers: { Accept: 'application/json' } }, true);
  if (response.headers.get('x-photo-schema') === 'legacy') return false;
  photoStaffReady = true;
  return true;
}

async function hasPhotoColumns(): Promise<boolean> {
  if (columnMode === true) return true;
  const response = await rest('field_photos?select=phase&limit=1', { headers: { Accept: 'application/json' } }, true);
  columnMode = response.headers.get('x-photo-schema') !== 'legacy';
  return columnMode;
}

async function storage(path: string, init: RequestInit = {}): Promise<Response> {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) throw new Error('데이터베이스가 연결되지 않았습니다.');
  return fetch(`${base}/storage/v1/${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      ...(init.headers ?? {}),
    },
  });
}

function encodeObjectPath(objectPath: string): string {
  return objectPath.split('/').map((part) => encodeURIComponent(part)).join('/');
}

function storageBase(): string {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  if (!base) throw new Error('데이터베이스가 연결되지 않았습니다.');
  return base;
}

async function signUpload(objectPath: string): Promise<string> {
  if (!OBJECT_PATH.test(objectPath)) throw new Error('사진 저장 경로가 올바르지 않습니다.');
  const response = await storage(`object/upload/sign/${BUCKET}/${encodeObjectPath(objectPath)}`, {
    method: 'POST',
    headers: { 'x-upsert': 'true' },
  });
  if (!response.ok) throw new Error('사진 업로드 주소를 만들지 못했습니다.');
  const data = (await response.json()) as { url?: string; token?: string };
  if (typeof data.url === 'string' && data.url.startsWith('http')) return data.url;
  if (typeof data.url === 'string' && data.url.startsWith('/')) return `${storageBase()}/storage/v1${data.url}`;
  if (typeof data.token === 'string' && data.token) {
    return `${storageBase()}/storage/v1/object/upload/sign/${BUCKET}/${encodeObjectPath(objectPath)}?token=${encodeURIComponent(data.token)}`;
  }
  throw new Error('사진 업로드 주소를 만들지 못했습니다.');
}

async function signDownload(objectPath: string, downloadName?: string): Promise<string> {
  if (!OBJECT_PATH.test(objectPath)) throw new Error('사진 저장 경로가 올바르지 않습니다.');
  const response = await storage(`object/sign/${BUCKET}/${encodeObjectPath(objectPath)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 120 }),
  });
  if (!response.ok) throw new Error('사진 다운로드 주소를 만들지 못했습니다.');
  const data = (await response.json()) as { signedURL?: string; signedUrl?: string };
  const relative = data.signedURL || data.signedUrl;
  if (!relative) throw new Error('사진 다운로드 주소를 만들지 못했습니다.');
  const absolute = relative.startsWith('http') ? relative : `${storageBase()}/storage/v1${relative}`;
  if (!downloadName) return absolute;
  const signed = new URL(absolute);
  signed.searchParams.set('download', downloadName);
  return signed.toString();
}

async function readObjectStart(objectPath: string): Promise<{ bytes: Buffer; total: number }> {
  if (!OBJECT_PATH.test(objectPath)) throw new Error('사진 저장 경로가 올바르지 않습니다.');
  const response = await storage(`object/${BUCKET}/${encodeObjectPath(objectPath)}`, {
    headers: { Range: 'bytes=0-65535' },
  });
  if (!(response.ok || response.status === 206)) throw new Error('올린 사진 파일을 확인하지 못했습니다.');
  const bytes = Buffer.from(await response.arrayBuffer());
  const match = response.headers.get('content-range')?.match(/\/(\d+)\s*$/);
  const total = match ? Number(match[1]) : bytes.length;
  return { bytes, total };
}

async function objectExists(objectPath: string, maxBytes: number): Promise<boolean> {
  try {
    const started = await readObjectStart(objectPath);
    return started.total > 0 && started.total <= maxBytes && started.bytes[0] === 0xff && started.bytes[1] === 0xd8;
  } catch {
    return false;
  }
}

async function removeObjects(paths: string[]) {
  const prefixes = [...new Set(paths.filter((path) => OBJECT_PATH.test(path)))];
  if (prefixes.length === 0) return;
  const response = await storage(`object/${BUCKET}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes }),
  });
  if (!response.ok && response.status !== 404) throw new Error('사진 파일을 삭제하지 못했습니다.');
}

const COLUMN_SELECT = 'id,job_id,storage_path,preview_path,caption,phase,captured_at,content_type,byte_size,width,height,original_name,sort_order,created_at';
const LEGACY_SELECT = 'id,job_id,storage_path,caption,created_at';

async function selectPhotos(filter: string): Promise<PhotoRow[]> {
  const columns = (await hasPhotoColumns())
    ? COLUMN_SELECT + ((await supportsPhotoStaff()) ? ',uploaded_by_staff_id' : '')
    : LEGACY_SELECT;
  const response = await rest(`field_photos?${filter}&select=${columns}`, { headers: { Accept: 'application/json' } });
  return (await response.json()) as PhotoRow[];
}

export async function listFieldPhotos(jobId: string): Promise<FieldPhoto[]> {
  assertUuid(jobId, '현장');
  const rows = await selectPhotos(`job_id=eq.${jobId}&order=created_at.asc`);
  return rows.map(rowToPhoto).sort((a, b) => a.sortOrder - b.sortOrder || a.uploadedAt.localeCompare(b.uploadedAt));
}

export async function photoCounts(): Promise<Record<string, number>> {
  const response = await rest('field_photos?select=job_id', { headers: { Accept: 'application/json' } });
  const rows = (await response.json()) as { job_id: string }[];
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.job_id] = (counts[row.job_id] ?? 0) + 1;
  return counts;
}

async function readPhotoRow(id: string): Promise<PhotoRow> {
  assertUuid(id, '사진');
  const rows = await selectPhotos(`id=eq.${id}`);
  if (!rows[0]) throw new Error('사진을 찾지 못했습니다.');
  return rows[0];
}

function cleanName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 120);
}

function photoMeta(input: { phase: string; memo: string; capturedAt: string; byteSize: number }) {
  if (!PHASES.has(input.phase as PhotoPhase)) throw new Error('시공 전, 시공 중, 시공 후 중 하나를 선택하세요.');
  if (!Number.isFinite(input.byteSize) || input.byteSize < 12 || input.byteSize > PHOTO_BYTE_LIMIT) {
    throw new Error('사진은 15MB 이하의 JPG, PNG, WEBP, HEIC 파일만 올릴 수 있습니다.');
  }
  const memo = input.memo.trim();
  if (memo.length > 500) throw new Error('사진 메모는 500자 이내로 입력하세요.');
  const manualDate = input.capturedAt.trim();
  if (manualDate && !/^\d{4}-\d{2}-\d{2}$/.test(manualDate)) throw new Error('촬영일을 확인하세요.');
  return { memo, manualDate };
}

async function assertJob(jobId: string) {
  assertUuid(jobId, '현장');
  try {
    await assertJobMutable(jobId);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('삭제된 현장')) throw new Error('삭제된 현장에는 사진을 올리거나 바꿀 수 없습니다.');
    if (message.includes('찾지 못했습니다')) throw new Error('사진을 연결할 현장을 찾지 못했습니다.');
    throw error;
  }
}

function headerImage(header: string) {
  const bytes = Buffer.from(header, 'base64');
  if (bytes.length < 12 || bytes.length > 64) return null;
  return detectImage(bytes);
}

/** 사진 바이트는 서버를 거치지 않습니다. 비공개 버킷의 일회용 업로드 주소만 돌려줍니다. */
export async function prepareFieldPhotoUpload(input: {
  jobId: string;
  phase: string;
  memo: string;
  capturedAt: string;
  byteSize: number;
  header: string;
}): Promise<{ photoId: string; contentType: string; originalUploadUrl: string; previewUploadUrl: string }> {
  photoMeta(input);
  await assertJob(input.jobId);
  const detected = headerImage(input.header);
  if (!detected) throw new Error('사진은 JPG, PNG, WEBP, HEIC 형식만 올릴 수 있습니다.');
  const photoId = crypto.randomUUID();
  const originalPath = `${input.jobId}/${photoId}/original.${detected.extension}`;
  const previewPath = `${input.jobId}/${photoId}/preview.jpg`;
  const [originalUploadUrl, previewUploadUrl] = await Promise.all([
    signUpload(originalPath),
    signUpload(previewPath),
  ]);
  return { photoId, contentType: detected.contentType, originalUploadUrl, previewUploadUrl };
}

/** 직접 업로드가 끝난 뒤 파일 앞부분만 검사하고 사진 정보를 저장합니다. */
export async function completeFieldPhotoUpload(input: {
  photoId: string;
  jobId: string;
  phase: string;
  memo: string;
  capturedAt: string;
  originalName: string;
  hasPreview: boolean;
  width: number | null;
  height: number | null;
  uploadedByStaffId?: string | null;
}): Promise<FieldPhoto> {
  const { memo, manualDate } = photoMeta({ ...input, byteSize: 13 });
  assertUuid(input.photoId, '사진');
  await assertJob(input.jobId);
  const originalCandidates = ['jpg', 'png', 'webp', 'heic'].map((extension) => `${input.jobId}/${input.photoId}/original.${extension}`);
  let originalPath = '';
  let detected: ReturnType<typeof detectImage> = null;
  let total = 0;
  let capturedFromFile: string | null = null;
  for (const candidate of originalCandidates) {
    try {
      const started = await readObjectStart(candidate);
      if (started.total > PHOTO_BYTE_LIMIT) {
        await removeObjects([candidate, `${input.jobId}/${input.photoId}/preview.jpg`]);
        throw new Error('사진은 15MB 이하의 JPG, PNG, WEBP, HEIC 파일만 올릴 수 있습니다.');
      }
      const image = detectImage(started.bytes.subarray(0, Math.min(started.bytes.length, 64)));
      if (!image || !candidate.endsWith(`.${image.extension}`)) continue;
      if (started.total < 12 || started.total > PHOTO_BYTE_LIMIT) {
        await removeObjects([candidate, `${input.jobId}/${input.photoId}/preview.jpg`]);
        throw new Error('사진은 15MB 이하의 JPG, PNG, WEBP, HEIC 파일만 올릴 수 있습니다.');
      }
      originalPath = candidate;
      detected = image;
      total = started.total;
      capturedFromFile = readCapturedDate(started.bytes);
      break;
    } catch (error) {
      if (error instanceof Error && error.message.includes('15MB')) throw error;
    }
  }
  if (!originalPath || !detected) throw new Error('올린 사진 파일을 확인하지 못했습니다.');

  const previewPath = `${input.jobId}/${input.photoId}/preview.jpg`;
  const previewReady = input.hasPreview && await objectExists(previewPath, 4 * 1024 * 1024);
  const width = Number.isInteger(input.width) && input.width && input.width > 0 && input.width <= 1600 ? input.width : null;
  const height = Number.isInteger(input.height) && input.height && input.height > 0 && input.height <= 1600 ? input.height : null;
  const capturedAt = manualDate || capturedFromFile;
  const existing = await listFieldPhotos(input.jobId);
  const sortOrder = existing.reduce((max, photo) => Math.max(max, photo.sortOrder), 0) + 1;
  const originalName = cleanName(input.originalName);
  const columns = await hasPhotoColumns();
  const attribution = input.uploadedByStaffId && await supportsPhotoStaff()
    ? { uploaded_by_staff_id: input.uploadedByStaffId }
    : {};
  const packed: PackedPhoto = {
    v: 1,
    phase: input.phase as PhotoPhase,
    memo,
    capturedAt,
    previewPath: previewReady ? previewPath : null,
    contentType: detected.contentType,
    byteSize: total,
    width,
    height,
    originalName,
    sortOrder,
  };

  try {
    const response = await rest('field_photos', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(columns ? {
        id: input.photoId,
        job_id: input.jobId,
        storage_path: originalPath,
        preview_path: previewReady ? previewPath : null,
        caption: memo,
        phase: input.phase,
        captured_at: capturedAt,
        content_type: detected.contentType,
        byte_size: total,
        width,
        height,
        original_name: originalName,
        sort_order: sortOrder,
        ...attribution,
      } : {
        id: input.photoId,
        job_id: input.jobId,
        storage_path: originalPath,
        caption: JSON.stringify(packed),
        ...attribution,
      }),
    });
    const rows = (await response.json()) as PhotoRow[];
    return rowToPhoto(rows[0]);
  } catch (error) {
    await removeObjects([originalPath, previewPath]);
    throw error;
  }
}

export async function updateFieldPhoto(id: string, input: { phase: string; memo: string; capturedAt: string }): Promise<FieldPhoto> {
  if (!PHASES.has(input.phase as PhotoPhase)) throw new Error('시공 전, 시공 중, 시공 후 중 하나를 선택하세요.');
  const memo = input.memo.trim();
  if (memo.length > 500) throw new Error('사진 메모는 500자 이내로 입력하세요.');
  const capturedAt = input.capturedAt.trim();
  if (capturedAt && !/^\d{4}-\d{2}-\d{2}$/.test(capturedAt)) throw new Error('촬영일을 확인하세요.');
  const row = await readPhotoRow(id);
  const columns = await hasPhotoColumns();
  const packed = parsePacked(row.caption);
  const response = await rest(`field_photos?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(columns && !packed ? {
      phase: input.phase,
      caption: memo,
      captured_at: capturedAt || null,
    } : {
      caption: JSON.stringify({
        ...(packed ?? {
          v: 1,
          previewPath: row.preview_path ?? null,
          contentType: row.content_type || 'image/jpeg',
          byteSize: row.byte_size ?? 0,
          width: row.width ?? null,
          height: row.height ?? null,
          originalName: row.original_name ?? '',
          sortOrder: row.sort_order ?? 0,
        }),
        v: 1,
        phase: input.phase as PhotoPhase,
        memo,
        capturedAt: capturedAt || null,
      } satisfies PackedPhoto),
    }),
  });
  const rows = (await response.json()) as PhotoRow[];
  if (!rows[0]) throw new Error('사진을 찾지 못했습니다.');
  return rowToPhoto(rows[0]);
}

export async function deleteFieldPhoto(id: string): Promise<void> {
  const row = await readPhotoRow(id);
  await assertJob(row.job_id);
  await rest(`field_photos?id=eq.${id}`, { method: 'DELETE' });
  await removeObjects([row.storage_path, previewOf(row)].filter((path): path is string => Boolean(path)));
}

/** 현장 단위 Storage 삭제는 사용하지 않습니다. 논리 삭제와 사진 한 장 삭제만 남깁니다. */
export async function deletePhotosForJob(_jobId: string): Promise<void> {
  throw new Error('현장 삭제로는 사진 파일을 지우지 않습니다.');
}

/** 원본과 미리보기를 함수 응답에 담지 않고, 짧은 비공개 주소로 연결합니다. */
export async function fieldPhotoAccessUrl(id: string, variant: string): Promise<string> {
  if (variant !== 'preview' && variant !== 'original') throw new Error('요청한 사진 형식이 올바르지 않습니다.');
  const row = await readPhotoRow(id);
  const photo = rowToPhoto(row);
  const previewPath = previewOf(row);
  const path = variant === 'preview' && previewPath ? previewPath : row.storage_path;
  const filename = (photo.originalName || `photo.${path.split('.').pop()}`).replace(/[\r\n"]/g, '');
  return signDownload(path, variant === 'original' ? filename : undefined);
}
