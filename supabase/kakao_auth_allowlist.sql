-- =============================================================================
-- hanjayee · 카카오 로그인 허용 계정 잠금(Allowlist) — 카카오 회원번호(숫자) 방식
-- 작성일: 2026-12-27 (이메일 방식 → 카카오 회원번호 방식으로 교체)
-- 실행: Supabase 대시보드 → SQL Editor 에서 이 파일 전체를 실행하세요.
--       (여러 번 실행해도 안전합니다 — IF NOT EXISTS / OR REPLACE / ON CONFLICT / DROP POLICY IF EXISTS)
--
-- 왜 회원번호인가
--   · 카카오의 account_email(카카오계정 이메일) 동의 항목은 '비즈 앱'만 켤 수 있고,
--     켜지 않으면 카카오가 KOE205 오류를 낸다.
--   · 대신 카카오가 모든 로그인에 기본으로 주는 **카카오 회원번호(숫자)** 를 열쇠로 쓴다.
--     Supabase 는 이 숫자를 auth.identities.provider_id(문자열)에 넣어 둔다.
--     → 비즈 앱 전환 없음, KOE205 없음, 이메일 동의 없음.
--
-- 이 파일이 하는 일 [1단계 · 지금 바로 실행 가능]
--   1) public.hanjayee_allowed_users 표를 만든다.
--        hanjayee_allowed_users (kakao_id text primary key, label text not null default '', created_at timestamptz)
--      ※ 예전 이메일 방식(email 열)으로 이미 만들어 둔 표가 있으면 그 표를 지우고 새로 만든다.
--        (아직 아무도 쓰지 않던 1차 시도 표입니다 — 회원번호 넣을 자리가 없어서 옮길 내용이 없습니다)
--   2) public.is_hanjayee_allowed() 함수 — 로그인한 계정(auth.uid())의 카카오 신원
--      (auth.identities.provider_id, provider = 'kakao')이 허용 목록에 있는지 확인한다.
--      (RLS 정책과 이 파일의 2단계에서 쓴다)
--      · 사용자가 스스로 고칠 수 있는 user_metadata 는 보지 않는다(위조 방지).
--      · auth.identities.provider_id 는 Supabase 가 카카오에게 받아 서버에 저장한 값이다.
--   3) 허용 목록 표의 RLS — '허용된 계정'만 이 표를 읽기·추가·삭제할 수 있다.
--      → 앱의 설정 → 「접근 잠금 · 허용 계정」에서 가족·전수자를 직접 추가·삭제한다.
--   ※ lectures · lecture_photos · hanjayee_roster_vault · storage 정책은 여기서 건드리지 않는다.
--     지금 앱은 아직 로그인 없이(anon 키로) 동작하므로, 데이터 정책을 먼저 바꾸면
--     로그인 화면(VITE_REQUIRE_AUTH)이 켜지기 전까지 아무도 앱을 못 쓰게 된다(잠금 사고).
--
-- 미리 준비해야 하는 것 (카카오 로그인은 이 파일만으로는 동작하지 않는다)
--   A. Kakao Developers (https://developers.kakao.com)
--      · 카카오 로그인 사용 설정 ON
--      · Redirect URI 에  https://<한자이 supabase 프로젝트 ref>.supabase.co/auth/v1/callback  추가
--        (Supabase 대시보드 → Authentication → Providers → Kakao 의 "Callback URL" 을 그대로 복사)
--      · 카카오 로그인 → 동의항목: profile_nickname(필수), profile_image(선택) 만 켜 둔다.
--        ※ account_email(카카오계정 이메일)은 켜지 않는다 — 비즈 앱이 아니어도 되고 KOE205 가 나지 않는다.
--   B. Supabase 대시보드 → Authentication → Providers → Kakao
--      · Enable Kakao ON, REST API 키(Client ID)·Client Secret 입력
--      · **"Allow users without an email"(이메일 없는 사용자 허용)을 켠다** — 꼭!
--        이메일을 요청하지 않으니 카카오가 이메일을 주지 않는다. 꺼져 있으면
--        "Error getting user email from external provider" 오류가 난다.
--      · Save
--   C. Supabase 대시보드 → Authentication → URL Configuration
--      · Site URL: https://hanjayee.vercel.app
--      · Redirect URLs: https://hanjayee.vercel.app
--                       http://localhost:5173  (로컬 개발용, 필요할 때만)
--
-- 전체 순서 (잠금 사고 없이 가는 길 — 순서를 꼭 지켜 주세요)
--   ① 위 A·B·C 카카오·Supabase 설정
--   ② 이 파일의 1단계 SQL 실행 (지금 이 파일 그대로)
--   ③ 앱 → 설정 → 「접근 잠금 · 허용 계정」 → [카카오 로그인으로 테스트] 로 로그인
--        → 화면에 크게 뜬 「내 카카오 회원번호: 1234567890」(예) + [복사] 버튼을 누른다
--          (허용 목록 표가 있어도 아직 한 명도 없으므로 '허용 안 됨'이 정상이다)
--   ④ SQL Editor 에서 아래 **한 줄**을 실행한다 — 복사한 숫자를 넣는다(따옴표 안):
--
--        insert into public.hanjayee_allowed_users (kakao_id, label)
--        values ('여기에_카카오_회원번호', '관리자(김선락)');
--
--        → 앱에서 [다시 확인](또는 새로고침) → '허용됨' 이 되고, 설정 패널에서
--          가족·전수자의 카카오 회원번호를 바로 추가·삭제할 수 있다.
--   ⑤ Vercel → hanjayee 프로젝트 → Settings → Environment Variables 에
--        VITE_REQUIRE_AUTH = true  추가 후 Redeploy
--        → https://hanjayee.vercel.app 이 '카카오로 시작하기' 화면으로 바뀌고,
--          관리자 카카오 로그인으로 들어와지는지 확인
--   ⑥ 그 다음에 이 파일 맨 아래 "2단계" 주석을 풀어 실행
--        → lectures · lecture_photos · hanjayee_roster_vault · storage 정책이
--          'anon' 에서 '로그인 + 허용된 계정' 전용으로 좁혀진다.
--   ※ ⑤(로그인 화면 켜기)를 ⑥(데이터 잠금)보다 먼저 해야 안전하다.
--     반대로 하면 잠깐(배포가 끝날 때까지) 로그인 화면도 없고 데이터도 안 열려서 아무도 못 쓴다.
--   ※ ⑥ 뒤에 문제가 생기면 정책 이름을 예전처럼 되돌리거나 표·정책을 다시 만들면 된다.
--
-- 보안 메모
--   · 허용 여부는 auth.identities(provider = 'kakao', provider_id = 카카오 회원번호)만 본다.
--     user_metadata 는 사용자가 스스로 고칠 수 있어 보지 않는다.
--   · kakao_id 는 숫자만 저장한다(트리거가 btrim, CHECK 제약이 '^[0-9]{4,20}$').
--   · 앱의 잠금 화면(AuthGate)은 화면 잠금일 뿐이고, 실제 보호는 이 파일의 RLS(1·2단계)가 한다.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0) 예전 이메일 방식 표 정리 (있을 때만)
--    · email 열이 있는 예전 표는 아직 아무도 쓰지 않았으므로 지우고 회원번호 표로 새로 만든다.
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'hanjayee_allowed_users'
       and column_name = 'email'
  ) then
    drop table public.hanjayee_allowed_users cascade;
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 1) 허용 목록 표
-- -----------------------------------------------------------------------------
create table if not exists public.hanjayee_allowed_users (
  kakao_id   text primary key,                 -- 카카오 회원번호 (숫자 문자열, = auth.identities.provider_id)
  label      text not null default '',         -- 이름·메모 (예: 관리자(김선락), 한자이 어머님, 김재락 전승교육사)
  created_at timestamptz not null default now()
);

