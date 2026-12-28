// 전승사진 자동 인식 도우미 — 사진 통합 탭에서 바로 추가한 전승사진의
//  ① 날짜 추출 (우선순위: EXIF 촬영일 → 파일명 날짜 → 파일 수정일 → 오늘)
//  ② 파일명에서 명단의 이름 감지(긴 이름 우선, macOS NFD 한글도 NFC 로 맞춰 매칭)
//     → 그 날짜에 유효한 역할(시행일별 역할 이력 재사용)로 캡션 자동 완성
//  ③ 사진 날짜가 강습 일정(캘린더)에 없는지 판정 + 캘린더에 추가할 확인 폼 기본값
//
// 이 파일은 브라우저(DOM)에 기대지 않는 순수 함수만 둔다 — 단위 테스트 대상.

import {
    DEFAULT_INSTRUCTOR_NAMES,
    INSTRUCTOR_NAMES,
    getRoleForDate,
    loadRoleLists,
    normalizeRoleDate,
    normalizeRoleLists,
} from './studentRoles.js';
import { normalizePhotoDateKey } from './photoSheetEntries.js';

// ───────────────────────── 날짜 출처 ─────────────────────────

export const DATE_SOURCE = {
    EXIF: 'exif',
    FILENAME: 'filename',
    LAST_MODIFIED: 'lastModified',
    DEFAULT: 'default',
};

// 사진 카드의 작은 출처 배지 — 예: EXIF / 파일명 / 수정일
export const DATE_SOURCE_LABELS = {
    exif: 'EXIF',
    filename: '파일명',
    lastModified: '수정일',
    default: '오늘',
};

export const dateSourceLabel = (source) => DATE_SOURCE_LABELS[source] || '';

// 설정 화면 배지 문구 (기존 「촬영일 없음(수정일 사용)」 자리)
export const dateSourceBadgeText = (source) => {
    if (source === 'exif') return 'EXIF 촬영일';
    if (source === 'filename') return '파일명 날짜';
    if (source === 'default') return '오늘 날짜 사용';
    return '촬영일 없음(수정일 사용)';
};

// ───────────────────────── 날짜 기본값 ─────────────────────────

const pad2 = (n) => String(n).padStart(2, '0');

// 합리적 유효 날짜 범위 — 사진 촬영일로 받아들일 수 있는 연도
export const MIN_PHOTO_YEAR = 1990;
export const MAX_PHOTO_YEAR = 2100;

