// 전수노트 · 전승사진 자동 인식(날짜·이름·역할 캡션·캘린더 역추가) 단위 테스트
// 실행: npm test  (node --test src/utils/*.test.js)
//
// 이 파일이 지키는 것:
//   ① 날짜 추출 우선순위 — EXIF 촬영일 → 파일명 날짜 → 파일 수정일 → 오늘
//      (EXIF 모의 JPEG 버퍼 · 파일명 2026-03-12/20260312/260312 등 · lastModified fallback)
//   ② 파일명의 이름 감지 — macOS NFD 한글도 NFC 로 맞추고, 긴 이름 우선 매칭
//   ③ 캡션은 그 날짜에 유효한 역할 이력(getRoleForDate)을 따라 「이름 역할」로 채워진다
//   ④ 사진 날짜가 캘린더(강습 일정)에 없을 때만 역추가 대상이고, 기본값은 10:00~11:00

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_CALENDAR_END,
    DEFAULT_CALENDAR_START,
    buildAutoCaptionForName,
    buildCalendarProposal,
    buildHeritageCaption,
    candidateMemberNames,
    dateSourceLabel,
    detectPhotoDate,
    extractDateFromFileName,
    extractDateFromLastModified,
    isCalendarDateMissing,
    matchMemberNameInFileName,
    parseExifDateFromJpeg,
    resolvePhotoDate,
} from './heritagePhotoIntake.js';
import { buildPhotoSheetEntries } from './photoSheetEntries.js';
import { defaultRoleLists, normalizeRoleLists } from './studentRoles.js';

// ── EXIF 모의 JPEG 만들기 — APP1(Exif\0\0) 안에 TIFF(IFD0 + ExifIFD) ──
const buildExifJpeg = ({
    little = false,
    dateTime = '',
    dateTimeOriginal = '',
    dateTimeDigitized = '',
} = {}) => {
    const ifd0Specs = [];
    if (dateTime) ifd0Specs.push({ tag: 0x0132, ascii: dateTime });
    const exifSpecs = [];
    if (dateTimeOriginal) exifSpecs.push({ tag: 0x9003, ascii: dateTimeOriginal });
    if (dateTimeDigitized) exifSpecs.push({ tag: 0x9004, ascii: dateTimeDigitized });
    const hasExif = exifSpecs.length > 0;

    const ifd0Offset = 8;
    const ifd0Count = ifd0Specs.length + (hasExif ? 1 : 0);
    const ifd0Size = 2 + ifd0Count * 12 + 4;
    let cursor = ifd0Offset + ifd0Size;

    const ifd0Allocs = ifd0Specs.map((spec) => {
        const len = spec.ascii.length + 1;
        let alloc = null;
        if (len > 4) {
            alloc = cursor;
            cursor += len;
        }
        return { ...spec, len, alloc };
    });
    const exifOffset = hasExif ? cursor : 0;
    const exifSize = hasExif ? 2 + exifSpecs.length * 12 + 4 : 0;
    cursor += exifSize;
    const exifAllocs = exifSpecs.map((spec) => {
        const len = spec.ascii.length + 1;
        let alloc = null;
        if (len > 4) {
            alloc = cursor;
            cursor += len;
        }
        return { ...spec, len, alloc };
    });

    const tiff = new Uint8Array(cursor);
    const view = new DataView(tiff.buffer);
    const u16 = (o, v) => (little ? view.setUint16(o, v, true) : view.setUint16(o, v, false));
    const u32 = (o, v) => (little ? view.setUint32(o, v, true) : view.setUint32(o, v, false));

    if (little) {
        tiff[0] = 0x49;
        tiff[1] = 0x49;
    } else {
        tiff[0] = 0x4d;
        tiff[1] = 0x4d;
    }
    u16(2, 42);
    u32(4, ifd0Offset);

    const writeEntry = (pos, entry, isAscii) => {
        if (isAscii) {
            u16(pos, entry.tag);
            u16(pos + 2, 2);
            u32(pos + 4, entry.len);
            if (entry.len <= 4) {
                for (let i = 0; i < entry.ascii.length; i += 1) tiff[pos + 8 + i] = entry.ascii.charCodeAt(i);
            } else {
                u32(pos + 8, entry.alloc);
            }
        } else {
            u16(pos, entry.tag);
            u16(pos + 2, 4);
            u32(pos + 4, 1);
            u32(pos + 8, entry.value);
        }
    };

    let pos = ifd0Offset;
    u16(pos, ifd0Count);
    pos += 2;
    for (const e of ifd0Allocs) {
        writeEntry(pos, e, true);
        pos += 12;
    }
    if (hasExif) {
        writeEntry(pos, { tag: 0x8769, value: exifOffset }, false);
        pos += 12;
    }
    u32(pos, 0);

    for (const e of ifd0Allocs) {
        if (e.alloc == null) continue;
        for (let i = 0; i < e.len; i += 1) tiff[e.alloc + i] = i < e.ascii.length ? e.ascii.charCodeAt(i) : 0;
    }

    if (hasExif) {
        let ep = exifOffset;
        u16(ep, exifSpecs.length);
        ep += 2;
        for (const e of exifAllocs) {
            writeEntry(ep, e, true);
            ep += 12;
        }
        u32(ep, 0);
        for (const e of exifAllocs) {
            if (e.alloc == null) continue;
            for (let i = 0; i < e.len; i += 1) {
                tiff[e.alloc + i] = i < e.ascii.length ? e.ascii.charCodeAt(i) : 0;
            }
        }
    }

    const app1Len = 2 + 6 + tiff.length;
    const jpeg = new Uint8Array(2 + 2 + app1Len + 2);
    let p = 0;
    jpeg[p++] = 0xff;
    jpeg[p++] = 0xd8;
    jpeg[p++] = 0xff;
    jpeg[p++] = 0xe1;
    jpeg[p++] = (app1Len >> 8) & 0xff;
    jpeg[p++] = app1Len & 0xff;
    'Exif'.split('').forEach((ch) => {
        jpeg[p++] = ch.charCodeAt(0);
    });
    jpeg[p++] = 0;
    jpeg[p++] = 0;
    jpeg.set(tiff, p);
    p += tiff.length;
    jpeg[p++] = 0xff;
    jpeg[p++] = 0xd9;
    return jpeg;
};

