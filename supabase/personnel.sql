-- 회원가입, 가입코드, 인사정보. 기존 계정과 근무 행은 지우지 않습니다.
-- 주민등록번호는 가입 때 받지 않습니다. 계좌번호와 주민등록번호는 암호문만 저장합니다.
-- 테스트 프로젝트에서 검토 후 실행하세요. 운영 데이터베이스에는 승인 전에 실행하지 않습니다.
-- job-lifecycle.sql 과 테이블을 공유하지 않습니다.
-- 실행 순서는 staff.sql, billing.sql, daily-workers.sql 다음입니다. 이 파일은 같은 내용으로 다시 실행할 수 있습니다.
-- 직원 가입은 register_staff_signup 한 트랜잭션에서만 가입코드를 사용하고, 계정은 pending 으로만 만듭니다.

begin;

alter table public.staff_accounts
  add column if not exists phone text not null default '',
  add column if not exists address text not null default '',
  add column if not exists bank_name text not null default '',
  add column if not exists account_holder text not null default '',
  add column if not exists account_cipher text not null default '',
  add column if not exists account_last4 text not null default '',
  add column if not exists resident_cipher text not null default '',
  add column if not exists resident_last text not null default '',
  add column if not exists hire_date date,
  add column if not exists leave_date date;

alter table public.daily_workers
  add column if not exists resident_cipher text not null default '',
  add column if not exists resident_last text not null default '',
  add column if not exists hire_date date,
  add column if not exists leave_date date;

create table if not exists public.staff_signup_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.staff_accounts (id),
  revoked_at timestamptz,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  constraint staff_signup_codes_hash_check check (char_length(code_hash) = 64)
);

create unique index if not exists staff_signup_codes_hash_key on public.staff_signup_codes (code_hash);

create table if not exists public.personnel_events (
  id uuid primary key default gen_random_uuid(),
  subject_kind text not null check (subject_kind in ('staff', 'daily')),
  subject_id uuid not null,
  action text not null check (action in ('signup', 'grant', 'leave', 'rehire', 'profile', 'resident')),
  reason text not null default '',
  actor_name text not null default '',
  before_detail text not null default '',
  after_detail text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.personnel_privacy_views (
  id uuid primary key default gen_random_uuid(),
  subject_kind text not null check (subject_kind in ('staff', 'daily')),
  subject_id uuid not null,
  field_name text not null check (field_name in ('account', 'resident')),
  actor_name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.daily_shift_sites (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.daily_shifts (id) on delete restrict,
  job_id uuid references public.field_jobs (id) on delete set null,
  job_label text not null default '',
  created_at timestamptz not null default now(),
  constraint daily_shift_sites_label_check check (char_length(job_label) <= 80)
);

create index if not exists daily_shift_sites_shift_idx on public.daily_shift_sites (shift_id, created_at);

alter table public.staff_signup_codes enable row level security;
alter table public.personnel_events enable row level security;
alter table public.personnel_privacy_views enable row level security;
alter table public.daily_shift_sites enable row level security;

revoke all on table public.staff_signup_codes from public, anon, authenticated, service_role;
revoke all on table public.personnel_events from public, anon, authenticated, service_role;
revoke all on table public.personnel_privacy_views from public, anon, authenticated, service_role;
revoke all on table public.daily_shift_sites from public, anon, authenticated, service_role;

grant select, insert, update on table public.staff_signup_codes to service_role;
grant select, insert on table public.personnel_events to service_role;
grant select, insert on table public.personnel_privacy_views to service_role;
grant select, insert, delete on table public.daily_shift_sites to service_role;

comment on table public.staff_signup_codes is '직원 가입코드. 평문 코드는 저장하지 않고, 한 번만 사용합니다.';
comment on table public.personnel_events is '권한, 퇴사, 인사정보 변경 이력. 수정과 삭제는 허용하지 않습니다.';
comment on table public.daily_shift_sites is '하루 근무에 속한 추가 현장. 근무일수는 근무날짜 기준으로 한 번만 셉니다.';

create or replace function public.register_staff_signup(
  p_account_id text,
  p_display_name text,
  p_password_hash text,
  p_phone text,
  p_address text,
  p_bank_name text,
  p_account_holder text,
  p_account_cipher text,
  p_account_last4 text,
  p_code_hash text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code uuid;
  v_staff uuid;
begin
  if p_code_hash is null or char_length(p_code_hash) <> 64 then
    raise exception 'signup_code';
  end if;
  if p_account_id !~ '^[a-z][a-z0-9-]{2,31}$' then
    raise exception 'signup_account';
  end if;
  if char_length(btrim(coalesce(p_display_name, ''))) < 1
    or char_length(btrim(p_password_hash)) < 20 then
    raise exception 'signup_account';
  end if;

  select id into v_code
  from public.staff_signup_codes
  where code_hash = p_code_hash
    and used_at is null
    and revoked_at is null
    and expires_at > now()
  for update;
  if not found then
    raise exception 'signup_code';
  end if;

  perform set_config('eung.signup', '1', true);
  insert into public.staff_accounts (
    account_id, display_name, password_hash, status, session_version, access_level,
    phone, address, bank_name, account_holder, account_cipher, account_last4, hire_date
  ) values (
    p_account_id,
    left(btrim(p_display_name), 40),
    p_password_hash,
    'pending',
    1,
    'staff',
    left(coalesce(p_phone, ''), 40),
    left(coalesce(p_address, ''), 200),
    left(coalesce(p_bank_name, ''), 40),
    left(coalesce(p_account_holder, ''), 40),
    p_account_cipher,
    left(coalesce(p_account_last4, ''), 4),
    current_date
  )
  returning id into v_staff;

  update public.staff_signup_codes
    set used_at = now(), used_by = v_staff
    where id = v_code
      and used_at is null
      and revoked_at is null;
  if not found then
    raise exception 'signup_code';
  end if;

  insert into public.personnel_events (
    subject_kind, subject_id, action, reason, actor_name, after_detail
  ) values (
    'staff', v_staff, 'signup', '가입코드 사용', left(btrim(p_display_name), 80), 'pending'
  );
end;
$$;

create or replace function public.guard_signup_code()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.code_hash is distinct from old.code_hash
    or new.expires_at is distinct from old.expires_at
    or new.created_by_name is distinct from old.created_by_name
    or new.created_at is distinct from old.created_at then
    raise exception 'signup_code_locked';
  end if;
  if old.used_at is not null and (
    new.used_at is distinct from old.used_at or new.used_by is distinct from old.used_by
  ) then
    raise exception 'signup_code_used';
  end if;
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'signup_code_used';
  end if;
  if old.used_at is null and new.used_at is not null then
    if current_setting('eung.signup', true) is distinct from '1' then
      raise exception 'signup_code';
    end if;
    if new.used_by is null or not exists (
      select 1 from public.staff_accounts
      where id = new.used_by and status = 'pending' and access_level = 'staff'
    ) then
      raise exception 'signup_pending';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists staff_signup_codes_guard on public.staff_signup_codes;
create trigger staff_signup_codes_guard
  before update on public.staff_signup_codes
  for each row execute function public.guard_signup_code();

revoke all on function public.register_staff_signup(text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.guard_signup_code() from public, anon, authenticated;
grant execute on function public.register_staff_signup(text, text, text, text, text, text, text, text, text, text) to service_role;

commit;