export const isValidYmd = (year, month, day) => {
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
    if (y < MIN_PHOTO_YEAR || y > MAX_PHOTO_YEAR) return false;
    if (m < 1 || m > 12) return false;
    if (d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const ymdKey = (y, m, d) => `${y}-${pad2(Number(m))}-${pad2(Number(d))}`;

/** Date → 로컬 날짜 키 'YYYY-MM-DD' */
export const toLocalDateKey = (date) => {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    const d = date.getDate();
    if (!isValidYmd(y, m, d)) return '';
    return ymdKey(y, m, d);
};

// macOS(NFD) 파일명의 한글 자모 분해를 윈도우·리눅스와 같은 NFC 로 맞춘다
export const normalizeTextNFC = (value) => String(value ?? '').normalize('NFC').trim();

/** 확장자를 뗀 파일 이름 (NFC 정규화) */
export const stripFileExtension = (fileName) =>
    normalizeTextNFC(fileName).replace(/\.[^./\\]+$/, '');

/** 파일 이름 → 기본 캡션. 확장자 제거 → '_'를 공백으로 → 연속 공백 정리 → trim */
export const captionFromFileName = (fileName) => {
    const caption = stripFileExtension(fileName).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return caption || '사진';
};

// ───────────────────────── ① EXIF (JPEG APP1/TIFF 직접 파서) ─────────────────────────

const EXIF_DATE_TIME = 0x0132;
const EXIF_IFD_POINTER = 0x8769;
const EXIF_DATE_TIME_ORIGINAL = 0x9003;
const EXIF_DATE_TIME_DIGITIZED = 0x9004;
const TYPE_ASCII = 2;

const toUint8 = (input) => {
    if (!input) return null;
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    return null;
};

// '2026:03:12 10:20:30' · '2026-03-12' · Date → 'YYYY-MM-DD' (유효 범위만)
const exifDateValueToKey = (value) => {
    if (value instanceof Date) return toLocalDateKey(value);
    const m = /^\s*(\d{4})[-:./](\d{1,2})[-:./](\d{1,2})/.exec(String(value ?? ''));
    if (!m) return '';
    return isValidYmd(m[1], m[2], m[3]) ? ymdKey(m[1], m[2], m[3]) : '';
};

const parseTiffDate = (bytes, tiffStart, tiffEnd) => {
    if (tiffEnd - tiffStart < 8) return '';
    const b0 = bytes[tiffStart];
    const b1 = bytes[tiffStart + 1];
    let little;
    if (b0 === 0x49 && b1 === 0x49) little = true;
    else if (b0 === 0x4d && b1 === 0x4d) little = false;
    else return '';

    const inRange = (offset, len = 1) => offset >= tiffStart && offset + len <= tiffEnd;
    const u16 = (offset) =>
        little ? bytes[offset] | (bytes[offset + 1] << 8) : (bytes[offset] << 8) | bytes[offset + 1];
    const u32 = (offset) =>
        little
            ? (bytes[offset] |
                  (bytes[offset + 1] << 8) |
                  (bytes[offset + 2] << 16) |
                  (bytes[offset + 3] << 24)) >>>
              0
            : ((bytes[offset] << 24) |
                  (bytes[offset + 1] << 16) |
                  (bytes[offset + 2] << 8) |
                  bytes[offset + 3]) >>>
              0;

    if (!inRange(tiffStart + 2, 2) || u16(tiffStart + 2) !== 42) return '';
    if (!inRange(tiffStart + 4, 4)) return '';
    const ifd0Offset = u32(tiffStart + 4);

    const readIfd = (relativeOffset) => {
        const entries = [];
        if (!Number.isFinite(relativeOffset)) return entries;
        const base = tiffStart + relativeOffset;
        if (!inRange(base, 2)) return entries;
        const count = u16(base);
        if (count > 512) return entries;
        for (let i = 0; i < count; i += 1) {
            const entryPos = base + 2 + i * 12;
            if (!inRange(entryPos, 12)) break;
            entries.push({
                tag: u16(entryPos),
                type: u16(entryPos + 2),
                count: u32(entryPos + 4),
                valuePos: entryPos + 8,
            });
        }
        return entries;
    };

    const asciiValue = (entry) => {
        const len = entry.count;
        if (!len || len > 64) return '';
        const dataPos = len <= 4 ? entry.valuePos : tiffStart + u32(entry.valuePos);
        if (!inRange(dataPos, len)) return '';
        let out = '';
        for (let i = 0; i < len; i += 1) {
            const c = bytes[dataPos + i];
            if (c === 0) break;
            out += String.fromCharCode(c);
        }
        return out;
    };

    let dateTime = '';
    let exifPointer = null;
    readIfd(ifd0Offset).forEach((entry) => {
        if (entry.tag === EXIF_DATE_TIME && entry.type === TYPE_ASCII) dateTime = asciiValue(entry);
        if (entry.tag === EXIF_IFD_POINTER) exifPointer = u32(entry.valuePos);
    });

    let dateTimeOriginal = '';
    let dateTimeDigitized = '';
    if (exifPointer !== null) {
        readIfd(exifPointer).forEach((entry) => {
            if (entry.tag === EXIF_DATE_TIME_ORIGINAL && entry.type === TYPE_ASCII) {
                dateTimeOriginal = asciiValue(entry);
            }
            if (entry.tag === EXIF_DATE_TIME_DIGITIZED && entry.type === TYPE_ASCII) {
                dateTimeDigitized = asciiValue(entry);
            }
        });
    }

    // 우선순위: 촬영일(DateTimeOriginal) → 디지털화일(DateTimeDigitized) → 수정일(DateTime)
    return (
        exifDateValueToKey(dateTimeOriginal) ||
        exifDateValueToKey(dateTimeDigitized) ||
        exifDateValueToKey(dateTime)
    );
};

/**
 * JPEG 바이트에서 EXIF 촬영일(YYYY-MM-DD)을 읽는다. 없거나 잘못되면 ''.
 * 의존성 없는 최소 파서 — APP1(Exif\0\0) → TIFF(IFD0·ExifIFD) → DateTimeOriginal/DateTimeDigitized/DateTime.
 * @param {Uint8Array|ArrayBuffer} input
 * @returns {string} 'YYYY-MM-DD' 또는 ''
 */
export const parseExifDateFromJpeg = (input) => {
    const bytes = toUint8(input);
    if (!bytes || bytes.length < 4) return '';
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return '';

    let offset = 2;
    while (offset + 2 <= bytes.length) {
        if (bytes[offset] !== 0xff) break;
        let markerPos = offset + 1;
        while (markerPos < bytes.length && bytes[markerPos] === 0xff) markerPos += 1;
        if (markerPos >= bytes.length) break;
        const marker = bytes[markerPos];
        offset = markerPos + 1;

        // SOI·TEM·RSTn — 길이 없는 마커
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        // EOI·SOS(영상 데이터 시작) — EXIF 는 그 앞에 있다
        if (marker === 0xd9 || marker === 0xda) break;
        if (offset + 2 > bytes.length) break;

        const segLen = (bytes[offset] << 8) | bytes[offset + 1];
        if (segLen < 2) break;
        const segEnd = offset + segLen;
        if (segEnd > bytes.length) break;

        if (marker === 0xe1) {
            const s = offset + 2;
            const isExif =
                segEnd - s >= 6 &&
                bytes[s] === 0x45 && // E
                bytes[s + 1] === 0x78 && // x
                bytes[s + 2] === 0x69 && // i
                bytes[s + 3] === 0x66 && // f
                bytes[s + 4] === 0x00 &&
                bytes[s + 5] === 0x00;
            if (isExif) {
                const key = parseTiffDate(bytes, s + 6, segEnd);
                if (key) return key;
            }
        }
        offset = segEnd;
    }
    return '';
};

// ───────────────────────── ② 파일명 날짜 패턴 ─────────────────────────

// 정규식 앞뒤가 숫자가 아닌 후보만 받는다 (lookbehind 미사용 — 구형 사파리 호환)
const collectDateCandidates = (text, regex, convert) => {
    const out = [];
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
        if (match[0].length === 0) {
            regex.lastIndex += 1;
            continue;
        }
        const start = match.index;
        const end = start + match[0].length;
        if (start > 0 && /\d/.test(text[start - 1])) continue;
        if (end < text.length && /\d/.test(text[end])) continue;
        const date = convert(match);
        if (date) out.push({ index: start, date });
    }
    return out.sort((a, b) => a.index - b.index);
};

const twoDigitYear = (yy) => {
    const n = Number(yy);
    return n >= 90 ? 1900 + n : 2000 + n;
};

/**
 * 파일 이름에서 날짜(YYYY-MM-DD)를 찾는다.
 *   2026-03-12 · 2026_03_12 · 2026.03.12 · 2026-3-2 · 20260312 · 260312
 * 유효 범위(1990~2100, 월 1~12, 실제 달력 날짜)를 통과한 첫 후보를 돌려준다.
 */
export const extractDateFromFileName = (fileName) => {
    const base = stripFileExtension(fileName);
    if (!base) return '';

    // ① 구분자가 있는 4자리 연도 — 2026-03-12 / 2026_3_5 / 2026.12.31
    const withSeparator = collectDateCandidates(
        base,
        /(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})/g,
        (m) => (isValidYmd(m[1], m[2], m[3]) ? ymdKey(m[1], m[2], m[3]) : '')
    );
    if (withSeparator.length > 0) return withSeparator[0].date;

    // ② 8자리 — 20260312
    const eightDigits = collectDateCandidates(
        base,
        /(\d{4})(\d{2})(\d{2})/g,
        (m) => (isValidYmd(m[1], m[2], m[3]) ? ymdKey(m[1], m[2], m[3]) : '')
    );
    if (eightDigits.length > 0) return eightDigits[0].date;

    // ③ 6자리 — 260312 → 2026-03-12 (앞 2자리 90~99 는 1990년대)
    const sixDigits = collectDateCandidates(base, /(\d{2})(\d{2})(\d{2})/g, (m) => {
        const year = twoDigitYear(m[1]);
        return isValidYmd(year, m[2], m[3]) ? ymdKey(year, m[2], m[3]) : '';
    });
    if (sixDigits.length > 0) return sixDigits[0].date;

    return '';
};