test('EXIF: 일본식 엔디언·빅엔디언 모두 DateTimeOriginal 을 읽는다', () => {
    const le = buildExifJpeg({ little: true, dateTimeOriginal: '2026:03:12 10:20:30' });
    const be = buildExifJpeg({ little: false, dateTimeOriginal: '2026:03:12 10:20:30' });
    assert.equal(parseExifDateFromJpeg(le), '2026-03-12');
    assert.equal(parseExifDateFromJpeg(be), '2026-03-12');
    assert.equal(parseExifDateFromJpeg(le.buffer), '2026-03-12');
});

test('EXIF 우선순위: DateTimeOriginal → DateTimeDigitized → DateTime', () => {
    const all = buildExifJpeg({
        dateTime: '2025:01:02 00:00:00',
        dateTimeDigitized: '2026:03:13 00:00:00',
        dateTimeOriginal: '2026:03:12 10:20:30',
    });
    assert.equal(parseExifDateFromJpeg(all), '2026-03-12');

    const noOriginal = buildExifJpeg({
        dateTime: '2025:01:02 00:00:00',
        dateTimeDigitized: '2026:03:13 00:00:00',
    });
    assert.equal(parseExifDateFromJpeg(noOriginal), '2026-03-13');

    const onlyDateTime = buildExifJpeg({ dateTime: '2026:03:14 09:00:00' });
    assert.equal(parseExifDateFromJpeg(onlyDateTime), '2026-03-14');
});

test('EXIF: 없는 사진·잘못된 날짜·JPEG 이 아닌 파일은 빈 문자열', () => {
    const noExif = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]);
    assert.equal(parseExifDateFromJpeg(noExif), '');
    const bad = buildExifJpeg({ dateTimeOriginal: '0000:00:00 00:00:00' });
    assert.equal(parseExifDateFromJpeg(bad), '');
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(parseExifDateFromJpeg(png), '');
    assert.equal(parseExifDateFromJpeg(null), '');
});

test('파일명 날짜: 2026-03-12 · 2026_03_12 · 2026.03.12 · 2026-3-5 · 20260312 · 260312', () => {
    assert.equal(extractDateFromFileName('2026-03-12_윤혜림.jpg'), '2026-03-12');
    assert.equal(extractDateFromFileName('전승_2026_03_12_현장.jpg'), '2026-03-12');
    assert.equal(extractDateFromFileName('사진 2026.03.12.png'), '2026-03-12');
    assert.equal(extractDateFromFileName('2026-3-5_메모.jpeg'), '2026-03-05');
    assert.equal(extractDateFromFileName('IMG_20260312_0921.jpg'), '2026-03-12');
    assert.equal(extractDateFromFileName('260312_윤혜림.jpg'), '2026-03-12');
});

