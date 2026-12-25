import exifr from 'exifr';
import { compressImage } from './imageCompress';

// 3부 · 전승사진 — 브라우저에서만 다루는 메모리 사진 목록.
//   · 원본 파일에서 EXIF 촬영날짜(DateTimeOriginal/CreateDate)를 먼저 읽고
//   · 1200px 이하 JPEG 로 압축한다.
//   · EXIF 촬영날짜가 없으면 파일 수정일(lastModified)을 날짜로 쓰고 배지를 단다.
//   · 캡션은 확장자를 떼고 '_'를 공백으로 바꾼 파일 이름이다. (가곡_시연.jpg → 가곡 시연)

export const HERITAGE_PHOTO_MAX_SIZE = 1200;
export const NO_EXIF_BADGE = '촬영일 없음(수정일 사용)';

const pad2 = (n) => String(n).padStart(2, '0');

/** Date → 로컬 날짜 키 'YYYY-MM-DD' */
export const toDateKey = (date) => {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
};

/** 파일 이름 → 캡션. 확장자 제거 → '_'를 공백으로 → 연속 공백 정리 → trim */
export const captionFromFileName = (fileName) => {
    const base = String(fileName || '').replace(/\.[^./\\]+$/, '');
    const caption = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return caption || '사진';
};

/** EXIF 촬영날짜 읽기 (없거나 읽지 못하면 null) */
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
        // EXIF 없는 사진·지원하지 않는 형식(HEIC 디코딩 실패 등) → 수정일 사용
    }
    return null;
};

let uidSeq = 0;

/**
 * 원본 파일 1장 → 전승사진 항목
 * @param {File} file
 * @param {number} order 같은 날짜에서의 원래 순서
 */
export const createHeritagePhoto = async (file, order = 0) => {
    const exifDate = await extractCaptureDate(file);
    const fallbackDate = file.lastModified ? new Date(file.lastModified) : new Date();
    const usedDate = exifDate || fallbackDate;
    const blob = await compressImage(file, { maxSize: HERITAGE_PHOTO_MAX_SIZE });
    uidSeq += 1;
    return {
        id: `heritage-${Date.now()}-${uidSeq}-${Math.random().toString(36).slice(2, 7)}`,
        date: toDateKey(usedDate),
        caption: captionFromFileName(file.name),
        dateFromExif: Boolean(exifDate),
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
