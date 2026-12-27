// 전수노트 · 1클릭 가입 승인 요청(승인 대기 목록) 순수 도우미 — 화면과 단위 테스트가 함께 쓴다.
//
// · supabase 를 부르지 않는 순수 함수만 둔다 (node --test 로 바로 시험할 수 있게).
// · 표·RPC 이름은 supabase/kakao_access_requests.sql 과 1:1 로 맞춘다.
// · 실제 요청·승인·거절은 security definer RPC 가 auth.identities.provider_id(카카오 회원번호)를
//   직접 읽어서 처리한다 — 클라이언트가 보낸 kakao_id 는 승인/거절 대상 지정에만 쓰고 신뢰하지 않는다.

import { normalizeKakaoId } from './kakaoId.js';

export const ACCESS_REQUESTS_TABLE = 'hanjayee_access_requests';
export const REQUEST_ACCESS_RPC = 'request_hanjayee_access';
export const GET_MY_REQUEST_RPC = 'get_my_hanjayee_access_request';
export const APPROVE_REQUEST_RPC = 'approve_hanjayee_access_request';
export const REJECT_REQUEST_RPC = 'reject_hanjayee_access_request';

export const ACCESS_REQUEST_SQL_HINT = 'supabase/kakao_access_requests.sql';

export const ACCESS_REQUEST_STATUSES = ['pending', 'approved', 'rejected'];

const errorTextOf = (err) =>
    [
        err && err.code,
        err && err.statusCode,
        err && err.status,
        err && err.message,
        err && err.details,
        err && err.hint,
        err && err.error_description,
    ]
        .filter(Boolean)
        .join(' ');

// 승인 요청 표·RPC 가 아직 없는 경우(SQL 미실행) — 오류가 아니라 "준비 안 됨(featureReady:false)"으로 다룬다.
//   42P01(표 없음) · PGRST205(스키마 캐시에 표 없음) · PGRST202(함수 없음 / 스키마 캐시에 함수 없음)
export const isAccessRequestMissingError = (err) => {
    if (!err) return false;
    const code = String(err.code || err.statusCode || err.status || '');
    if (code === '42P01' || code === 'PGRST205' || code === 'PGRST202') return true;
    const text = errorTextOf(err).toLowerCase();
    const names = [
        ACCESS_REQUESTS_TABLE,
        REQUEST_ACCESS_RPC,
        GET_MY_REQUEST_RPC,
        APPROVE_REQUEST_RPC,
        REJECT_REQUEST_RPC,
    ].map((name) => name.toLowerCase());
    const mentions = names.some((name) => text.includes(name));
    const missing =
        text.includes('does not exist') ||
        text.includes('could not find') ||
        text.includes('schema cache') ||
        text.includes('not find the function');
    return mentions && missing;
};

export const normalizeAccessRequestStatus = (status) => {
    const value = String(status || '').trim().toLowerCase();
    return ACCESS_REQUEST_STATUSES.includes(value) ? value : 'pending';
};

// 표 행 또는 RPC 결과(jsonb) → 화면에서 쓰는 모양으로 맞춘다. 비었으면 null.
export const normalizeAccessRequest = (row) => {
    if (!row || typeof row !== 'object') return null;
    const rawId = row.kakao_id !== undefined ? row.kakao_id : row.kakaoId;
    const kakaoId = normalizeKakaoId(rawId);
    if (!kakaoId) return null;
    return {
        kakaoId,
        nickname: String(row.nickname || '').trim(),
        note: String(row.note || '').trim(),
        status: normalizeAccessRequestStatus(row.status),
        requestedAt: row.requested_at || row.requestedAt || null,
        decidedAt: row.decided_at || row.decidedAt || null,
    };
};

export const isPendingAccessRequest = (request) => !!request && request.status === 'pending';

// 승인할 때 허용 목록(hanjayee_allowed_users.label)에 넣을 이름 — 메모 → 닉네임 → 회원번호 순.
// (SQL 의 approve_hanjayee_access_request 도 같은 순서로 비어 있으면 대신 채운다)
export const suggestApprovalLabel = (request) => {
    if (!request) return '';
    const note = String(request.note || '').trim();
    const nickname = String(request.nickname || '').trim();
    const kakaoId = normalizeKakaoId(request.kakaoId !== undefined ? request.kakaoId : request.kakao_id);
    return note || nickname || kakaoId;
};

// 승인 대기 목록에서 사람이 알아볼 이름 (닉네임 → 메모 → 회원번호)
export const requestDisplayName = (request) => {
    if (!request) return '';
    return String(request.nickname || '').trim() || String(request.note || '').trim() || String(request.kakaoId || '');
};

const pad2 = (n) => String(n).padStart(2, '0');

// 요청 시각 — 방금/분/시간/일 전, 일주일이 넘으면 날짜(YYYY. M. D. HH:mm).
export const formatRequestTime = (iso, now = Date.now()) => {
    if (!iso) return '';
    const date = new Date(iso);
    const time = date.getTime();
    if (Number.isNaN(time)) return '';
    const base = typeof now === 'number' ? now : new Date(now).getTime();
    const diff = Math.max(0, base - time);
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return '방금 전';
    if (minutes < 60) return `${minutes}분 전`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}시간 전`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}일 전`;
    return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()} ${pad2(date.getHours())}:${pad2(
        date.getMinutes()
    )}`;
};

// 승인·거절 안내 문구 — 화면(설정 패널)과 테스트가 함께 본다.
export const approvalNotice = (kakaoId, label) =>
    label && label !== kakaoId
        ? `‘${label}’ (${kakaoId}) 님을 승인했어요. 이제 그 카카오 계정으로 로그인하면 바로 들어올 수 있어요.`
        : `‘${kakaoId}’ 님을 승인했어요. 이제 그 카카오 계정으로 로그인하면 바로 들어올 수 있어요.`;

export const rejectionNotice = (request) => {
    const name = requestDisplayName(request);
    return name && name !== request.kakaoId
        ? `‘${name}’ 님의 승인 요청을 거절했어요.`
        : `‘${request.kakaoId}’ 님의 승인 요청을 거절했어요.`;
};
