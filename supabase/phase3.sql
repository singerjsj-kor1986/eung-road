-- 3차 개선 보완. 기존 정산·청구·입금 행과 보안 트리거는 지우거나 완화하지 않습니다.
-- 운영 데이터베이스에는 승인 후에만 실행합니다. 테스트 데이터베이스에 먼저 실행합니다.
-- save_job_settlement 인자는 운영 서버와 같습니다. 직접 표 수정 권한은 늘리지 않습니다.
-- 수량 열은 billing.sql의 numeric(12,3)을 유지합니다. 저장 전에 소수점 셋째 자리에서 반올림합니다.

begin;

alter table public.staff_accounts
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by_name text not null default '';

alter table public.job_settlements
  add column if not exists adjustment bigint not null default 0;

alter table public.job_settlement_lines
  add column if not exists line_kind text not null default 'billable',
  add column if not exists note text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'job_settlement_lines_kind_check') then
    alter table public.job_settlement_lines
      add constraint job_settlement_lines_kind_check check (line_kind in ('billable', 'reference', 'lump'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'job_settlement_lines_note_check') then
    alter table public.job_settlement_lines
      add constraint job_settlement_lines_note_check check (char_length(note) <= 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'job_settlements_adjustment_check') then
    alter table public.job_settlements
      add constraint job_settlements_adjustment_check check (adjustment between -9999999999 and 9999999999);
  end if;
end $$;

comment on column public.job_settlement_lines.quantity is
  'numeric(12,3). 화면과 서버는 소수점 셋째 자리로 반올림한 뒤 그 수량으로 금액을 계산합니다.';
comment on column public.job_settlement_lines.line_kind is
  'billable와 lump만 정산금액에 포함합니다. reference는 참고 물량이라 어떤 집계에도 넣지 않습니다.';
comment on column public.job_settlements.adjustment is
  '부가세 계산 전에 공급 기준 금액에 더하는 할인 또는 절사입니다. 별도는 조정 후 공급가액의 10%입니다.';

do $$
begin
  if to_regclass('public.account_events') is not null then
    alter table public.account_events drop constraint if exists account_events_action_check;
    alter table public.account_events add constraint account_events_action_check check (action in (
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
      'staff_password_changed',
      'staff_deleted',
      'staff_restored'
    ));
  end if;
end $$;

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
  v_item jsonb;
  v_index integer := 0;
  v_qty numeric(12, 3);
  v_price bigint;
  v_amount bigint;
  v_base bigint := 0;
  v_old_base bigint := 0;
  v_old_state text;
  v_old_vat text;
  v_old_memo text := '';
  v_old_confirmed timestamptz;
  v_old_updated timestamptz;
  v_old_adjustment bigint := 0;
  v_adjustment bigint := 0;
  v_adjustment_count integer := 0;
  v_explicit_kind integer := 0;
  v_guard_count integer := 0;
  v_expected timestamptz;
  v_kind text;
  v_memo text := left(coalesce(p_memo, ''), 1000);
  v_old_sig text := '';
  v_new_sig text := '';
  v_prepared jsonb := '[]'::jsonb;
  v_legacy boolean := false;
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
  if jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) > 82 then
    raise exception 'not_billable';
  end if;
  perform set_config('eung.lifecycle', '1', true);
  perform public.lock_field_job_for_billing(p_job_id);
  select status into v_status from public.field_jobs where id = p_job_id;
  if v_status is distinct from 'closed' then
    raise exception 'not_billable';
  end if;

  for v_line in select value from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb))
  loop
    if coalesce(v_line->>'kind', '') = 'guard' then
      v_guard_count := v_guard_count + 1;
      if v_guard_count > 1 then
        raise exception 'not_billable';
      end if;
      begin
        v_expected := nullif(v_line->>'updated_at', '')::timestamptz;
      exception when others then
        raise exception 'not_billable';
      end;
      continue;
    end if;
    if coalesce(v_line->>'kind', '') = 'adjustment' then
      v_adjustment_count := v_adjustment_count + 1;
      if v_adjustment_count > 1 then
        raise exception 'not_billable';
      end if;
      begin
        v_adjustment := coalesce((v_line->>'unit_price')::bigint, 0);
      exception when others then
        raise exception 'not_billable';
      end;
      if v_adjustment < -9999999999 or v_adjustment > 9999999999 then
        raise exception 'not_billable';
      end if;
      continue;
    end if;
    if v_line ? 'kind' then
      v_explicit_kind := v_explicit_kind + 1;
    end if;
    begin
      v_qty := round(coalesce((v_line->>'quantity')::numeric, 0), 3)::numeric(12, 3);
      v_price := coalesce((v_line->>'unit_price')::bigint, 0);
    exception when others then
      raise exception 'not_billable';
    end;
    if v_qty < 0 or v_qty > 999999 or v_price < 0 or v_price > 9999999999 then
      raise exception 'not_billable';
    end if;
    v_kind := case
      when v_line->>'kind' = 'reference' then 'reference'
      when v_line->>'kind' = 'lump' then 'lump'
      else 'billable'
    end;
    v_amount := round(v_qty * v_price)::bigint;
    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'sort_order', v_index,
      'work_item', left(coalesce(v_line->>'work_item', ''), 80),
      'spec', left(coalesce(v_line->>'spec', ''), 80),
      'unit', left(coalesce(v_line->>'unit', ''), 20),
      'quantity', v_qty::text,
      'unit_price', v_price,
      'amount', v_amount,
      'line_kind', v_kind,
      'note', left(coalesce(v_line->>'note', ''), 80),
      'explicit_kind', v_line ? 'kind'
    ));
    v_index := v_index + 1;
  end loop;
  if v_index > 80 or (p_state = 'confirmed' and v_index = 0) then
    raise exception 'not_billable';
  end if;

  select state, vat_mode, memo, confirmed_at, updated_at, adjustment
    into v_old_state, v_old_vat, v_old_memo, v_old_confirmed, v_old_updated, v_old_adjustment
  from public.job_settlements
  where job_id = p_job_id
  for update;
  if v_guard_count = 1 and v_old_updated is not null and v_expected is distinct from v_old_updated then
    raise exception 'settlement_conflict';
  end if;
  v_legacy := v_explicit_kind = 0 and v_adjustment_count = 0;
  if v_legacy and (
    coalesce(v_old_adjustment, 0) <> 0
    or exists (
      select 1 from public.job_settlement_lines
      where job_id = p_job_id
        and (line_kind is distinct from 'billable' or note <> '')
    )
  ) then
    raise exception 'settlement_legacy';
  end if;
  if v_adjustment_count = 0 then
    v_adjustment := coalesce(v_old_adjustment, 0);
  end if;

  v_new_sig := coalesce(p_state, '') || '|' || p_vat_mode || E'\nmemo|' || v_memo;
  for v_item in select value from jsonb_array_elements(v_prepared)
  loop
    if v_item->>'line_kind' <> 'reference' then
      v_base := v_base + (v_item->>'amount')::bigint;
    end if;
    v_new_sig := v_new_sig || E'\n' || (v_item->>'sort_order') || '|' || (v_item->>'work_item')
      || '|' || (v_item->>'spec') || '|' || (v_item->>'unit')
      || '|' || (v_item->>'quantity') || '|' || (v_item->>'unit_price') || '|' || (v_item->>'amount')
      || '|' || (v_item->>'line_kind') || '|' || (v_item->>'note');
  end loop;
  v_new_sig := v_new_sig || E'\nadj|' || v_adjustment::text;

  select coalesce(sum(amount) filter (where line_kind <> 'reference'), 0) into v_old_base
  from public.job_settlement_lines
  where job_id = p_job_id;
  v_old_sig := coalesce(v_old_state, '') || '|' || coalesce(v_old_vat, '') || E'\nmemo|' || coalesce(v_old_memo, '');
  for v_item in
    select jsonb_build_object(
      'sort_order', sort_order,
      'work_item', work_item,
      'spec', spec,
      'unit', unit,
      'quantity', quantity::text,
      'unit_price', unit_price,
      'amount', amount,
      'line_kind', line_kind,
      'note', note
    ) as value
    from public.job_settlement_lines
    where job_id = p_job_id
    order by sort_order
  loop
    v_old_sig := v_old_sig || E'\n' || (v_item->>'sort_order') || '|' || (v_item->>'work_item')
      || '|' || (v_item->>'spec') || '|' || (v_item->>'unit')
      || '|' || (v_item->>'quantity') || '|' || (v_item->>'unit_price') || '|' || (v_item->>'amount')
      || '|' || (v_item->>'line_kind') || '|' || (v_item->>'note');
  end loop;
  v_old_sig := v_old_sig || E'\nadj|' || coalesce(v_old_adjustment, 0)::text;

  v_locked := v_old_state = 'confirmed' and (
    exists (select 1 from public.job_invoices where job_id = p_job_id)
    or exists (select 1 from public.job_payments where job_id = p_job_id)
  );
  v_old_total := case
    when v_old_vat = 'inclusive' then v_old_base + coalesce(v_old_adjustment, 0)
    when v_old_vat = 'none' then v_old_base + coalesce(v_old_adjustment, 0)
    else (v_old_base + coalesce(v_old_adjustment, 0))
      + round((v_old_base + coalesce(v_old_adjustment, 0))::numeric * 0.1)::bigint
  end;
  v_new_total := case
    when p_vat_mode = 'inclusive' then v_base + v_adjustment
    when p_vat_mode = 'none' then v_base + v_adjustment
    else (v_base + v_adjustment) + round((v_base + v_adjustment)::numeric * 0.1)::bigint
  end;
  if v_new_total < 0 or (p_vat_mode <> 'inclusive' and v_base + v_adjustment < 0) then
    raise exception 'not_billable';
  end if;
  if v_locked and p_state is distinct from 'confirmed' then
    raise exception 'settlement_locked';
  end if;
  if v_old_state = 'confirmed' and v_new_sig is distinct from v_old_sig then
    if char_length(v_reason) < 2 then
      raise exception 'settlement_reason';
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
    when p_state = 'confirmed' then coalesce(v_old_confirmed, now())
    else null
  end;

  update public.job_settlements
    set state = p_state,
        vat_mode = p_vat_mode,
        memo = v_memo,
        adjustment = v_adjustment,
        confirmed_at = v_confirmed_at,
        updated_at = now()
    where job_id = p_job_id;
  if not found then
    insert into public.job_settlements (job_id, state, vat_mode, memo, adjustment, confirmed_at, updated_at)
    values (
      p_job_id, p_state, p_vat_mode, v_memo, v_adjustment, v_confirmed_at, now()
    );
  end if;

  delete from public.job_settlement_lines where job_id = p_job_id;
  insert into public.job_settlement_lines (
    job_id, sort_order, work_item, spec, unit, quantity, unit_price, amount, line_kind, note
  )
  select
    p_job_id,
    (item->>'sort_order')::integer,
    item->>'work_item',
    item->>'spec',
    item->>'unit',
    (item->>'quantity')::numeric(12, 3),
    (item->>'unit_price')::bigint,
    (item->>'amount')::bigint,
    item->>'line_kind',
    item->>'note'
  from jsonb_array_elements(v_prepared) as item;
end;
$$;

revoke all on function public.save_job_settlement(uuid, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.save_job_settlement(uuid, text, text, text, jsonb, text, text) to service_role;

commit;