test('파일명 날짜: 달력에 없는 날짜·범위 밖·숫자에 붙은 조각은 버린다', () => {
    assert.equal(extractDateFromFileName('2026-13-45.jpg'), '');
    assert.equal(extractDateFromFileName('20260230.jpg'), '');
    assert.equal(extractDateFromFileName('2026-02-29.jpg'), ''); // 2026년은 윤년이 아니다
    assert.equal(extractDateFromFileName('2024-02-29.jpg'), '2024-02-29'); // 2024년은 윤년
    assert.equal(extractDateFromFileName('x12026-03-12.jpg'), '');
    assert.equal(extractDateFromFileName('1234567.jpg'), '');
    assert.equal(extractDateFromFileName('가곡_시연.jpg'), '');
    assert.equal(extractDateFromFileName('1989-12-31.jpg'), ''); // 1990년 이전은 사진 날짜로 안 받는다
});

test('파일 수정일(lastModified) fallback', () => {
    const ts = new Date(2026, 2, 12, 12, 0, 0).getTime();
    assert.equal(extractDateFromLastModified(ts), '2026-03-12');
    assert.equal(extractDateFromLastModified(0), '');
    assert.equal(extractDateFromLastModified(undefined), '');
});

test('날짜 우선순위: EXIF → 파일명 → 수정일 → 오늘', () => {
    const ts = new Date(2025, 10, 1, 12, 0, 0).getTime();
    assert.deepEqual(
        resolvePhotoDate({ exifDate: '2026-03-12', fileName: '20260101_윤혜림.jpg', lastModified: ts }),
        { date: '2026-03-12', dateSource: 'exif' }
    );
    assert.deepEqual(
        resolvePhotoDate({ exifDate: '', fileName: '20260101_윤혜림.jpg', lastModified: ts }),
        { date: '2026-01-01', dateSource: 'filename' }
    );
    assert.deepEqual(
        resolvePhotoDate({ exifDate: '', fileName: '윤혜림.jpg', lastModified: ts }),
        { date: '2025-11-01', dateSource: 'lastModified' }
    );
    const fallback = resolvePhotoDate({ exifDate: '', fileName: '윤혜림.jpg', lastModified: 0 });
    assert.equal(fallback.dateSource, 'default');
    assert.match(fallback.date, /^\d{4}-\d{2}-\d{2}$/);
});

test('detectPhotoDate: EXIF 있는 JPEG → exif, 없으면 파일명 → filename, 그것도 없으면 수정일', async () => {
    const jpeg = buildExifJpeg({ dateTimeOriginal: '2026:03:12 10:20:30' });
    const fileWithExif = {
        name: '20260101_윤혜림.jpg',
        lastModified: new Date(2025, 10, 1).getTime(),
        arrayBuffer: async () => jpeg.buffer,
    };
    assert.deepEqual(await detectPhotoDate(fileWithExif), { date: '2026-03-12', dateSource: 'exif' });

    const plainJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const fileWithName = {
        name: '20260312_윤혜림.jpg',
        lastModified: new Date(2025, 10, 1).getTime(),
        arrayBuffer: async () => plainJpeg.buffer,
    };
    assert.deepEqual(await detectPhotoDate(fileWithName), { date: '2026-03-12', dateSource: 'filename' });

    const filePlain = {
        name: '윤혜림.jpg',
        lastModified: new Date(2025, 10, 1, 12, 0, 0).getTime(),
        arrayBuffer: async () => plainJpeg.buffer,
    };
    assert.deepEqual(await detectPhotoDate(filePlain), { date: '2025-11-01', dateSource: 'lastModified' });
});

test('날짜 출처 배지 — EXIF / 파일명 / 수정일', () => {
    assert.equal(dateSourceLabel('exif'), 'EXIF');
    assert.equal(dateSourceLabel('filename'), '파일명');
    assert.equal(dateSourceLabel('lastModified'), '수정일');
    assert.equal(dateSourceLabel(''), '');
});

test('NFD(macOS) 한글 파일명도 NFC 로 맞춰 이름을 찾는다', () => {
    const nfd = '20260312_윤혜림.jpg'.normalize('NFD');
    assert.notEqual(nfd, '20260312_윤혜림.jpg'); // 실제로 자모가 분해돼 있다
    assert.equal(matchMemberNameInFileName(nfd, defaultRoleLists()), '윤혜림');
    assert.equal(matchMemberNameInFileName('20260312_윤혜림.jpg', defaultRoleLists()), '윤혜림');
});

test('긴 이름 우선 매칭 — 짧은 이름이 긴 이름 안에서 먼저 잡히지 않는다', () => {
    const lists = normalizeRoleLists({
        scholarship: ['김영', '김영미', '구여필'],
        graduate: ['김소연'],
        transfer: [],
        history: {},
    });
    assert.equal(candidateMemberNames(lists)[0].length >= 3, true);
    assert.equal(matchMemberNameInFileName('20260101_김영미_현장.jpg', lists), '김영미');
    assert.equal(matchMemberNameInFileName('20260101_가곡시연.jpg', lists), '');
});

