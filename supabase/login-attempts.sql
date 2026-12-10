-- 관리자 로그인 실패 횟수를 서버 인스턴스가 함께 보도록 저장합니다.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요.
-- 저장되는 값은 IP 원문이 아니라 서버에서 만든 해시입니다.

create table if not exists public.admin_login_attempts (
  client_key text primary key,
  failures integer not null default 0 check (failures >= 0 and failures <= 100),
  reset_at timestamptz not null
);

alter table public.admin_login_attempts enable row level security;
revoke all on table public.admin_login_attempts from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_login_attempts to service_role;

create or replace function public.admin_login_attempt(p_key text, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_row public.admin_login_attempts%rowtype;
begin
  if p_key is null or length(p_key) < 16 or length(p_key) > 128 then
    return jsonb_build_object('blocked', false, 'failures', 0);
  end if;

  if p_action = 'clear' then
    delete from public.admin_login_attempts where client_key = p_key;
    return jsonb_build_object('blocked', false, 'failures', 0);
  end if;

  select * into current_row
  from public.admin_login_attempts
  where client_key = p_key
  for update;

  if p_action = 'status' then
    if not found or current_row.reset_at <= now() then
      return jsonb_build_object('blocked', false, 'failures', 0);
    end if;
    return jsonb_build_object('blocked', current_row.failures >= 5, 'failures', current_row.failures);
  end if;

  if p_action <> 'fail' then
    return jsonb_build_object('blocked', false, 'failures', 0);
  end if;

  if not found or current_row.reset_at <= now() then
    insert into public.admin_login_attempts (client_key, failures, reset_at)
    values (p_key, 1, now() + interval '15 minutes')
    on conflict (client_key) do update
      set failures = 1,
          reset_at = now() + interval '15 minutes'
    returning * into current_row;
  else
    update public.admin_login_attempts
      set failures = failures + 1
      where client_key = p_key
      returning * into current_row;
  end if;

  return jsonb_build_object('blocked', current_row.failures >= 5, 'failures', current_row.failures);
end;
$$;

revoke all on function public.admin_login_attempt(text, text) from public, anon, authenticated;
grant execute on function public.admin_login_attempt(text, text) to service_role;