comment on table public.hanjayee_allowed_users is
  '한자이 강습일지에 로그인할 수 있는 카카오 계정(카카오 회원번호) 허용 목록. 허용된 계정만 읽기·추가·삭제할 수 있다(RLS).';
comment on column public.hanjayee_allowed_users.kakao_id is
  '카카오 회원번호 — 숫자만. Supabase auth.identities.provider_id(provider = kakao)와 같은 값이다.';
comment on column public.hanjayee_allowed_users.label is
  '사람이 알아보기 위한 이름·메모 (예: 관리자(김선락), 한자이 어머님, 김재락 전승교육사)';

-- 회원번호 모양 검사 (숫자가 아닌 값이 들어가지 않게)
alter table public.hanjayee_allowed_users
  drop constraint if exists hanjayee_allowed_users_kakao_id_format_check;
alter table public.hanjayee_allowed_users
  add constraint hanjayee_allowed_users_kakao_id_format_check
  check (kakao_id ~ '^[0-9]{4,20}$');

-- 회원번호·메모 정규화 — 앞뒤 공백 때문에 잠금이 어긋나지 않게 (label 은 null 대신 빈 문자열)
create or replace function public.hanjayee_allowed_users_normalize()
returns trigger
language plpgsql
as $$
begin
  new.kakao_id := btrim(new.kakao_id);
  new.label := coalesce(btrim(new.label), '');
  return new;
