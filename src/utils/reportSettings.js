// 보고서(한글 .hwpx) 2부·3부 제목 설정 — 브라우저 localStorage 에 기억한다.
// 비워 두면 각 부의 기본 제목으로 되돌아간다.

export const REPORT_SETTINGS_KEY = 'hanjayee_report_settings';
export const DEFAULT_PART2_TITLE = '전수장학생 사진';
export const DEFAULT_PART3_TITLE = '전승사진';

export const DEFAULT_REPORT_SETTINGS = {
    part2Title: DEFAULT_PART2_TITLE,
    part3Title: DEFAULT_PART3_TITLE,
};

const asText = (value, fallback) => (typeof value === 'string' ? value : fallback);

export const normalizeReportSettings = (raw) => ({
    part2Title: asText(raw && raw.part2Title, DEFAULT_PART2_TITLE),
    part3Title: asText(raw && raw.part3Title, DEFAULT_PART3_TITLE),
});

export const loadReportSettings = () => {
    try {
        const raw = window.localStorage.getItem(REPORT_SETTINGS_KEY);
        if (!raw) return { ...DEFAULT_REPORT_SETTINGS };
        return normalizeReportSettings(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_REPORT_SETTINGS };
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
            })
        );
    } catch {
        // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서도 앱은 그대로 동작한다
    }
};

/** 문서에 실제로 찍을 제목 — 빈칸이면 기본값 */
export const resolvePartTitles = (settings) => {
    const normalized = normalizeReportSettings(settings);
    return {
        part2Title: normalized.part2Title.trim() || DEFAULT_PART2_TITLE,
        part3Title: normalized.part3Title.trim() || DEFAULT_PART3_TITLE,
    };
};
