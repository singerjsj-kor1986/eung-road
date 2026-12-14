-- 경리 권한, 정산, 청구, 입금, 사진대지를 추가합니다.
-- Supabase SQL Editor에서 이 파일 전체를 한 번 실행하세요. 앱이 자동 실행하지 않습니다.
-- 기존 현장, 직원, 사진, 시공 실적 행은 삭제하거나 내용을 바꾸지 않습니다.
-- 기존 직원은 access_level 기본값 staff 로 남습니다. 관리자 권한을 자동으로 주지 않습니다.
-- 사진 원본은 수정하지 않습니다. 사진대지 문장은 별도 표에만 저장합니다.
-- 시공완료 사진을 자동으로 지우지 않습니다. 완료 후 최소 2년 보관하며 삭제 작업은 만들지 않습니다.
-- 오류가 나면 begin 부터 commit 전까지 모두 되돌아갑니다.

begin;

alter table public.staff_accounts
  add column if not exists access_level text not null default 'staff';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'staff_accounts_access_level_check') then
    alter table public.staff_accounts
      add constraint staff_accounts_access_level_check check (access_level in ('staff', 'admin'));
  end if;
end $$;

comment on column public.staff_accounts.access_level is
  'staff=일반 직원, admin=경리. 대표 계정은 이 표에 없습니다. 기존 행은 기본값 staff 입니다. 권한을 바꾸면 앱이 session_version 을 올려 기존 로그인을 끊습니다.';

-- 사진 행은 수정하지 않습니다. (id, job_id) 조합으로 사진대지가 다른 현장 사진을 가리키지 못하게 합니다.
create unique index if not exists field_photos_id_job_key on public.field_photos (id, job_id);

create table if not exists public.job_settlements (
  job_id uuid primary key references public.field_jobs (id) on delete restrict,
  state text not null default 'draft' check (state in ('draft', 'confirmed')),
  vat_mode text not null default 'exclusive' check (vat_mode in ('exclusive', 'inclusive', 'none')),
  memo text not null default '',
  confirmed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint job_settlements_memo_check check (char_length(memo) <= 1000)
);

create table if not exists public.job_settlement_lines (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.field_jobs (id) on delete restrict,
  sort_order integer not null default 0,
  work_item text not null default '',
  spec text not null default '',
  unit text not null default '',
  quantity numeric(12, 3) not null default 0,
  unit_price bigint not null default 0,
  amount bigint not null default 0,
  constraint job_settlement_lines_text_check check (
    char_length(work_item) <= 80 and char_length(spec) <= 80 and char_length(unit) <= 20
  ),
  constraint job_settlement_lines_number_check check (quantity >= 0 and unit_price >= 0 and amount >= 0)
);

create index if not exists job_settlement_lines_job_idx on public.job_settlement_lines (job_id, sort_order);

create table if not exists public.job_invoices (
  job_id uuid primary key references public.field_jobs (id) on delete restrict,
  amount bigint not null,
  billed_on date not null,
  due_on date,
  memo text not null default '',
  updated_at timestamptz not null default now(),
  constraint job_invoices_amount_check check (amount >= 0),
  constraint job_invoices_memo_check check (char_length(memo) <= 1000)
);

create table if not exists public.job_payments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.field_jobs (id) on delete restrict,
  paid_on date not null,
  amount bigint not null,
  memo text not null default '',
  created_at timestamptz not null default now(),
  constraint job_payments_amount_check check (amount > 0),
  constraint job_payments_memo_check check (char_length(memo) <= 500)
);

create index if not exists job_payments_job_idx on public.job_payments (job_id, paid_on, created_at);

create table if not exists public.job_photo_sheet_items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.field_jobs (id) on delete restrict,
  photo_id uuid not null,
  sort_order integer not null default 0,
  caption text not null default '',
  constraint job_photo_sheet_items_caption_check check (char_length(caption) <= 200),
  constraint job_photo_sheet_items_photo_key unique (job_id, photo_id),
  constraint job_photo_sheet_items_photo_job_fk foreign key (photo_id, job_id) references public.field_photos (id, job_id) on delete cascade
);

create index if not exists job_photo_sheet_items_job_idx on public.job_photo_sheet_items (job_id, sort_order);

alter table public.job_settlements enable row level security;
alter table public.job_settlement_lines enable row level security;
alter table public.job_invoices enable row level security;
alter table public.job_payments enable row level security;
alter table public.job_photo_sheet_items enable row level security;

revoke all on table public.job_settlements from public, anon, authenticated, service_role;
revoke all on table public.job_settlement_lines from public, anon, authenticated, service_role;
revoke all on table public.job_invoices from public, anon, authenticated, service_role;
revoke all on table public.job_payments from public, anon, authenticated, service_role;
revoke all on table public.job_photo_sheet_items from public, anon, authenticated, service_role;

grant select, insert, update on table public.job_settlements to service_role;
grant select, insert, delete on table public.job_settlement_lines to service_role;
grant select, insert, update on table public.job_invoices to service_role;
grant select, insert, delete on table public.job_payments to service_role;
grant select, insert, delete on table public.job_photo_sheet_items to service_role;

comment on table public.job_settlements is '현장 원본을 바꾸지 않는 공사금액 정산. 금액은 서버가 수량과 단가로 계산합니다. 현장이 지워져도 이 행은 따라 삭제되지 않습니다.';
comment on table public.job_invoices is '청구 금액과 입금 예정일. 세금계산서 서식은 저장하지 않습니다.';
comment on table public.job_payments is '실제 입금. 합계로 총 입금액을 계산하며 자동 수금완료 행은 만들지 않습니다.';
comment on table public.job_photo_sheet_items is '사진대지 선택과 설명. 사진은 같은 현장 소속만 허용합니다. 사진 파일과 촬영 기록은 수정하지 않습니다.';

commit;
