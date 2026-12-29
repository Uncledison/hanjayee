// 명단 저장 구조 — 설정과 「명단·변경」 탭 인라인 편집이 함께 쓰는 상세 필드가 빠짐없이 보존되는지 검사한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    BANK_NAMES,
    CHANGE_TYPES,
    MEMBER_ROLES,
    createChange,
    createMember,
    emptyRoster,
    normalizeRoster,
} from './rosterStorage.js';

const MEMBER_FIELDS = ['role', 'name', 'rrn', 'address', 'skill', 'job', 'bankName', 'bankAccount'];
const CHANGE_FIELDS = ['changeType', 'name', 'rrn', 'address', 'phone', 'bankName', 'bankAccount', 'reason'];

test('구성원·변경 항목은 설정의 명단 입력란과 같은 상세 필드를 모두 갖는다', () => {
    const member = createMember();
    for (const f of MEMBER_FIELDS) assert.ok(f in member, `구성원 필드 ${f}`);
    const change = createChange();
    for (const f of CHANGE_FIELDS) assert.ok(f in change, `변경 필드 ${f}`);
    assert.deepEqual(MEMBER_ROLES, ['보유자', '전승교육사', '전수장학생', '이수자', '전수자']);
    assert.deepEqual(CHANGE_TYPES, ['신규', '변경', '해지']);
    assert.ok(BANK_NAMES.includes('국민은행') && BANK_NAMES.includes('NH농협'));
});

test('normalizeRoster 는 상세 필드를 잘라 내지 않고 그대로 보존한다', () => {
    const raw = {
        targetYear: 2027,
        heritageTitle: '가 곡',
        members: [
            {
                id: 'm-1',
                role: '전수자',
                name: '김영미',
                rrn: '850808-2000008',
                address: '대전광역시 유성구 봉명로 77',
                skill: '가곡 12년',
                job: '강사',
                bankName: '농협',
                bankAccount: '808-02-030457',
            },
        ],
        changes: [
            {
                id: 'c-1',
                changeType: '변경',
                name: '김영미',
                rrn: '850808-2000008',
                address: '대전광역시 유성구 봉명로 77',
                phone: '010-3333-4444',
                bankName: '농협',
                bankAccount: '808-02-030457',
                reason: '2027년 1월 1일부터 전수자',
            },
        ],
    };
    const out = normalizeRoster(raw);
    assert.equal(out.targetYear, 2027);
    assert.equal(out.heritageTitle, '가 곡');
    assert.deepEqual(out.members[0], raw.members[0]);
    assert.deepEqual(out.changes[0], raw.changes[0]);
    assert.deepEqual(emptyRoster().members, []);
});