test('이름 감지 + 날짜별 역할 이력 → 「이름 역할」 캡션', () => {
    const lists = defaultRoleLists();
    // 2026년 — 윤혜림·김영미는 전수장학생
    assert.deepEqual(buildHeritageCaption('20260312_윤혜림.jpg', '2026-03-12', lists), {
        detectedName: '윤혜림',
        caption: '윤혜림 전수장학생',
        captionSuggested: true,
    });
    assert.equal(buildHeritageCaption('20260312_김영미.jpg', '2026-12-31', lists).caption, '김영미 전수장학생');
    // 2027-01-01부터 — 전수자
    assert.equal(buildHeritageCaption('20270105_윤혜림.jpg', '2027-01-05', lists).caption, '윤혜림 전수자');
    assert.equal(buildAutoCaptionForName('김영미', '2027-01-01', lists), '김영미 전수자');
    // 다른 역할 묶음 · 강사
    assert.equal(buildHeritageCaption('20260312_구여필.jpg', '2026-03-12', lists).caption, '구여필 전수장학생');
    assert.equal(buildHeritageCaption('20260312_김소연.jpg', '2026-03-12', lists).caption, '김소연 이수자');
    assert.equal(buildHeritageCaption('20260312_한자이.jpg', '2026-03-12', lists).caption, '한자이 보유자');
});

test('이름이 없으면 기존 기본 캡션(파일 이름)으로 안전하게 동작', () => {
    const result = buildHeritageCaption('20260312_가곡_시연.jpg', '2026-03-12', defaultRoleLists());
    assert.deepEqual(result, {
        detectedName: '',
        caption: '20260312 가곡 시연',
        captionSuggested: false,
    });
});

test('캘린더 미등록 날짜 판정', () => {
    const lectures = [
        { id: 'l1', date: '2026-03-12' },
        { id: 'l2', date: '2026-03-20T10:00:00' },
    ];
    assert.equal(isCalendarDateMissing('2026-03-12', lectures), false);
    assert.equal(isCalendarDateMissing('2026-03-20', lectures), false);
    assert.equal(isCalendarDateMissing('2026-03-13', lectures), true);
    assert.equal(isCalendarDateMissing('', lectures), false);
    assert.equal(isCalendarDateMissing('2026-03-13', []), true);
});

test('캘린더 역추가 기본값 — 10:00~11:00 · 「이름 전승 활동」 · 감지된 이름 미리 체크', () => {
    const photo = { id: 'h1', date: '2026-03-12', detectedName: '윤혜림', caption: '윤혜림 전수장학생' };
    const proposal = buildCalendarProposal({ photo, roleLists: defaultRoleLists() });
    assert.equal(proposal.date, '2026-03-12');
    assert.equal(proposal.startTime, DEFAULT_CALENDAR_START);
    assert.equal(proposal.endTime, DEFAULT_CALENDAR_END);
    assert.equal(proposal.startTime, '10:00');
    assert.equal(proposal.endTime, '11:00');
    assert.equal(proposal.content, '윤혜림 전승 활동');
    assert.ok(proposal.attendees.includes('한자이'));
    assert.ok(proposal.attendees.includes('윤혜림'));
    assert.deepEqual(proposal.customAttendees, []);

    const noName = buildCalendarProposal({
        photo: { id: 'h2', date: '2026-04-01', detectedName: '', caption: '봄 풍경' },
        roleLists: defaultRoleLists(),
    });
    assert.equal(noName.content, '전승 활동');
    assert.deepEqual(noName.attendees, ['한자이']);

    const guest = buildCalendarProposal({
        photo: { id: 'h3', date: '2026-04-02', detectedName: '초대손님' },
        roleLists: defaultRoleLists(),
    });
    assert.deepEqual(guest.customAttendees, ['초대손님']);
});

test('자동 캡션 단 전승사진이 사진 통합 공용 슬롯(날짜순)에 그대로 실린다', () => {
    const lists = defaultRoleLists();
    const meta = buildHeritageCaption('20260312_윤혜림.jpg', '2026-03-12', lists);
    const heritage = [
        { id: 'h-new', date: '2026-03-12', caption: meta.caption, detectedName: meta.detectedName },
    ];
    const lectures = [{ id: 'l1', date: '2026-02-07', location: '가곡전수소', content: '2월 강습' }];
    const getPhotos = () => [{ id: 'p1', photo_url: 'u1', attendee_name: '구여필' }];
    const entries = buildPhotoSheetEntries(lectures, getPhotos, heritage, { skipEmptyPhotos: true });
    assert.deepEqual(
        entries.map((entry) => `${entry.kind}|${entry.dateKey}`),
        ['lecture|2026-02-07', 'heritage|2026-03-12']
    );
    assert.equal(entries[1].heritage.caption, '윤혜림 전수장학생');
});
