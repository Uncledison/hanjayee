-- =============================================================================
-- hanjayee · 명단 암호화 금고 (비밀번호 암호화 저장소)
-- 작성일: 2026-12-27
-- 실행: Supabase 대시보드 → SQL Editor 에서 이 파일 전체를 1회 실행하세요.
--       (여러 번 실행해도 안전합니다 — IF NOT EXISTS / DROP POLICY IF EXISTS)
--
-- 무엇을 저장하나
--   · 서버에는 브라우저에서 금고 비밀번호로 암호화된 "암호문 봉투" 하나만 저장됩니다.
--       { version: 1, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 150000 },
--         cipher: 'AES-GCM', salt: 'base64(16바이트)', iv: 'base64(12바이트)', ciphertext: 'base64' }
--   · 주민번호·계좌번호·전화번호·주소 같은 평문 명단과 금고 비밀번호는 서버로 보내지 않습니다.
--     서버(운영자)에는 풀 수 있는 열쇠가 없어서, 이 암호문을 읽어도 내용을 알 수 없습니다.
--   · 금고 비밀번호를 잊어버리면 복구할 수 없습니다(서버에 비밀번호가 없으므로).
--
-- 보안 메모 (꼭 읽어 주세요)
--   · 지금 앱은 로그인 없이 anon 키로 동작합니다(기존 lectures·lecture_photos 와 같은 방식).
--     따라서 anon 키를 아는 사람은 이 금고 행을 "읽고 쓰기" 할 수 있습니다.
--     다만 읽어도 암호문이라 내용(주민번호·계좌·주소)은 볼 수 없습니다.
--     비밀번호(8자 이상, PBKDF2 150,000회) 없이는 풀 수 없습니다.
--   · 다만 암호문을 다른 것으로 덮어쓰거나(위·변조)남는 것은 아직 막지 못합니다.
--     다음 단계(Kakao 로그인 + 허용 계정 화이트리스트)를 붙이면 아래 3개 policy 를
--     anon → authenticated + 허용 이메일 조건으로 좁혀 "그 사람들만 읽고 쓰기"가 됩니다.
--   · delete 는 아무에게도 주지 않습니다(금고 행이 실수로 사라지지 않게).
--     지우기가 필요하면 Supabase 대시보드(SQL Editor)에서 직접:
--       delete from public.hanjayee_roster_vault where id = 'default';
-- =============================================================================

-- 1) 금고 테이블 — 행은 하나뿐이다 (id = 'default')
create table if not exists public.hanjayee_roster_vault (
  id         text primary key,
  payload    jsonb not null,                 -- 암호문 봉투만 (평문 명단 없음)
  updated_at timestamptz not null default now()
);

comment on table public.hanjayee_roster_vault is
  '한자이 명단 암호화 금고 — 브라우저에서 AES-GCM 으로 암호화한 봉투 하나만 저장한다. 평문 주민번호·계좌·주소·전화번호 없음.';
comment on column public.hanjayee_roster_vault.payload is
  '암호문 봉투 { version, kdf, cipher, salt, iv, ciphertext } — 금고 비밀번호 없이 해독 불가';

-- 2) 안전 장치 — 암호문 봉투 모양이 아닌 값(평문이 섞인 값)은 저장을 거절한다
alter table public.hanjayee_roster_vault drop constraint if exists hanjayee_roster_vault_envelope_check;
alter table public.hanjayee_roster_vault
  add constraint hanjayee_roster_vault_envelope_check
  check (
    jsonb_typeof(payload) = 'object'
    and payload ? 'version'
    and payload ? 'kdf'
    and payload ? 'salt'
    and payload ? 'iv'
    and payload ? 'ciphertext'
    and (payload->>'version') = '1'
    and (payload->>'cipher') = 'AES-GCM'
    and (payload->'kdf'->>'name') = 'PBKDF2'
    and (payload->'kdf'->>'hash') = 'SHA-256'
    and ((payload->'kdf'->>'iterations')::numeric >= 100000)
    and length(coalesce(payload->>'salt', '')) >= 16
    and length(coalesce(payload->>'iv', '')) >= 12
    and length(coalesce(payload->>'ciphertext', '')) > 0
  );

-- 3) updated_at 은 서버 시계로 찍는다 (기기 시계가 틀려도 마지막 저장 시각이 정확하게)
create or replace function public.hanjayee_roster_vault_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists hanjayee_roster_vault_touch on public.hanjayee_roster_vault;
create trigger hanjayee_roster_vault_touch
  before insert or update on public.hanjayee_roster_vault
  for each row execute function public.hanjayee_roster_vault_touch();

-- 4) RLS — 지금은 로그인 전(anon) 방식. Kakao 로그인 단계에서 authenticated 로 좁힌다.
alter table public.hanjayee_roster_vault enable row level security;

grant select, insert, update on public.hanjayee_roster_vault to anon, authenticated;
revoke delete on public.hanjayee_roster_vault from anon, authenticated;

drop policy if exists "hanjayee_roster_vault_select" on public.hanjayee_roster_vault;
create policy "hanjayee_roster_vault_select"
  on public.hanjayee_roster_vault
  for select
  to anon, authenticated
  using (id = 'default');

drop policy if exists "hanjayee_roster_vault_insert" on public.hanjayee_roster_vault;
create policy "hanjayee_roster_vault_insert"
  on public.hanjayee_roster_vault
  for insert
  to anon, authenticated
  with check (id = 'default');

drop policy if exists "hanjayee_roster_vault_update" on public.hanjayee_roster_vault;
create policy "hanjayee_roster_vault_update"
  on public.hanjayee_roster_vault
  for update
  to anon, authenticated
  using (id = 'default')
  with check (id = 'default');

-- 5) 확인용 출력 (실행 결과 확인용 — 없어도 무방)
select
  to_regclass('public.hanjayee_roster_vault') as vault_table,
  (select count(*) from public.hanjayee_roster_vault) as vault_rows,
  (select relrowsecurity from pg_class where oid = 'public.hanjayee_roster_vault'::regclass) as rls_enabled;
