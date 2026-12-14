-- 이응도로안전 직원 계정
-- Supabase SQL Editor에서 한 번 실행합니다. 앱이 이 파일을 자동 실행하지 않습니다.
-- 기존 현장과 사진 행의 내용은 바꾸지 않습니다. 추가 열은 비어 있는 상태로만 붙습니다.
-- 대표 비밀번호는 이 테이블에 저장하지 않습니다. 직원 비밀번호는 password_hash 만 저장합니다.

create extension if not exists pgcrypto;

create table if not exists public.staff_accounts (
  id uuid primary key default gen_random_uuid(),
  account_id text not null,
  display_name text not null,
  password_hash text not null,
  status text not null default 'active' check (status in ('pending', 'active', 'disabled')),
  session_version integer not null default 1 check (session_version > 0),
  approved_at timestamptz,
  disabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_accounts_account_id_check check (account_id ~ '^[a-z][a-z0-9-]{2,31}$'),
  constraint staff_accounts_display_name_check check (char_length(btrim(display_name)) between 1 and 40)
);

alter table public.staff_accounts add column if not exists password_hash text;

create unique index if not exists staff_accounts_account_id_key on public.staff_accounts (account_id);
create index if not exists staff_accounts_status_idx on public.staff_accounts (status);

alter table public.staff_accounts enable row level security;
revoke all on table public.staff_accounts from public, anon, authenticated;
grant select, insert, update, delete on table public.staff_accounts to service_role;

-- 이후 현장 등록자, 수정·실적 작성자, 사진 업로더를 직원 ID와 연결합니다.
-- 대표 관리자는 직원 행이 없으므로 이 값이 비어 있을 수 있습니다.
-- on delete set null 이라 직원 행을 지워도 현장과 사진은 남습니다.
alter table public.field_jobs
  add column if not exists created_by_staff_id uuid references public.staff_accounts (id) on delete set null,
  add column if not exists updated_by_staff_id uuid references public.staff_accounts (id) on delete set null;

alter table public.field_photos
  add column if not exists uploaded_by_staff_id uuid references public.staff_accounts (id) on delete set null;

create index if not exists field_jobs_created_by_staff_idx on public.field_jobs (created_by_staff_id);
create index if not exists field_jobs_updated_by_staff_idx on public.field_jobs (updated_by_staff_id);
create index if not exists field_photos_uploaded_by_staff_idx on public.field_photos (uploaded_by_staff_id);