end;
$$;

drop trigger if exists hanjayee_allowed_users_normalize on public.hanjayee_allowed_users;
create trigger hanjayee_allowed_users_normalize
  before insert or update on public.hanjayee_allowed_users
  for each row execute function public.hanjayee_allowed_users_normalize();

-- ※ 씨앗(관리자) 행은 이 파일에 넣지 않는다 — 관리자 카카오 회원번호를 아직 모르기 때문이다.
--   위 "전체 순서 ④" 의 한 줄을 SQL Editor 에서 직접 실행한다. 예:
--     insert into public.hanjayee_allowed_users (kakao_id, label)
--     values ('여기에_카카오_회원번호', '관리자(김선락)');


-- -----------------------------------------------------------------------------
-- 2) 허용 여부 확인 함수 — 로그인한 계정의 카카오 회원번호가 허용 목록에 있는지
--    · security definer: 함수 소유자 권한으로 표를 읽는다(RLS 정책 안에서 호출되므로 필수).
--    · auth.uid() : 서명된 JWT 의 sub(로그인한 auth.users.id) — 위조 불가.
--    · auth.identities.provider_id : Supabase 가 카카오 /v2/user/me 응답의 id(숫자)를
--      provider_id 로 저장한 값. provider = 'kakao' 인 신원만 본다.
--    · identity_data->>'provider_id' / 'sub' 도 같은 숫자지만, 기준은 provider_id 열이다.
--    · user_metadata 는 사용자가 스스로 고칠 수 있어 절대 보지 않는다.
-- -----------------------------------------------------------------------------
create or replace function public.is_hanjayee_allowed()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from auth.identities i
      join public.hanjayee_allowed_users a
        on a.kakao_id = i.provider_id
     where i.user_id = auth.uid()
       and i.provider = 'kakao'
  );
$$;

comment on function public.is_hanjayee_allowed() is
  '로그인한 계정(auth.uid())의 카카오 신원(auth.identities.provider_id, provider = kakao)이 public.hanjayee_allowed_users 에 있으면 true. RLS 정책에서 사용한다.';

revoke all on function public.is_hanjayee_allowed() from public;
revoke all on function public.is_hanjayee_allowed() from anon;
grant execute on function public.is_hanjayee_allowed() to authenticated;


-- -----------------------------------------------------------------------------
-- 3) 허용 목록 표의 RLS — '허용된 계정'만 읽기·추가·삭제
--    · 허용되지 않은 로그인 계정이 select 를 하면 오류 없이 0행이 돌아온다.
--      앱은 그 0행을 보고 "허용 안 됨"으로 판단한다.
--    · update 는 열지 않는다(회원번호는 고치지 말고 지우고 다시 추가).
-- -----------------------------------------------------------------------------
alter table public.hanjayee_allowed_users enable row level security;

revoke all on table public.hanjayee_allowed_users from anon;
revoke update on table public.hanjayee_allowed_users from authenticated;
grant select, insert, delete on table public.hanjayee_allowed_users to authenticated;

drop policy if exists "hanjayee_allowed_users_select" on public.hanjayee_allowed_users;
create policy "hanjayee_allowed_users_select"
  on public.hanjayee_allowed_users
  for select
  to authenticated
  using (public.is_hanjayee_allowed());

drop policy if exists "hanjayee_allowed_users_insert" on public.hanjayee_allowed_users;
create policy "hanjayee_allowed_users_insert"
  on public.hanjayee_allowed_users
  for insert
  to authenticated
  with check (public.is_hanjayee_allowed());

drop policy if exists "hanjayee_allowed_users_delete" on public.hanjayee_allowed_users;
create policy "hanjayee_allowed_users_delete"
  on public.hanjayee_allowed_users
  for delete
  to authenticated
  using (public.is_hanjayee_allowed());

-- 안전 장치 — 마지막 남은 허용 계정은 지울 수 없다(아무도 못 들어오는 잠금 사고 방지).
--   · 앱 화면에서 지금 로그인한 계정은 [보호됨]으로 지울 수 없다.
--   · 이미 한 명뿐인데 그 계정을 지우려 해도 이 트리거가 막는다.
create or replace function public.hanjayee_allowed_users_keep_one()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.hanjayee_allowed_users) <= 1 then
    raise exception '마지막 남은 허용 계정은 삭제할 수 없어요.';
  end if;
  return old;
