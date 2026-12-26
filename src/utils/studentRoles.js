// 참석자 구분 — 강사(한자이·김재락) / 전수장학생(5명) / 이수자 / 전수자(김영미·윤혜림)
// 이름 표기는 정확히 '김형곤'·'원성원'·'송철규'·'구여필'·'황기영'을 쓴다.
// (받아쓰기·자동완성으로 '김형근'·'원성은'처럼 잘못 적지 않도록 주의)
//
// 회원 역할 구분(전수장학생·이수자·전수자)은 설정 화면에서 끌어다 놓거나 눌러서 옮길 수 있고,
// 바꾼 내용은 이 기기 브라우저(localStorage)에만 저장된다. 저장 값이 없으면 아래 기본값을 쓴다.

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

// 기존 고정 참석자 명단 (앱 초기부터 쓰던 22명) — 강사·전수장학생·전수자는 여기서 빼고 각 묶음으로 올린다
const FIXED_ATTENDEE_NAMES = [
    '한자이', '김재락', '김춘교', '원성원', '황기영',
    '김영미', '윤혜림', '김형곤', '구여필', '노연정',
    '김나혜', '이주영', '이승재', '장동재', '박준영',
    '김소연', '송영숙', '조재석', '송철규', '정유정',
    '이아름', '김민정',
];

// 이름(앞뒤 공백 무시)이 전수장학생 5명 중 하나인지
export const isScholarshipStudent = (name) =>
    SCHOLARSHIP_STUDENTS.includes(String(name ?? '').trim());

// 전수자 2명 — 김영미·윤혜림 (한국어 ㄱㄴㄷ 순)
//   김영미 → '김영미 전수자', 윤혜림 → '윤혜림 전수자' (김소연은 이수자)
export const TRANSFER_STUDENTS = sortKorean(['김영미', '윤혜림']);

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
    ...SCHOLARSHIP_STUDENTS,
    ...GRADUATE_STUDENTS,
    ...TRANSFER_STUDENTS,
];

export const GROUP_CAPTION = '단체';

// ---------------------------------------------------------------------------
// 회원 역할 구분 — 기본값 + 이 기기(localStorage)에서 바꾼 값
// ---------------------------------------------------------------------------

export const ROLE_LISTS_KEY = 'hanjayee_member_roles_v1';

export const ROLE_GROUPS = [
    { key: 'scholarship', label: '전수장학생', caption: '전수장학생' },
    { key: 'graduate', label: '이수자', caption: '이수자' },
    { key: 'transfer', label: '전수자', caption: '전수자' },
];

export const defaultRoleLists = () => ({
    scholarship: [...SCHOLARSHIP_STUDENTS],
    graduate: [...GRADUATE_STUDENTS],
    transfer: [...TRANSFER_STUDENTS],
});

const asNameList = (value) => {
    if (!Array.isArray(value)) return null;
    const names = value
        .map((name) => String(name ?? '').trim())
        .filter((name) => Boolean(name) && !isInstructor(name));
    return sortKorean([...new Set(names)]);
};

// 저장 값 → 역할 3묶음. 같은 이름이 두 묶음에 있으면 앞 묶음(전수장학생 → 이수자 → 전수자)에만 남긴다.
export const normalizeRoleLists = (raw) => {
    const base = defaultRoleLists();
    const out = {};
    ROLE_GROUPS.forEach(({ key }) => {
        const list = raw && typeof raw === 'object' ? asNameList(raw[key]) : null;
        out[key] = list || base[key];
    });
    const seen = new Set();
    ROLE_GROUPS.forEach(({ key }) => {
        out[key] = out[key].filter((name) => {
            if (seen.has(name)) return false;
            seen.add(name);
            return true;
        });
    });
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
        window.localStorage.setItem(ROLE_LISTS_KEY, JSON.stringify(normalizeRoleLists(roleLists)));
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
    const next = {};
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
    const next = { ...lists };
    const target = ROLE_GROUPS.some((group) => group.key === targetKey) ? targetKey : 'graduate';
    next[target] = sortKorean([...next[target], trimmed]);
    return next;
};

// ---------------------------------------------------------------------------
// 한글(HWPX) 사진 캡션
// ---------------------------------------------------------------------------

// 이름 → 역할
//   강사 → 보유자 / 전승교육사
//   역할 묶음에 등록된 회원 → 전수장학생 / 이수자 / 전수자
//   어느 묶음에도 없는 이름(추가 참석자·초대 손님 등) → 빈 문자열 (역할을 붙이지 않는다)
export const getAttendeeRole = (name, roleLists) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return '';
    if (isInstructor(trimmed)) return getInstructorRole(trimmed);
    const lists = roleLists ? normalizeRoleLists(roleLists) : loadRoleLists();
    if (lists.scholarship.includes(trimmed)) return '전수장학생';
    if (lists.transfer.includes(trimmed)) return '전수자';
    if (lists.graduate.includes(trimmed)) return '이수자';
    return '';
};

// '사진 통합' 보고서 캡션 — "{이름} {역할}", 등록되지 않은 이름은 이름만, 단체 사진 → "단체"
export const formatRoleCaption = (name, roleLists) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || trimmed === GROUP_CAPTION) return GROUP_CAPTION;
    const role = getAttendeeRole(trimmed, roleLists);
    return role ? `${trimmed} ${role}` : trimmed;
};

// 한글(HWPX) 2부 · 사진 캡션 (기존 규칙 — 전수장학생만 '전수장학생'을 붙인다)
//   전수장학생 → "{이름} 전수장학생"
//   일반 회원·게스트 → "{이름}" (뒤에 '전수장학생'을 붙이지 않는다)
//   단체 사진(빈 이름) → "단체"
export const formatStudentCaption = (name) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || trimmed === GROUP_CAPTION) return GROUP_CAPTION;
    return isScholarshipStudent(trimmed) ? `${trimmed} 전수장학생` : trimmed;
};
