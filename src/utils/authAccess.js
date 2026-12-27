// 전수노트 · 카카오 로그인 + 허용 계정(카카오 회원번호 화이트리스트) 잠금
//
// · 이 파일은 "누가 이 앱을 쓸 수 있는가"만 다룬다.
//   명단 암호화 금고(rosterVaultCrypto.js · rosterVault.js · useRosterVault.js · RosterVaultPanel.jsx)는
//   전혀 건드리지 않는다.
// · 잠금 스위치: Vercel 환경변수 VITE_REQUIRE_AUTH=true 로 빌드하면 AuthGate 가 로그인 화면으로 앱을 감싼다.
//   지금(기본값 없음 = 꺼짐)은 예전처럼 로그인 없이 앱이 그대로 동작하고, 설정 화면의
//   「접근 잠금 · 허용 계정」에서 [카카오 로그인으로 테스트]로 로그인·허용 여부를 먼저 확인해 볼 수 있다.
// · 허용 목록은 Supabase 표 public.hanjayee_allowed_users (supabase/kakao_auth_allowlist.sql).
//   열쇠는 이메일이 아니라 **카카오 회원번호(숫자, provider_id)** 다 — 카카오 비즈 앱(이메일 동의)이 필요 없다.
//   표가 아직 없어도 앱은 죽지 않는다 — tableReady:false 로 돌려준다.
// · 실제 데이터 보호는 2단계 SQL 이 RLS(행 수준 보안)로 한다. 앱의 AuthGate 는 화면 잠금이다.
//   RLS 는 auth.identities.provider_id(서버가 카카오에게 받은 값)로 판별한다 — user_metadata 는 믿지 않는다.

import { supabase } from '../lib/supabase';
import {
    extractKakaoUserId,
    getKakaoNickname,
    isKakaoIdAllowed,
    isValidKakaoId,
    normalizeKakaoId,
    parseKakaoIdInput,
} from './kakaoId';
import {
    ACCESS_REQUEST_SQL_HINT,
    ACCESS_REQUESTS_TABLE,
    APPROVE_REQUEST_RPC,
    GET_MY_REQUEST_RPC,
    REJECT_REQUEST_RPC,
    REQUEST_ACCESS_RPC,
    isAccessRequestMissingError,
    normalizeAccessRequest,
} from './accessRequestHelpers';

export { ACCESS_REQUEST_SQL_HINT };

// 회원번호 정규화·검증·추출은 순수 함수 모음(kakaoId.js)에 있다 — 기존 호출부가 그대로 쓰도록 다시 내보낸다.
export { extractKakaoUserId, getKakaoNickname, isValidKakaoId, normalizeKakaoId, parseKakaoIdInput };

// 잠금 스위치 — Vercel 환경변수 VITE_REQUIRE_AUTH=true 일 때만 로그인 화면으로 감싼다.
export const AUTH_REQUIRED = import.meta.env.VITE_REQUIRE_AUTH === 'true';

export const ALLOWED_USERS_TABLE = 'hanjayee_allowed_users';

// 카카오 로그인에 요청하는 동의 항목.
//   · 카카오 디벨로퍼스 → 카카오 로그인 → 동의항목: profile_nickname(필수) · profile_image(선택).
//     account_email(카카오계정 이메일)은 요청하지 않는다 → 비즈 앱 전환이 필요 없고 KOE205 가 나지 않는다.
//   · Supabase 의 Kakao 제공자는 기본으로 account_email·profile_image·profile_nickname 을 요청한다.
//     options.scopes 만으로는 그 기본값이 줄지 않아, queryParams.scope 도 함께 넘겨
//     카카오 인가 주소의 scope 를 이 값으로 덮어쓴다.
//     (tool.uncledison.com QR SCAN 에서 실서버로 확인한 방법 — 둘 다 넘겨야 한다)
export const KAKAO_SCOPES = 'profile_nickname profile_image';

const errorText = (err) =>
    [err && err.code, err && err.message, err && err.error_description, err && err.error, err && err.details]
        .filter(Boolean)
        .join(' ');

