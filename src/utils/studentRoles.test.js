// 전수노트 · 시행일별 역할 이력(연도별 역할) 단위 테스트
// 실행: npm test  (node --test src/utils/*.test.js)
//
// 이 파일이 지키는 것:
//   ① 김영미·윤혜림은 2026년(2026-12-31까지) 전수장학생, 2027-01-01부터 전수자다.
//   ② 역할 전환이 없는 다른 회원은 모든 날짜에서 원래 역할 그대로다.
//   ③ 사진 캡션(한글 보고서)과 날짜별 참석자 묶음도 같은 규칙을 따른다.
//   ④ 예전 저장 값(역할 이력 없음)은 기본 규칙으로 옮겨지고, 사용자가 이력을 직접 비우거나 바꾸면 그 값을 따른다.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_ROLE_HISTORY,
    defaultRoleLists,
    flattenRoleTransitions,
    formatRoleCaption,
    formatStudentCaption,
    getRoleForDate,
    getRoleGroupsForDate,
    normalizeRoleLists,
    removeRoleTransition,
    setRoleTransition,
} from './studentRoles.js';

test('김영미·윤혜림: 2026년은 전수장학생, 2027-01-01부터는 전수자', () => {
    ['김영미', '윤혜림'].forEach((name) => {
        assert.equal(getRoleForDate(name, '2026-01-10'), '전수장학생');
        assert.equal(getRoleForDate(name, '2026-12-31'), '전수장학생');
        assert.equal(getRoleForDate(name, '2027-01-01'), '전수자');
        assert.equal(getRoleForDate(name, '2027-06-15'), '전수자');
    });
});

test('역할 전환이 없는 다른 회원은 모든 날짜에서 역할이 그대로다', () => {
    ['2025-05-05', '2026-01-10', '2026-12-31', '2027-01-01', '2028-03-02'].forEach((date) => {
        assert.equal(getRoleForDate('구여필', date), '전수장학생');
        assert.equal(getRoleForDate('김소연', date), '이수자');
        assert.equal(getRoleForDate('한자이', date), '보유자');
        assert.equal(getRoleForDate('김재락', date), '전승교육사');
    });
    assert.equal(getRoleForDate('없는사람', '2027-01-01'), '');
    assert.equal(getRoleForDate('김영미', ''), '전수장학생');
});

test('사진 캡션·참석자 묶음도 강의 날짜 기준 역할을 따른다', () => {
    assert.equal(formatRoleCaption('김영미', undefined, '2026-05-05'), '김영미 전수장학생');
    assert.equal(formatRoleCaption('윤혜림', undefined, '2026-12-31'), '윤혜림 전수장학생');
    assert.equal(formatRoleCaption('김영미', undefined, '2027-01-01'), '김영미 전수자');
    assert.equal(formatRoleCaption('윤혜림', undefined, '2027-06-15'), '윤혜림 전수자');
    assert.equal(formatRoleCaption('김소연', undefined, '2027-06-15'), '김소연 이수자');
    assert.equal(formatRoleCaption('', undefined, '2027-06-15'), '단체');
    assert.equal(formatRoleCaption('초대손님', undefined, '2027-06-15'), '초대손님');
    assert.equal(formatStudentCaption('김영미', undefined, '2026-05-05'), '김영미 전수장학생');
    assert.equal(formatStudentCaption('김영미', undefined, '2027-05-05'), '김영미');

    const groups2026 = getRoleGroupsForDate('2026-05-05');
    assert.equal(groups2026.scholarship.length, 7);
    assert.ok(groups2026.scholarship.includes('김영미'));
    assert.ok(groups2026.scholarship.includes('윤혜림'));
    assert.equal(groups2026.transfer.length, 0);

    const groups2027 = getRoleGroupsForDate('2027-01-01');
    assert.equal(groups2027.scholarship.length, 5);
    assert.ok(!groups2027.scholarship.includes('김영미'));
    assert.deepEqual(groups2027.transfer, ['김영미', '윤혜림']);
});

test('기본값은 김영미·윤혜림을 2026년 전수장학생 묶음에 두고 2027-01-01 전환을 얹는다', () => {
    const lists = defaultRoleLists();
    assert.equal(lists.scholarship.length, 7);
    assert.ok(lists.scholarship.includes('김영미'));
    assert.ok(lists.scholarship.includes('윤혜림'));
    assert.deepEqual(lists.transfer, []);
    assert.deepEqual(lists.history, DEFAULT_ROLE_HISTORY);
    assert.deepEqual(
        flattenRoleTransitions(lists).map((row) => `${row.name}|${row.effectiveFrom}|${row.label}`),
        ['김영미|2027-01-01|전수자', '윤혜림|2027-01-01|전수자']
    );
});

test('예전 저장 값(역할 이력 없음)은 2027-01-01 전환 기본 규칙으로 옮겨진다', () => {
    const legacy = {
        scholarship: ['구여필', '김형곤', '송철규', '원성원', '황기영'],
        graduate: ['김소연', '김춘교'],
        transfer: ['김영미', '윤혜림'],
    };
    const migrated = normalizeRoleLists(legacy);
    assert.equal(getRoleForDate('김영미', '2026-06-01', migrated), '전수장학생');
    assert.equal(getRoleForDate('김영미', '2027-06-01', migrated), '전수자');
    assert.equal(getRoleForDate('윤혜림', '2026-12-31', migrated), '전수장학생');
    assert.equal(getRoleForDate('윤혜림', '2027-01-01', migrated), '전수자');
    // 사용자가 옮겨 둔 다른 회원은 그대로 남는다
    assert.equal(getRoleForDate('김소연', '2027-06-01', migrated), '이수자');
    assert.equal(getRoleForDate('김춘교', '2027-06-01', migrated), '이수자');
});

test('사용자가 이력을 직접 바꾸거나 비우면 저장된 이력을 따른다', () => {
    const cleared = normalizeRoleLists({ ...defaultRoleLists(), history: {} });
    assert.equal(getRoleForDate('김영미', '2027-06-15', cleared), '전수장학생');

    const custom = setRoleTransition(defaultRoleLists(), '김소연', '2027.3.1', '전수자');
    assert.equal(getRoleForDate('김소연', '2027-02-28', custom), '이수자');
    assert.equal(getRoleForDate('김소연', '2027-03-01', custom), '전수자');
    assert.deepEqual(
        custom.history['김소연'],
        [{ effectiveFrom: '2027-03-01', role: 'transfer' }]
    );

    const removed = removeRoleTransition(custom, '김소연', '2027-03-01');
    assert.equal(getRoleForDate('김소연', '2027-03-01', removed), '이수자');
    assert.equal(removed.history['김소연'], undefined);
    // 기본 전환(김영미·윤혜림)은 그대로 남는다
    assert.equal(getRoleForDate('김영미', '2027-03-01', removed), '전수자');
});