/** 파일 수정일(lastModified, ms) → 로컬 날짜 키 'YYYY-MM-DD' */
export const extractDateFromLastModified = (lastModified) => {
    const ms = Number(lastModified);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    return toLocalDateKey(new Date(ms));
};

/**
 * 우선순위대로 날짜를 정한다: EXIF → 파일명 → 수정일 → 오늘.
 * @returns {{ date: string, dateSource: 'exif'|'filename'|'lastModified'|'default' }}
 */
export const resolvePhotoDate = ({ exifDate = '', fileName = '', lastModified = 0 } = {}) => {
    const exifKey = exifDateValueToKey(exifDate);
    if (exifKey) return { date: exifKey, dateSource: DATE_SOURCE.EXIF };

    const fromName = extractDateFromFileName(fileName);
    if (fromName) return { date: fromName, dateSource: DATE_SOURCE.FILENAME };

    const fromModified = extractDateFromLastModified(lastModified);
    if (fromModified) return { date: fromModified, dateSource: DATE_SOURCE.LAST_MODIFIED };

    return { date: toLocalDateKey(new Date()), dateSource: DATE_SOURCE.DEFAULT };
};

/**
 * File 객체 하나에서 날짜를 추출한다 (JPEG 이면 직접 EXIF 파서, 아니면 exifr 는 호출 쪽에서).
 * options.readExifDate(file) → Date|string|null 을 넘기면 JPEG 파서가 비어 있을 때 그것도 쓴다.
 */
