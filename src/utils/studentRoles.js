// 참석자 구분 — 강사(한자이·김재락) / 전수장학생(상단 5명) / 일반 회원(나머지 고정 참석자) / 추가 참석자·게스트
// 이름 표기는 정확히 '김형곤'·'원성원'·'송철규'·'구여필'·'황기영'을 쓴다.
// (받아쓰기·자동완성으로 '김형근'·'원성은'처럼 잘못 적지 않도록 주의)

// 강사 2명 — 한자이(무형유산 보유자) · 김재락(전승교육사). 일반 회원이 아니라 강사 묶음에 둔다.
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

// 기존 고정 참석자 명단 (앱 초기부터 쓰던 22명) — 강사·전수장학생은 여기서 빼고 각 묶음으로 올린다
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

// 일반 회원 — 고정 참석자 중 강사·전수장학생을 뺀 나머지(15명), 한국어 ㄱㄴㄷ 순
export const REGULAR_MEMBERS = sortKorean(
    FIXED_ATTENDEE_NAMES.filter((name) => !isScholarshipStudent(name) && !isInstructor(name))
);

// 하위 호환용 전체 고정 참석자 명단 (강사 → 전수장학생 → 일반 회원 순)
export const FIXED_ATTENDEES = [...INSTRUCTOR_NAMES, ...SCHOLARSHIP_STUDENTS, ...REGULAR_MEMBERS];

export const GROUP_CAPTION = '단체';

// 한글(HWPX) 2부 · 사진 캡션
//   전수장학생 → "{이름} 전수장학생"
//   일반 회원·게스트 → "{이름}" (뒤에 '전수장학생'을 붙이지 않는다)
//   단체 사진(빈 이름) → "단체"
export const formatStudentCaption = (name) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || trimmed === GROUP_CAPTION) return GROUP_CAPTION;
    return isScholarshipStudent(trimmed) ? `${trimmed} 전수장학생` : trimmed;
};
