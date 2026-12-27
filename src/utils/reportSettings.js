// 보고서(한글 .hwpx) 설정 — 브라우저 localStorage 에 기억한다.
//   · part2Title / part3Title : 사진 페이지 제목 (기존 설정 그대로 보관)
//   · submissionDate          : 문서에 찍는 고정 제출 날짜 (YYYY-MM-DD, 기본 '2026-12-22')
//                               접속한 날의 날짜로 바뀌지 않는다 — 설정의 「제출 날짜」에서 바꾼다
//   · planScheduleText        : 내년도 전수교육 계획서 공통 일정 (한 줄)
//   · planDefaultText         : 계획서 월별 기본 문구 (여러 줄)
//   · planItems               : 12개월 추가 메모 (빈 문자열이면 없음)
//   · organizationName        : 헤더 배지에 보이는 단체명 (저장된 값이 없을 때만 기본 '가곡전수소 · 한자이',
//                               설정에서 비우면 '' → 배지를 숨긴다)
//   · contactEmail            : 「미리보기」의 담당자 이메일 (1차에서는 mailto 안내에만 사용)
// 비워 두면 각 기본값으로 되돌아간다.

export const REPORT_SETTINGS_KEY = 'hanjayee_report_settings';
export const DEFAULT_ORGANIZATION_NAME = '가곡전수소 · 한자이';
export const DEFAULT_CONTACT_EMAIL = '';
export const DEFAULT_PART2_TITLE = '전수장학생 사진';
export const DEFAULT_PART3_TITLE = '전승사진';
export const DEFAULT_SUBMISSION_DATE = '2026-12-22';

export const DEFAULT_PLAN_SCHEDULE = '매주 목요일 오후 2시~4시 이수자 및 전수자 개별교육';

// 원본 「2027년 전수교육 계획서」의 1~12월 일반 문구 (개인정보 없음)
export const DEFAULT_PLAN_TEXT = [
    '교육대상자 : 이수자, 장학전수자, 전수자, 일반회원',
    `교육일정 : ${DEFAULT_PLAN_SCHEDULE}`,
    '           마지막주 토요일 이수자 및 전수자 전체교육 및 연습',
    '교육장소 : 한자이 가곡전수소(개별교육),',
    '           대전무형문화재 전수회관(전체교육)',
    '교육지도자 : 보유자 및 전승교육사',
].join('\n');

// 원본 계획서에 월별로 붙어 있던 추가 메모 (1월~12월, 개인정보 없음)
export const DEFAULT_PLAN_NOTES = [
    '',
    '',
    '',
    '-- 대전무형유산 공개행사 5월 예정 --',
    '-- 대전무형유산 공개행사 5월 예정 --',
    '-- 대전무형유산 공개행사 5월 예정 --',
    '-- 대전무형유산 공개행사 5월 예정 --',
    '-- 대전무형유산 공개행사 5월 예정 --',
    '',
    '(이수자, 전수자 모두 참여 넷째주 토요일 계획)',
    '---한자이 정가연구원 정기공연 11월 예정---',
    '---한자이 정가연구원 정기공연 11월 예정---',
];

export const DEFAULT_REPORT_SETTINGS = {
    part2Title: DEFAULT_PART2_TITLE,
    part3Title: DEFAULT_PART3_TITLE,
    submissionDate: DEFAULT_SUBMISSION_DATE,
    planScheduleText: DEFAULT_PLAN_SCHEDULE,
    planDefaultText: DEFAULT_PLAN_TEXT,
    planItems: DEFAULT_PLAN_NOTES,
    organizationName: DEFAULT_ORGANIZATION_NAME,
    contactEmail: DEFAULT_CONTACT_EMAIL,
};

// 간단한 이메일 형식 확인 — 틀리면 입력칸에 안내만 띄운다(저장은 그대로).
export const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());

const asText = (value, fallback) => (typeof value === 'string' ? value : fallback);

// 'YYYY-MM-DD' 형식이고 실제 존재하는 날짜인지
const SUBMISSION_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const asSubmissionDate = (value) => {
    if (typeof value !== 'string') return DEFAULT_SUBMISSION_DATE;
    const m = SUBMISSION_DATE_RE.exec(value.trim());
    if (!m) return DEFAULT_SUBMISSION_DATE;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const probe = new Date(y, mo - 1, d);
    if (probe.getFullYear() !== y || probe.getMonth() !== mo - 1 || probe.getDate() !== d) {
        return DEFAULT_SUBMISSION_DATE;
    }
    return `${m[1]}-${m[2]}-${m[3]}`;
};

/** 설정의 제출 날짜('YYYY-MM-DD')를 그날 자정의 Date 로 — 없거나 잘못되면 기본 2026-12-22 */
export const resolveSubmissionDate = (settings) => {
    const raw = settings && typeof settings === 'object' ? settings.submissionDate : settings;
    const [y, m, d] = asSubmissionDate(raw).split('-').map(Number);
    return new Date(y, m - 1, d);
};

