-- 현장 완료취소, 논리 삭제, 복구, 정산·입금 정정
-- Supabase SQL Editor에서 이 파일 전체를 한 번에 실행합니다.
-- BEGIN부터 COMMIT까지 한 트랜잭션이라 중간에 실패하면 아무것도 적용되지 않습니다.
-- 기존 현장, 사진, 정산, 청구, 입금, 근무 기록 행은 지우지 않습니다.
-- 운영 데이터베이스에는 검토 후에만 실행하세요. 이 파일은 자동 실행하지 않습니다.
--
-- 배포 순서:
-- 1. 새 서버를 먼저 운영에 올립니다. 그 서버는 입금 행 DELETE, 현장 행 DELETE, 현장 단위 Storage 삭제를 호출하지 않습니다.
-- 2. 새 서버가 트래픽을 받은 뒤에만 이 파일을 실행합니다. 옛 서버가 켜져 있는 동안 실행하면, 옛 서버가 Storage 사진을 지운 뒤 현장 삭제가 거절됩니다.
-- 3. 이 파일은 입금 행 DELETE와 현장 행 DELETE를 모두 거절합니다. 승인된 RPC만 트랜잭션 안의 eung.lifecycle 설정으로 구분합니다.
-- 롤백:
-- 이 파일을 실행한 뒤에는 옛 배포로 되돌리지 않습니다. 옛 서버는 취소된 입금을 정상 입금으로 합산하고, 사진을 지운 뒤 현장 삭제에서 멈춥니다.
-- 입금취소가 생기기 전이고 이 파일을 아직 실행하지 않았을 때만 현재 운영 배포로 되돌릴 수 있습니다.
-- 입금 DELETE 권한과 현장 DELETE 권한을 다시 주지 않습니다. billing.sql을 나중에 다시 실행해도 트리거가 DELETE를 거절합니다.
-- billing.sql을 이 파일 뒤에 다시 실행하면 청구 INSERT, UPDATE 권한이 돌아올 수 있습니다. 그때도 청구 트리거가 직접 금액 변경을 거절합니다. 권한 확인까지 다시 맞추려면 이 파일을 한 번 더 실행합니다.
-- 이 파일은 같은 서명으로 다시 실행할 수 있습니다. 옛 서명만 DROP 하고, 현재 함수는 CREATE OR REPLACE 입니다.
--
-- 호환:
-- 시공기간과 제외일은 이 함수가 아니라 애플리케이션이 처리합니다. list_public_schedules는 기존 열만 반환합니다.
-- 현장 등록, 사진 추가, 삭제되지 않은 현장의 일반 수정, 청구와 입금 추가는 기존과 같이 동작합니다.
-- 새 서버의 현장 삭제는 논리 삭제이며 Supabase Storage 파일을 지우지 않습니다.
-- 새 서버의 remove_job_payment는 입금 행을 남기고 취소합니다. 취소된 금액은 유효 입금에서 빠집니다.

begin;

alter table public.field_jobs
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by_name text,
  add column if not exists deleted_by_role text,
  add column if not exists delete_reason text,
  add column if not exists delete_was_public boolean,
  add column if not exists delete_voided_settlement boolean,
  add column if not exists delete_prior_confirmed_at timestamptz;

create index if not exists field_jobs_active_idx on public.field_jobs (work_date) where deleted_at is null;

-- 테이블 UPDATE 권한은 모든 열에 적용되므로, 열만 REVOKE 해서는 막히지 않습니다.
-- 테이블 UPDATE, INSERT 를 거둔 뒤 삭제·복구 열을 뺀 열에만 다시 줍니다.
do $$
declare
  v_columns text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_columns
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'field_jobs'
    and column_name not in (
      'deleted_at',
      'deleted_by_name',
      'deleted_by_role',
      'delete_reason',
      'delete_was_public',
      'delete_voided_settlement',
      'delete_prior_confirmed_at'
    );
  if v_columns is null then
    raise exception 'job_update_grant';
  end if;
  execute 'revoke insert, update, delete on table public.field_jobs from public, anon, authenticated, service_role';
  execute 'grant select on table public.field_jobs to service_role';
  execute 'grant insert (' || v_columns || ') on table public.field_jobs to service_role';
  execute 'grant update (' || v_columns || ') on table public.field_jobs to service_role';
end $$;

alter table public.job_payments
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by text,
  add column if not exists cancel_reason text;

comment on column public.job_payments.cancelled_at is '입금취소 시각. 값이 있으면 유효 입금액에서 제외하고 행은 남깁니다.';
comment on column public.job_payments.cancelled_by is '입금을 취소한 사람.';
comment on column public.job_payments.cancel_reason is '입금취소 사유. 원래 금액은 amount에 남습니다.';

