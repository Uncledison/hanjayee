// 참석자 구분 — 강사(한자이·김재락) / 전수장학생 / 이수자 / 전수자
// 이름 표기는 정확히 '김형곤'·'원성원'·'송철규'·'구여필'·'황기영'을 쓴다.
// (받아쓰기·자동완성으로 '김형근'·'원성은'처럼 잘못 적지 않도록 주의)
//
// 회원 역할 구분(전수장학생·이수자·전수자)은 설정 화면에서 끌어다 놓거나 눌러서 옮길 수 있고,
// 바꾼 내용은 이 기기 브라우저(localStorage)에만 저장된다. 저장 값이 없으면 아래 기본값을 쓴다.
//
// 시행일별 역할 이력(history) — 같은 사람이 해가 바뀌면서 역할이 바뀌면
//   기본 역할(역할 묶음) 위에 「YYYY-MM-DD부터 → 다른 역할」 전환을 얹는다.
//   · 김영미·윤혜림: 2026-12-31까지 전수장학생 → 2027-01-01부터 전수자 (기본값)
//   · 날짜가 있는 표시(사진 캡션·한글 보고서·참석자 묶음)는 getRoleForDate(name, dateStr) 를 쓴다.
//   · 날짜가 없으면 기본 역할을 그대로 쓴다.

// 강사 2명 — 한자이(무형유산 보유자) · 김재락(전승교육사). 이수자 묶음이 아니라 강사 묶음에 둔다.
export const INSTRUCTORS = [
    { name: '한자이', role: '보유자' },
    { name: '김재락', role: '전승교육사' },
];

export const INSTRUCTOR_NAMES = INSTRUCTORS.map((instructor) => instructor.name);

// 새 일정을 만들 때 기본으로 체크되는 강사 — 한자이(보유자)는 늘 참석하므로 기본 선택, 김재락은 필요할 때만 체크
export const DEFAULT_INSTRUCTOR_NAMES = ['한자이'];

// 이름(앞뒤 공백 무시)이 강사 2명 중 하나인지
export const isInstructor = (name) =>
    INSTRUCTOR_NAMES.includes(String(name ?? '').trim());

// 강사의 직함(보유자 · 전승교육사) — 강사가 아니면 빈 문자열
export const getInstructorRole = (name) =>
    INSTRUCTORS.find((instructor) => instructor.name === String(name ?? '').trim())?.role || '';

// 전수장학생 5명 — 한국어 ㄱㄴㄷ 순
export const SCHOLARSHIP_STUDENTS = ['구여필', '김형곤', '송철규', '원성원', '황기영'];

// 한국어 ㄱㄴㄷ 순 정렬 (원본 배열은 건드리지 않는다)
export const sortKorean = (names) => [...names].sort((a, b) => a.localeCompare(b, 'ko'));

// 2027-01-01부터 전수자로 올라가는 전수장학생 2명 (2026-12-31까지는 전수장학생)
//   김영미 → 2026년 '김영미 전수장학생' / 2027년부터 '김영미 전수자'
//   윤혜림 → 2026년 '윤혜림 전수장학생' / 2027년부터 '윤혜림 전수자'
export const PROMOTED_STUDENTS = sortKorean(['김영미', '윤혜림']);

// 하위 호환용 이름 — 예전에 '전수자 2명'이라 부르던 김영미·윤혜림
export const TRANSFER_STUDENTS = PROMOTED_STUDENTS;

// 2026년 기본 전수장학생 묶음 = 고정 5명 + 2027년에 전수자로 올라가는 2명
export const BASE_SCHOLARSHIP_STUDENTS = sortKorean([...SCHOLARSHIP_STUDENTS, ...PROMOTED_STUDENTS]);

// 기존 고정 참석자 명단 (앱 초기부터 쓰던 22명) — 강사·전수장학생·전수자는 여기서 빼고 각 묶음으로 올린다
const FIXED_ATTENDEE_NAMES = [
    '한자이', '김재락', '김춘교', '원성원', '황기영',
    '김영미', '윤혜림', '김형곤', '구여필', '노연정',
    '김나혜', '이주영', '이승재', '장동재', '박준영',
    '김소연', '송영숙', '조재석', '송철규', '정유정',
    '이아름', '김민정',
];

