import { getSupabaseServerKey, isFieldDatabaseConfigured } from './repository';
import { PerformanceLine, PerformanceRecord, PerformanceStatus, PerformanceSummary, WORK_METHODS, WorkMethod } from './types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METHODS = new Set<string>(WORK_METHODS.map((item) => item.id));
export const PERFORMANCE_SQL_HINT = '시공 실적 저장소가 없습니다. Supabase SQL Editor에서 supabase/performance.sql 을 실행하세요. 기존 현장과 사진은 그대로입니다.';

export class PerformanceStoreError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface PerformanceLineInput {
  method: string;
  workItem: string;
  color: string;
  widthMm: unknown;
  lengthM: unknown;
  areaM2: unknown;
  placeCount: unknown;
}

interface RecordRow {
  id: string;
  job_id: string;
  status: PerformanceStatus;
  note: string | null;
  completed_at: string | null;
  updated_at: string;
  field_performance_lines?: LineRow[];
}

interface LineRow {
  id: string;
  method: WorkMethod;
  work_item: string | null;
  color: string | null;
  width_mm: number | string | null;
  length_m: number | string | null;
  area_m2: number | string | null;
  place_count: number | null;
  sort_order: number;
}

function assertConfigured() {
  if (!isFieldDatabaseConfigured()) throw new PerformanceStoreError('데이터베이스가 연결되지 않았습니다.', 503);
}

function missingStore(body: string): boolean {
  return body.includes('PGRST205') || body.includes('42P01') || body.includes('42703') || body.includes('does not exist');
}

async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  assertConfigured();
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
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
    if (missingStore(body)) throw new PerformanceStoreError(PERFORMANCE_SQL_HINT, 503);
    throw new PerformanceStoreError('시공 실적을 처리하지 못했습니다.', 500);
  }
  return response;
}

function numberOrNull(value: unknown, label: string, max: number, integer = false): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).trim().replace(/,/g, ''));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max || (integer && !Number.isInteger(parsed))) {
    throw new PerformanceStoreError(`${label} 값을 확인하세요.`, 400);
  }
  return integer ? parsed : Math.round(parsed * 100) / 100;
}

function cleanLines(lines: PerformanceLineInput[], strict: boolean) {
  const kept = lines.slice(0, 40).flatMap((line) => {
    const method = METHODS.has(line.method) ? line.method as WorkMethod : null;
    if (!method) throw new PerformanceStoreError('공법을 선택하세요.', 400);
    const workItem = String(line.workItem ?? '').trim().slice(0, 80);
    const color = String(line.color ?? '').trim().slice(0, 40);
    const widthMm = numberOrNull(line.widthMm, '폭', 10000);
    const lengthM = numberOrNull(line.lengthM, '길이', 100000);
    const areaM2 = numberOrNull(line.areaM2, '면적', 1000000);
    const placeCount = numberOrNull(line.placeCount, '개소', 100000, true);
    const empty = !workItem && !color && widthMm === null && lengthM === null && areaM2 === null && placeCount === null;
    if (empty) return [];
    if (strict && !workItem) throw new PerformanceStoreError('시공 완료하려면 각 줄의 작업 항목을 입력하세요.', 400);
    return [{ method, work_item: workItem, color, width_mm: widthMm, length_m: lengthM, area_m2: areaM2, place_count: placeCount }];
  });
  return kept.map((line, index) => ({ ...line, sort_order: index + 1 }));
}

function toLine(row: LineRow): PerformanceLine {
  const asNumber = (value: number | string | null) => (value === null || value === '' ? null : Number(value));
  return {
    id: row.id,
    method: row.method,
    workItem: row.work_item ?? '',
    color: row.color ?? '',
    widthMm: asNumber(row.width_mm),
    lengthM: asNumber(row.length_m),
    areaM2: asNumber(row.area_m2),
    placeCount: row.place_count,
    sortOrder: row.sort_order,
  };
}

function toRecord(row: RecordRow): PerformanceRecord {
  const lines = (row.field_performance_lines ?? []).map(toLine).sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    id: row.id,
    jobId: row.job_id,
    status: row.status,
    note: row.note ?? '',
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
    lines,
  };
}

async function assertJob(jobId: string) {
  if (!UUID.test(jobId)) throw new PerformanceStoreError('현장을 선택하세요.', 400);
  const response = await rest(`field_jobs?id=eq.${jobId}&select=id`, { headers: { Accept: 'application/json' } });
  const rows = (await response.json()) as { id: string }[];
  if (!rows[0]) throw new PerformanceStoreError('등록된 현장을 찾지 못했습니다.', 404);
}

