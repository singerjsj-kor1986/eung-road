-- 현장 등록의 시공 기간, 연락처, 공법, 등록자 이름.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요.
-- 기존 현장 행, 사진, 직원 계정, 종료 시간, 작업 순서는 삭제하지 않습니다.
-- 종료일이 비어 있는 기존 현장은 시작일과 같은 하루 공사로 채웁니다.
-- 실패하면 제약 조건 변경도 함께 되돌아갑니다.

begin;

alter table public.field_jobs add column if not exists work_end_date date;
alter table public.field_jobs add column if not exists excluded_dates date[] not null default '{}';
alter table public.field_jobs add column if not exists client_name text not null default '';
alter table public.field_jobs add column if not exists contact_phone text not null default '';
alter table public.field_jobs add column if not exists method_detail text not null default '';
alter table public.field_jobs add column if not exists created_by_name text;
alter table public.field_jobs add column if not exists updated_by_name text;

update public.field_jobs
set work_end_date = work_date
where work_end_date is null;

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'field_jobs_method_check') then
    alter table public.field_jobs drop constraint field_jobs_method_check;
  end if;
  if exists (select 1 from pg_constraint where conname = 'field_jobs_period_check') then
    alter table public.field_jobs drop constraint field_jobs_period_check;
  end if;
end $$;

alter table public.field_jobs
  add constraint field_jobs_method_check
  check (method in ('fusion', 'paint', 'slip', 'facility', 'other', 'mma', 'water'));

alter table public.field_jobs
  add constraint field_jobs_period_check
  check (work_end_date is null or work_end_date >= work_date);

comment on column public.field_jobs.work_end_date is '시공 종료일. 비어 있으면 시작일(work_date)과 같은 하루 공사.';
comment on column public.field_jobs.excluded_dates is '우천·휴무 등 시공 제외일. 공개 캘린더에 이 현장 일정을 넣지 않습니다.';
comment on column public.field_jobs.client_name is '업체명 또는 담당자명. 공개 홈페이지로 나가지 않습니다.';
comment on column public.field_jobs.contact_phone is '연락처. 공개 홈페이지로 나가지 않습니다.';
comment on column public.field_jobs.method_detail is '공법이 기타일 때 직접 입력한 내용. 공개 홈페이지로 나가지 않습니다.';
comment on column public.field_jobs.created_by_name is '등록 당시 로그인한 계정 이름. 없는 과거 기록은 null.';
comment on column public.field_jobs.updated_by_name is '마지막 수정 계정 이름. 없는 과거 기록은 null.';

commit;