/** 설정의 제출 날짜를 'YYYY년 M월 D일' 로 — 설정 화면 안내용 */
export const formatSubmissionDate = (settings) => {
    const date = resolveSubmissionDate(settings);
    return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`;
};

const asPlanItems = (value) => {
    if (!Array.isArray(value)) return [...DEFAULT_PLAN_NOTES];
    return Array.from({ length: 12 }, (_, i) => asText(value[i], ''));
};

export const normalizeReportSettings = (raw) => ({
    part2Title: asText(raw && raw.part2Title, DEFAULT_PART2_TITLE),
    part3Title: asText(raw && raw.part3Title, DEFAULT_PART3_TITLE),
    submissionDate: asSubmissionDate(raw && raw.submissionDate),
    planScheduleText: asText(raw && raw.planScheduleText, DEFAULT_PLAN_SCHEDULE),
    planDefaultText: asText(raw && raw.planDefaultText, DEFAULT_PLAN_TEXT),
    planItems: asPlanItems(raw && raw.planItems),
    organizationName: asText(raw && raw.organizationName, DEFAULT_ORGANIZATION_NAME),
    contactEmail: asText(raw && raw.contactEmail, DEFAULT_CONTACT_EMAIL),
});

export const loadReportSettings = () => {
    try {
        const raw = window.localStorage.getItem(REPORT_SETTINGS_KEY);
        if (!raw) return normalizeReportSettings(null);
        return normalizeReportSettings(JSON.parse(raw));
    } catch {
        return normalizeReportSettings(null);
    }
};

export const saveReportSettings = (settings) => {
    try {
        const normalized = normalizeReportSettings(settings);
        window.localStorage.setItem(
            REPORT_SETTINGS_KEY,
            JSON.stringify({
                part2Title: normalized.part2Title.trim(),
                part3Title: normalized.part3Title.trim(),
                submissionDate: normalized.submissionDate,
                planScheduleText: normalized.planScheduleText.trim(),
                planDefaultText: normalized.planDefaultText.trim(),
                planItems: normalized.planItems,
                organizationName: normalized.organizationName.trim(),
                contactEmail: normalized.contactEmail.trim(),
            })
        );
    } catch {
        // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서도 앱은 그대로 동작한다
    }
};

/** 헤더 배지에 보여 줄 단체명 — 저장된 값이 없으면(undefined) 기본값, 설정에서 비워 둔 '' 이면 빈 문자열(배지 숨김) */
export const resolveOrganizationName = (settings) => {
    if (!settings || typeof settings.organizationName !== 'string') return DEFAULT_ORGANIZATION_NAME;
    return settings.organizationName.trim();
};

/** 「미리보기」에 쓸 담당자 이메일 — 비어 있으면 '' */
export const resolveContactEmail = (settings) => {
    const value = settings && typeof settings.contactEmail === 'string' ? settings.contactEmail.trim() : '';
    return value;
};

/** 문서에 실제로 찍을 사진 페이지 제목 — 빈칸이면 기본값 */
export const resolvePartTitles = (settings) => {
    const normalized = normalizeReportSettings(settings);
    return {
        part2Title: normalized.part2Title.trim() || DEFAULT_PART2_TITLE,
        part3Title: normalized.part3Title.trim() || DEFAULT_PART3_TITLE,
    };
};

// 기본 문구 안의 '교육일정 : …' 줄을 공통 일정으로 바꾼다. 그 줄이 없으면 일정 줄을 끼워 넣는다.
const applyScheduleLine = (text, schedule) => {
    const lines = String(text).split('\n');
    const idx = lines.findIndex((line) => /^\s*교육일정\s*:/.test(line));
    if (idx >= 0) {
        lines[idx] = `교육일정 : ${schedule}`;
        return lines.join('\n');
    }
    if (String(text).includes(schedule)) return String(text);
    if (lines.length === 0) return `교육일정 : ${schedule}`;
    return [lines[0], `교육일정 : ${schedule}`, ...lines.slice(1)].join('\n');
};

/** 내년도 계획서 문구 — 12개월(1월~12월) 월별 세부계획 글 */
export const resolvePlanSettings = (settings) => {
    const normalized = normalizeReportSettings(settings);
    const schedule = normalized.planScheduleText.trim() || DEFAULT_PLAN_SCHEDULE;
    const baseText = applyScheduleLine(normalized.planDefaultText.trim() || DEFAULT_PLAN_TEXT, schedule);
    const notes = asPlanItems(normalized.planItems);
    const months = Array.from({ length: 12 }, (_, i) => {
        const note = notes[i].trim();
        return note ? `${baseText}\n${note}` : baseText;
    });
    return { schedule, baseText, notes, months };
};
