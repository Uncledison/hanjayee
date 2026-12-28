import exifr from 'exifr';
import { compressImage } from './imageCompress';
import {
    buildHeritageCaption,
    captionFromFileName,
    parseExifDateFromJpeg,
    resolvePhotoDate,
    toLocalDateKey,
} from './heritagePhotoIntake';

// 3부 · 전승사진 — 브라우저에서만 다루는 메모리 사진 목록.
//   · 원본 파일에서 날짜를 우선순위대로 읽는다:
//       ① EXIF 촬영일(DateTimeOriginal/CreateDate — JPEG 직접 파서 → exifr)
//       ② 파일명 날짜 패턴 (2026-03-12 · 20260312 · 260312 …)
//       ③ 파일 수정일(lastModified)
//     어디서 읽었는지 dateSource('exif'|'filename'|'lastModified')에 남긴다.
//   · 1200px 이하 JPEG 로 압축한다.
//   · 파일명에 명단의 이름이 있으면(긴 이름 우선, NFD→NFC) 그 날짜에 유효한 역할로
//     캡션을 자동 채운다 (예: 20260312_윤혜림.jpg → '윤혜림 전수장학생').
//   · 이름이 없으면 확장자를 떼고 '_'를 공백으로 바꾼 파일 이름이 캡션이다.

export const HERITAGE_PHOTO_MAX_SIZE = 1200;
export const NO_EXIF_BADGE = '촬영일 없음(수정일 사용)';

export { captionFromFileName };

/** Date → 로컬 날짜 키 'YYYY-MM-DD' */
export const toDateKey = toLocalDateKey;

/** 끌어다 놓은 파일이 전승사진으로 받을 이미지인지 (파일 선택 input 과 같은 기준) */
export const isHeritageImageFile = (file) =>
    /^image\//i.test((file && file.type) || '') ||
    /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test((file && file.name) || '');

export const dragHasFiles = (e) => {
    const types = e.dataTransfer && e.dataTransfer.types;
    if (!types) return false;
    return Array.from(types).includes('Files');
};

// OS 가 type 을 비워 보낸 이미지 파일은 확장자로 MIME 을 채워 압축 단계까지 이어지게 한다
const mimeFromName = (name) => {
    const ext = /\.([a-z0-9]+)$/i.exec(name || '');
    switch ((ext && ext[1].toLowerCase()) || '') {
        case 'jpg':
        case 'jpeg':
            return 'image/jpeg';
        case 'png':
            return 'image/png';
        case 'webp':
            return 'image/webp';
        case 'heic':
            return 'image/heic';
        case 'heif':
            return 'image/heif';
        case 'bmp':
            return 'image/bmp';
        case 'gif':
            return 'image/gif';
        default:
            return '';
    }
};

export const asTypedFile = (file) => {
    if (!file || file.type) return file;
    const type = mimeFromName(file.name);
    if (!type) return file;
    try {
        return new File([file], file.name, { type, lastModified: file.lastModified || Date.now() });
    } catch {
        return file;
    }
};

/** EXIF 촬영날짜 읽기 (exifr — HEIC 등 JPEG 직접 파서가 못 읽는 형식의 보조) */
export const extractCaptureDate = async (file) => {
    try {
        const exif = await exifr.parse(file, ['DateTimeOriginal', 'CreateDate']);
        const raw = exif && (exif.DateTimeOriginal || exif.CreateDate);
        if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
        if (typeof raw === 'string' && raw.trim()) {
            const parsed = new Date(raw);
            if (!Number.isNaN(parsed.getTime())) return parsed;
        }
    } catch {
        // EXIF 없는 사진·지원하지 않는 형식(HEIC 디코딩 실패 등) → 다음 단계(파일명·수정일)
    }
    return null;
};

let uidSeq = 0;

/**
 * 원본 파일 1장 → 전승사진 항목
 * @param {File} file
 * @param {number} order 같은 날짜에서의 원래 순서
 * @param {{ roleLists?: object }} options 명단(역할 이력) — 캡션의 역할 판정에 쓴다
 */
export const createHeritagePhoto = async (file, order = 0, options = {}) => {
    const roleLists = options.roleLists;

    // ① EXIF — JPEG 는 의존성 없는 직접 파서로 먼저 읽고, 못 읽으면 exifr 로 한 번 더
    let exifDateKey = '';
    try {
        if (typeof file.arrayBuffer === 'function') {
            exifDateKey = parseExifDateFromJpeg(await file.arrayBuffer());
        }
    } catch {
        exifDateKey = '';
    }
    if (!exifDateKey) {
        const parsed = await extractCaptureDate(file);
        if (parsed) exifDateKey = toDateKey(parsed);
    }

    // ② 파일명 날짜 → ③ 수정일 → 오늘
    const { date, dateSource } = resolvePhotoDate({
        exifDate: exifDateKey,
        fileName: file.name,
        lastModified: file.lastModified,
    });

    // 파일명에서 명단의 이름을 찾으면 그 날짜에 유효한 역할로 캡션 자동 완성
    const { detectedName, caption, captionSuggested } = buildHeritageCaption(file.name, date, roleLists);

    const blob = await compressImage(file, { maxSize: HERITAGE_PHOTO_MAX_SIZE });
    uidSeq += 1;
    return {
        id: `heritage-${Date.now()}-${uidSeq}-${Math.random().toString(36).slice(2, 7)}`,
        date,
        dateSource,
        caption,
        captionSuggested,
        detectedName,
        dateFromExif: dateSource === 'exif',
        sourceName: file.name,
        blob,
        previewUrl: URL.createObjectURL(blob),
        order,
    };
};

/** 월별·날짜순 정렬 (같은 날짜면 들어온 순서) */
export const sortHeritagePhotos = (photos) =>
    [...photos].sort(
        (a, b) =>
            String(a.date || '').localeCompare(String(b.date || '')) ||
            (a.order ?? 0) - (b.order ?? 0)
    );

/** 날짜 키 → '2026년 1월' (미리보기 월 머리글) */
export const monthLabelOf = (dateKey) => {
    const m = /^(\d{4})-(\d{2})-/.exec(String(dateKey || ''));
    if (!m) return '';
    return `${m[1]}년 ${Number(m[2])}월`;
};