// 허용 목록 표가 아직 없는 경우(1단계 SQL 미실행) — 오류가 아니라 "준비 안 됨"으로 다룬다.
export const isAllowedTableMissingError = (err) => {
    if (!err) return false;
    const code = String(err.code || err.statusCode || '');
    if (code === '42P01' || code === 'PGRST205' || code === 'PGRST202') return true;
    const text = errorText(err).toLowerCase();
    return (
        text.includes('hanjayee_allowed_users') &&
        (text.includes('does not exist') ||
            text.includes('could not find') ||
            text.includes('schema cache') ||
            text.includes('relation'))
    );
};

// 알려진 로그인 오류 → 한국어 안내 (모르면 '')
const knownAuthError = (text) => {
    if (/provider is not enabled|unsupported provider/i.test(text)) {
        return '카카오 로그인이 아직 설정되지 않았어요. Supabase Authentication → Providers 에서 Kakao 를 켜 주세요.';
    }
    if (/getting user email from external provider|error\+getting\+user\+email/i.test(text)) {
        return 'Supabase 카카오 설정에서 "Allow users without an email"(이메일 없는 사용자 허용)을 켜 주세요. Authentication → Providers → Kakao 에 있어요.';
    }
    if (/KOE205|invalid scope|동의 항목/i.test(text)) {
        return '카카오 동의 항목이 맞지 않아요. 카카오 디벨로퍼스 동의항목에서 profile_nickname(필수)·profile_image(선택)만 켜져 있는지 확인해 주세요. account_email 은 꺼 두세요.';
    }
    if (/permission denied/i.test(text)) {
        return '허용 계정 표에 접근할 권한이 없어요. supabase/kakao_auth_allowlist.sql 을 다시 실행해 주세요.';
    }
    if (/Failed to fetch|NetworkError|fetch failed|Load failed|network error/i.test(text)) {
        return '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
    }
    return '';
};

// Supabase·네트워크 오류 → 사용자에게 보여 줄 한국어 안내
export const describeAuthError = (err) => {
    const text = errorText(err);
    const code = String((err && (err.code || err.statusCode || err.status)) || '');
    const known = knownAuthError(text);
    if (known) return known;
    if (code === '42501') {
        return '허용 계정 표에 접근할 권한이 없어요. supabase/kakao_auth_allowlist.sql 을 다시 실행해 주세요.';
    }
    if (err && (err.message || err.error_description)) {
        return String(err.message || err.error_description);
    }
    return '잠시 후 다시 시도해 주세요.';
};

// 카카오 → Supabase → 앱 으로 돌아왔을 때 주소에 붙은 오류를 읽는다.
// (예: 사용자가 카카오 동의 화면에서 '취소'를 누른 경우)
export const readAuthUrlError = () => {
    if (typeof window === 'undefined') return null;
    const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    const query = window.location.search.startsWith('?') ? window.location.search.slice(1) : '';
    const params = new URLSearchParams(hash || query);
    const error = params.get('error_description') || params.get('error');
    if (!error) return null;
    const code = params.get('error_code') || params.get('error') || '';
    if (code === 'access_denied' || /access_denied|denied|cancel/i.test(String(error))) {
        return '카카오 로그인이 취소되었어요. 다시 시도해 주세요.';
    }
    const known = knownAuthError(String(error));
    if (known) return known;
    return `로그인 중 문제가 생겼어요: ${error}`;
};

