-- 일용직 계정, 출퇴근, 승인 이력. 기존 현장·직원·대표·사진·정산 테이블의 행은 바꾸지 않습니다.
-- 주민등록번호 열은 만들지 않습니다. 계좌번호는 앱이 암호화한 문자열만 저장합니다.
-- Supabase SQL Editor에서 이 파일 전체를 한 번에 실행하세요. 오류가 나면 트랜잭션이 되돌아갑니다.

begin;

create table if not exists public.daily_workers (
  id uuid primary key default gen_random_uuid(),
  account_id text not null,
  display_name text not null,
  password_hash text not null,
  status text not null default 'active',
  session_version integer not null default 1,
  phone text not null default '',
  address text not null default '',
  bank_name text not null default '',
  account_holder text not null default '',
  account_cipher text not null default '',
  account_last4 text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  disabled_at timestamptz,
  constraint daily_workers_account_id_check check (account_id ~ '^[a-z][a-z0-9-]{2,31}$'),
  constraint daily_workers_name_check check (char_length(btrim(display_name)) between 1 and 40),
  constraint daily_workers_status_check check (status in ('active', 'disabled')),
  constraint daily_workers_phone_check check (char_length(phone) <= 20),
  constraint daily_workers_address_check check (char_length(address) <= 200),
  constraint daily_workers_bank_check check (char_length(bank_name) <= 40),
  constraint daily_workers_holder_check check (char_length(account_holder) <= 40),
  constraint daily_workers_last4_check check (account_last4 ~ '^[0-9]{0,4}$'),
  constraint daily_workers_session_version_check check (session_version > 0),
  constraint daily_workers_password_hash_check check (password_hash like 'scrypt$%' and char_length(password_hash) between 40 and 200)
);

create unique index if not exists daily_workers_account_id_key on public.daily_workers (account_id);

create table if not exists public.daily_shifts (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.daily_workers (id) on delete restrict,
  job_id uuid references public.field_jobs (id) on delete set null,
  job_label text not null default '',
  work_date date not null,
  clock_in_at timestamptz not null,
  clock_out_at timestamptz,
  original_clock_in_at timestamptz not null,
  original_clock_out_at timestamptz,
  clock_in_lat double precision,
  clock_in_lng double precision,
  clock_in_accuracy_m double precision,
  clock_in_location text not null default 'failed',
  clock_in_distance_m double precision,
  clock_out_lat double precision,
  clock_out_lng double precision,
  clock_out_accuracy_m double precision,
  clock_out_location text,
  clock_out_distance_m double precision,
  status text not null default 'working',
  review_reasons text not null default '',
  rejection_reason text not null default '',
  approved_by text not null default '',
  approved_at timestamptz,
  break_minutes integer,
  overtime_minutes integer,
  daily_wage_amount bigint,
  labor_units numeric(6, 2),
  pay_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daily_shifts_status_check check (status in ('working', 'pending', 'review', 'approved', 'rejected')),
  constraint daily_shifts_in_location_check check (clock_in_location in ('ok', 'failed', 'denied')),
  constraint daily_shifts_out_location_check check (clock_out_location is null or clock_out_location in ('ok', 'failed', 'denied')),
  constraint daily_shifts_job_label_check check (char_length(job_label) <= 80),
  constraint daily_shifts_reasons_check check (char_length(review_reasons) <= 400),
  constraint daily_shifts_rejection_check check (char_length(rejection_reason) <= 200),
  constraint daily_shifts_order_check check (clock_out_at is null or clock_out_at >= clock_in_at),
  constraint daily_shifts_approved_check check (
    status <> 'approved'
    or (
      clock_out_at is not null
      and approved_at is not null
      and char_length(btrim(approved_by)) > 0
    )
  ),
  constraint daily_shifts_in_pair_check check (
    (clock_in_lat is null and clock_in_lng is null)
    or (
      clock_in_lat is not null
      and clock_in_lng is not null
      and clock_in_lat between 33 and 39.5
      and clock_in_lng between 124 and 132.5
    )
  ),
  constraint daily_shifts_out_pair_check check (
    (clock_out_lat is null and clock_out_lng is null)
    or (
      clock_out_lat is not null
      and clock_out_lng is not null
      and clock_out_lat between 33 and 39.5
      and clock_out_lng between 124 and 132.5
    )
  ),
  constraint daily_shifts_work_date_check check (
    work_date = (clock_in_at at time zone 'Asia/Seoul')::date
  ),
  constraint daily_shifts_accuracy_check check (
    (clock_in_accuracy_m is null or (clock_in_accuracy_m >= 0 and clock_in_accuracy_m <= 100000))
    and (clock_out_accuracy_m is null or (clock_out_accuracy_m >= 0 and clock_out_accuracy_m <= 100000))
  ),
  constraint daily_shifts_distance_check check (
    (clock_in_distance_m is null or (clock_in_distance_m >= 0 and clock_in_distance_m <= 20000000))
    and (clock_out_distance_m is null or (clock_out_distance_m >= 0 and clock_out_distance_m <= 20000000))
  )
);

