-- 같은 날짜의 여러 현장에 작업 순서와 선택 시간을 추가합니다.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요.
-- 기존 현장과 사진 행은 삭제하지 않습니다.
-- 시작·종료 시각은 시간대 없는 시계 시간이며, 화면에서는 한국 표준시로 다룹니다.

alter table public.field_jobs add column if not exists start_time time;
alter table public.field_jobs add column if not exists end_time time;
alter table public.field_jobs add column if not exists work_order integer not null default 1;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'field_jobs_work_order_check') then
    alter table public.field_jobs
      add constraint field_jobs_work_order_check check (work_order between 1 and 30);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'field_jobs_time_order_check') then
    alter table public.field_jobs
      add constraint field_jobs_time_order_check
      check (start_time is null or end_time is null or start_time < end_time);
  end if;
end $$;

-- 아직 순서를 바꾸지 않은 날짜만 등록 시각 기준으로 1차, 2차…를 매깁니다.
with targets as (
  select work_date
  from public.field_jobs
  group by work_date
  having bool_and(work_order = 1)
),
ranked as (
  select j.id, row_number() over (partition by j.work_date order by j.created_at, j.id) as seq
  from public.field_jobs j
  join targets t on t.work_date = j.work_date
)
update public.field_jobs j
set work_order = ranked.seq
from ranked
where j.id = ranked.id
  and j.work_order is distinct from ranked.seq;

create index if not exists field_jobs_day_order_idx on public.field_jobs (work_date, work_order);

comment on column public.field_jobs.work_order is '같은 날짜 안의 작업 순서. 홈페이지에 공개하지 않습니다.';
comment on column public.field_jobs.start_time is '시공 시작 시각. 한국 표준시 기준의 시계 시간이며 홈페이지에 공개하지 않습니다.';
comment on column public.field_jobs.end_time is '시공 종료 시각. 한국 표준시 기준의 시계 시간이며 홈페이지에 공개하지 않습니다.';