create table if not exists public.job_lifecycle_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.field_jobs (id),
  action text not null,
  reason text not null,
  actor_name text not null default '',
  actor_role text not null default '',
  before_status text,
  after_status text,
  before_public boolean,
  after_public boolean,
  voided_settlement boolean not null default false,
  prior_confirmed_at timestamptz,
  prior_completed_at timestamptz,
  before_amount bigint,
  after_amount bigint,
  created_at timestamptz not null default now()
);

alter table public.job_lifecycle_events
  add column if not exists before_status text,
  add column if not exists after_status text,
  add column if not exists before_public boolean,
  add column if not exists after_public boolean,
  add column if not exists voided_settlement boolean not null default false,
  add column if not exists prior_confirmed_at timestamptz,
  add column if not exists prior_completed_at timestamptz,
  add column if not exists before_amount bigint,
  add column if not exists after_amount bigint,
  add column if not exists before_detail text,
  add column if not exists after_detail text;

alter table public.job_lifecycle_events drop constraint if exists job_lifecycle_events_action_check;
alter table public.job_lifecycle_events add constraint job_lifecycle_events_action_check
  check (action in (
    'reopen',
    'void_settlement',
    'soft_delete',
    'restore',
    'settlement_correction',
    'payment_cancel',
    'invoice_correction'
  ));

create index if not exists job_lifecycle_events_job_idx on public.job_lifecycle_events (job_id, created_at);

alter table public.job_lifecycle_events enable row level security;
revoke all on table public.job_lifecycle_events from public, anon, authenticated, service_role;
grant select, insert on table public.job_lifecycle_events to service_role;

