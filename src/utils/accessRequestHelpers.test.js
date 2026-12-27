// 전수노트 · 1클릭 가입 승인 요청 도우미 단위 테스트
// 실행: npm test  (node --test src/utils/*.test.js)
//
// 이 파일이 지키는 것:
//   ① 승인 대기 표·RPC 가 아직 없을 때(SQL 미실행)를 오류와 구분해 featureReady:false 로 다룬다.
//   ② 승인 시 허용 목록 이름은 메모 → 닉네임 → 회원번호 순으로 정해진다(SQL 과 같은 규칙).
//   ③ 요청 시각은 사람이 읽기 쉬운 상대 시간/날짜로 보인다.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    ACCESS_REQUESTS_TABLE,
    APPROVE_REQUEST_RPC,
    REQUEST_ACCESS_RPC,
    approvalNotice,
    formatRequestTime,
    isAccessRequestMissingError,
    isPendingAccessRequest,
    normalizeAccessRequest,
    rejectionNotice,
    requestDisplayName,
    suggestApprovalLabel,
} from './accessRequestHelpers.js';

test('isAccessRequestMissingError: SQL 미실행(표·함수 없음)을 알아본다', () => {
    assert.equal(isAccessRequestMissingError({ code: '42P01', message: 'relation does not exist' }), true);
    assert.equal(isAccessRequestMissingError({ code: 'PGRST205' }), true);
    assert.equal(
        isAccessRequestMissingError({
            code: 'PGRST202',
            message: `Could not find the function public.${REQUEST_ACCESS_RPC}(p_nickname, p_note) in the schema cache`,
        }),
        true
    );
    assert.equal(
        isAccessRequestMissingError({
            message: `relation "public.${ACCESS_REQUESTS_TABLE}" does not exist`,
        }),
        true
    );
    assert.equal(
        isAccessRequestMissingError({
            code: 'PGRST202',
            message: `Could not find the function public.${APPROVE_REQUEST_RPC}(p_kakao_id, p_label) in the schema cache`,
        }),
        true
    );
});

test('isAccessRequestMissingError: 다른 오류(권한·관리자 아님·네트워크)는 아니다', () => {
    assert.equal(isAccessRequestMissingError(null), false);
    assert.equal(isAccessRequestMissingError({ message: '관리자만 승인할 수 있어요.' }), false);
    assert.equal(isAccessRequestMissingError({ code: '42501', message: 'permission denied' }), false);
    assert.equal(isAccessRequestMissingError({ message: 'Failed to fetch' }), false);
});

test('normalizeAccessRequest: 표 행·jsonb 결과를 같은 모양으로 맞춘다', () => {
    const row = normalizeAccessRequest({
        kakao_id: ' 1000-0001 ',
        nickname: ' 홍길동 ',
        note: ' 한자이 제자 ',
        status: 'PENDING',
        requested_at: '2026-12-27T12:00:00.000Z',
        decided_at: null,
    });
    assert.deepEqual(row, {
        kakaoId: '10000001',
        nickname: '홍길동',
        note: '한자이 제자',
        status: 'pending',
        requestedAt: '2026-12-27T12:00:00.000Z',
        decidedAt: null,
    });
    assert.equal(normalizeAccessRequest(null), null);
    assert.equal(normalizeAccessRequest({ nickname: '번호 없음' }), null);
    assert.equal(normalizeAccessRequest({ kakao_id: '10000001', status: '???' }).status, 'pending');
    assert.equal(normalizeAccessRequest({ kakao_id: '10000001', status: 'rejected' }).status, 'rejected');
    assert.equal(isPendingAccessRequest(row), true);
    assert.equal(isPendingAccessRequest({ ...row, status: 'approved' }), false);
});

test('suggestApprovalLabel: 메모 → 닉네임 → 회원번호 순 (SQL 의 approve 기본값과 같다)', () => {
    assert.equal(suggestApprovalLabel({ kakaoId: '10000001', nickname: '홍길동', note: '홍길동 제자' }), '홍길동 제자');
    assert.equal(suggestApprovalLabel({ kakaoId: '10000001', nickname: '홍길동', note: '  ' }), '홍길동');
    assert.equal(suggestApprovalLabel({ kakaoId: '10000001', nickname: '', note: '' }), '10000001');
    assert.equal(suggestApprovalLabel(null), '');
    assert.equal(requestDisplayName({ kakaoId: '10000001', nickname: '', note: '제자' }), '제자');
});

test('formatRequestTime: 방금 전 · 분 · 시간 · 일 전 · 날짜', () => {
    const now = new Date('2026-12-27T12:00:00.000Z').getTime();
    assert.equal(formatRequestTime('2026-12-27T11:59:40.000Z', now), '방금 전');
    assert.equal(formatRequestTime('2026-12-27T11:45:00.000Z', now), '15분 전');
    assert.equal(formatRequestTime('2026-12-27T10:00:00.000Z', now), '2시간 전');
    assert.equal(formatRequestTime('2026-12-25T12:00:00.000Z', now), '2일 전');
    assert.match(formatRequestTime('2026-12-01T12:00:00.000Z', now), /^2026\. 12\. 1 \d{2}:\d{2}$/);
    assert.equal(formatRequestTime('', now), '');
    assert.equal(formatRequestTime('not-a-date', now), '');
});

test('승인·거절 안내 문구', () => {
    assert.match(approvalNotice('10000001', '홍길동 제자'), /홍길동 제자.*10000001.*승인했어요/);
    assert.match(approvalNotice('10000001', '10000001'), /10000001.*승인했어요/);
    assert.match(rejectionNotice({ kakaoId: '10000001', nickname: '홍길동', note: '' }), /홍길동.*거절/);
    assert.match(rejectionNotice({ kakaoId: '10000001', nickname: '', note: '' }), /10000001.*거절/);
});