// 로그인 결과 토큰이 주소(#access_token=…)에 남지 않도록 정리한다.
// (getSession 이 끝난 뒤에 부른다 — 그 전에 지우면 supabase 가 토큰을 못 읽는다)
export const cleanAuthUrl = () => {
    if (typeof window === 'undefined' || !window.history || !window.history.replaceState) return;
    const { pathname, search, hash } = window.location;
    if (!hash && !search) return;
    const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    const queryParams = new URLSearchParams(search);
    let changed = false;
    const keys = [
        'access_token',
        'refresh_token',
        'expires_in',
        'expires_at',
        'token_type',
        'provider_token',
        'provider_refresh_token',
        'code',
        'state',
        'error',
        'error_code',
        'error_description',
    ];
    keys.forEach((key) => {
        if (hashParams.has(key)) {
            hashParams.delete(key);
            changed = true;
        }
        if (queryParams.has(key)) {
            queryParams.delete(key);
            changed = true;
        }
    });
    if (!changed) return;
    const nextHash = hashParams.toString() ? `#${hashParams.toString()}` : '';
    const nextSearch = queryParams.toString() ? `?${queryParams.toString()}` : '';
    window.history.replaceState(null, '', `${pathname}${nextSearch}${nextHash}`);
};

// 글자 복사 — 복사 버튼. 클립보드 API 가 막힌 웹뷰·http 에서는 예전 방식으로 한 번 더 시도한다.
export const copyTextToClipboard = async (text) => {
    const value = String(text || '');
    if (!value) return false;
    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(value);
            return true;
        }
    } catch {
        // 아래 예전 방식으로
    }
    try {
        if (typeof document === 'undefined') return false;
        const el = document.createElement('textarea');
        el.value = value;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.top = '-9999px';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        el.setSelectionRange(0, value.length);
        const ok = document.execCommand('copy');
        document.body.removeChild(el);
        return ok;
    } catch {
        return false;
    }
};

const hasAuthClient = () => !!(supabase && supabase.auth && typeof supabase.auth.signInWithOAuth === 'function');

// Supabase 프로젝트에서 카카오 제공자가 켜져 있는지 미리 본다.
// (켜지 않았는데 로그인 버튼을 누르면 Supabase 가 JSON 오류 페이지를 그대로 보여 주므로,
//  그 전에 한국어 안내로 막는다. /auth/v1/settings 는 공개 설정이라 anon 키로 읽을 수 있다.)
//   → true: 켜짐 · false: 꺼짐 · null: 확인 못 함(그대로 진행)
const checkKakaoProviderEnabled = async () => {
    try {
        const url = supabase && supabase.supabaseUrl;
        const key = supabase && supabase.supabaseKey;
        if (!url) return null;
        const headers = key ? { apikey: key, Authorization: `Bearer ${key}` } : {};
        const res = await fetch(`${url}/auth/v1/settings`, { headers });
        if (!res.ok) return null;
        const data = await res.json();
        const external = data && data.external;
        if (external && typeof external.kakao === 'boolean') return external.kakao;
        return null;
    } catch {
        return null;
    }
};

// 카카오 로그인 시작 — 카카오 → Supabase → window.location.origin 으로 돌아온다.
// Supabase Authentication → URL Configuration → Redirect URLs 에
//   https://hanjayee.vercel.app  (그리고 개발용 http://localhost:5173)이 등록되어 있어야 한다.
export const signInWithKakao = async () => {
    if (!hasAuthClient()) {
        return { ok: false, error: '로그인 서버를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' };
    }
    const kakaoEnabled = await checkKakaoProviderEnabled();
    if (kakaoEnabled === false) {
        return {
            ok: false,
            error: '카카오 로그인이 아직 설정되지 않았어요. Supabase Authentication → Providers 에서 Kakao 를 켜 주세요.',
        };
    }
    try {
        const { data, error } = await supabase.auth.signInWithOAuth({
            provider: 'kakao',
            options: {
                redirectTo: window.location.origin,
                scopes: KAKAO_SCOPES,
                queryParams: { scope: KAKAO_SCOPES },
            },
        });
        if (error) return { ok: false, error: describeAuthError(error) };
        // 성공하면 브라우저가 카카오 동의 화면으로 이동한다(이 함수의 결과는 곧바로 쓰이지 않는다).
        return { ok: true, url: data && data.url ? data.url : null };
    } catch (err) {
        return { ok: false, error: describeAuthError(err) };
    }
};

