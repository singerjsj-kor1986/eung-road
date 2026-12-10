-- 기존 현장관리 데이터베이스에 현장 사진 컬럼을 추가합니다.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요.
-- 사진 파일은 비공개 field-photos 버킷에 두고, 이 테이블은 관리자 서버만 읽고 씁니다.

alter table public.field_photos add column if not exists preview_path text;
alter table public.field_photos add column if not exists phase text not null default 'after';
alter table public.field_photos add column if not exists captured_at date;
alter table public.field_photos add column if not exists content_type text not null default 'image/jpeg';
alter table public.field_photos add column if not exists byte_size integer not null default 0;
alter table public.field_photos add column if not exists width integer;
alter table public.field_photos add column if not exists height integer;
alter table public.field_photos add column if not exists original_name text not null default '';
alter table public.field_photos add column if not exists sort_order integer not null default 0;

update public.field_photos set caption = '' where caption is null;
alter table public.field_photos alter column caption set default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'field_photos_phase_check') then
    alter table public.field_photos
      add constraint field_photos_phase_check check (phase in ('before', 'during', 'after'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'field_photos_byte_size_check') then
    alter table public.field_photos
      add constraint field_photos_byte_size_check check (byte_size >= 0);
  end if;
end $$;

create index if not exists field_photos_job_idx on public.field_photos (job_id, sort_order, created_at);

-- 컬럼 추가 전에 올린 사진의 메모 JSON을 컬럼으로 옮깁니다.
update public.field_photos
set
  phase = case
    when caption::jsonb->>'phase' in ('before', 'during', 'after') then caption::jsonb->>'phase'
    else phase
  end,
  captured_at = nullif(caption::jsonb->>'capturedAt', '')::date,
  preview_path = nullif(caption::jsonb->>'previewPath', ''),
  content_type = coalesce(nullif(caption::jsonb->>'contentType', ''), content_type),
  byte_size = coalesce(nullif(caption::jsonb->>'byteSize', '')::integer, byte_size),
  width = nullif(caption::jsonb->>'width', '')::integer,
  height = nullif(caption::jsonb->>'height', '')::integer,
  original_name = coalesce(nullif(caption::jsonb->>'originalName', ''), original_name),
  sort_order = coalesce(nullif(caption::jsonb->>'sortOrder', '')::integer, sort_order),
  caption = coalesce(caption::jsonb->>'memo', '')
where caption like '{"v":1%';

comment on table public.field_photos is
  '관리자 전용 현장 사진. 공개 홈페이지로 내보내지 않습니다. A4 준공 사진대지는 phase, captured_at, caption, sort_order, width, height, storage_path 를 사용합니다.';

-- 버킷이 없으면 비공개로 만듭니다. 공개 읽기 정책은 만들지 않습니다.
insert into storage.buckets (id, name, public)
values ('field-photos', 'field-photos', false)
on conflict (id) do update set public = false;
