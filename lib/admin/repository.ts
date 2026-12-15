import { compareJobs, findTimeOverlaps, normalizeClock } from './scheduleOrder';
import { FieldJob, FieldJobInput, WORK_METHODS, WorkMethod } from './types';
import { normalizeWorkItems, storesOnlyLegacyMethod, workItemsFromMethod } from './workItems';

const PERIOD_SQL_HINT = '시공 기간과 연락처를 저장하려면 Supabase SQL Editor에서 supabase/job-period.sql 을 실행하세요. 기존 현장은 삭제되지 않습니다.';
const ITEMS_SQL_HINT = '여러 시공 항목을 저장하려면 Supabase SQL Editor에서 supabase/job-work-items.sql 을 실행하세요. 기존 현장은 삭제되지 않습니다.';
const LOCATION_SQL_HINT = '상세 위치와 좌표를 저장하려면 Supabase SQL Editor에서 supabase/job-location.sql 을 실행하세요. 기존 현장은 삭제되지 않습니다.';

export interface JobAuthor {
  staffId: string | null;
  name: string | null;
}

interface FieldJobRow {
  id: string;
  work_date: string;
  work_end_date?: string | null;
  excluded_dates?: string[] | null;
  region: string;
  address_detail: string;
  location_note?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  location_accuracy_m?: number | null;
  site_name: string;
  client_name?: string | null;
  contact_phone?: string | null;
  method: string;
  work_items?: string[] | null;
  method_detail?: string | null;
  status: FieldJob['status'];
  naver_map_url: string | null;
  internal_memo: string | null;
  is_public: boolean;
  completed_at: string | null;
  start_time?: string | null;
  end_time?: string | null;
  work_order?: number | null;
  created_by_staff_id?: string | null;
  updated_by_staff_id?: string | null;
  created_by_name?: string | null;
  updated_by_name?: string | null;
  deleted_at?: string | null;
  delete_reason?: string | null;
  deleted_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobSaveResult {
  job: FieldJob;
  warnings: string[];
}

const ORDER_SQL_HINT = '작업 순서와 시간을 저장하려면 Supabase SQL Editor에서 supabase/work-order.sql 을 실행하세요.';
let orderColumns: boolean | null = null;
let periodColumns: boolean | null = null;
let workItemColumns: boolean | null = null;
let locationColumns: boolean | null = null;
let staffLinkReady = false;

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

function legacyMethod(value: string): WorkMethod {
  return WORK_METHODS.some((item) => item.id === value) ? value as WorkMethod : 'other';
}

function rowToJob(row: FieldJobRow): FieldJob {
  const storedItems = normalizeWorkItems(Array.isArray(row.work_items) ? row.work_items.map((item) => String(item)) : []);
  const workItems = storedItems.length > 0 ? storedItems : workItemsFromMethod(row.method);
  return {
    id: row.id,
    workDate: row.work_date.slice(0, 10),
    endDate: row.work_end_date?.slice(0, 10) || row.work_date.slice(0, 10),
    excludedDates: Array.isArray(row.excluded_dates) ? row.excluded_dates.map((date) => String(date).slice(0, 10)) : [],
    region: row.region,
    addressDetail: row.address_detail,
    locationNote: row.location_note ?? '',
    latitude: finiteOrNull(row.latitude),
    longitude: finiteOrNull(row.longitude),
    locationAccuracyM: finiteOrNull(row.location_accuracy_m),
    siteName: row.site_name,
    clientName: row.client_name ?? '',
    contactPhone: row.contact_phone ?? '',
    method: legacyMethod(row.method),
    workItems,
    siteMethod: workItems[0] ?? legacyMethod(row.method),
    methodDetail: row.method_detail ?? '',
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
    createdByStaffId: typeof row.created_by_staff_id === 'string' ? row.created_by_staff_id : null,
    updatedByStaffId: typeof row.updated_by_staff_id === 'string' ? row.updated_by_staff_id : null,
    createdByName: row.created_by_name?.trim() || null,
    updatedByName: row.updated_by_name?.trim() || null,
    deletedAt: row.deleted_at ?? null,
    deleteReason: row.delete_reason ?? null,
    deletedByName: row.deleted_by_name ?? null,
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

function usesPeriodFields(input: FieldJobInput): boolean {
  return input.endDate !== input.workDate
    || input.excludedDates.length > 0
    || Boolean(input.clientName || input.contactPhone);
}

function usesWorkItemColumn(input: FieldJobInput): boolean {
  return !storesOnlyLegacyMethod(input.workItems, input.method);
}

function usesLocationFields(input: FieldJobInput): boolean {
  return Boolean(input.locationNote) || input.latitude != null || input.longitude != null;
}

function finiteOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function withPeriod(row: Record<string, unknown>, input: FieldJobInput): Record<string, unknown> {
  return {
    ...row,
    work_end_date: input.endDate,
    excluded_dates: input.excludedDates,
    client_name: input.clientName,
    contact_phone: input.contactPhone,
    method_detail: input.methodDetail,
  };
}

function withLocation(row: Record<string, unknown>, input: FieldJobInput): Record<string, unknown> {
  return {
    ...row,
    location_note: input.locationNote,
    latitude: input.latitude,
    longitude: input.longitude,
    location_accuracy_m: input.locationAccuracyM,
  };
}

function jobRow(base: Record<string, unknown>, input: FieldJobInput, periodReady: boolean, itemsReady: boolean, locationReady: boolean) {
  const withPeriodFields = periodReady ? withPeriod(base, input) : base;
  const withItems = itemsReady ? withWorkItems(withPeriodFields, input) : withPeriodFields;
  return locationReady ? withLocation(withItems, input) : withItems;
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
    if (body.includes('42703') && body.includes('work_order')) {
      orderColumns = false;
      throw new Error(ORDER_SQL_HINT);
    }
    if (body.includes('work_items') || body.includes('field_jobs_work_items_check')) {
      workItemColumns = false;
      throw new Error(ITEMS_SQL_HINT);
    }
    if (body.includes('location_note') || body.includes('location_accuracy') || body.includes('field_jobs_location_')) {
      locationColumns = false;
      throw new Error(LOCATION_SQL_HINT);
    }
    if (body.includes('42703') || body.includes('23514')) {
      throw new Error(PERIOD_SQL_HINT);
    }
    if (body.includes('reopen_blocked')) {
      throw new Error('시공완료된 현장은 현장 수정으로 완료취소할 수 없습니다. 완료취소를 사용하세요. 청구나 입금이 있으면 완료취소할 수 없습니다.');
    }
    throw new Error('현장 정보를 저장하지 못했습니다.');
  }
  return response;
}

async function supportsStaffLinks(): Promise<boolean> {
  if (staffLinkReady || !isFieldDatabaseConfigured()) return staffLinkReady;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(`${base}/rest/v1/field_jobs?select=created_by_staff_id,updated_by_staff_id&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    await response.text();
    return false;
  }
  staffLinkReady = true;
  return true;
}

function withStaff(row: Record<string, unknown>, staffId: string | null, mode: 'create' | 'update') {
  if (!staffId) return row;
  if (mode === 'create') return { ...row, created_by_staff_id: staffId, updated_by_staff_id: staffId };
  return { ...row, updated_by_staff_id: staffId };
}

export async function supportsLocation(): Promise<boolean> {
  if (locationColumns === true) return true;
  if (!isFieldDatabaseConfigured()) return false;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(`${base}/rest/v1/field_jobs?select=location_note,latitude,longitude,location_accuracy_m&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (response.ok) {
    locationColumns = true;
    return true;
  }
  const body = await response.text();
  if (body.includes('42703') || body.includes('does not exist')) {
    locationColumns = false;
    return false;
  }
  throw new Error('현장 정보를 불러오지 못했습니다.');
}

export async function supportsWorkItems(): Promise<boolean> {
  if (workItemColumns === true) return true;
  if (!isFieldDatabaseConfigured()) return false;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(`${base}/rest/v1/field_jobs?select=work_items&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (response.ok) {
    workItemColumns = true;
    return true;
  }
  const body = await response.text();
  if (body.includes('42703') || body.includes('does not exist')) {
    workItemColumns = false;
    return false;
  }
  throw new Error('현장 정보를 불러오지 못했습니다.');
}

function withWorkItems(row: Record<string, unknown>, input: FieldJobInput): Record<string, unknown> {
  return {
    ...row,
    work_items: input.workItems,
    method_detail: input.methodDetail,
  };
}

export async function supportsJobPeriod(): Promise<boolean> {
  if (periodColumns === true) return true;
  if (!isFieldDatabaseConfigured()) return false;
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(`${base}/rest/v1/field_jobs?select=work_end_date,excluded_dates,client_name,contact_phone,method_detail,created_by_name,updated_by_name&limit=1`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (response.ok) {
    periodColumns = true;
    return true;
  }
  const body = await response.text();
  if (body.includes('42703') || body.includes('does not exist')) {
    periodColumns = false;
    return false;
  }
  throw new Error('현장 정보를 불러오지 못했습니다.');
}

function withAuthor(row: Record<string, unknown>, author: JobAuthor, mode: 'create' | 'update', periodReady: boolean) {
  const linked = Boolean(author.staffId);
  const next = withStaff(row, linked ? author.staffId : null, mode);
  if (!periodReady || !author.name) return next;
  if (mode === 'create') return { ...next, created_by_name: author.name, updated_by_name: author.name };
  return { ...next, updated_by_name: author.name };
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
  return rows.map(rowToJob).filter((job) => !job.deletedAt).sort(compareJobs);
}

export async function listDeletedFieldJobs(): Promise<FieldJob[]> {
  if (!isFieldDatabaseConfigured()) return [];
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  const response = await fetch(`${base}/rest/v1/field_jobs?deleted_at=not.is.null&select=*&order=deleted_at.desc`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    const body = await response.text();
    if (body.includes('42703') || body.includes('deleted_at')) return [];
    throw new Error('삭제된 현장 목록을 불러오지 못했습니다.');
  }
  const rows = (await response.json()) as FieldJobRow[];
  return rows.map(rowToJob);
}

export async function createFieldJob(input: FieldJobInput, author: JobAuthor | string | null = null): Promise<JobSaveResult> {
  const actor = normalizeAuthor(author);
  const ready = await supportsWorkOrder();
  const periodReady = await supportsJobPeriod();
  const itemsReady = await supportsWorkItems();
  const locationReady = await supportsLocation();
  if (!periodReady && usesPeriodFields(input)) throw new Error(PERIOD_SQL_HINT);
  if (!itemsReady && usesWorkItemColumn(input)) throw new Error(ITEMS_SQL_HINT);
  if (!periodReady && !itemsReady && input.methodDetail) throw new Error(ITEMS_SQL_HINT);
  if (!locationReady && usesLocationFields(input)) throw new Error(LOCATION_SQL_HINT);
  const staffReady = actor.staffId ? await supportsStaffLinks() : false;
  const base = ready ? withSchedule(input, Math.max(input.workOrder, 1)) : inputToRow(input);
  const withExtras = jobRow(base, input, periodReady, itemsReady, locationReady);
  const response = await supabaseRest('field_jobs', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(withAuthor(withExtras, { ...actor, staffId: staffReady ? actor.staffId : null }, 'create', periodReady)),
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

function normalizeAuthor(author: JobAuthor | string | null): JobAuthor {
  if (!author) return { staffId: null, name: null };
  if (typeof author === 'string') return { staffId: author, name: null };
  return { staffId: author.staffId, name: author.name?.trim() || null };
}

export async function assertJobMutable(id: string): Promise<{ status: string | null; completedAt: string | null }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('현장 식별자가 올바르지 않습니다.');
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) throw new Error('데이터베이스가 연결되지 않았습니다.');
  const response = await fetch(`${base}/rest/v1/field_jobs?id=eq.${id}&select=id,deleted_at,status,completed_at`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    const body = await response.text();
    if (body.includes('42703') || body.includes('deleted_at')) return { status: null, completedAt: null };
    throw new Error('현장을 확인하지 못했습니다.');
  }
  const rows = (await response.json()) as Array<{ id: string; deleted_at?: string | null; status?: string | null; completed_at?: string | null }>;
  if (!rows[0]) throw new Error('현장을 찾지 못했습니다.');
  if (rows[0].deleted_at) throw new Error('삭제된 현장은 수정할 수 없습니다. 대표가 복구한 뒤에 변경하세요.');
  return { status: rows[0].status ?? null, completedAt: rows[0].completed_at ?? null };
}

export async function updateFieldJob(id: string, input: FieldJobInput, author: JobAuthor | string | null = null): Promise<JobSaveResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('현장 식별자가 올바르지 않습니다.');
  }
  const current = await assertJobMutable(id);
  if (current.status === 'closed' && input.status !== 'closed') {
    throw new Error('시공완료된 현장은 현장 수정으로 완료취소할 수 없습니다. 완료취소를 사용하세요. 청구나 입금이 있으면 완료취소할 수 없습니다.');
  }
  const actor = normalizeAuthor(author);
  const ready = await supportsWorkOrder();
  const periodReady = await supportsJobPeriod();
  const itemsReady = await supportsWorkItems();
  const locationReady = await supportsLocation();
  if (!periodReady && usesPeriodFields(input)) throw new Error(PERIOD_SQL_HINT);
  if (!itemsReady && usesWorkItemColumn(input)) throw new Error(ITEMS_SQL_HINT);
  if (!periodReady && !itemsReady && input.methodDetail) throw new Error(ITEMS_SQL_HINT);
  if (!locationReady && usesLocationFields(input)) throw new Error(LOCATION_SQL_HINT);
  const staffReady = actor.staffId ? await supportsStaffLinks() : false;
  const previous = (await listFieldJobs()).find((job) => job.id === id);
  const base = ready ? withSchedule(input, Math.max(input.workOrder, 1)) : inputToRow(input);
  const withExtras = jobRow(base, input, periodReady, itemsReady, locationReady);
  if (current.status === 'closed') {
    withExtras.status = 'closed';
    withExtras.completed_at = current.completedAt;
  } else if (input.status === 'closed') {
    withExtras.completed_at = new Date().toISOString();
  }
  const response = await supabaseRest(`field_jobs?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(withAuthor(withExtras, { ...actor, staffId: staffReady ? actor.staffId : null }, 'update', periodReady)),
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
  await assertJobMutable(id);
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

export async function deleteFieldJob(_id: string): Promise<void> {
  throw new Error('현장은 영구 삭제하지 않습니다. 대표의 논리 삭제를 사용하세요.');
}