// 로그아웃
export const signOutKakao = async () => {
    if (!hasAuthClient()) return { ok: true };
    try {
        const { error } = await supabase.auth.signOut();
        if (error) return { ok: false, error: describeAuthError(error) };
        return { ok: true };
    } catch (err) {
        return { ok: false, error: describeAuthError(err) };
    }
};

const normalizeUserRow = (row) => ({
    kakaoId: normalizeKakaoId(row && row.kakao_id),
    label: String((row && row.label) || '').trim(),
    createdAt: (row && row.created_at) || null,
});

// 허용 계정 목록 — RLS 덕분에 '허용된 계정'만 전체를 본다.
// 허용되지 않은 로그인 계정은 0행을 받는다(오류 아님).
export const listAllowedUsers = async () => {
    if (!supabase || typeof supabase.from !== 'function') {
        return { users: [], tableReady: true, error: '서버를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' };
    }
    try {
        const { data, error } = await supabase
            .from(ALLOWED_USERS_TABLE)
            .select('kakao_id, label, created_at')
            .order('created_at', { ascending: true });
        if (error) throw error;
        const users = (Array.isArray(data) ? data : []).map(normalizeUserRow).filter((user) => user.kakaoId);
        users.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.kakaoId.localeCompare(b.kakaoId));
        return { users, tableReady: true, error: null };
    } catch (err) {
        if (isAllowedTableMissingError(err)) {
            return { users: [], tableReady: false, error: null };
        }
        return { users: [], tableReady: true, error: describeAuthError(err) };
    }
};

// 로그인한 카카오 회원번호가 허용 목록에 있는지 확인한다.
//   · 허용된 계정: RLS 로 허용 목록 전체가 보이므로 그 안에서 내 회원번호를 찾는다.
//   · 허용되지 않은 계정: 목록이 0행으로 보여서 '허용 안 됨'.
export const checkAllowedKakaoUser = async (kakaoId) => {
    const normalized = normalizeKakaoId(kakaoId);
    if (!isValidKakaoId(normalized)) {
        return { allowed: false, tableReady: true, error: null, kakaoId: '' };
    }
    const result = await listAllowedUsers();
    if (!result.tableReady) return { allowed: false, tableReady: false, error: null, kakaoId: normalized };
    if (result.error) return { allowed: false, tableReady: true, error: result.error, kakaoId: normalized };
    const allowed = isKakaoIdAllowed(result.users.map((user) => user.kakaoId), normalized);
    return { allowed, tableReady: true, error: null, kakaoId: normalized };
};

// 허용 계정 추가 (허용된 계정만 — RLS)
export const addAllowedUser = async (kakaoId, label = '') => {
    // ' 2222 3333 44 ', 전각 숫자, 'kakao:2222333344' 같은 입력도 여기서 ASCII 숫자로 맞춘다.
    const parsed = parseKakaoIdInput(kakaoId);
    if (parsed.error) return { ok: false, error: parsed.error };
    const normalized = parsed.kakaoId;
    const cleanLabel = String(label || '').trim();
    try {
        const { data, error } = await supabase
            .from(ALLOWED_USERS_TABLE)
            .insert({ kakao_id: normalized, label: cleanLabel })
            .select('kakao_id, label, created_at')
            .maybeSingle();
        if (error) throw error;
        return { ok: true, user: normalizeUserRow(data || { kakao_id: normalized, label: cleanLabel }) };
    } catch (err) {
        if (isAllowedTableMissingError(err)) {
            return {
                ok: false,
                tableReady: false,
                error: '허용 계정 표가 아직 없어요. supabase/kakao_auth_allowlist.sql 을 Supabase SQL Editor 에서 실행해 주세요.',
            };
        }
        const code = String((err && err.code) || '');
        if (code === '23505') {
            return { ok: false, error: '이미 허용 목록에 있는 카카오 회원번호예요.' };
        }
        if (code === '23514') {
            return { ok: false, error: '카카오 회원번호는 숫자만 입력해 주세요. (예: 1234567890)' };
        }
        return { ok: false, error: describeAuthError(err) };
    }
};

