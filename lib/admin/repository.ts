import { compareJobs, findTimeOverlaps, normalizeClock } from './scheduleOrder';
import { FieldJob, FieldJobInput } from './types';

interface FieldJobRow {
  id: string;
  work_date: string;
  region: string;
  address_detail: string;
  site_name: string;
  method: FieldJob['method'];
  status: FieldJob['status'];
  naver_map_url: string | null;
  internal_memo: string | null;
  is_public: boolean;
  completed_at: string | null;
  start_time?: string | null;
  end_time?: string | null;
  work_order?: number | null;
  created_at: string;
  updated_at: string;
}

export interface JobSaveResult {
  job: FieldJob;
  warnings: string[];
}

const ORDER_SQL_HINT = '작업 순서와 시간을 저장하려면 Supabase SQL Editor에서 supabase/work-order.sql 을 실행하세요.';
let orderColumns: boolean | null = null;

function isServerSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  if (!key.startsWith('eyJ')) return false;
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()) as { role?: string };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

/** 새 Secret Key(sb_secret_)와 기존 service_role JWT를 모두 받습니다. 공개 키는 거부합니다. */
export function getSupabaseServerKey(): string {
  const candidates = [process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY];
  return candidates.find((key) => key && isServerSecretKey(key.trim()))?.trim() ?? '';
}

export function isFieldDatabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && getSupabaseServerKey());
}

function rowToJob(row: FieldJobRow): FieldJob {
  return {
    id: row.id,
    workDate: row.work_date,
    region: row.region,
    addressDetail: row.address_detail,
    siteName: row.site_name,
    method: row.method,
    status: row.status,
    naverMapUrl: row.naver_map_url,
    internalMemo: row.internal_memo,
    isPublic: row.is_public,
    completedAt: row.completed_at,
    startTime: normalizeClock(row.start_time),
    endTime: normalizeClock(row.end_time),
    workOrder: Number.isInteger(row.work_order) && (row.work_order ?? 0) > 0 ? Number(row.work_order) : 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function inputToRow(input: FieldJobInput): Record<string, unknown> {
  return {
    work_date: input.workDate,
    region: input.region,
    address_detail: input.addressDetail,
    site_name: input.siteName,
    method: input.method,
    status: input.status,
    naver_map_url: input.naverMapUrl || null,
    internal_memo: input.internalMemo || null,
    is_public: input.isPublic,
    completed_at: input.status === 'closed' ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  };
}

function withSchedule(input: FieldJobInput, workOrder: number): Record<string, unknown> {
  return {
    ...inputToRow(input),
    start_time: input.startTime || null,
    end_time: input.endTime || null,
    work_order: workOrder,
  };
}

async function supabaseRest(path: string, init: RequestInit = {}): Promise<Response> {
  const base = process.env.SUPABASE_URL;
  const key = getSupabaseServerKey();
  if (!base || !key) {
    throw new Error('데이터베이스가 연결되지 않았습니다.');
  }

  const response = await fetch(`${base.replace(/\/$/, '')}/rest/v1/${path}`, {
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
    if (body.includes('42703')) {
      orderColumns = false;
      throw new Error(ORDER_SQL_HINT);
    }
    throw new Error('현장 정보를 저장하지 못했습니다.');
  }
  return response;
}

export async function supportsWorkOrder(): Promise<boolean> {
  if (orderColumns === true) return true;
  if (!isFieldDatabaseConfigured()) return false;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(`${base}/rest/v1/field_jobs?select=work_order,start_time,end_time&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (response.ok) {
    orderColumns = true;
    return true;
  }
  const body = await response.text();
  if (body.includes('42703') || body.includes('does not exist')) {
    orderColumns = false;
    return false;
  }
  throw new Error('현장 정보를 불러오지 못했습니다.');
}

async function patchOrder(id: string, workOrder: number) {
  await supabaseRest(`field_jobs?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ work_order: workOrder, updated_at: new Date().toISOString() }),
  });
}