create unique index if not exists daily_shifts_worker_day_key on public.daily_shifts (worker_id, work_date);
drop index if exists public.daily_shifts_open_worker_key;
create unique index daily_shifts_open_worker_key
  on public.daily_shifts (worker_id)
  where clock_out_at is null and status = 'working';
create index if not exists daily_shifts_status_idx on public.daily_shifts (status, work_date);
create index if not exists daily_shifts_job_idx on public.daily_shifts (job_id);

create table if not exists public.daily_shift_events (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.daily_shifts (id) on delete restrict,
  actor_account_id text not null,
  actor_role text not null,
  action text not null,
  before_record text not null,
  after_record text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  constraint daily_shift_events_action_check check (action in ('edit', 'approve', 'reject', 'supplement')),
  constraint daily_shift_events_role_check check (actor_role in ('owner', 'bookkeeper')),
  constraint daily_shift_events_reason_check check (char_length(reason) <= 200)
);

create index if not exists daily_shift_events_shift_idx on public.daily_shift_events (shift_id, created_at);

create table if not exists public.daily_privacy_views (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.daily_workers (id) on delete restrict,
  actor_account_id text not null,
  actor_role text not null,
  purpose text not null,
  created_at timestamptz not null default now(),
  constraint daily_privacy_views_role_check check (actor_role in ('owner', 'bookkeeper')),
  constraint daily_privacy_views_purpose_check check (char_length(purpose) between 2 and 80)
);

-- 이전에 이 파일을 실행한 데이터베이스에도 같은 제약을 추가합니다. 기존 행은 수정하지 않습니다.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'daily_workers_session_version_check') then
    alter table public.daily_workers
      add constraint daily_workers_session_version_check check (session_version > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'daily_workers_password_hash_check') then
    alter table public.daily_workers
      add constraint daily_workers_password_hash_check
      check (password_hash like 'scrypt$%' and char_length(password_hash) between 40 and 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'daily_shifts_approved_check') then
    alter table public.daily_shifts
      add constraint daily_shifts_approved_check check (
        status <> 'approved'
        or (clock_out_at is not null and approved_at is not null and char_length(btrim(approved_by)) > 0)
      );
  end if;
  if exists (select 1 from pg_constraint where conname = 'daily_shifts_in_pair_check') then
    alter table public.daily_shifts drop constraint daily_shifts_in_pair_check;
  end if;
  alter table public.daily_shifts
    add constraint daily_shifts_in_pair_check check (
      (clock_in_lat is null and clock_in_lng is null)
      or (
        clock_in_lat is not null
        and clock_in_lng is not null
        and clock_in_lat between 33 and 39.5
        and clock_in_lng between 124 and 132.5
      )
    );
  if exists (select 1 from pg_constraint where conname = 'daily_shifts_out_pair_check') then
    alter table public.daily_shifts drop constraint daily_shifts_out_pair_check;
  end if;
  alter table public.daily_shifts
    add constraint daily_shifts_out_pair_check check (
      (clock_out_lat is null and clock_out_lng is null)
      or (
        clock_out_lat is not null
        and clock_out_lng is not null
        and clock_out_lat between 33 and 39.5
        and clock_out_lng between 124 and 132.5
      )
    );
  if exists (select 1 from pg_constraint where conname = 'daily_shifts_work_date_check') then
    alter table public.daily_shifts drop constraint daily_shifts_work_date_check;
  end if;
  alter table public.daily_shifts
    add constraint daily_shifts_work_date_check check (
      work_date = (clock_in_at at time zone 'Asia/Seoul')::date
    );
  if not exists (select 1 from pg_constraint where conname = 'daily_shifts_accuracy_check') then
    alter table public.daily_shifts
      add constraint daily_shifts_accuracy_check check (
        (clock_in_accuracy_m is null or (clock_in_accuracy_m >= 0 and clock_in_accuracy_m <= 100000))
        and (clock_out_accuracy_m is null or (clock_out_accuracy_m >= 0 and clock_out_accuracy_m <= 100000))
      );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'daily_shifts_distance_check') then
    alter table public.daily_shifts
      add constraint daily_shifts_distance_check check (
        (clock_in_distance_m is null or (clock_in_distance_m >= 0 and clock_in_distance_m <= 20000000))
        and (clock_out_distance_m is null or (clock_out_distance_m >= 0 and clock_out_distance_m <= 20000000))
      );
  end if;