// ---------------------------------------------------------------------------
// 1클릭 가입 승인 요청 (supabase/kakao_access_requests.sql)
//   · 신청자: request_hanjayee_access — JWT 의 카카오 신원(auth.identities.provider_id)을
//     서버(SQL)가 직접 읽는다. 클라이언트는 닉네임·메모만 보낸다(회원번호를 보내지 않는다).
//   · 관리자: approve_hanjayee_access_request / reject_hanjayee_access_request — SQL 이
//     is_hanjayee_allowed() 로 관리자 여부를 다시 확인한다.
//   · 표·RPC 가 아직 없으면(SQL 미실행) featureReady:false 로 돌려준다 — 앱이 죽지 않는다.
// ---------------------------------------------------------------------------

const accessRequestMissingMessage = `승인 요청 기능이 아직 준비되지 않았어요. 관리자가 ${ACCESS_REQUEST_SQL_HINT} 을 Supabase SQL Editor 에서 실행하면 바로 쓸 수 있어요.`;

const isAdminOnlyError = (err) => /관리자만/.test(String((err && err.message) || ''));

// 승인 요청 RPC 오류 → 사용자에게 보여 줄 한국어 안내
export const describeAccessRequestError = (err) => {
    if (isAdminOnlyError(err)) return String(err.message);
    const text = errorText(err);
    if (/Failed to fetch|NetworkError|fetch failed|Load failed|network error/i.test(text)) {
        return '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
    }
    const code = String((err && (err.code || err.statusCode || err.status)) || '');
    if (code === '42501') {
        return `승인 요청을 처리할 권한이 없어요. ${ACCESS_REQUEST_SQL_HINT} 을 다시 실행해 주세요.`;
    }
    if (err && (err.message || err.error_description)) {
        return String(err.message || err.error_description);
    }
    return '잠시 후 다시 시도해 주세요.';
};

const rpcPayloadOf = (data) => (Array.isArray(data) ? data[0] : data);

// 본인 가입 승인 요청 — 성공하면 { ok:true, status:'pending'|'already_allowed', kakaoId }
export const requestAccessApproval = async ({ nickname = '', note = '' } = {}) => {
    if (!supabase || typeof supabase.rpc !== 'function') {
        return { ok: false, featureReady: true, error: '서버를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' };
    }
    try {
        const { data, error } = await supabase.rpc(REQUEST_ACCESS_RPC, {
            p_nickname: String(nickname || '').trim(),
            p_note: String(note || '').trim(),
        });
        if (error) throw error;
        const payload = rpcPayloadOf(data) || {};
        const status = payload.status === 'already_allowed' ? 'already_allowed' : 'pending';
        return {
            ok: true,
            featureReady: true,
            status,
            kakaoId: normalizeKakaoId(payload.kakao_id),
        };
    } catch (err) {
        if (isAccessRequestMissingError(err)) {
            return { ok: false, featureReady: false, error: accessRequestMissingMessage };
        }
        return { ok: false, featureReady: true, error: describeAccessRequestError(err) };
    }
};

// 본인 신청 상태 조회 — { ok, featureReady, request: null | { kakaoId, status, requestedAt, decidedAt }, error }
export const getMyAccessRequest = async () => {
    if (!supabase || typeof supabase.rpc !== 'function') {
        return { ok: false, featureReady: true, request: null, error: '서버를 불러오지 못했어요.' };
    }
    try {
        const { data, error } = await supabase.rpc(GET_MY_REQUEST_RPC);
        if (error) throw error;
        return {
            ok: true,
            featureReady: true,
            request: normalizeAccessRequest(rpcPayloadOf(data)),
            error: null,
        };
    } catch (err) {
        if (isAccessRequestMissingError(err)) {
            return { ok: false, featureReady: false, request: null, error: null };
        }
        return { ok: false, featureReady: true, request: null, error: describeAccessRequestError(err) };
    }
};