// 이름(앞뒤 공백 무시)이 고정 전수장학생 5명 중 하나인지
export const isScholarshipStudent = (name) =>
    SCHOLARSHIP_STUDENTS.includes(String(name ?? '').trim());

// 이수자 — 기존 '일반 회원' 묶음에서 강사·전수장학생·전수자를 뺀 나머지, 한국어 ㄱㄴㄷ 순
export const GRADUATE_STUDENTS = sortKorean(
    FIXED_ATTENDEE_NAMES.filter(
        (name) => !isScholarshipStudent(name) && !isInstructor(name) && !TRANSFER_STUDENTS.includes(name)
    )
);

// 하위 호환용 이름 — 이제 '일반 회원' 묶음은 이수자(GRADUATE_STUDENTS)다
export const REGULAR_MEMBERS = GRADUATE_STUDENTS;

// 하위 호환용 전체 고정 참석자 명단 (기본값 기준: 강사 → 전수장학생 → 이수자 → 전수자 순)
export const FIXED_ATTENDEES = [
    ...INSTRUCTOR_NAMES,
    ...BASE_SCHOLARSHIP_STUDENTS,
    ...GRADUATE_STUDENTS,
];

export const GROUP_CAPTION = '단체';

// ---------------------------------------------------------------------------
// 회원 역할 구분 — 기본값 + 이 기기(localStorage)에서 바꾼 값
// ---------------------------------------------------------------------------

export const ROLE_LISTS_KEY = 'hanjayee_member_roles_v1';
// 저장 구조 버전 — 2부터 history(시행일별 역할 이력)가 함께 저장된다
export const ROLE_LISTS_VERSION = 2;

export const ROLE_GROUPS = [
    { key: 'scholarship', label: '전수장학생', caption: '전수장학생' },
    { key: 'graduate', label: '이수자', caption: '이수자' },
    { key: 'transfer', label: '전수자', caption: '전수자' },
];

const ROLE_KEYS = ROLE_GROUPS.map((group) => group.key);

// 시행일별 역할 전환 기본값 — 시행일(effectiveFrom)이 되면 role 묶음으로 바뀐다.
//   김영미·윤혜림: 2026년까지 전수장학생(기본 묶음) → 2027-01-01부터 전수자
export const DEFAULT_ROLE_HISTORY = {
    김영미: [{ effectiveFrom: '2027-01-01', role: 'transfer' }],
    윤혜림: [{ effectiveFrom: '2027-01-01', role: 'transfer' }],
};

const cloneDefaultRoleHistory = () =>
    Object.fromEntries(
        Object.entries(DEFAULT_ROLE_HISTORY).map(([name, items]) => [name, items.map((item) => ({ ...item }))])
    );

export const defaultRoleLists = () => ({
    scholarship: [...BASE_SCHOLARSHIP_STUDENTS],
    graduate: [...GRADUATE_STUDENTS],
    transfer: [],
    history: cloneDefaultRoleHistory(),
});

// 역할 묶음 키 ↔ 화면에 쓰는 이름
export const roleLabelOfKey = (key) =>
    ROLE_GROUPS.find((group) => group.key === key)?.label || '';

// '전수자' 같은 이름과 'transfer' 같은 키를 모두 묶음 키로 맞춘다. 모르는 값은 ''
export const normalizeRoleKey = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    const group = ROLE_GROUPS.find(
        (item) => item.key === raw || item.label === raw || item.caption === raw
    );
    return group ? group.key : '';
};