-- 이 함수만 HTTP로 따로 호출하면 요청이 끝나는 즉시 잠금이 풀립니다.
-- 대금 저장은 아래 저장 함수 안에서 이 잠금과 같은 트랜잭션으로 처리합니다.
create or replace function public.lock_field_job_for_billing(p_job_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted timestamptz;
begin
  select deleted_at into v_deleted
  from public.field_jobs
  where id = p_job_id
  for update;
  if not found then
    raise exception 'missing_job';
  end if;
  if v_deleted is not null then
    raise exception 'deleted_job';
  end if;
end;
$$;

create or replace function public.reopen_field_job(
  p_job_id uuid,
  p_reason text,
  p_actor_name text,
  p_actor_role text,
  p_void boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_deleted timestamptz;
  v_invoice integer;
  v_payment integer;
  v_confirmed integer;
  v_reason text;
  v_public boolean;
  v_confirmed_at timestamptz;
  v_completed_at timestamptz;
begin
  if p_actor_role not in ('owner', 'bookkeeper') then
    raise exception 'manager_only';
  end if;
  v_reason := left(btrim(coalesce(p_reason, '')), 200);
  if char_length(v_reason) < 2 then
    raise exception 'reason_required';
  end if;
  perform set_config('eung.lifecycle', '1', true);

  select status, deleted_at, is_public, completed_at
    into v_status, v_deleted, v_public, v_completed_at
  from public.field_jobs
  where id = p_job_id
  for update;
  if not found then
    raise exception 'missing_job';
  end if;
  if v_deleted is not null then
    raise exception 'already_deleted';
  end if;
  if v_status is distinct from 'closed' then
    raise exception 'not_closed';
  end if;

  select count(*) into v_invoice from public.job_invoices where job_id = p_job_id;
  select count(*) into v_payment from public.job_payments where job_id = p_job_id;
  if v_invoice > 0 or v_payment > 0 then
    raise exception 'has_money';
  end if;

  select count(*) into v_confirmed
  from public.job_settlements
  where job_id = p_job_id and state = 'confirmed';
  if v_confirmed > 0 and not coalesce(p_void, false) then
    raise exception 'has_settlement';
  end if;
  if v_confirmed > 0 then
    select confirmed_at into v_confirmed_at
    from public.job_settlements
    where job_id = p_job_id and state = 'confirmed';
    update public.job_settlements
      set state = 'draft', confirmed_at = null, updated_at = now()
      where job_id = p_job_id and state = 'confirmed';
    insert into public.job_lifecycle_events (
      job_id, action, reason, actor_name, actor_role,
      before_status, after_status, before_public, after_public,
      voided_settlement, prior_confirmed_at, prior_completed_at
    )
    values (
      p_job_id, 'void_settlement', v_reason, left(coalesce(p_actor_name, ''), 80), p_actor_role,
      v_status, v_status, v_public, v_public, true, v_confirmed_at, v_completed_at
    );
  end if;

  update public.field_jobs
    set status = 'scheduled', completed_at = null, updated_at = now()
    where id = p_job_id;
  insert into public.job_lifecycle_events (
    job_id, action, reason, actor_name, actor_role,
    before_status, after_status, before_public, after_public,
    voided_settlement, prior_confirmed_at, prior_completed_at
  )
  values (
    p_job_id, 'reopen', v_reason, left(coalesce(p_actor_name, ''), 80), p_actor_role,
    v_status, 'scheduled', v_public, v_public, v_confirmed > 0, v_confirmed_at, v_completed_at
  );
end;
$$;

create or replace function public.soft_delete_field_job(
  p_job_id uuid,
  p_reason text,
  p_site_name text,
  p_actor_name text,
  p_actor_role text,
  p_void boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_status text;
  v_public boolean;
  v_deleted timestamptz;
  v_invoice integer;
  v_payment integer;
  v_confirmed integer;
  v_reason text;
  v_confirmed_at timestamptz;
  v_completed_at timestamptz;
begin
  if p_actor_role is distinct from 'owner' then
    raise exception 'owner_only';
  end if;
  v_reason := left(btrim(coalesce(p_reason, '')), 200);
  if char_length(v_reason) < 2 then
    raise exception 'reason_required';
  end if;
  perform set_config('eung.lifecycle', '1', true);

  select site_name, status, is_public, deleted_at, completed_at
    into v_name, v_status, v_public, v_deleted, v_completed_at
  from public.field_jobs
  where id = p_job_id
  for update;
  if not found then
    raise exception 'missing_job';
  end if;
  if v_deleted is not null then
    raise exception 'already_deleted';
  end if;
  if v_name is distinct from btrim(coalesce(p_site_name, '')) then
    raise exception 'name_mismatch';
  end if;

  select count(*) into v_invoice from public.job_invoices where job_id = p_job_id;
  select count(*) into v_payment from public.job_payments where job_id = p_job_id;
  if v_invoice > 0 or v_payment > 0 then
    raise exception 'has_money';
  end if;

  select count(*) into v_confirmed
  from public.job_settlements
  where job_id = p_job_id and state = 'confirmed';
  if v_confirmed > 0 and not coalesce(p_void, false) then
    raise exception 'has_settlement';
  end if;
  if v_confirmed > 0 then
    select confirmed_at into v_confirmed_at
    from public.job_settlements
    where job_id = p_job_id and state = 'confirmed';
    update public.job_settlements
      set state = 'draft', confirmed_at = null, updated_at = now()
      where job_id = p_job_id and state = 'confirmed';
    insert into public.job_lifecycle_events (
      job_id, action, reason, actor_name, actor_role,
      before_status, after_status, before_public, after_public,
      voided_settlement, prior_confirmed_at, prior_completed_at
    )
    values (
      p_job_id, 'void_settlement', v_reason, left(coalesce(p_actor_name, ''), 80), 'owner',
      v_status, v_status, v_public, v_public, true, v_confirmed_at, v_completed_at
    );
  end if;

  update public.field_jobs
    set deleted_at = now(),
        deleted_by_name = left(coalesce(p_actor_name, ''), 80),
        deleted_by_role = 'owner',
        delete_reason = v_reason,
        delete_was_public = v_public,
        delete_voided_settlement = v_confirmed > 0,
        delete_prior_confirmed_at = v_confirmed_at,
        is_public = false,
        updated_at = now()
    where id = p_job_id;
  insert into public.job_lifecycle_events (
    job_id, action, reason, actor_name, actor_role,
    before_status, after_status, before_public, after_public,
    voided_settlement, prior_confirmed_at, prior_completed_at
  )
  values (
    p_job_id, 'soft_delete', v_reason, left(coalesce(p_actor_name, ''), 80), 'owner',
    v_status, v_status, v_public, false, v_confirmed > 0, v_confirmed_at, v_completed_at
  );
end;
$$;

create or replace function public.restore_field_job(
  p_job_id uuid,
  p_reason text,
  p_actor_name text,
  p_actor_role text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted timestamptz;
  v_public boolean;
  v_status text;
  v_reason text;
  v_voided boolean;
  v_confirmed_at timestamptz;
  v_completed_at timestamptz;
begin
  if p_actor_role is distinct from 'owner' then
    raise exception 'owner_only';
  end if;
  v_reason := left(btrim(coalesce(p_reason, '')), 200);
  if char_length(v_reason) < 2 then
    raise exception 'reason_required';
  end if;
  perform set_config('eung.lifecycle', '1', true);

  select status, deleted_at, delete_was_public, delete_voided_settlement, delete_prior_confirmed_at, completed_at
    into v_status, v_deleted, v_public, v_voided, v_confirmed_at, v_completed_at
  from public.field_jobs
  where id = p_job_id
  for update;
  if not found then
    raise exception 'missing_job';
  end if;
  if v_deleted is null then
    raise exception 'not_deleted';
  end if;

  update public.field_jobs
    set deleted_at = null,
        deleted_by_name = null,
        deleted_by_role = null,
        delete_reason = null,
        is_public = coalesce(v_public, false),
        delete_was_public = null,
        delete_voided_settlement = null,
        delete_prior_confirmed_at = null,
        updated_at = now()
    where id = p_job_id;

  if coalesce(v_voided, false) then
    update public.job_settlements
      set state = 'confirmed',
          confirmed_at = coalesce(v_confirmed_at, now()),
          updated_at = now()
      where job_id = p_job_id;
  end if;
  insert into public.job_lifecycle_events (
    job_id, action, reason, actor_name, actor_role,
    before_status, after_status, before_public, after_public,
    voided_settlement, prior_confirmed_at, prior_completed_at
  )
  values (
    p_job_id, 'restore', v_reason, left(coalesce(p_actor_name, ''), 80), 'owner',
    v_status, v_status, false, coalesce(v_public, false), coalesce(v_voided, false), v_confirmed_at, v_completed_at
  );
end;
$$;

revoke all on function public.lock_field_job_for_billing(uuid) from public, anon, authenticated;
revoke all on function public.reopen_field_job(uuid, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.soft_delete_field_job(uuid, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.restore_field_job(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.lock_field_job_for_billing(uuid) to service_role;
grant execute on function public.reopen_field_job(uuid, text, text, text, boolean) to service_role;
grant execute on function public.soft_delete_field_job(uuid, text, text, text, text, boolean) to service_role;
grant execute on function public.restore_field_job(uuid, text, text, text) to service_role;

drop function if exists public.save_job_settlement(uuid, text, text, text, jsonb);

create or replace function public.save_job_settlement(
  p_job_id uuid,
  p_state text,
  p_vat_mode text,
  p_memo text,
  p_lines jsonb,
  p_reason text default '',
  p_actor_name text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_line jsonb;
  v_index integer := 0;
  v_qty numeric;
  v_price bigint;
  v_amount bigint;
  v_base bigint := 0;
  v_old_base bigint := 0;
  v_old_state text;
  v_old_vat text;
  v_old_confirmed timestamptz;
  v_old_sig text := '';
  v_new_sig text := '';
  v_prepared jsonb := '[]'::jsonb;
  v_history boolean := false;
  v_locked boolean := false;
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
  v_old_total bigint := 0;
  v_new_total bigint := 0;
  v_confirmed_at timestamptz;
begin
  if p_state not in ('draft', 'confirmed') or p_vat_mode not in ('exclusive', 'inclusive', 'none') then
    raise exception 'not_billable';
  end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'not_billable';
  end if;
  if jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) > 40 then
    raise exception 'not_billable';
  end if;
  if p_state = 'confirmed' and jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 then
    raise exception 'not_billable';
  end if;
  perform set_config('eung.lifecycle', '1', true);

  perform public.lock_field_job_for_billing(p_job_id);
  select status into v_status from public.field_jobs where id = p_job_id;
  if v_status is distinct from 'closed' then
    raise exception 'not_billable';
  end if;

  v_new_sig := p_vat_mode;
  for v_line in select value from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb))
  loop
    begin
      v_qty := round(coalesce((v_line->>'quantity')::numeric, 0), 3);
      v_price := coalesce((v_line->>'unit_price')::bigint, 0);
    exception
      when others then
        raise exception 'not_billable';
    end;
    if v_qty < 0 or v_qty > 999999 or v_price < 0 or v_price > 9999999999 then
      raise exception 'not_billable';
    end if;
    v_amount := round(v_qty * v_price)::bigint;
    v_base := v_base + v_amount;
    v_new_sig := v_new_sig || E'\n' || v_index::text || '|' || left(coalesce(v_line->>'work_item', ''), 80)
      || '|' || left(coalesce(v_line->>'spec', ''), 80) || '|' || left(coalesce(v_line->>'unit', ''), 20)
      || '|' || v_qty::text || '|' || v_price::text || '|' || v_amount::text;
    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'sort_order', v_index,
      'work_item', left(coalesce(v_line->>'work_item', ''), 80),
      'spec', left(coalesce(v_line->>'spec', ''), 80),
      'unit', left(coalesce(v_line->>'unit', ''), 20),
      'quantity', v_qty,
      'unit_price', v_price,
      'amount', v_amount
    ));
    v_index := v_index + 1;
  end loop;

  select state, vat_mode, confirmed_at
    into v_old_state, v_old_vat, v_old_confirmed
  from public.job_settlements
  where job_id = p_job_id;
  select coalesce(sum(amount), 0) into v_old_base
  from public.job_settlement_lines
  where job_id = p_job_id;
  select coalesce(string_agg(
    sort_order::text || '|' || work_item || '|' || spec || '|' || unit || '|' || quantity::text || '|' || unit_price::text || '|' || amount::text,
    E'\n' order by sort_order
  ), '')
    into v_old_sig
  from public.job_settlement_lines
  where job_id = p_job_id;
  v_old_sig := coalesce(v_old_vat, '') || E'\n' || v_old_sig;

  v_history := exists (select 1 from public.job_invoices where job_id = p_job_id)
    or exists (select 1 from public.job_payments where job_id = p_job_id);
  v_locked := v_old_state = 'confirmed' and v_history;

  v_old_total := case
    when v_old_vat = 'exclusive' then v_old_base + round(v_old_base::numeric * 0.1)::bigint
    else v_old_base
  end;
  v_new_total := case
    when p_vat_mode = 'exclusive' then v_base + round(v_base::numeric * 0.1)::bigint
    else v_base
  end;

  if v_locked and p_state is distinct from 'confirmed' then
    raise exception 'settlement_locked';
  end if;
  if v_locked and v_new_sig is distinct from v_old_sig then
    if char_length(v_reason) < 2 then
      raise exception 'settlement_locked';
    end if;
    insert into public.job_lifecycle_events (
      job_id, action, reason, actor_name, actor_role,
      before_status, after_status, voided_settlement, prior_confirmed_at,
      before_amount, after_amount, before_detail, after_detail
    )
    values (
      p_job_id, 'settlement_correction', v_reason, left(coalesce(p_actor_name, ''), 80), '',
      v_status, v_status, false, v_old_confirmed, v_old_total, v_new_total, v_old_sig, v_new_sig
    );
  end if;

  v_confirmed_at := case
    when v_locked then v_old_confirmed
    when p_state = 'confirmed' then now()
    else null
  end;

  update public.job_settlements
    set state = p_state,
        vat_mode = p_vat_mode,
        memo = left(coalesce(p_memo, ''), 1000),
        confirmed_at = v_confirmed_at,
        updated_at = now()
    where job_id = p_job_id;
  if not found then
    insert into public.job_settlements (job_id, state, vat_mode, memo, confirmed_at, updated_at)
    values (
      p_job_id, p_state, p_vat_mode, left(coalesce(p_memo, ''), 1000), v_confirmed_at, now()
    );
  end if;

  delete from public.job_settlement_lines where job_id = p_job_id;
  insert into public.job_settlement_lines (
    job_id, sort_order, work_item, spec, unit, quantity, unit_price, amount
  )
  select
    p_job_id,
    (item->>'sort_order')::integer,
    item->>'work_item',
    item->>'spec',
    item->>'unit',
    (item->>'quantity')::numeric,
    (item->>'unit_price')::bigint,
    (item->>'amount')::bigint
  from jsonb_array_elements(v_prepared) as item;
end;
$$;

drop function if exists public.save_job_invoice(uuid, bigint, date, date, text);

create or replace function public.save_job_invoice(
  p_job_id uuid,
  p_amount bigint,
  p_billed_on date,
  p_due_on date,
  p_memo text,
  p_reason text default '',
  p_actor_name text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
  v_memo text := left(coalesce(p_memo, ''), 1000);
  v_old_amount bigint;
  v_old_billed date;
  v_old_due date;
  v_old_memo text;
begin
  if p_amount < 0 or p_billed_on is null then
    raise exception 'not_billable';
  end if;
  if p_due_on is not null and p_due_on < p_billed_on then
    raise exception 'not_billable';
  end if;
  perform set_config('eung.lifecycle', '1', true);
  perform public.lock_field_job_for_billing(p_job_id);
  select status into v_status from public.field_jobs where id = p_job_id;
  if v_status is distinct from 'closed' then
    raise exception 'not_billable';
  end if;
  select amount, billed_on, due_on, memo
    into v_old_amount, v_old_billed, v_old_due, v_old_memo
  from public.job_invoices
  where job_id = p_job_id;
  if found and v_old_amount is distinct from p_amount then
    if char_length(v_reason) < 2 then
      raise exception 'invoice_reason';
    end if;
    insert into public.job_lifecycle_events (
      job_id, action, reason, actor_name, actor_role,
      before_status, after_status, before_amount, after_amount, before_detail, after_detail
    )
    values (
      p_job_id, 'invoice_correction', v_reason, left(coalesce(p_actor_name, ''), 80), '',
      v_status, v_status, v_old_amount, p_amount,
      coalesce(v_old_billed::text, '') || '|' || coalesce(v_old_due::text, '') || '|' || coalesce(v_old_memo, ''),
      p_billed_on::text || '|' || coalesce(p_due_on::text, '') || '|' || v_memo
    );
  end if;
  update public.job_invoices
    set amount = p_amount,
        billed_on = p_billed_on,
        due_on = p_due_on,
        memo = v_memo,
        updated_at = now()
    where job_id = p_job_id;
  if not found then
    insert into public.job_invoices (job_id, amount, billed_on, due_on, memo, updated_at)
    values (p_job_id, p_amount, p_billed_on, p_due_on, v_memo, now());
  end if;
end;
$$;

create or replace function public.add_job_payment(
  p_job_id uuid,
  p_paid_on date,
  p_amount bigint,
  p_memo text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if p_paid_on is null or p_amount < 1 then
    raise exception 'not_billable';
  end if;
  perform set_config('eung.lifecycle', '1', true);
  perform public.lock_field_job_for_billing(p_job_id);
  select status into v_status from public.field_jobs where id = p_job_id;
  if v_status is distinct from 'closed' then
    raise exception 'not_billable';
  end if;
  -- 같은 입금 요청이 짧게 다시 들어오면 한 건만 남깁니다. 금액이나 메모가 다른 입금은 그대로 추가합니다.
  if exists (
    select 1 from public.job_payments
    where job_id = p_job_id
      and paid_on = p_paid_on
      and amount = p_amount
      and memo = left(coalesce(p_memo, ''), 500)
      and cancelled_at is null
      and created_at > now() - interval '30 seconds'
  ) then
    return;
  end if;
  insert into public.job_payments (job_id, paid_on, amount, memo)
  values (p_job_id, p_paid_on, p_amount, left(coalesce(p_memo, ''), 500));
end;
$$;

drop function if exists public.remove_job_payment(uuid, uuid);

create or replace function public.remove_job_payment(
  p_job_id uuid,
  p_payment_id uuid,
  p_reason text,
  p_actor_name text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
  v_amount bigint;
begin
  if char_length(v_reason) < 2 then
    raise exception 'reason_required';
  end if;
  perform set_config('eung.lifecycle', '1', true);
  perform public.lock_field_job_for_billing(p_job_id);
  select status into v_status from public.field_jobs where id = p_job_id;
  if v_status is distinct from 'closed' then
    raise exception 'not_billable';
  end if;
  update public.job_payments
    set cancelled_at = now(),
        cancelled_by = left(coalesce(p_actor_name, ''), 80),
        cancel_reason = v_reason
    where id = p_payment_id
      and job_id = p_job_id
      and cancelled_at is null
    returning amount into v_amount;
  if not found then
    raise exception 'missing_payment';
  end if;
  insert into public.job_lifecycle_events (
    job_id, action, reason, actor_name, actor_role, before_amount, after_amount
  )
  values (
    p_job_id, 'payment_cancel', v_reason, left(coalesce(p_actor_name, ''), 80), '', v_amount, 0
  );
end;
$$;

create or replace function public.save_job_photo_sheet(p_job_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_item jsonb;
  v_index integer := 0;
  v_photo uuid;
begin
  perform set_config('eung.lifecycle', '1', true);
  perform public.lock_field_job_for_billing(p_job_id);
  select status into v_status from public.field_jobs where id = p_job_id;
  if v_status is distinct from 'closed' then
    raise exception 'not_billable';
  end if;
  for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_photo := (v_item->>'photo_id')::uuid;
    if not exists (select 1 from public.field_photos where id = v_photo and job_id = p_job_id) then
      raise exception 'sheet_photo';
    end if;
  end loop;
  delete from public.job_photo_sheet_items where job_id = p_job_id;
  for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    insert into public.job_photo_sheet_items (job_id, photo_id, sort_order, caption)
    values (p_job_id, (v_item->>'photo_id')::uuid, v_index, left(coalesce(v_item->>'caption', ''), 200));
    v_index := v_index + 1;
  end loop;
end;
$$;

create or replace function public.reject_change_on_deleted_job()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_job uuid;
  v_deleted timestamptz;
begin
  if tg_table_name = 'field_jobs' and tg_op = 'DELETE' then
    raise exception 'physical_delete';
  end if;
  if current_setting('eung.lifecycle', true) = '1' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_table_name = 'field_jobs' then
    if new.deleted_at is distinct from old.deleted_at
      or new.deleted_by_name is distinct from old.deleted_by_name
      or new.deleted_by_role is distinct from old.deleted_by_role
      or new.delete_reason is distinct from old.delete_reason
      or new.delete_was_public is distinct from old.delete_was_public
      or new.delete_voided_settlement is distinct from old.delete_voided_settlement
      or new.delete_prior_confirmed_at is distinct from old.delete_prior_confirmed_at then
      raise exception 'lifecycle_column';
    end if;
    if old.deleted_at is not null then
      raise exception 'deleted_job';
    end if;
    if old.status = 'closed' and (
      new.status is distinct from old.status
      or new.completed_at is distinct from old.completed_at
    ) then
      raise exception 'reopen_blocked';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and new.job_id is distinct from old.job_id then
    raise exception 'job_move';
  end if;

  v_job := case when tg_op = 'DELETE' then old.job_id else new.job_id end;
  select deleted_at into v_deleted from public.field_jobs where id = v_job for update;
  if v_deleted is not null then
    raise exception 'deleted_job';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.guard_confirmed_settlement()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_job uuid;
  v_state text;
  v_history boolean;
begin
  if tg_op = 'DELETE' then
    v_job := old.job_id;
  else
    v_job := new.job_id;
  end if;
  if current_setting('eung.lifecycle', true) = '1' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_table_name = 'job_settlements' then
    v_history := exists (select 1 from public.job_invoices where job_id = v_job)
      or exists (select 1 from public.job_payments where job_id = v_job);
    if tg_op = 'UPDATE' and v_history and old.state = 'confirmed' and (
      new.state is distinct from 'confirmed' or new.vat_mode is distinct from old.vat_mode
    ) then
      raise exception 'settlement_locked';
    end if;
  elsif tg_table_name = 'job_settlement_lines' then
    select state into v_state from public.job_settlements where job_id = v_job;
    v_history := exists (select 1 from public.job_invoices where job_id = v_job)
      or exists (select 1 from public.job_payments where job_id = v_job);
    if v_history and v_state = 'confirmed' then
      raise exception 'settlement_locked';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists field_jobs_keep_deleted_row on public.field_jobs;
create trigger field_jobs_keep_deleted_row
  before update or delete on public.field_jobs
  for each row execute function public.reject_change_on_deleted_job();

drop trigger if exists field_photos_block_deleted_job on public.field_photos;
create trigger field_photos_block_deleted_job
  before insert or update or delete on public.field_photos
  for each row execute function public.reject_change_on_deleted_job();

drop trigger if exists job_settlements_block_deleted_job on public.job_settlements;
create trigger job_settlements_block_deleted_job
  before insert or update or delete on public.job_settlements
  for each row execute function public.reject_change_on_deleted_job();

drop trigger if exists job_settlement_lines_block_deleted_job on public.job_settlement_lines;
create trigger job_settlement_lines_block_deleted_job
  before insert or update or delete on public.job_settlement_lines
  for each row execute function public.reject_change_on_deleted_job();

drop trigger if exists job_invoices_block_deleted_job on public.job_invoices;
create trigger job_invoices_block_deleted_job
  before insert or update or delete on public.job_invoices
  for each row execute function public.reject_change_on_deleted_job();

drop trigger if exists job_payments_block_deleted_job on public.job_payments;
create trigger job_payments_block_deleted_job
  before insert or update or delete on public.job_payments
  for each row execute function public.reject_change_on_deleted_job();

-- 입금 원금과 취소 이력은 승인된 취소 RPC만 기록합니다. 직접 수정과 삭제는 거절합니다.
create or replace function public.guard_payment_history()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'payment_keep';
  end if;
  if new.amount is distinct from old.amount
    or new.id is distinct from old.id
    or new.job_id is distinct from old.job_id
    or new.paid_on is distinct from old.paid_on
    or new.memo is distinct from old.memo then
    raise exception 'payment_keep';
  end if;
  if current_setting('eung.lifecycle', true) is distinct from '1' and (
    new.cancelled_at is distinct from old.cancelled_at
    or new.cancelled_by is distinct from old.cancelled_by
    or new.cancel_reason is distinct from old.cancel_reason
  ) then
    raise exception 'payment_keep';
  end if;
  return new;
end;
$$;

drop trigger if exists job_payments_keep_row on public.job_payments;
drop trigger if exists job_payments_guard_history on public.job_payments;
create trigger job_payments_guard_history
  before update or delete on public.job_payments
  for each row execute function public.guard_payment_history();

-- 입금 등록 때 취소 열을 넣으면 취소 이력 없이 취소된 입금이 됩니다.
create or replace function public.guard_payment_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.cancelled_at is not null
    or coalesce(new.cancelled_by, '') <> ''
    or coalesce(new.cancel_reason, '') <> '' then
    raise exception 'payment_keep';
  end if;
  return new;
end;
$$;

drop trigger if exists job_payments_guard_insert on public.job_payments;
create trigger job_payments_guard_insert
  before insert on public.job_payments
  for each row execute function public.guard_payment_insert();

-- 청구금액은 정정 함수가 같은 트랜잭션에 이력을 남긴 뒤에만 바뀝니다.
create or replace function public.guard_invoice_history()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'invoice_keep';
  end if;
  if current_setting('eung.lifecycle', true) is distinct from '1' then
    raise exception 'invoice_direct';
  end if;
  if tg_op = 'UPDATE' and new.amount is distinct from old.amount then
    if not exists (
      select 1
      from public.job_lifecycle_events
      where job_id = new.job_id
        and action = 'invoice_correction'
        and before_amount = old.amount
        and after_amount = new.amount
        and created_at >= transaction_timestamp()
    ) then
      raise exception 'invoice_direct';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists job_invoices_guard_history on public.job_invoices;
create trigger job_invoices_guard_history
  before insert or update or delete on public.job_invoices
  for each row execute function public.guard_invoice_history();

revoke insert, update, delete on table public.job_invoices from public, anon, authenticated, service_role;
grant select on table public.job_invoices to service_role;

revoke insert, update, delete on table public.job_payments from public, anon, authenticated, service_role;
grant select on table public.job_payments to service_role;
grant insert (job_id, paid_on, amount, memo) on table public.job_payments to service_role;

drop trigger if exists job_photo_sheet_items_block_deleted_job on public.job_photo_sheet_items;
create trigger job_photo_sheet_items_block_deleted_job
  before insert or update or delete on public.job_photo_sheet_items
  for each row execute function public.reject_change_on_deleted_job();

drop trigger if exists job_settlements_guard_confirmed on public.job_settlements;
create trigger job_settlements_guard_confirmed
  before update or delete on public.job_settlements
  for each row execute function public.guard_confirmed_settlement();

drop trigger if exists job_settlement_lines_guard_confirmed on public.job_settlement_lines;
create trigger job_settlement_lines_guard_confirmed
  before insert or update or delete on public.job_settlement_lines
  for each row execute function public.guard_confirmed_settlement();

revoke all on function public.save_job_settlement(uuid, text, text, text, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.save_job_invoice(uuid, bigint, date, date, text, text, text) from public, anon, authenticated;
revoke all on function public.add_job_payment(uuid, date, bigint, text) from public, anon, authenticated;
revoke all on function public.remove_job_payment(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.save_job_photo_sheet(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.reject_change_on_deleted_job() from public, anon, authenticated;
revoke all on function public.guard_confirmed_settlement() from public, anon, authenticated;
revoke all on function public.guard_payment_history() from public, anon, authenticated;
revoke all on function public.guard_payment_insert() from public, anon, authenticated;
revoke all on function public.guard_invoice_history() from public, anon, authenticated;
grant execute on function public.save_job_settlement(uuid, text, text, text, jsonb, text, text) to service_role;
grant execute on function public.save_job_invoice(uuid, bigint, date, date, text, text, text) to service_role;
grant execute on function public.add_job_payment(uuid, date, bigint, text) to service_role;
grant execute on function public.remove_job_payment(uuid, uuid, text, text) to service_role;
grant execute on function public.save_job_photo_sheet(uuid, jsonb) to service_role;

-- 기존 함수와 같은 열만 반환합니다. 시공기간과 제외일은 애플리케이션이 계산합니다.
-- 추가된 조건은 삭제된 현장을 빼는 것뿐입니다.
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
    and j.deleted_at is null
    and j.work_date between from_date and to_date
  order by j.work_date asc;
$$;

revoke all on function public.list_public_schedules(date, date) from public;
grant execute on function public.list_public_schedules(date, date) to anon, authenticated;

drop function if exists public.reject_payment_delete();

do $$
declare
  v_column text;
  v_blocked text[] := array[
    'deleted_at', 'deleted_by_name', 'deleted_by_role', 'delete_reason',
    'delete_was_public', 'delete_voided_settlement', 'delete_prior_confirmed_at'
  ];
begin
  foreach v_column in array v_blocked loop
    if has_column_privilege('service_role', 'public.field_jobs', v_column, 'UPDATE')
      or has_column_privilege('service_role', 'public.field_jobs', v_column, 'INSERT') then
      raise exception 'lifecycle_column_grant';
    end if;
  end loop;
  if not has_column_privilege('service_role', 'public.field_jobs', 'site_name', 'UPDATE')
    or not has_column_privilege('service_role', 'public.field_jobs', 'status', 'UPDATE')
    or not has_column_privilege('service_role', 'public.field_jobs', 'is_public', 'UPDATE') then
    raise exception 'job_update_grant';
  end if;
  if has_table_privilege('service_role', 'public.field_jobs', 'DELETE') then
    raise exception 'job_delete_grant';
  end if;
  if has_table_privilege('service_role', 'public.job_payments', 'UPDATE')
    or has_table_privilege('service_role', 'public.job_payments', 'DELETE')
    or has_column_privilege('service_role', 'public.job_payments', 'amount', 'UPDATE')
    or has_column_privilege('service_role', 'public.job_payments', 'cancelled_at', 'UPDATE')
    or has_column_privilege('service_role', 'public.job_payments', 'cancelled_at', 'INSERT')
    or has_column_privilege('service_role', 'public.job_payments', 'cancelled_by', 'INSERT')
    or has_column_privilege('service_role', 'public.job_payments', 'cancel_reason', 'UPDATE')
    or has_column_privilege('service_role', 'public.job_payments', 'cancel_reason', 'INSERT') then
    raise exception 'payment_history_grant';
  end if;
  if not has_column_privilege('service_role', 'public.job_payments', 'job_id', 'INSERT')
    or not has_column_privilege('service_role', 'public.job_payments', 'paid_on', 'INSERT')
    or not has_column_privilege('service_role', 'public.job_payments', 'amount', 'INSERT')
    or not has_column_privilege('service_role', 'public.job_payments', 'memo', 'INSERT')
    or not has_table_privilege('service_role', 'public.job_payments', 'SELECT') then
    raise exception 'payment_insert_grant';
  end if;
  if has_table_privilege('service_role', 'public.job_invoices', 'INSERT')
    or has_table_privilege('service_role', 'public.job_invoices', 'UPDATE')
    or has_table_privilege('service_role', 'public.job_invoices', 'DELETE')
    or has_column_privilege('service_role', 'public.job_invoices', 'amount', 'UPDATE')
    or has_column_privilege('service_role', 'public.job_invoices', 'amount', 'INSERT') then
    raise exception 'invoice_direct_grant';
  end if;
  if not has_table_privilege('service_role', 'public.job_invoices', 'SELECT') then
    raise exception 'invoice_select_grant';
  end if;
end $$;

commit;