export async function listPerformanceSummaries(): Promise<{ ready: boolean; summaries: PerformanceSummary[] }> {
  try {
    const response = await rest(
      'field_performance_records?select=job_id,status,updated_at,field_performance_lines(id)',
      { headers: { Accept: 'application/json' } },
    );
    const rows = (await response.json()) as RecordRow[];
    return {
      ready: true,
      summaries: rows.map((row) => ({
        jobId: row.job_id,
        status: row.status,
        lineCount: row.field_performance_lines?.length ?? 0,
        updatedAt: row.updated_at,
      })),
    };
  } catch (error) {
    if (error instanceof PerformanceStoreError && error.status === 503 && error.message === PERFORMANCE_SQL_HINT) {
      return { ready: false, summaries: [] };
    }
    throw error;
  }
}

export async function getPerformance(jobId: string): Promise<PerformanceRecord | null> {
  await assertJob(jobId);
  const response = await rest(
    `field_performance_records?job_id=eq.${jobId}&select=id,job_id,status,note,completed_at,updated_at,field_performance_lines(id,method,work_item,color,width_mm,length_m,area_m2,place_count,sort_order)`,
    { headers: { Accept: 'application/json' } },
  );
  const rows = (await response.json()) as RecordRow[];
  return rows[0] ? toRecord(rows[0]) : null;
}

export async function savePerformance(input: {
  jobId: string;
  action: 'draft' | 'revise' | 'complete';
  note: string;
  lines: PerformanceLineInput[];
  staffId: string | null;
}): Promise<PerformanceRecord> {
  await assertJob(input.jobId);
  const note = input.note.trim();
  if (note.length > 500) throw new PerformanceStoreError('메모는 500자 이내로 입력하세요.', 400);
  const strict = input.action === 'complete';
  const lines = cleanLines(input.lines, strict);
  if (strict && lines.length === 0) throw new PerformanceStoreError('시공 완료하려면 물량을 한 줄 이상 입력하세요.', 400);

  const current = await getPerformance(input.jobId);
  const staffId = input.staffId && UUID.test(input.staffId) ? input.staffId : null;
  const now = new Date().toISOString();
  let status: PerformanceStatus = current?.status ?? 'draft';
  let completedAt = current?.completedAt ?? null;
  if (input.action === 'draft') {
    if (current?.status === 'completed') {
      throw new PerformanceStoreError('시공 완료된 실적은 임시저장으로 되돌리지 않습니다. 실적 수정으로 저장하세요.', 400);
    }
    status = 'draft';
    completedAt = null;
  } else if (input.action === 'complete') {
    status = 'completed';
    completedAt = current?.completedAt ?? now;
  }

  const values: Record<string, unknown> = {
    job_id: input.jobId,
    status,
    note,
    completed_at: completedAt,
    updated_at: now,
    updated_by_staff_id: staffId,
  };
  const saved = current
    ? await rest(`field_performance_records?id=eq.${current.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation', Accept: 'application/json' },
      body: JSON.stringify(values),
    })
    : await rest('field_performance_records', {
      method: 'POST',
      headers: { Prefer: 'return=representation', Accept: 'application/json' },
      body: JSON.stringify({ ...values, created_by_staff_id: staffId }),
    });
  const records = (await saved.json()) as RecordRow[];
  const record = records[0];
  if (!record) throw new PerformanceStoreError('시공 실적을 저장하지 못했습니다.', 500);

  if (lines.length === 0) {
    await rest(`field_performance_lines?record_id=eq.${record.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  } else {
    const inserted = await rest('field_performance_lines', {
      method: 'POST',
      headers: { Prefer: 'return=representation', Accept: 'application/json' },
      body: JSON.stringify(lines.map((line) => ({ ...line, record_id: record.id }))),
    });
    const created = (await inserted.json()) as { id: string }[];
    const keep = created.map((line) => line.id).join(',');
    if (keep) {
      await rest(`field_performance_lines?record_id=eq.${record.id}&id=not.in.(${keep})`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
    }
  }

  const next = await getPerformance(input.jobId);
  if (!next) throw new PerformanceStoreError('저장한 시공 실적을 다시 읽지 못했습니다.', 500);
  return next;
}