// 관리자 — 승인 요청 전체 목록 (RLS: 허용된 계정만 본다)
export const listAccessRequests = async () => {
    if (!supabase || typeof supabase.from !== 'function') {
        return {
            requests: [],
            featureReady: true,
            error: '서버를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
        };
    }
    try {
        const { data, error } = await supabase
            .from(ACCESS_REQUESTS_TABLE)
            .select('kakao_id, nickname, note, status, requested_at, decided_at')
            .order('requested_at', { ascending: false });
        if (error) throw error;
        const requests = (Array.isArray(data) ? data : [])
            .map(normalizeAccessRequest)
            .filter((request) => request && request.kakaoId);
        return { requests, featureReady: true, error: null };
    } catch (err) {
        if (isAccessRequestMissingError(err)) {
            return { requests: [], featureReady: false, error: null };
        }
        return { requests: [], featureReady: true, error: describeAccessRequestError(err) };
    }
};

// 관리자 1클릭 승인 — 허용 목록에 넣고 요청을 approved 로 바꾼다
export const approveAccessRequest = async (kakaoId, label = '') => {
    const normalized = normalizeKakaoId(kakaoId);
    if (!isValidKakaoId(normalized)) return { ok: false, featureReady: true, error: '카카오 회원번호가 없어요.' };
    if (!supabase || typeof supabase.rpc !== 'function') {
        return { ok: false, featureReady: true, error: '서버를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' };
    }
    try {
        const { data, error } = await supabase.rpc(APPROVE_REQUEST_RPC, {
            p_kakao_id: normalized,
            p_label: String(label || '').trim(),
        });
        if (error) throw error;
        const payload = rpcPayloadOf(data) || {};
        return {
            ok: true,
            featureReady: true,
            kakaoId: normalizeKakaoId(payload.kakao_id) || normalized,
            label: String(payload.label || label || '').trim(),
        };
    } catch (err) {
        if (isAccessRequestMissingError(err)) {
            return { ok: false, featureReady: false, error: accessRequestMissingMessage };
        }
        return { ok: false, featureReady: true, error: describeAccessRequestError(err) };
    }
};

// 관리자 1클릭 거절 — 요청을 rejected 로 바꾼다(허용 목록에는 넣지 않는다)
export const rejectAccessRequest = async (kakaoId) => {
    const normalized = normalizeKakaoId(kakaoId);
    if (!isValidKakaoId(normalized)) return { ok: false, featureReady: true, error: '카카오 회원번호가 없어요.' };
    if (!supabase || typeof supabase.rpc !== 'function') {
        return { ok: false, featureReady: true, error: '서버를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' };
    }
    try {
        const { data, error } = await supabase.rpc(REJECT_REQUEST_RPC, { p_kakao_id: normalized });
        if (error) throw error;
        const payload = rpcPayloadOf(data) || {};
        return {
            ok: true,
            featureReady: true,
            kakaoId: normalizeKakaoId(payload.kakao_id) || normalized,
        };
    } catch (err) {
        if (isAccessRequestMissingError(err)) {
            return { ok: false, featureReady: false, error: accessRequestMissingMessage };
        }
        return { ok: false, featureReady: true, error: describeAccessRequestError(err) };
    }
};

// 허용 계정 삭제 (허용된 계정만 — RLS)
// 지금 로그인한 계정은 화면에서 보호되고, 마지막 남은 한 명은 SQL 트리거가 지우지 못하게 막는다.
export const removeAllowedUser = async (kakaoId) => {
    const normalized = normalizeKakaoId(kakaoId);
    if (!isValidKakaoId(normalized)) return { ok: false, error: '카카오 회원번호가 없어요.' };
    try {
        const { error } = await supabase.from(ALLOWED_USERS_TABLE).delete().eq('kakao_id', normalized);
        if (error) throw error;
        return { ok: true };
    } catch (err) {
        const message = String((err && err.message) || '');
        if (message.includes('마지막 남은 허용 계정')) {
            return { ok: false, error: '마지막 남은 허용 계정은 지울 수 없어요.' };
        }
        return { ok: false, error: describeAuthError(err) };
    }
};
