-- =============================================================================
-- hanjayee(전수노트) · 1클릭 가입 승인 요청 큐 — access requests queue
-- 작성일: 2026-12-27
-- 파일: supabase/kakao_access_requests.sql
-- 실행: Supabase 대시보드 → SQL Editor 에서 이 파일 전체를 실행하세요.
--       (여러 번 실행해도 안전합니다 — IF NOT EXISTS / OR REPLACE / DROP POLICY IF EXISTS / ON CONFLICT)
--
-- 무엇을 하나
--   · public.hanjayee_access_requests : 허용되지 않은 카카오 계정이 [사용 승인 요청하기]를 누르면
--     한 줄(kakao_id = 카카오 회원번호)이 올라오는 승인 대기 표.
--   · RLS : anon 은 전부 차단. authenticated 는 public.is_hanjayee_allowed() 인 **관리자만**
--     select 할 수 있다(관리자가 대기 목록 전체를 본다). 클라이언트가 표를 직접 insert/update/delete
--     하는 권한은 없다 — 모든 변경은 아래 security definer RPC 로만 한다.
--   · RPC 4개
--       1) request_hanjayee_access(p_nickname, p_note)  — 본인 승인 요청(upsert, pending)
--            · JWT 의 카카오 신원(auth.identities.provider_id, provider='kakao')을 SQL 이 직접 읽는다.
--              클라이언트가 보낸 kakao_id 는 받지도 믿지도 않는다.
--            · 이미 hanjayee_allowed_users 에 있으면 { ok:true, status:'already_allowed', kakao_id }.
--       2) get_my_hanjayee_access_request()             — 본인 신청 상태 { kakao_id, status, requested_at, decided_at } | null
--       3) approve_hanjayee_access_request(p_kakao_id, p_label) — 관리자 1클릭 승인
--            · 관리자가 아니면 raise exception '관리자만 승인할 수 있어요.'
--            · hanjayee_allowed_users 에 insert ... on conflict (kakao_id) do update set label
--              (이미 허용된 번호면 이름만 새로 맞춘다) + 요청을 approved / decided_at = now()
--       4) reject_hanjayee_access_request(p_kakao_id)   — 관리자 1클릭 거절
--            · 관리자가 아니면 raise exception '관리자만 거절할 수 있어요.'
--            · 요청을 rejected / decided_at = now() (허용 목록에는 넣지 않는다)
--
-- 미리 준비해야 하는 것
--   · supabase/kakao_auth_allowlist.sql 이 이미 실행되어 public.hanjayee_allowed_users 표와
--     public.is_hanjayee_allowed() 함수가 있어야 한다(이 파일이 그 두 가지를 쓴다).
--   · 기존 hanjayee_allowed_users 표·정책·허용 계정은 이 파일이 전혀 건드리지 않는다.
--   · 앱(설정 → 「접근 잠금 · 허용 계정」)이 이 표·RPC 를 아직 못 찾으면(table-missing/RPC 없음)
--     「승인 대기 표가 아직 없어요 — supabase/kakao_access_requests.sql 을 실행해 주세요」 안내를 띄운다.
--     그 전에도 기존 「카카오 회원번호 직접 추가」와 [복사] 는 그대로 동작한다.
--
-- 보안 메모
--   · 승인/거절 권한은 SQL 의 is_hanjayee_allowed() 가 다시 확인한다(화면 버튼만 믿지 않는다).
--   · request/get_my 는 auth.uid() 의 카카오 신원만 본다 — user_metadata 는 보지 않는다.
--   · 이 파일 끝의 notify pgrst, 'reload schema'; 로 PostgREST 스키마 캐시를 바로 새로 고친다.
-- =============================================================================