end $$;

create or replace function public.daily_shifts_protect_originals()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.original_clock_in_at is distinct from new.original_clock_in_at then
    raise exception 'original_clock_locked' using errcode = '23514';
  end if;
  if old.original_clock_out_at is not null and old.original_clock_out_at is distinct from new.original_clock_out_at then
    raise exception 'original_clock_locked' using errcode = '23514';
  end if;
  if new.job_id is null and old.job_label <> '' and coalesce(new.job_label, '') = '' then
    new.job_label := old.job_label;
  end if;
  return new;
end;
$$;

drop trigger if exists daily_shifts_protect_originals on public.daily_shifts;
create trigger daily_shifts_protect_originals
  before update on public.daily_shifts
  for each row
  execute function public.daily_shifts_protect_originals();

-- 승인, 반려, 수정과 변경 이력을 한 트랜잭션에서 처리합니다.
-- 같은 행은 잠그고, 조회 시점의 updated_at이 다르면 덮어쓰지 않습니다.
create or replace function public.daily_shift_commit(
  p_shift_id uuid,
  p_expected_updated_at timestamptz,
  p_actor_account_id text,
  p_actor_role text,
  p_action text,
  p_changes jsonb,
  p_reason text
) returns public.daily_shifts
language plpgsql
set search_path = public
as $$
declare
  current_row public.daily_shifts%rowtype;
  next_row public.daily_shifts%rowtype;