export const detectPhotoDate = async (file, options = {}) => {
    let exifDate = '';
    try {
        if (file && typeof file.arrayBuffer === 'function') {
            const buffer = await file.arrayBuffer();
            exifDate = parseExifDateFromJpeg(buffer);
        }
    } catch {
        // EXIF 없는 사진·읽지 못한 파일 → 다음 단계(파일명·수정일)로
    }
    if (!exifDate && typeof options.readExifDate === 'function') {
        try {
            const fallback = await options.readExifDate(file);
            if (fallback) exifDate = exifDateValueToKey(fallback);
        } catch {
            // 무시 — 다음 단계로
        }
    }
    return resolvePhotoDate({
        exifDate,
        fileName: (file && file.name) || '',
        lastModified: (file && file.lastModified) || 0,
    });
};

// ───────────────────────── ③ 이름 감지 → 날짜 기준 역할 캡션 ─────────────────────────

/** 명단(강사 + 전수장학생·이수자·전수자) 이름을 긴 이름 우선으로 정렬 */
export const candidateMemberNames = (roleLists) => {
    const lists = roleLists ? normalizeRoleLists(roleLists) : loadRoleLists();
    const names = new Set();
    [...INSTRUCTOR_NAMES, ...lists.scholarship, ...lists.graduate, ...lists.transfer].forEach((name) => {
        const normalized = normalizeTextNFC(name);
        if (normalized) names.add(normalized);
    });
    // 긴 이름을 먼저 — '윤혜림'이 '혜림' 같은 짧은 이름보다 먼저 잡히게
    return [...names].sort((a, b) => b.length - a.length || a.localeCompare(b, 'ko'));
};

/**
 * 파일 이름(확장자 제거 후 NFC)에 명단의 이름이 들어 있으면 그 이름을, 없으면 ''.
 * 예: '20260312_윤혜림.jpg' → '윤혜림' (macOS NFD 한글 파일명도 매칭)
 */