async function alignDay(date: string, jobId: string, desired: number): Promise<number> {
  const jobs = await listFieldJobs();
  const others = jobs.filter((job) => job.workDate === date && job.id !== jobId).sort(compareJobs);
  const slot = desired > 0 ? Math.min(desired, others.length + 1) : others.length + 1;
  const sequence = [...others];
  sequence.splice(slot - 1, 0, { id: jobId, workOrder: 0 } as FieldJob);
  await Promise.all(sequence.map((job, index) => {
    const order = index + 1;
    if (job.id === jobId || job.workOrder === order) return Promise.resolve();
    return patchOrder(job.id, order);
  }));
  return slot;
}

async function renumberDate(date: string) {
  const jobs = (await listFieldJobs()).filter((job) => job.workDate === date).sort(compareJobs);
  await Promise.all(jobs.map((job, index) => (job.workOrder === index + 1 ? Promise.resolve() : patchOrder(job.id, index + 1))));
}

function overlapWarnings(job: FieldJob, jobs: FieldJob[]): string[] {
  return findTimeOverlaps(jobs, job);
}

export async function listFieldJobs(): Promise<FieldJob[]> {
  if (!isFieldDatabaseConfigured()) return [];
  const response = await supabaseRest('field_jobs?select=*&order=work_date.asc,created_at.asc', {
    headers: { Accept: 'application/json' },
  });
  const rows = (await response.json()) as FieldJobRow[];
  return rows.map(rowToJob).sort(compareJobs);
}

export async function createFieldJob(input: FieldJobInput): Promise<JobSaveResult> {
  const ready = await supportsWorkOrder();
  const response = await supabaseRest('field_jobs', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(ready ? withSchedule(input, Math.max(input.workOrder, 1)) : inputToRow(input)),
  });
  const rows = (await response.json()) as FieldJobRow[];
  let job = rowToJob(rows[0]);
  const warnings = ready ? [] : [ORDER_SQL_HINT];
  if (ready) {
    const slot = await alignDay(job.workDate, job.id, input.workOrder);
    if (slot !== job.workOrder) {
      await patchOrder(job.id, slot);
      job = { ...job, workOrder: slot };
    }
    warnings.push(...overlapWarnings(job, await listFieldJobs()));
  }
  return { job, warnings };
}

export async function updateFieldJob(id: string, input: FieldJobInput): Promise<JobSaveResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('현장 식별자가 올바르지 않습니다.');
  }
  const ready = await supportsWorkOrder();
  const previous = (await listFieldJobs()).find((job) => job.id === id);
  const response = await supabaseRest(`field_jobs?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(ready ? withSchedule(input, Math.max(input.workOrder, 1)) : inputToRow(input)),
  });
  const rows = (await response.json()) as FieldJobRow[];
  if (!rows[0]) throw new Error('수정할 현장을 찾지 못했습니다.');
  let job = rowToJob(rows[0]);
  const warnings = ready ? [] : [ORDER_SQL_HINT];
  if (ready) {
    if (previous && previous.workDate !== job.workDate) await renumberDate(previous.workDate);
    const slot = await alignDay(job.workDate, job.id, input.workOrder);
    if (slot !== job.workOrder) {
      await patchOrder(job.id, slot);
      job = { ...job, workOrder: slot };
    }
    warnings.push(...overlapWarnings(job, await listFieldJobs()));
  }
  return { job, warnings };
}

export async function moveWorkOrder(id: string, direction: 'up' | 'down'): Promise<JobSaveResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('현장 식별자가 올바르지 않습니다.');
  if (!(await supportsWorkOrder())) throw new Error(ORDER_SQL_HINT);
  const jobs = await listFieldJobs();
  const job = jobs.find((item) => item.id === id);
  if (!job) throw new Error('현장을 찾지 못했습니다.');
  const day = jobs.filter((item) => item.workDate === job.workDate).sort(compareJobs);
  const index = day.findIndex((item) => item.id === id);
  const neighbor = day[index + (direction === 'up' ? -1 : 1)];
  if (!neighbor) return { job, warnings: [] };
  await patchOrder(job.id, neighbor.workOrder);
  await patchOrder(neighbor.id, job.workOrder);
  return { job: { ...job, workOrder: neighbor.workOrder }, warnings: [] };
}

export async function deleteFieldJob(id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('현장 식별자가 올바르지 않습니다.');
  }
  await supabaseRest(`field_jobs?id=eq.${id}`, { method: 'DELETE' });
}
