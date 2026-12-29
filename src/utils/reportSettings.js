// 보고서(한글 .hwpx) 설정 — 브라우저 localStorage 에 기억한다.
//   · part2Title / part3Title : 사진 페이지 제목 (기존 설정 그대로 보관)
//   · submissionDate          : 문서에 찍는 고정 제출 날짜 (YYYY-MM-DD, 기본 '2026-12-22')
//                               접속한 날의 날짜로 바뀌지 않는다 — 설정의 「제출 날짜」에서 바꾼다
//   · commonPlan              : 내년도 전수교육 계획서 ① 연중 교육 개요 입력 (여러 줄 글, 「라벨 : 내용」)
//   · specialEvents           : 기간·월별 특별 일정 [{ id, startMonth, endMonth, content }] — ② 타임라인·③ 특별 일정 표(출력은 시작월 순 정렬)
//                               startMonth === endMonth 이면 '11월', 다르면 '5월 ~ 11월'
//   · organizationName        : 헤더 배지에 보이는 단체명 (저장된 값이 없을 때만 기본 '가곡전수소 · 한자이',
//                               설정에서 비우면 '' → 배지를 숨긴다)
//   · contactEmail            : 「미리보기」의 담당자 이메일 (1차에서는 mailto 안내에만 사용)
// 비워 두면 각 기본값으로 되돌아간다.
//
// [이전 저장 구조 호환] 예전에는 계획서를 월별(1~12월) 구조로 저장했다.
//   · planScheduleText : 공통 일정 한 줄
//   · planDefaultText  : 월별 기본 문구 (여러 줄)
//   · planItems        : 12개월 추가 메모 배열 (빈 문자열이면 없음)
//   → 새 구조에는 이 셋이 없다. 예전 데이터를 읽을 때는 잃지 않도록 안전하게 옮긴다(마이그레이션):
//       commonPlan  = 일정 줄을 반영한 planDefaultText,
//       specialEvents = planItems 에서 «같은 메모가 이어지는 달 구간»을 하나의 특별 일정(시작월~끝월)으로 묶음.
//   예) planItems[3..7] 이 모두 같은 메모 → { startMonth: 4, endMonth: 8, content: 메모 }.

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

// 원본 계획서에 월별로 붙어 있던 추가 메모 (1월~12월, 개인정보 없음) — 예전 저장 구조의 기본값
//   · 예전 양식의 장식용 대시(-- … --)는 계획표(특별 일정 표)에 그대로 찍히면 어수선해서 걷어 냈다.
export const DEFAULT_PLAN_NOTES = [
    '',
    '',
    '',
    '대전무형유산 공개행사 5월 예정',
    '대전무형유산 공개행사 5월 예정',
    '대전무형유산 공개행사 5월 예정',
    '대전무형유산 공개행사 5월 예정',
    '대전무형유산 공개행사 5월 예정',
    '',
    '(이수자, 전수자 모두 참여 넷째주 토요일 계획)',
    '한자이 정가연구원 정기공연 11월 예정',
    '한자이 정가연구원 정기공연 11월 예정',
];

// 예전(안 A) 계획표 맨 위 행의 기간 문구 — 지금은 쓰지 않지만 저장 값 호환용으로 남겨 둔다
export const PLAN_COMMON_PERIOD_LABEL = '연중 (1~12월)';

// 「라벨 : 내용」 형식이 아닌 자유 문장을 쓸 때 개요표에 놓는 라벨
export const PLAN_COMMON_FALLBACK_LABEL = '연중 공통 계획';

// 타임라인 첫 행(상시)의 항목 이름
export const PLAN_ANNUAL_ROW_LABEL = '정기 전수교육 (상시)';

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

// 예전 구조의 기본값에서 «연중 공통» 문구를 만든다 (일정 줄 반영)
const DEFAULT_PLAN_COMMON = applyScheduleLine(DEFAULT_PLAN_TEXT, DEFAULT_PLAN_SCHEDULE);

const clampMonth = (value, fallback = 1) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    const month = Math.trunc(n);
    if (month < 1) return 1;
    if (month > 12) return 12;
    return month;
};