export const matchMemberNameInFileName = (fileName, roleLists) => {
    const base = stripFileExtension(fileName);
    if (!base) return '';
    for (const name of candidateMemberNames(roleLists)) {
        if (base.includes(name)) return name;
    }
    return '';
};

/** 이름 + 날짜 → 「이름 역할」 캡션 (그 날짜에 유효한 역할 이력 사용). 역할이 없으면 이름만 */
export const buildAutoCaptionForName = (name, dateKey, roleLists) => {
    const normalized = normalizeTextNFC(name);
    if (!normalized) return '';
    const role = getRoleForDate(normalized, dateKey, roleLists);
    return role ? `${normalized} ${role}` : normalized;
};

/**
 * 파일 이름 + 날짜 → 전승사진 자동 캡션.
 * 이름이 감지되면 「이름 역할」 + captionSuggested:true, 아니면 기존 기본 캡션(파일 이름).
 * @returns {{ detectedName: string, caption: string, captionSuggested: boolean }}
 */
export const buildHeritageCaption = (fileName, dateKey, roleLists) => {
    const detectedName = matchMemberNameInFileName(fileName, roleLists);
    if (detectedName) {
        return {
            detectedName,
            caption: buildAutoCaptionForName(detectedName, dateKey, roleLists),
            captionSuggested: true,
        };
    }
    return { detectedName: '', caption: captionFromFileName(fileName), captionSuggested: false };
};

// ───────────────────────── ④ 캘린더 역추가 ─────────────────────────

export const DEFAULT_CALENDAR_START = '10:00';
export const DEFAULT_CALENDAR_END = '11:00';
export const DEFAULT_CALENDAR_LOCATION = '가곡전수소';
export const DEFAULT_CALENDAR_CATEGORY = '교육';
export const DEFAULT_CALENDAR_CONTENT = '전승 활동';

/**
 * 사진 날짜(YYYY-MM-DD)가 강습 일정(캘린더)에 하나도 없으면 true.
 * 날짜가 비어 있거나 잘못되면 false (버튼을 띄우지 않는다).
 */
export const isCalendarDateMissing = (dateKey, lectures) => {
    const key = normalizeRoleDate(dateKey);
    if (!key) return false;
    return !(lectures || []).some((lecture) => normalizePhotoDateKey(lecture && lecture.date) === key);
};

/**
 * 캘린더 역추가 확인 폼 기본값 — 사용자가 확인하고 「추가」를 눌러야 등록된다.
 *   · 날짜 = 사진에서 추적된 날짜
 *   · 시간 = 10:00 ~ 11:00 (새 일정 기본값과 동일)
 *   · 내용 = 감지된 이름이 있으면 「<이름> 전승 활동」, 없으면 「전승 활동」
 *   · 참석자 = 기본 강사(한자이) + 감지된 이름(미리 체크)
 */
export const buildCalendarProposal = ({ photo, roleLists } = {}) => {
    const lists = roleLists ? normalizeRoleLists(roleLists) : loadRoleLists();
    const fixed = new Set(
        [...INSTRUCTOR_NAMES, ...lists.scholarship, ...lists.graduate, ...lists.transfer].map((name) =>
            normalizeTextNFC(name)
        )
    );
    const detectedName = normalizeTextNFC((photo && photo.detectedName) || '');
    const date = normalizeRoleDate((photo && photo.date) || '') || toLocalDateKey(new Date());

    const attendees = DEFAULT_INSTRUCTOR_NAMES.filter((name) => fixed.has(name));
    const customAttendees = [];
    if (detectedName) {
        if (fixed.has(detectedName)) {
            if (!attendees.includes(detectedName)) attendees.push(detectedName);
        } else {
            customAttendees.push(detectedName);
        }
    }

    return {
        date,
        startTime: DEFAULT_CALENDAR_START,
        endTime: DEFAULT_CALENDAR_END,
        content: detectedName ? `${detectedName} 전승 활동` : DEFAULT_CALENDAR_CONTENT,
        location: DEFAULT_CALENDAR_LOCATION,
        category: DEFAULT_CALENDAR_CATEGORY,
        attendees,
        customAttendees,
        detectedName,
    };
};