begin
  if p_actor_role not in ('owner', 'bookkeeper') or btrim(coalesce(p_actor_account_id, '')) = '' then
    raise exception 'daily_shift_forbidden' using errcode = '42501';
  end if;
  if p_action not in ('edit', 'approve', 'reject', 'supplement') then
    raise exception 'daily_shift_action' using errcode = '22023';
  end if;
  if p_action in ('edit', 'reject', 'supplement') and char_length(btrim(coalesce(p_reason, ''))) < 1 then
    raise exception 'daily_shift_reason' using errcode = '22023';
  end if;
  if p_changes ? 'original_clock_in_at' or p_changes ? 'original_clock_out_at' or p_changes ? 'worker_id' or p_changes ? 'id' then
    raise exception 'original_clock_locked' using errcode = '23514';
  end if;

  select * into current_row
  from public.daily_shifts
  where id = p_shift_id
  for update;
  if not found then
    raise exception 'daily_shift_missing' using errcode = 'P0002';
  end if;
  if current_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'daily_shift_conflict' using errcode = '40001';
  end if;

  next_row := current_row;

  if p_action = 'approve' then
    if current_row.status = 'approved' then
      return current_row;
    end if;
    if current_row.clock_out_at is null then
      raise exception 'approved_shift_incomplete' using errcode = '23514';
    end if;
    next_row.status := 'approved';
    next_row.approved_by := btrim(p_actor_account_id);
    next_row.approved_at := now();
    next_row.rejection_reason := '';
  elsif p_action = 'reject' then
    next_row.status := 'rejected';
    next_row.approved_by := '';
    next_row.approved_at := null;
    next_row.rejection_reason := left(btrim(p_reason), 200);
  else
    if p_changes ? 'clock_in_at' then
      next_row.clock_in_at := (p_changes->>'clock_in_at')::timestamptz;
    end if;
    if p_changes ? 'clock_out_at' then
      if jsonb_typeof(p_changes->'clock_out_at') = 'null' then
        next_row.clock_out_at := null;
      else
        next_row.clock_out_at := (p_changes->>'clock_out_at')::timestamptz;
      end if;
    end if;
    if p_changes ? 'job_id' then
      if jsonb_typeof(p_changes->'job_id') = 'null' then
        next_row.job_id := null;
      else
        next_row.job_id := (p_changes->>'job_id')::uuid;
      end if;
    end if;
    if p_changes ? 'job_label' then
      next_row.job_label := coalesce(p_changes->>'job_label', '');
    end if;
    if p_changes ? 'clock_in_distance_m' then
      if jsonb_typeof(p_changes->'clock_in_distance_m') = 'null' then
        next_row.clock_in_distance_m := null;
      else
        next_row.clock_in_distance_m := (p_changes->>'clock_in_distance_m')::double precision;
      end if;
    end if;
    if p_changes ? 'clock_out_distance_m' then
      if jsonb_typeof(p_changes->'clock_out_distance_m') = 'null' then
        next_row.clock_out_distance_m := null;
      else
        next_row.clock_out_distance_m := (p_changes->>'clock_out_distance_m')::double precision;
      end if;
    end if;
    if p_changes ? 'review_reasons' then
      next_row.review_reasons := coalesce(p_changes->>'review_reasons', '');
    end if;
    if p_changes ? 'status' and p_changes->>'status' in ('working', 'pending', 'review') then
      next_row.status := p_changes->>'status';
    elsif next_row.clock_out_at is null then
      next_row.status := 'working';
    elsif coalesce(next_row.review_reasons, '') <> '' then
      next_row.status := 'review';
    else
      next_row.status := 'pending';
    end if;
    next_row.approved_by := '';
    next_row.approved_at := null;
    next_row.work_date := (next_row.clock_in_at at time zone 'Asia/Seoul')::date;
    if p_changes ? 'work_date' and (p_changes->>'work_date')::date is distinct from next_row.work_date then
      raise exception 'daily_shift_work_date' using errcode = '23514';
    end if;
  end if;

  if next_row.status = 'approved' and (next_row.clock_out_at is null or next_row.approved_at is null or char_length(btrim(next_row.approved_by)) = 0) then
    raise exception 'approved_shift_incomplete' using errcode = '23514';
  end if;
  if next_row.work_date is distinct from (next_row.clock_in_at at time zone 'Asia/Seoul')::date then
    raise exception 'daily_shift_work_date' using errcode = '23514';
  end if;

  update public.daily_shifts set
    clock_in_at = next_row.clock_in_at,
    clock_out_at = next_row.clock_out_at,
    work_date = next_row.work_date,
    job_id = next_row.job_id,
    job_label = next_row.job_label,
    clock_in_distance_m = next_row.clock_in_distance_m,
    clock_out_distance_m = next_row.clock_out_distance_m,
    review_reasons = next_row.review_reasons,
    status = next_row.status,
    rejection_reason = next_row.rejection_reason,
    approved_by = next_row.approved_by,
    approved_at = next_row.approved_at,
    updated_at = now()
  where id = current_row.id
  returning * into next_row;

  insert into public.daily_shift_events (
    shift_id, actor_account_id, actor_role, action, before_record, after_record, reason
  ) values (
    current_row.id,
    p_actor_account_id,
    p_actor_role,
    p_action,
    jsonb_build_object(
      'status', current_row.status,
      'workDate', current_row.work_date,
      'clockInAt', current_row.clock_in_at,
      'clockOutAt', current_row.clock_out_at,
      'jobLabel', current_row.job_label,
      'approvedBy', current_row.approved_by,
      'approvedAt', current_row.approved_at,
      'reviewReasons', current_row.review_reasons,
      'rejectionReason', current_row.rejection_reason
    )::text,
    jsonb_build_object(
      'status', next_row.status,
      'workDate', next_row.work_date,
      'clockInAt', next_row.clock_in_at,
      'clockOutAt', next_row.clock_out_at,
      'jobLabel', next_row.job_label,
      'approvedBy', next_row.approved_by,
      'approvedAt', next_row.approved_at,
      'reviewReasons', next_row.review_reasons,
      'rejectionReason', next_row.rejection_reason
    )::text,
    left(coalesce(p_reason, ''), 200)
  );

  return next_row;