// 'YYYY-M-D' · 'YYYY.M.D.' · Date 에서 'YYYY-MM-DD' 를 뽑는다. 날짜가 아니면 ''
export const normalizeRoleDate = (value) => {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        const y = value.getFullYear();
        const m = String(value.getMonth() + 1).padStart(2, '0');
        const d = String(value.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    const m = /^(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})/.exec(String(value ?? '').trim());
    if (!m) return '';
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return '';
    return `${m[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const normalizeTransitionList = (value) => {
    if (!Array.isArray(value)) return [];
    const byDate = new Map();
    value.forEach((item) => {
        if (!item || typeof item !== 'object') return;
        const effectiveFrom = normalizeRoleDate(item.effectiveFrom ?? item.from ?? item.date);
        const role = normalizeRoleKey(item.role ?? item.group);
        if (!effectiveFrom || !role) return;
        byDate.set(effectiveFrom, { effectiveFrom, role }); // 같은 시행일은 뒤에 적은 값으로 덮어쓴다
    });
    return [...byDate.values()].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
};

// 역할 이력 저장값을 정리한다.
//   { 이름: [{ effectiveFrom, role }] }  또는  [{ name, effectiveFrom, role }]  둘 다 받는다.
export const normalizeRoleHistory = (raw) => {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    const entries = [];
    if (Array.isArray(raw)) {
        raw.forEach((item) => {
            if (item && typeof item === 'object') entries.push([item.name, [item]]);
        });
    } else {
        Object.entries(raw).forEach(([name, list]) => entries.push([name, list]));
    }
    entries.forEach(([rawName, list]) => {
        const name = String(rawName ?? '').trim();
        if (!name || isInstructor(name)) return;
        const transitions = normalizeTransitionList(Array.isArray(list) ? list : list ? [list] : []);
        if (transitions.length > 0) out[name] = transitions;
    });
    const sorted = {};
    Object.keys(out)
        .sort((a, b) => a.localeCompare(b, 'ko'))
        .forEach((name) => {
            sorted[name] = out[name];
        });
    return sorted;
};

const asNameList = (value) => {
    if (!Array.isArray(value)) return null;
    const names = value
        .map((name) => String(name ?? '').trim())
        .filter((name) => Boolean(name) && !isInstructor(name));
    return sortKorean([...new Set(names)]);
};

// 저장 값 → 역할 3묶음 + 시행일별 역할 이력.
// 같은 이름이 두 묶음에 있으면 앞 묶음(전수장학생 → 이수자 → 전수자)에만 남긴다.
// 예전 저장 값(history 없음)은 「김영미·윤혜림 2026년 전수장학생 / 2027-01-01부터 전수자」 기본 규칙으로 옮긴다.
export const normalizeRoleLists = (raw) => {
    const base = defaultRoleLists();
    const rawIsObject = !!raw && typeof raw === 'object';
    const hasHistoryField = rawIsObject && Object.prototype.hasOwnProperty.call(raw, 'history');
    const out = {};
    ROLE_GROUPS.forEach(({ key }) => {
        const list = rawIsObject ? asNameList(raw[key]) : null;
        out[key] = list || [...base[key]];
    });
    if (rawIsObject && !hasHistoryField) {
        PROMOTED_STUDENTS.forEach((name) => {
            ROLE_GROUPS.forEach(({ key }) => {
                out[key] = out[key].filter((member) => member !== name);
            });
            out.scholarship = sortKorean([...new Set([...out.scholarship, name])]);
        });
    }
    const seen = new Set();
    ROLE_GROUPS.forEach(({ key }) => {
        out[key] = out[key].filter((name) => {
            if (seen.has(name)) return false;
            seen.add(name);
            return true;
        });
    });
    out.history = hasHistoryField ? normalizeRoleHistory(raw.history) : cloneDefaultRoleHistory();
    return out;
};

export const loadRoleLists = () => {
    try {
        const raw = window.localStorage.getItem(ROLE_LISTS_KEY);
        if (!raw) return defaultRoleLists();
        return normalizeRoleLists(JSON.parse(raw));
    } catch {
        return defaultRoleLists();
    }
};

export const saveRoleLists = (roleLists) => {
    try {
        window.localStorage.setItem(ROLE_LISTS_KEY, JSON.stringify({ ...normalizeRoleLists(roleLists), version: ROLE_LISTS_VERSION }));
    } catch {
        // 저장소를 쓸 수 없는 환경에서도 앱은 그대로 동작한다
    }
};

/** 강사 + 역할 3묶음을 모두 합친 고정 참석자 이름 목록 */
export const getFixedAttendees = (roleLists) => {
    const lists = roleLists ? normalizeRoleLists(roleLists) : loadRoleLists();
    return [...INSTRUCTOR_NAMES, ...lists.scholarship, ...lists.graduate, ...lists.transfer];
};

/** 이름 1명을 다른 역할 묶음으로 옮긴 새 roleLists (그 이름이 속한 모든 묶음에서 뺀 뒤 대상 묶음에 넣는다) */
export const moveMemberToGroup = (roleLists, name, targetKey) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || isInstructor(trimmed)) return normalizeRoleLists(roleLists);
    const lists = normalizeRoleLists(roleLists);
    const target = ROLE_GROUPS.some((group) => group.key === targetKey)
        ? targetKey
        : lists.graduate.includes(trimmed)
          ? 'graduate'
          : lists.transfer.includes(trimmed)
            ? 'transfer'
            : 'scholarship';
    const next = { history: { ...lists.history } };
    ROLE_GROUPS.forEach(({ key }) => {
        next[key] = lists[key].filter((member) => member !== trimmed);
    });
    next[target] = sortKorean([...new Set([...next[target], trimmed])]);
    return next;
};

/** 새 이름을 한 묶음에 넣는다 (기본은 이수자) */
export const addMemberToGroup = (roleLists, name, targetKey = 'graduate') => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || isInstructor(trimmed)) return normalizeRoleLists(roleLists);
    const lists = normalizeRoleLists(roleLists);
    const exists = ROLE_GROUPS.some(({ key }) => lists[key].includes(trimmed));
    if (exists) return lists;
    const next = { ...lists, history: { ...lists.history } };
    const target = ROLE_GROUPS.some((group) => group.key === targetKey) ? targetKey : 'graduate';
    next[target] = sortKorean([...next[target], trimmed]);
    return next;
};

// ---------------------------------------------------------------------------
// 시행일별 역할 이력 — 추가·삭제·조회
// ---------------------------------------------------------------------------

/** 이름의 역할 전환 목록 (시행일 오름차순) — 없으면 빈 배열 */
export const getRoleTransitions = (name, roleLists) => {
    const lists = roleLists ? normalizeRoleLists(roleLists) : loadRoleLists();
    return (lists.history && lists.history[String(name ?? '').trim()]) || [];
};

/** 설정 화면에 보여 줄 전체 전환 목록 — 시행일 → 이름 순 */
export const flattenRoleTransitions = (roleLists) => {
    const lists = roleLists ? normalizeRoleLists(roleLists) : loadRoleLists();
    const rows = [];
    Object.entries(lists.history || {}).forEach(([name, items]) => {
        (items || []).forEach((item) => {
            rows.push({
                name,
                effectiveFrom: item.effectiveFrom,
                role: item.role,
                label: roleLabelOfKey(item.role),
            });
        });
    });
    return rows.sort(
        (a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.name.localeCompare(b.name, 'ko')
    );
};

/** 역할 전환 추가·수정 — 같은 이름·같은 시행일이 있으면 덮어쓴다 */
export const setRoleTransition = (roleLists, name, effectiveFrom, role) => {
    const lists = normalizeRoleLists(roleLists);
    const trimmed = String(name ?? '').trim();
    const date = normalizeRoleDate(effectiveFrom);
    const roleKey = normalizeRoleKey(role);
    if (!trimmed || isInstructor(trimmed) || !date || !roleKey) return lists;
    const history = { ...lists.history };
    const prev = Array.isArray(history[trimmed]) ? history[trimmed] : [];
    history[trimmed] = [
        ...prev.filter((item) => item.effectiveFrom !== date),
        { effectiveFrom: date, role: roleKey },
    ];
    return normalizeRoleLists({ ...lists, history });
};

/** 역할 전환 삭제 (그 이름의 전환이 모두 없어지면 이력에서 뺀다) */
export const removeRoleTransition = (roleLists, name, effectiveFrom) => {
    const lists = normalizeRoleLists(roleLists);
    const trimmed = String(name ?? '').trim();
    const date = normalizeRoleDate(effectiveFrom);
    if (!trimmed || !date) return lists;
    const history = { ...lists.history };
    const prev = Array.isArray(history[trimmed]) ? history[trimmed] : [];
    const next = prev.filter((item) => item.effectiveFrom !== date);
    if (next.length > 0) history[trimmed] = next;
    else delete history[trimmed];
    return normalizeRoleLists({ ...lists, history });
};

// ---------------------------------------------------------------------------
// 날짜 기준 역할 — 화면·사진 캡션·한글 보고서가 모두 이 함수를 쓴다
// ---------------------------------------------------------------------------

const baseRoleKeyOf = (name, lists) => {
    for (const key of ROLE_KEYS) {
        if (lists[key].includes(name)) return key;
    }
    return '';
};

/**
 * 이름 + 날짜(YYYY-MM-DD) → 역할 묶음 키 ('scholarship'|'graduate'|'transfer'|'instructor'|'')
 *   날짜가 시행일(effectiveFrom) 이상이면 그 전환의 역할을, 아니면 기본 묶음의 역할을 돌려준다.
 *   날짜가 비어 있으면 기본 묶음의 역할.
 */
export const getRoleKeyForDate = (name, dateStr, roleLists) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return '';
    if (isInstructor(trimmed)) return 'instructor';
    const lists = roleLists ? normalizeRoleLists(roleLists) : loadRoleLists();
    const dateKey = normalizeRoleDate(dateStr);
    if (dateKey) {
        const transitions = (lists.history && lists.history[trimmed]) || [];
        let applied = '';
        transitions.forEach((item) => {
            if (item.effectiveFrom <= dateKey) applied = item.role;
        });
        if (applied) return applied;
    }
    return baseRoleKeyOf(trimmed, lists);
};

/**
 * 이름 + 날짜(YYYY-MM-DD) → 역할 이름
 *   강사 → 보유자 / 전승교육사
 *   역할 묶음에 등록된 회원 → 전수장학생 / 이수자 / 전수자 (그 날짜에 유효한 역할)
 *   어느 묶음에도 없는 이름(추가 참석자·초대 손님 등) → 빈 문자열 (역할을 붙이지 않는다)
 */
export const getRoleForDate = (name, dateStr, roleLists) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return '';
    if (isInstructor(trimmed)) return getInstructorRole(trimmed);
    const key = getRoleKeyForDate(trimmed, dateStr, roleLists);
    if (!key || key === 'instructor') return '';
    return roleLabelOfKey(key);
};

/** 날짜 기준으로 전수장학생·이수자·전수자 묶음을 다시 나눈다 (참석자 고르기·명단 편집용) */
export const getRoleGroupsForDate = (dateStr, roleLists) => {
    const lists = roleLists ? normalizeRoleLists(roleLists) : loadRoleLists();
    const groups = { scholarship: [], graduate: [], transfer: [] };
    const names = new Set([...lists.scholarship, ...lists.graduate, ...lists.transfer]);
    names.forEach((name) => {
        const key = getRoleKeyForDate(name, dateStr, lists);
        if (key && groups[key]) groups[key].push(name);
    });
    ROLE_GROUPS.forEach(({ key }) => {
        groups[key] = sortKorean(groups[key]);
    });
    return groups;
};

// ---------------------------------------------------------------------------
// 한글(HWPX) 사진 캡션
// ---------------------------------------------------------------------------

// (하위 호환) 날짜 없이 기본 역할 — roleLists·dateStr 를 넘기면 날짜 기준 역할
export const getAttendeeRole = (name, roleLists, dateStr) => getRoleForDate(name, dateStr, roleLists);

// '사진 통합' 보고서 캡션 — "{이름} {역할}", 등록되지 않은 이름은 이름만, 단체 사진 → "단체"
//   dateStr(강의 날짜)을 넘기면 그 날짜에 유효한 역할을 붙인다.
export const formatRoleCaption = (name, roleLists, dateStr) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || trimmed === GROUP_CAPTION) return GROUP_CAPTION;
    const role = getRoleForDate(trimmed, dateStr, roleLists);
    return role ? `${trimmed} ${role}` : trimmed;
};

// 한글(HWPX) 2부 · 사진 캡션 (기존 규칙 — 전수장학생만 '전수장학생'을 붙인다)
//   그 날짜에 전수장학생이면 → "{이름} 전수장학생" (예: 2026년 '김영미 전수장학생')
//   그 외(이수자·전수자·게스트) → "{이름}" (뒤에 '전수장학생'을 붙이지 않는다)
//   단체 사진(빈 이름) → "단체"
export const formatStudentCaption = (name, roleLists, dateStr) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || trimmed === GROUP_CAPTION) return GROUP_CAPTION;
    return getRoleForDate(trimmed, dateStr, roleLists) === '전수장학생' ? `${trimmed} 전수장학생` : trimmed;
};
