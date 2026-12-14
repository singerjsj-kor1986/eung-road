-- 대표 계정을 환경변수 인증에서 데이터베이스 인증으로 옮깁니다.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요. 앱이 자동 실행하지 않습니다.
-- 기존 직원 계정, 현장, 사진, 시공 실적 행은 삭제하거나 수정하지 않습니다.
-- 비밀번호와 복구 코드는 해시만 저장합니다. 변경 이력에는 비밀번호를 넣지 않습니다.
-- 실패하면 새 테이블 생성도 함께 되돌아갑니다.

begin;

create table if not exists public.owner_account (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true,
  account_id text not null,
  display_name text not null default '대표',
  password_hash text not null,
  recovery_code_hash text not null,
  session_version integer not null default 1,
  migrated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint owner_account_singleton_check check (singleton),
  constraint owner_account_session_version_check check (session_version > 0),
  constraint owner_account_account_id_check check (account_id ~ '^[a-z][a-z0-9-]{2,31}$'),
  constraint owner_account_display_name_check check (char_length(btrim(display_name)) between 1 and 40),
  constraint owner_account_password_hash_check check (password_hash like 'scrypt$%' and char_length(password_hash) between 40 and 200),
  constraint owner_account_recovery_hash_check check (recovery_code_hash like 'scrypt$%' and char_length(recovery_code_hash) between 40 and 200)
);

create unique index if not exists owner_account_singleton_key on public.owner_account (singleton);
create unique index if not exists owner_account_account_id_key on public.owner_account (account_id);

alter table public.owner_account enable row level security;
revoke all on table public.owner_account from public, anon, authenticated, service_role;
grant select, insert, update on table public.owner_account to service_role;

create table if not exists public.account_events (
  id uuid primary key default gen_random_uuid(),
  actor_role text not null,
  actor_account_id text not null,
  action text not null,
  target_account_id text not null,
  created_at timestamptz not null default now(),
  constraint account_events_actor_role_check check (actor_role in ('owner', 'employee', 'recovery')),
  constraint account_events_actor_id_check check (char_length(actor_account_id) between 1 and 80),
  constraint account_events_target_id_check check (char_length(target_account_id) between 1 and 80),
  constraint account_events_action_check check (action in (
    'owner_migrated',
    'owner_id_changed',
    'owner_password_changed',
    'owner_recovery_rotated',
    'owner_recovered',
    'staff_created',
    'staff_updated',
    'staff_password_reset',
    'staff_disabled',
    'staff_enabled',
    'staff_password_changed'
  ))
);

create index if not exists account_events_created_idx on public.account_events (created_at desc);

alter table public.account_events enable row level security;
revoke all on table public.account_events from public, anon, authenticated, service_role;
grant select, insert on table public.account_events to service_role;

comment on table public.owner_account is '대표 계정 1개. 전환 후 환경변수 비밀번호로는 로그인하지 않습니다.';
comment on column public.owner_account.password_hash is 'scrypt 해시. 평문 비밀번호는 저장하지 않습니다.';
comment on column public.owner_account.recovery_code_hash is '복구 코드 scrypt 해시. 코드 원문은 저장하지 않습니다.';
comment on column public.owner_account.session_version is '비밀번호나 아이디를 바꾸면 증가합니다. 이전 로그인 세션은 거절됩니다.';
comment on table public.account_events is '계정 변경 이력. 비밀번호와 복구 코드는 기록하지 않습니다.';

commit;
