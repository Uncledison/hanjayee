-- =============================================================================
-- hanjayee · 강의/공연 사진 업로드 + 월별 사진대지(HWPX)용 스키마
-- 작성일: 2026-12-25
-- 실행: Supabase 대시보드 → SQL Editor 에서 이 파일 전체를 1회 실행하세요.
-- 특징
--   * 기존 public.lectures 테이블의 스키마·데이터는 전혀 건드리지 않습니다.
--   * lecture_photos.lecture_id 는 lectures.id 의 실제 타입을 읽어와서
--     같은 타입(uuid / bigint / integer / text …)으로 자동 생성합니다.
--     → FK(참조) 타입이 어긋날 일이 없습니다.
--   * 여러 번 실행해도 안전합니다 (IF NOT EXISTS / DROP POLICY IF EXISTS).
--   * 앱은 로그인 없이 anon 키로만 동작하는 기존 방식 그대로입니다.
-- =============================================================================

-- 0) lectures.id 타입 확인 + lecture_photos 테이블 생성 (FK 타입 자동 일치)
do $$
declare
  v_id_type text;
begin
  select c.data_type
    into v_id_type
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name   = 'lectures'
     and c.column_name  = 'id';

  if v_id_type is null then
    raise exception 'public.lectures(id) 컬럼을 찾을 수 없습니다. lectures 테이블이 먼저 있어야 합니다.';
  end if;

  if to_regclass('public.lecture_photos') is null then
    execute format($f$
      create table public.lecture_photos (
        id            uuid primary key default gen_random_uuid(),
        lecture_id    %s not null references public.lectures(id) on delete cascade,
        photo_url     text not null,
        storage_path  text not null,
        attendee_name text,               -- null/빈 값 = 단체 사진
        created_at    timestamptz not null default now()
      )
    $f$, v_id_type);
    raise notice 'public.lecture_photos 생성 완료 — lecture_id 타입: % (lectures.id와 동일)', v_id_type;
  else
    raise notice 'public.lecture_photos 는 이미 있습니다 — lecture_id 타입: %', v_id_type;
  end if;
end $$;

create index if not exists lecture_photos_lecture_id_idx
  on public.lecture_photos (lecture_id);

create index if not exists lecture_photos_created_at_idx
  on public.lecture_photos (created_at);

-- 1) lecture_photos RLS — 기존 lectures 와 같은 "anon 키로 읽기/쓰기" 방식
alter table public.lecture_photos enable row level security;

grant select, insert, update, delete on public.lecture_photos to anon, authenticated;

drop policy if exists "lecture_photos_select" on public.lecture_photos;
create policy "lecture_photos_select"
  on public.lecture_photos
  for select
  to anon, authenticated
  using (true);

drop policy if exists "lecture_photos_insert" on public.lecture_photos;
create policy "lecture_photos_insert"
  on public.lecture_photos
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "lecture_photos_update" on public.lecture_photos;
create policy "lecture_photos_update"
  on public.lecture_photos
  for update
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "lecture_photos_delete" on public.lecture_photos;
create policy "lecture_photos_delete"
  on public.lecture_photos
  for delete
  to anon, authenticated
  using (true);

-- 2) Storage 버킷 lecture-photos (공개 읽기 · 10MB · 이미지 MIME 제한)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lecture-photos', 'lecture-photos', true, 10485760,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public            = excluded.public,
      file_size_limit   = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 3) Storage objects RLS — lecture-photos 버킷만 anon 읽기/업로드/삭제 허용
drop policy if exists "lecture_photos_storage_select" on storage.objects;
create policy "lecture_photos_storage_select"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'lecture-photos');

drop policy if exists "lecture_photos_storage_insert" on storage.objects;
create policy "lecture_photos_storage_insert"
  on storage.objects
  for insert
  to anon, authenticated
  with check (bucket_id = 'lecture-photos');

drop policy if exists "lecture_photos_storage_update" on storage.objects;
create policy "lecture_photos_storage_update"
  on storage.objects
  for update
  to anon, authenticated
  using (bucket_id = 'lecture-photos')
  with check (bucket_id = 'lecture-photos');

drop policy if exists "lecture_photos_storage_delete" on storage.objects;
create policy "lecture_photos_storage_delete"
  on storage.objects
  for delete
  to anon, authenticated
  using (bucket_id = 'lecture-photos');

-- 4) 확인용 출력 (실행 결과 확인용 — 없어도 무방)
select
  (select data_type from information_schema.columns
    where table_schema = 'public' and table_name = 'lectures' and column_name = 'id') as lectures_id_type,
  (select data_type from information_schema.columns
    where table_schema = 'public' and table_name = 'lecture_photos' and column_name = 'lecture_id') as lecture_photos_lecture_id_type,
  (select public from storage.buckets where id = 'lecture-photos') as bucket_public;