end;
$$;

alter table public.daily_workers enable row level security;
alter table public.daily_shifts enable row level security;
alter table public.daily_shift_events enable row level security;
alter table public.daily_privacy_views enable row level security;

revoke all on table public.daily_workers from public, anon, authenticated, service_role;
revoke all on table public.daily_shifts from public, anon, authenticated, service_role;
revoke all on table public.daily_shift_events from public, anon, authenticated, service_role;
revoke all on table public.daily_privacy_views from public, anon, authenticated, service_role;

grant select, insert, update on table public.daily_workers to service_role;
grant select, insert, update on table public.daily_shifts to service_role;
grant select, insert on table public.daily_shift_events to service_role;
grant select, insert on table public.daily_privacy_views to service_role;

revoke all on function public.daily_shifts_protect_originals() from public, anon, authenticated, service_role;
revoke all on function public.daily_shift_commit(uuid, timestamptz, text, text, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.daily_shift_commit(uuid, timestamptz, text, text, text, jsonb, text) to service_role;

comment on table public.daily_workers is '일용직 로그인과 연락처·급여계좌. 주민등록번호는 법적 근거 확인 전까지 저장하지 않습니다. 계좌번호는 암호문만 저장합니다.';
comment on column public.daily_workers.password_hash is 'scrypt 해시. 평문 비밀번호는 저장하지 않습니다.';
comment on column public.daily_workers.session_version is '비밀번호나 아이디를 바꾸면 증가합니다. 이전 로그인 세션은 거절됩니다.';
comment on column public.daily_workers.account_cipher is '앱이 AES-GCM으로 암호화한 계좌번호. 키는 서버 환경변수에만 둡니다.';
comment on table public.daily_shifts is '출퇴근 한 건. 원본 시각은 덮어쓰지 않고, 관리자 수정은 별도 시각과 이력에 남깁니다. 급여 열은 나중에 쓰기 위한 빈 칸입니다.';
comment on column public.daily_shifts.work_date is '확정 출근 시각의 한국 날짜와 같아야 합니다. 자정을 넘긴 퇴근도 이 날짜에 남습니다.';
comment on column public.daily_shifts.original_clock_in_at is '최초 출근 시각. 기록된 뒤에는 바꾸지 않습니다.';
comment on column public.daily_shifts.original_clock_out_at is '최초 퇴근 시각. 한 번 기록되면 바꾸지 않습니다. 관리자 보완은 clock_out_at에만 저장합니다.';
comment on column public.daily_shifts.job_id is '현장이 삭제되면 비워집니다. 근무 행과 job_label은 남습니다.';
comment on column public.daily_shifts.job_label is '연결 당시 현장명. 현장 삭제로 job_id가 비워져도 이 이름은 유지합니다.';
comment on column public.daily_shifts.break_minutes is '이번 작업에서는 사용하지 않습니다. 휴게시간 확장용입니다.';
comment on column public.daily_shifts.overtime_minutes is '이번 작업에서는 사용하지 않습니다. 연장근로 확장용입니다.';
comment on column public.daily_shifts.daily_wage_amount is '이번 작업에서는 사용하지 않습니다. 일당 확장용입니다.';
comment on column public.daily_shifts.labor_units is '이번 작업에서는 사용하지 않습니다. 공수 확장용입니다.';
comment on column public.daily_shifts.pay_status is '이번 작업에서는 사용하지 않습니다. 지급·미지급 확장용입니다.';
comment on table public.daily_shift_events is '근무기록 수정·승인·반려 이력. 같은 함수 트랜잭션에서만 추가되며 출퇴근 행을 복제하거나 삭제하지 않습니다.';
comment on table public.daily_privacy_views is '계좌번호 원문 조회 이력. 조회한 계좌번호 원문은 기록하지 않습니다.';
comment on function public.daily_shift_commit(uuid, timestamptz, text, text, text, jsonb, text) is '근무 승인, 반려, 수정과 변경 이력을 한 트랜잭션으로 저장합니다. 동시 수정은 updated_at이 같을 때만 진행합니다.';

commit;