end;
$$;

drop trigger if exists hanjayee_allowed_users_keep_one on public.hanjayee_allowed_users;
create trigger hanjayee_allowed_users_keep_one
  before delete on public.hanjayee_allowed_users
  for each row execute function public.hanjayee_allowed_users_keep_one();


-- -----------------------------------------------------------------------------
-- 4) 확인용 출력 (실행 결과 확인용 — 없어도 무방)
--    ※ allowed_in_sql_editor 는 SQL Editor 에 로그인 세션이 없어 false 가 정상이다.
--    3) 이후에 auth.identities 표를 읽는 함수가 잘 도는지도 함께 본다.
-- -----------------------------------------------------------------------------
select
  to_regclass('public.hanjayee_allowed_users') as allowed_table,
  (select count(*) from public.hanjayee_allowed_users) as allowed_rows,
  (select relrowsecurity from pg_class where oid = 'public.hanjayee_allowed_users'::regclass) as rls_enabled,
  public.is_hanjayee_allowed() as allowed_in_sql_editor;

-- PostgREST 스키마 캐시를 새로 고쳐 새 표·새 열이 바로 앱에 보이게 한다
notify pgrst, 'reload schema';


-- =============================================================================
-- =============================================================================
-- 2단계 (아래 /* */ 블록은 지금은 주석 처리되어 있습니다)
--
--   실행 조건 — 위 파일 맨 앞의 "전체 순서" ①~⑤ 를 모두 마친 뒤:
--     · 카카오 로그인이 실제로 되고, 관리자 카카오 회원번호가 허용 목록에 들어가 '허용됨' 으로 확인됨
--     · Vercel 에 VITE_REQUIRE_AUTH=true 를 넣고 Redeploy 해서
--       https://hanjayee.vercel.app 이 '카카오로 시작하기' 화면으로 바뀐 것을 확인함
--
--   이 블록을 주석에서 풀어 SQL Editor 에서 실행하면
--     lectures · lecture_photos · hanjayee_roster_vault · storage.objects(lecture-photos)
--     정책이 'anon(누구나)' 에서 '로그인 + 허용된 계정' 전용으로 좁혀진다.
--     (모두 public.is_hanjayee_allowed() = auth.identities.provider_id 기준)
--
--   ※ 강의 사진 버킷(lecture-photos)은 public=true 라서, 사진 주소(publicUrl)를 아는 사람은
--     로그인 없이도 사진 파일 자체를 열 수 있다(주소에는 추측하기 어려운 무작위 토큰이 붙는다).
--     완전한 비공개로 바꾸려면 버킷을 private 으로 바꾸고 앱이 signed URL 을 쓰도록 고쳐야 한다.
--     이 파일에서는 버킷 공개 설정은 바꾸지 않는다(앱의 사진 표시가 깨지지 않게).
--   ※ 명단 암호화 금고(hanjayee_roster_vault)는 앱에서 이미 비밀번호로 암호화해 올리지만,
--     정책도 함께 잠근다(앱의 금고 코드는 이 파일과 무관하게 그대로 동작한다).
-- =============================================================================
/*
-- -----------------------------------------------------------------------------
-- 2단계-A) public.lectures — 로그인 + 허용된 계정만 읽기·쓰기
--   지금 lectures 의 정책 이름은 대시보드에서 만든 것이라 알 수 없으므로
--   이 표의 기존 정책을 전부 지우고 아래 4개를 새로 만든다.
-- -----------------------------------------------------------------------------
alter table public.lectures enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname
      from pg_policies
     where schemaname = 'public'
       and tablename = 'lectures'
  loop
    execute format('drop policy if exists %I on public.lectures', pol.policyname);
  end loop;
end $$;

revoke all on table public.lectures from anon;
grant select, insert, update, delete on table public.lectures to authenticated;

create policy "hanjayee_locked_lectures_select"
  on public.lectures for select to authenticated
  using (public.is_hanjayee_allowed());

create policy "hanjayee_locked_lectures_insert"
  on public.lectures for insert to authenticated
  with check (public.is_hanjayee_allowed());

create policy "hanjayee_locked_lectures_update"
  on public.lectures for update to authenticated
  using (public.is_hanjayee_allowed())
  with check (public.is_hanjayee_allowed());

create policy "hanjayee_locked_lectures_delete"
  on public.lectures for delete to authenticated
  using (public.is_hanjayee_allowed());


-- -----------------------------------------------------------------------------
-- 2단계-B) public.lecture_photos — 로그인 + 허용된 계정만 읽기·쓰기
--   (기존 정책 이름: lecture_photos_select / insert / update / delete)
-- -----------------------------------------------------------------------------
alter table public.lecture_photos enable row level security;

revoke all on table public.lecture_photos from anon;
grant select, insert, update, delete on table public.lecture_photos to authenticated;

drop policy if exists "lecture_photos_select" on public.lecture_photos;
create policy "lecture_photos_select"
  on public.lecture_photos for select to authenticated
  using (public.is_hanjayee_allowed());

drop policy if exists "lecture_photos_insert" on public.lecture_photos;
create policy "lecture_photos_insert"
  on public.lecture_photos for insert to authenticated
  with check (public.is_hanjayee_allowed());

drop policy if exists "lecture_photos_update" on public.lecture_photos;
create policy "lecture_photos_update"
  on public.lecture_photos for update to authenticated
  using (public.is_hanjayee_allowed())
  with check (public.is_hanjayee_allowed());

drop policy if exists "lecture_photos_delete" on public.lecture_photos;
create policy "lecture_photos_delete"
  on public.lecture_photos for delete to authenticated
  using (public.is_hanjayee_allowed());


-- -----------------------------------------------------------------------------
-- 2단계-C) public.hanjayee_roster_vault — 명단 암호화 금고
--   기존 정책 이름: hanjayee_roster_vault_select / insert / update
--   delete 정책은 원래 없다(금고 행이 실수로 사라지지 않게) — 그대로 두지 않는다.
-- -----------------------------------------------------------------------------
alter table public.hanjayee_roster_vault enable row level security;

revoke all on table public.hanjayee_roster_vault from anon;
revoke delete on table public.hanjayee_roster_vault from authenticated;
grant select, insert, update on table public.hanjayee_roster_vault to authenticated;

drop policy if exists "hanjayee_roster_vault_select" on public.hanjayee_roster_vault;
create policy "hanjayee_roster_vault_select"
  on public.hanjayee_roster_vault for select to authenticated
  using (id = 'default' and public.is_hanjayee_allowed());

drop policy if exists "hanjayee_roster_vault_insert" on public.hanjayee_roster_vault;
create policy "hanjayee_roster_vault_insert"
  on public.hanjayee_roster_vault for insert to authenticated
  with check (id = 'default' and public.is_hanjayee_allowed());

drop policy if exists "hanjayee_roster_vault_update" on public.hanjayee_roster_vault;
create policy "hanjayee_roster_vault_update"
  on public.hanjayee_roster_vault for update to authenticated
  using (id = 'default' and public.is_hanjayee_allowed())
  with check (id = 'default' and public.is_hanjayee_allowed());


-- -----------------------------------------------------------------------------
-- 2단계-D) storage.objects — 강의 사진 버킷(lecture-photos)
--   기존 정책 이름: lecture_photos_storage_select / insert / update / delete
--   (버킷의 public=true 설정은 그대로 둔다 — 앱이 publicUrl 로 사진을 보여 주기 때문)
-- -----------------------------------------------------------------------------
drop policy if exists "lecture_photos_storage_select" on storage.objects;
create policy "lecture_photos_storage_select"
  on storage.objects for select to authenticated
  using (bucket_id = 'lecture-photos' and public.is_hanjayee_allowed());

drop policy if exists "lecture_photos_storage_insert" on storage.objects;
create policy "lecture_photos_storage_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'lecture-photos' and public.is_hanjayee_allowed());

drop policy if exists "lecture_photos_storage_update" on storage.objects;
create policy "lecture_photos_storage_update"
  on storage.objects for update to authenticated
  using (bucket_id = 'lecture-photos' and public.is_hanjayee_allowed())
  with check (bucket_id = 'lecture-photos' and public.is_hanjayee_allowed());

drop policy if exists "lecture_photos_storage_delete" on storage.objects;
create policy "lecture_photos_storage_delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'lecture-photos' and public.is_hanjayee_allowed());


-- 확인용 출력
select
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'lectures'
      and policyname like 'hanjayee_locked_lectures_%') as lectures_locked_policies,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'lecture_photos'
      and policyname in ('lecture_photos_select','lecture_photos_insert','lecture_photos_update','lecture_photos_delete')) as lecture_photos_policies,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'hanjayee_roster_vault'
      and policyname like 'hanjayee_roster_vault_%') as roster_vault_policies,
  (select count(*) from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'lecture_photos_storage_%') as storage_policies;

notify pgrst, 'reload schema';
*/
-- =============================================================================
-- 2단계 끝
-- =============================================================================
