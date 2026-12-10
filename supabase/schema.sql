-- 이응도로안전 현장관리 1단계
-- Supabase SQL Editor에서 한 번 실행합니다.
-- 서비스 롤 키는 서버에서만 사용하고, 브라우저 환경변수에 넣지 않습니다.

create extension if not exists pgcrypto;

create table if not exists public.field_jobs (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  region text not null check (char_length(trim(region)) between 2 and 80),
  address_detail text not null default '',
  site_name text not null check (char_length(trim(site_name)) between 1 and 80),
  method text not null check (method in ('fusion', 'paint', 'slip', 'facility', 'other')),
  status text not null check (status in ('available', 'scheduled', 'coordinating', 'closed')),
  naver_map_url text,
  internal_memo text,
  is_public boolean not null default false,
  completed_at timestamptz,
  map_lat double precision,
  map_lng double precision,
  start_time time,
  end_time time,
  work_order integer not null default 1 check (work_order between 1 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint field_jobs_time_order_check check (start_time is null or end_time is null or start_time < end_time)
);

create index if not exists field_jobs_work_date_idx on public.field_jobs (work_date);
create index if not exists field_jobs_day_order_idx on public.field_jobs (work_date, work_order);
create index if not exists field_jobs_public_idx on public.field_jobs (is_public, work_date);

-- 현장 사진. 홈페이지에 공개하지 않습니다.
-- 이후 A4 준공 사진대지는 phase, captured_at, caption, sort_order, width, height, storage_path 를 사용합니다.
-- 이미 테이블을 만든 프로젝트는 supabase/photos.sql 을 한 번 더 실행합니다.
create table if not exists public.field_photos (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.field_jobs (id) on delete cascade,
  storage_path text not null,
  preview_path text,
  caption text not null default '',
  phase text not null default 'after' check (phase in ('before', 'during', 'after')),
  captured_at date,
  content_type text not null default 'image/jpeg',
  byte_size integer not null default 0 check (byte_size >= 0),
  width integer,
  height integer,
  original_name text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists field_photos_job_idx on public.field_photos (job_id, sort_order, created_at);

alter table public.field_jobs enable row level security;
alter table public.field_photos enable row level security;

-- 새 테이블 API 자동 부여를 끈 상태에서도 서버만 접근할 수 있게 명시합니다.
-- anon, authenticated 에는 테이블 권한을 주지 않습니다.
revoke all on table public.field_jobs from public, anon, authenticated;
revoke all on table public.field_photos from public, anon, authenticated;
grant select, insert, update, delete on table public.field_jobs to service_role;
grant select, insert, update, delete on table public.field_photos to service_role;

-- 공개 홈은 날짜, 시·군·구 지역, 상태만 받을 수 있습니다.
create or replace function public.list_public_schedules(from_date date, to_date date)
returns table (
  id uuid,
  work_date date,
  region text,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select j.id, j.work_date, j.region, j.status
  from public.field_jobs j
  where j.is_public = true
    and j.work_date between from_date and to_date
  order by j.work_date asc;
$$;

revoke all on function public.list_public_schedules(date, date) from public;
grant execute on function public.list_public_schedules(date, date) to anon, authenticated;

-- 이후 사진 업로드용 비공개 버킷. 공개 읽기 정책은 만들지 않습니다.
insert into storage.buckets (id, name, public)
values ('field-photos', 'field-photos', false)
on conflict (id) do nothing;
