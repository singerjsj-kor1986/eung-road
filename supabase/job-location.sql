-- 현장 위치의 상세 위치와 확정 좌표.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요.
-- 기존 현장 행, 주소, 지도 링크, 사진, 직원 계정은 삭제하거나 바꾸지 않습니다.
-- 좌표가 없는 기존 현장은 그대로 둡니다.
-- 실패하면 위치 열 변경도 함께 되돌아갑니다.

begin;

alter table public.field_jobs add column if not exists location_note text not null default '';
alter table public.field_jobs add column if not exists latitude double precision;
alter table public.field_jobs add column if not exists longitude double precision;
alter table public.field_jobs add column if not exists location_accuracy_m double precision;

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'field_jobs_location_check') then
    alter table public.field_jobs drop constraint field_jobs_location_check;
  end if;
end $$;

alter table public.field_jobs
  add constraint field_jobs_location_check
  check (
    (latitude is null and longitude is null)
    or (
      latitude is not null
      and longitude is not null
      and latitude between 33 and 39.5
      and longitude between 124 and 132.5
    )
  );

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'field_jobs_location_accuracy_check') then
    alter table public.field_jobs drop constraint field_jobs_location_accuracy_check;
  end if;
end $$;

alter table public.field_jobs
  add constraint field_jobs_location_accuracy_check
  check (location_accuracy_m is null or location_accuracy_m >= 0);

comment on column public.field_jobs.location_note is '상세 위치. 공개 홈페이지로 나가지 않습니다.';
comment on column public.field_jobs.latitude is '확정한 위도. 공개 홈페이지로 나가지 않습니다.';
comment on column public.field_jobs.longitude is '확정한 경도. 공개 홈페이지로 나가지 않습니다.';
comment on column public.field_jobs.location_accuracy_m is 'GPS 측정 오차 반경(미터). 공개 홈페이지로 나가지 않습니다.';

commit;