-- =============================================================================
-- 아래는 사용자에게 그대로 안내한 SQL (2026-12-27) — 문장을 바꾸지 말고 그대로 실행한다.
-- =============================================================================
-- 전수노트 · 1클릭 가입 승인 요청 (PR #13)
create table if not exists public.hanjayee_access_requests (
  kakao_id     text primary key check (kakao_id ~ '^[0-9]{4,20}$'),
  nickname     text not null default '',
  note         text not null default '',
  status       text not null default 'pending' check (status in ('pending','approved','rejected')),
  requested_at timestamptz not null default now(),
  decided_at   timestamptz
);

alter table public.hanjayee_access_requests enable row level security;

revoke all on table public.hanjayee_access_requests from anon;
revoke insert, update, delete on table public.hanjayee_access_requests from authenticated;
grant select on table public.hanjayee_access_requests to authenticated;

drop policy if exists "hanjayee_access_requests_select_admin" on public.hanjayee_access_requests;
create policy "hanjayee_access_requests_select_admin"
  on public.hanjayee_access_requests for select to authenticated
  using (public.is_hanjayee_allowed());

-- 1) 본인 가입 승인 요청 (JWT의 카카오 provider_id 직접 확인 — 위조 불가)
create or replace function public.request_hanjayee_access(p_nickname text default '', p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_kakao_id text;
begin
  select i.provider_id into v_kakao_id
    from auth.identities i
   where i.user_id = auth.uid() and i.provider = 'kakao'
   limit 1;

  if v_kakao_id is null then
    raise exception '카카오 로그인 계정을 확인할 수 없어요.';
  end if;

  if exists (select 1 from public.hanjayee_allowed_users where kakao_id = v_kakao_id) then
    return jsonb_build_object('ok', true, 'status', 'already_allowed', 'kakao_id', v_kakao_id);
  end if;

  insert into public.hanjayee_access_requests (kakao_id, nickname, note, status, requested_at, decided_at)
  values (v_kakao_id, coalesce(btrim(p_nickname), ''), coalesce(btrim(p_note), ''), 'pending', now(), null)
  on conflict (kakao_id) do update
    set nickname = excluded.nickname,
        note = excluded.note,
        status = 'pending',
        requested_at = now(),
        decided_at = null;

  return jsonb_build_object('ok', true, 'status', 'pending', 'kakao_id', v_kakao_id);
end;
$$;

-- 2) 본인 신청 상태 조회
create or replace function public.get_my_hanjayee_access_request()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'kakao_id', r.kakao_id,
    'status', r.status,
    'requested_at', r.requested_at,
    'decided_at', r.decided_at
  )
  from public.hanjayee_access_requests r
  join auth.identities i
    on i.provider_id = r.kakao_id
   and i.user_id = auth.uid()
   and i.provider = 'kakao'
  limit 1;
$$;

-- 3) 관리자 1클릭 승인
create or replace function public.approve_hanjayee_access_request(p_kakao_id text, p_label text default '')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.hanjayee_access_requests%rowtype;
  v_label text;
begin
  if not public.is_hanjayee_allowed() then
    raise exception '관리자만 승인할 수 있어요.';
  end if;

  select * into v_req from public.hanjayee_access_requests where kakao_id = btrim(p_kakao_id);
  if not found then
    raise exception '해당 승인 요청을 찾을 수 없어요.';
  end if;

  v_label := coalesce(nullif(btrim(p_label), ''), nullif(btrim(v_req.note), ''), nullif(btrim(v_req.nickname), ''), v_req.kakao_id);

  insert into public.hanjayee_allowed_users (kakao_id, label)
  values (v_req.kakao_id, v_label)
  on conflict (kakao_id) do update set label = excluded.label;

  update public.hanjayee_access_requests
     set status = 'approved', decided_at = now()
   where kakao_id = v_req.kakao_id;

  return jsonb_build_object('ok', true, 'kakao_id', v_req.kakao_id, 'label', v_label);
end;
$$;

-- 4) 관리자 1클릭 거절
create or replace function public.reject_hanjayee_access_request(p_kakao_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_hanjayee_allowed() then
    raise exception '관리자만 거절할 수 있어요.';
  end if;

  update public.hanjayee_access_requests
     set status = 'rejected', decided_at = now()
   where kakao_id = btrim(p_kakao_id);

  return jsonb_build_object('ok', true, 'kakao_id', btrim(p_kakao_id));
end;
$$;

revoke all on function public.request_hanjayee_access(text, text) from public, anon;
revoke all on function public.get_my_hanjayee_access_request() from public, anon;
revoke all on function public.approve_hanjayee_access_request(text, text) from public, anon;
revoke all on function public.reject_hanjayee_access_request(text) from public, anon;

grant execute on function public.request_hanjayee_access(text, text) to authenticated;
grant execute on function public.get_my_hanjayee_access_request() to authenticated;
grant execute on function public.approve_hanjayee_access_request(text, text) to authenticated;
grant execute on function public.reject_hanjayee_access_request(text) to authenticated;

notify pgrst, 'reload schema';
