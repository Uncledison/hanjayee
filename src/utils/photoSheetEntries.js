// 사진 통합(전수장학생 사진 · 사진대지) 슬롯 목록 — 화면 미리보기·인쇄(PDF)·한글(.hwpx)이
// 모두 같은 규칙을 쓰도록 한 곳에 모은다.
//
// 「사진 없는 강습 건너뛰기」 옵션 (기본 ON = true)
//   · ON  : 사진이 0장인 강습은 슬롯 자체를 만들지 않는다 → 사진이 있는 강습만 빈칸 없이
//           위에서부터 이어 붙고, 날짜 머리글도 그 사진이 속한 강습의 실제 일자를 쓴다.
//   · OFF : 사진이 0장인 강습도 kind:'empty' 슬롯으로 남긴다 → 화면에서는 바로 올리는
//           빈 사진 칸, 인쇄·한글에서는 「사진 없음」 안내 문구가 든 빈칸으로 출력된다.
//
// 전승사진(heritage)은 강습이 아니므로 옵션과 무관하게 늘 포함한다.

export const DEFAULT_SKIP_EMPTY_PHOTOS = true;

export const EMPTY_PHOTO_LABEL = '사진 없음';

const pad2 = (n) => String(n).padStart(2, '0');

// 날짜를 'YYYY-MM-DD' 로 맞춘다 (이미 그 형식이면 그대로 — 시간대 변환 없음)
export const normalizePhotoDateKey = (value) => {
    const s = String(value || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const parsed = new Date(s);
    if (Number.isNaN(parsed.getTime())) {
        const now = new Date();
        return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    }
    return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
};

// 미리보기·한글 공통 날짜 머리글 표기 — '2026. 1. 10.'
export const formatPhotoSheetDate = (dateKey) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateKey || ''));
    if (!m) return String(dateKey || '');
    return `${m[1]}. ${Number(m[2])}. ${Number(m[3])}.`;
};

// 사진 없는 강습 빈칸의 보조 문구용 — 장소 · 내용 첫 줄
export const emptyPhotoMeta = (lecture) =>
    [
        String((lecture && lecture.location) || '').trim(),
        String((lecture && lecture.content) || '').split('\n')[0].trim(),
    ]
        .filter(Boolean)
        .join(' · ');

// 빈칸 아래 캡션 — '사진 없는 일정 · 가곡전수소 · 내용'
export const emptyPhotoCaption = (lecture) => {
    const meta = emptyPhotoMeta(lecture);
    return meta ? `사진 없는 일정 · ${meta}` : '사진 없는 일정';
};

/**
 * 강습 사진 + 전승사진을 날짜 오름차순 한 줄로 펼친 슬롯 목록.
 * @param {Array} lectures 강습 목록
 * @param {(lectureId: string) => Array} getPhotosForLecture 강습별 사진 목록
 * @param {Array} heritagePhotos 전승사진 목록
 * @param {{ skipEmptyPhotos?: boolean }} options skipEmptyPhotos: false 일 때만 빈 칸 포함 (기본 true = 건너뛰기)
 * @returns {Array} { kind: 'lecture' | 'heritage' | 'empty', key, seq, lecture, photo, heritage, date, dateKey, showDate }
 */
export const buildPhotoSheetEntries = (
    lectures,
    getPhotosForLecture,
    heritagePhotos = [],
    options = {}
) => {
    const skipEmptyPhotos = options.skipEmptyPhotos !== false;
    const getPhotos = typeof getPhotosForLecture === 'function' ? getPhotosForLecture : () => [];
    const entries = [];
    let seq = 0;

    const sortedLectures = [...(lectures || [])].sort((a, b) =>
        normalizePhotoDateKey(a.date).localeCompare(normalizePhotoDateKey(b.date))
    );
    sortedLectures.forEach((lecture) => {
        const photos = getPhotos(lecture.id) || [];
        const dateKey = normalizePhotoDateKey(lecture.date);
        if (photos.length === 0) {
            if (!skipEmptyPhotos) {
                entries.push({
                    kind: 'empty',
                    key: `e-${lecture.id}`,
                    seq: seq++,
                    lecture,
                    photo: null,
                    heritage: null,
                    date: lecture.date,
                    dateKey,
                });
            }
            return;
        }
        photos.forEach((photo) => {
            entries.push({
                kind: 'lecture',
                key: `l-${photo.id}`,
                seq: seq++,
                lecture,
                photo,
                heritage: null,
                date: lecture.date,
                dateKey,
            });
        });
    });

    const heritageSorted = [...(heritagePhotos || [])].sort(
        (a, b) =>
            normalizePhotoDateKey(a.date).localeCompare(normalizePhotoDateKey(b.date)) ||
            (a.order ?? 0) - (b.order ?? 0)
    );
    heritageSorted.forEach((photo) => {
        entries.push({
            kind: 'heritage',
            key: `h-${photo.id}`,
            seq: seq++,
            lecture: null,
            photo: null,
            heritage: photo,
            date: photo.date,
            dateKey: normalizePhotoDateKey(photo.date),
        });
    });

    // 날짜 오름차순 — 같은 날짜 안에서는 강습(원래 순서) → 전승사진(원래 순서)
    entries.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.seq - b.seq);

    // 날짜가 바뀌는 첫 슬롯에만 날짜 머리글을 단다
    let prevDateKey = '';
    entries.forEach((entry) => {
        entry.showDate = entry.dateKey !== prevDateKey;
        prevDateKey = entry.dateKey;
    });
    return entries;
};

// 한글(.hwpx) 사진대지용 — 날짜별 묶음 (첫 슬롯이 바뀌는 자리 = showDate 와 같은 경계)
export const groupPhotoEntriesByDate = (entries) => {
    const groups = [];
    const index = new Map();
    (entries || []).forEach((entry) => {
        const key = entry.dateKey;
        if (!index.has(key)) {
            index.set(key, groups.length);
            groups.push({ dateKey: key, dateLabel: formatPhotoSheetDate(key), entries: [] });
        }
        groups[index.get(key)].entries.push(entry);
    });
    return groups;
};
