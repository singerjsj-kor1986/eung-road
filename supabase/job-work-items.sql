-- 현장 하나에 여러 시공 항목을 저장합니다.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요.
-- 기존 현장 행, method 열, 사진, 직원 계정, 종료 시간, 작업 순서는 삭제하거나 바꾸지 않습니다.
-- 시공 항목이 비어 있는 기존 현장은 현재 method 값 하나를 항목으로 채웁니다.
-- 실패하면 항목 변경도 함께 되돌아갑니다.

begin;

alter table public.field_jobs add column if not exists work_items text[] not null default '{}';
alter table public.field_jobs add column if not exists method_detail text not null default '';

update public.field_jobs
set work_items = array[method]
where cardinality(work_items) = 0
  and method in ('fusion', 'paint', 'slip', 'facility', 'other', 'mma', 'water');

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'field_jobs_work_items_check') then
    alter table public.field_jobs drop constraint field_jobs_work_items_check;
  end if;
end $$;

alter table public.field_jobs
  add constraint field_jobs_work_items_check
  check (
    work_items <@ array['fusion', 'paint', 'slip', 'bollard', 'stopper', 'other', 'facility', 'mma', 'water']::text[]
  );

comment on column public.field_jobs.work_items is '한 현장의 시공 항목. fusion 융착식, paint 페인트, slip 미끄럼방지, bollard 탄력봉, stopper 카스토퍼, other 기타. facility, mma, water는 기존 값 보존용.';
comment on column public.field_jobs.method_detail is '시공 항목이 기타일 때 직접 입력한 내용. 공개 홈페이지로 나가지 않습니다.';
comment on column public.field_jobs.method is '시공 실적 호환용 대표 공법. 시공 항목이 여러 개여도 이 열은 기존 공법 값 하나를 유지합니다.';

commit;
