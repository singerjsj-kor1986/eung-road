-- 시공 실적. 현장 등록(field_jobs)과 기존 사진(field_photos)은 수정하거나 삭제하지 않습니다.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요.
-- 앱이 자동으로 실행하지 않으며, 기존 현장·사진·완료 시각은 그대로 둡니다.
-- 현장을 나중에 삭제하면 그 현장에 연결된 실적만 함께 지워집니다. 이 파일을 실행하는 것만으로는 행이 지워지지 않습니다.

create table if not exists public.field_performance_records (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.field_jobs (id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'completed')),
  note text not null default '',
  completed_at timestamptz,
  created_by_staff_id uuid,
  updated_by_staff_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.field_performance_lines (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.field_performance_records (id) on delete cascade,
  sort_order integer not null default 1 check (sort_order between 1 and 40),
  method text not null check (method in ('fusion', 'paint', 'slip', 'facility', 'other')),
  work_item text not null default '',
  color text not null default '',
  width_mm numeric(8, 1),
  length_m numeric(10, 2),
  area_m2 numeric(12, 2),
  place_count integer,
  created_at timestamptz not null default now(),
  constraint field_performance_lines_width_check check (width_mm is null or width_mm >= 0),
  constraint field_performance_lines_length_check check (length_m is null or length_m >= 0),
  constraint field_performance_lines_area_check check (area_m2 is null or area_m2 >= 0),
  constraint field_performance_lines_count_check check (place_count is null or place_count >= 0)
);

create index if not exists field_performance_lines_record_idx
  on public.field_performance_lines (record_id, sort_order);

alter table public.field_performance_records enable row level security;
alter table public.field_performance_lines enable row level security;

revoke all on table public.field_performance_records from public, anon, authenticated;
revoke all on table public.field_performance_lines from public, anon, authenticated;
grant select, insert, update, delete on table public.field_performance_records to service_role;
grant select, insert, update, delete on table public.field_performance_lines to service_role;

comment on table public.field_performance_records is
  '현장별 시공 실적. draft는 임시저장, completed는 시공 완료. 공개 홈페이지로 내보내지 않습니다.';
comment on table public.field_performance_lines is
  '시공 실적의 공법·작업 항목·색상·폭·길이·면적·개소. 공개 홈페이지로 내보내지 않습니다.';