/** 계획표 기간 문구 — 단일 월이면 '11월', 기간이면 '5월 ~ 11월' */
export const formatPlanPeriod = (startMonth, endMonth) => {
    let start = clampMonth(startMonth, 1);
    let end = clampMonth(endMonth, start);
    if (end < start) [start, end] = [end, start];
    return start === end ? `${start}월` : `${start}월 ~ ${end}월`;
};

let specialEventSeq = 0;
/** 새 특별 일정 행 — 기간 1월(단일 월), 내용 빈 문자열 */
export const createSpecialEvent = (patch = {}) => {
    specialEventSeq += 1;
    const startMonth = clampMonth(patch.startMonth, 1);
    const endMonth = clampMonth(patch.endMonth, startMonth);
    return {
        id: `sp-${Date.now().toString(36)}-${specialEventSeq.toString(36)}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
        startMonth,
        endMonth: endMonth < startMonth ? startMonth : endMonth,
        content: '',
        ...patch,
    };
};

// 예전 방식(월별 메모 12칸) → 특별 일정 목록. 같은 메모가 이어지는 달은 하나의 기간으로 묶는다.
const specialEventsFromNotes = (notes, idPrefix = 'sp-legacy') => {
    const events = [];
    let seq = 0;
    let i = 0;
    while (i < 12) {
        const note = String(notes[i] || '').trim();
        if (!note) {
            i += 1;
            continue;
        }
        let j = i;
        while (j + 1 < 12 && String(notes[j + 1] || '').trim() === note) j += 1;
        seq += 1;
        events.push({ id: `${idPrefix}-${seq}`, startMonth: i + 1, endMonth: j + 1, content: note });
        i = j + 1;
    }
    return events;
};

export const DEFAULT_PLAN_EVENTS = specialEventsFromNotes(DEFAULT_PLAN_NOTES);

export const DEFAULT_REPORT_SETTINGS = {
    part2Title: DEFAULT_PART2_TITLE,
    part3Title: DEFAULT_PART3_TITLE,
    submissionDate: DEFAULT_SUBMISSION_DATE,
    commonPlan: DEFAULT_PLAN_COMMON,
    specialEvents: DEFAULT_PLAN_EVENTS,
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

// 월별 추가 메모를 읽는다 — 예전 저장 구조(planItems) 호환용
const asPlanItems = (value) => {
    if (!Array.isArray(value)) return [...DEFAULT_PLAN_NOTES];
    return Array.from({ length: 12 }, (_, i) => asText(value[i], ''));
};

// 예전 저장 구조에서 «연중 공통» 문구를 만든다
const legacyCommonPlan = (raw) => {
    const schedule = asText(raw && raw.planScheduleText, DEFAULT_PLAN_SCHEDULE).trim() || DEFAULT_PLAN_SCHEDULE;
    const text = asText(raw && raw.planDefaultText, DEFAULT_PLAN_TEXT).trim() || DEFAULT_PLAN_TEXT;
    return applyScheduleLine(text, schedule);
};

// 새 구조의 특별 일정 배열을 정리한다 — 월은 1~12 로 자르고, 시작월 > 끝월이면 바꿔 둔다
const asSpecialEvents = (value) => {
    if (!Array.isArray(value)) return [];
    const usedIds = new Set();
    return value.map((item, index) => {
        const src = item && typeof item === 'object' ? item : {};
        let start = clampMonth(src.startMonth, 1);
        let end = clampMonth(src.endMonth, start);
        if (end < start) [start, end] = [end, start];
        let id = typeof src.id === 'string' && src.id.trim() ? src.id.trim() : `sp-${index + 1}`;
        if (usedIds.has(id)) {
            let n = 2;
            while (usedIds.has(`${id}-${n}`)) n += 1;
            id = `${id}-${n}`;
        }
        usedIds.add(id);
        return {
            id,
            startMonth: start,
            endMonth: end,
            content: typeof src.content === 'string' ? src.content : '',
        };
    });
};

export const normalizeReportSettings = (raw) => {
    const src = raw && typeof raw === 'object' ? raw : null;
    // 새 구조(commonPlan 또는 specialEvents 가 있는 경우)인지 — 아니면 예전 월별 구조로 읽는다
    const hasNewPlanShape = !!src && (typeof src.commonPlan === 'string' || Array.isArray(src.specialEvents));
    const commonPlan = hasNewPlanShape && typeof src.commonPlan === 'string' ? src.commonPlan : legacyCommonPlan(src);
    let specialEvents;
    if (hasNewPlanShape) {
        specialEvents = Array.isArray(src.specialEvents) ? asSpecialEvents(src.specialEvents) : [];
    } else if (src && Array.isArray(src.planItems)) {
        specialEvents = specialEventsFromNotes(asPlanItems(src.planItems));
    } else {
        specialEvents = DEFAULT_PLAN_EVENTS.map((event) => ({ ...event }));
    }
    return {
        part2Title: asText(src && src.part2Title, DEFAULT_PART2_TITLE),
        part3Title: asText(src && src.part3Title, DEFAULT_PART3_TITLE),
        submissionDate: asSubmissionDate(src && src.submissionDate),
        commonPlan,
        specialEvents,
        organizationName: asText(src && src.organizationName, DEFAULT_ORGANIZATION_NAME),
        contactEmail: asText(src && src.contactEmail, DEFAULT_CONTACT_EMAIL),
    };
};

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
                commonPlan: normalized.commonPlan,
                specialEvents: normalized.specialEvents.map((event) => ({
                    id: event.id,
                    startMonth: event.startMonth,
                    endMonth: event.endMonth,
                    content: event.content,
                })),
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

// 특별 일정의 월 범위 — 1~12 로 자르고 시작월 ≤ 끝월로 맞춘다
const eventRange = (event) => {
    let start = clampMonth(event && event.startMonth, 1);
    let end = clampMonth(event && event.endMonth, start);
    if (end < start) [start, end] = [end, start];
    return [start, end];
};

/** 특별 일정을 출력용으로 정렬한다 — 시작월 오름차순 → 끝월 오름차순 (같으면 입력 순 그대로).
 *  미리보기(PDF·인쇄)와 .hwpx 가 같은 순서를 쓰도록 여기서 한 번만 정한다. */
export const sortSpecialEvents = (specialEvents) =>
    (Array.isArray(specialEvents) ? specialEvents : [])
        .map((event, index) => ({ event, index }))
        .filter(({ event }) => event && typeof event === 'object')
        .sort((a, b) => {
            const [as, ae] = eventRange(a.event);
            const [bs, be] = eventRange(b.event);
            return as - bs || ae - be || a.index - b.index;
        })
        .map(({ event }) => event);

// 「라벨 : 내용」 줄 하나 — 라벨은 한글·영문·괄호·공백 1~14자(숫자는 시각 '14:00' 같은 문장을 라벨로 잘못 잡지 않게 제외)
const PLAN_SECTION_LABEL_RE = /^([가-힣A-Za-z()[\]·\s]{1,14}?)\s*[:：]\s*(.*)$/;

// 개요표 한 줄 내용 — 앞뒤 공백을 걷고, 줄 끝에 붙은 쉼표(원본 양식의 구분 쉼표)는 뗀다
const cleanPlanItem = (value) =>
    String(value ?? '')
        .replace(/\u00a0/g, ' ')
        .trim()
        .replace(/[,，、]\s*$/, '')
        .trim();

/**
 * 연중 공통 계획(commonPlan)을 개요표의 항목 [{ id, label, items, lines }] 으로 나눈다.
 *   · 「라벨 : 내용」 줄을 항목으로 삼고, 라벨이 없는 다음 줄(원본 양식의 스페이스 들여쓰기 줄)은
 *     앞 항목의 내용 줄로 이어 붙인다 — 선행 스페이스를 걷어 내니 표 안에서 절대 삐뚤빼뚤하지 않다.
 *   · 항목에 내용 줄이 2개 이상이면 표에서 줄마다 「• 」 글머리표를 붙인 lines 를 만든다.
 *   · 「라벨 : 내용」 형식이 하나도 없는 자유 문장이면 「연중 공통 계획」 1항목으로 안전하게 폴백한다.
 */
export const parseCommonPlanSections = (commonPlan) => {
    const lines = String(commonPlan ?? '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.replace(/\u00a0/g, ' ').trim())
        .filter(Boolean);
    if (lines.length === 0) return [];

    const hasLabel = lines.some((line) => {
        const m = PLAN_SECTION_LABEL_RE.exec(line);
        return !!(m && m[1].trim());
    });
    if (!hasLabel) {
        return [{ id: 'common-0', label: PLAN_COMMON_FALLBACK_LABEL, items: [...lines], lines: [...lines] }];
    }

    const sections = [];
    lines.forEach((line) => {
        const m = PLAN_SECTION_LABEL_RE.exec(line);
        if (m && m[1].trim()) {
            const section = {
                id: `common-${sections.length + 1}`,
                label: m[1].trim().replace(/\s+/g, ' '),
                items: [],
            };
            const rest = cleanPlanItem(m[2]);
            if (rest) section.items.push(rest);
            sections.push(section);
            return;
        }
        const item = cleanPlanItem(line);
        if (sections.length === 0) {
            sections.push({ id: `common-${sections.length + 1}`, label: PLAN_COMMON_FALLBACK_LABEL, items: [] });
        }
        if (item) sections[sections.length - 1].items.push(item);
    });

    return sections.map((section) => {
        const { items } = section;
        const displayLines =
            items.length === 0 ? [''] : items.length === 1 ? [items[0]] : items.map((item) => `• ${item}`);
        return { ...section, lines: displayLines };
    });
};

/**
 * ③ 주요 행사 및 특별 일정 표의 행 — 정렬된 specialEvents(내용이 있는 것만).
 *   · 기간 '5월 ~ 11월' 또는 '11월' | 내용 content
 */
export const buildPlanRows = ({ specialEvents } = {}) => {
    const rows = [];
    sortSpecialEvents(specialEvents).forEach((event, index) => {
        const content = String(event.content || '').trim();
        if (!content) return;
        const [start, end] = eventRange(event);
        rows.push({
            id: event.id || `sp-${index + 1}`,
            kind: 'special',
            period: formatPlanPeriod(start, end),
            content,
            startMonth: start,
            endMonth: end,
        });
    });
    return rows;
};

/**
 * ② 연간 타임라인 표의 행 — 첫 행은 1~12월을 모두 채우는 「정기 전수교육 (상시)」,
 * 그 아래는 정렬된 특별 일정(시작월~끝월 칸만 강조).
 */
export const buildTimelineRows = ({ specialEvents } = {}) => {
    const rows = [
        {
            id: 'annual',
            kind: 'common',
            group: '정기',
            label: PLAN_ANNUAL_ROW_LABEL,
            startMonth: 1,
            endMonth: 12,
        },
    ];
    sortSpecialEvents(specialEvents).forEach((event, index) => {
        const content = String(event.content || '').trim();
        if (!content) return;
        const [start, end] = eventRange(event);
        rows.push({
            id: event.id || `tl-${index + 1}`,
            kind: 'special',
            group: '특별',
            label: content,
            startMonth: start,
            endMonth: end,
        });
    });
    return rows;
};

/** 내년도 전수교육 계획서 — 1안: 개요표(sections) + 연간 타임라인(timelineRows) + 특별 일정 표(rows)**/
export const resolvePlanSettings = (settings) => {
    const normalized = normalizeReportSettings(settings);
    const commonPlan = normalized.commonPlan;
    // 출력(미리보기·PDF·.hwpx)은 항상 시작월 오름차순 → 끝월 오름차순
    const specialEvents = sortSpecialEvents(normalized.specialEvents);
    const sections = parseCommonPlanSections(commonPlan);
    const timelineRows = buildTimelineRows({ specialEvents });
    const rows = buildPlanRows({ specialEvents });
    return { commonPlan, specialEvents, sections, timelineRows, rows };
};
