// 전수노트 · 사진 통합 「사진 없는 강습 건너뛰기」 옵션 단위 테스트
// 실행: npm test  (node --test src/utils/*.test.js)
//
// 이 파일이 지키는 것:
//   ① 기본값은 ON — 사진이 0장인 강습은 슬롯에서 빠지고, 사진이 있는 강습만 빈칸 없이
//      위에서부터 이어 붙는다.
//   ② 각 슬롯의 날짜는 그 사진이 속한 강습의 실제 일자다(날짜 머리글도 그 일자).
//   ③ OFF(skipEmptyPhotos:false)이면 사진 없는 강습도 빈칸 슬롯으로 남아 슬롯 수가 늘고,
//      그 슬롯의 날짜도 강습 일자 그대로다.
//   ④ 화면 미리보기(showDate)·한글(.hwpx) 날짜 묶음(groupPhotoEntriesByDate)이 같은 경계·같은 표기를 쓴다.
//   ⑤ 전승사진은 강습이 아니므로 옵션과 무관하게 늘 들어간다.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_SKIP_EMPTY_PHOTOS,
    EMPTY_PHOTO_LABEL,
    buildPhotoSheetEntries,
    emptyPhotoCaption,
    formatPhotoSheetDate,
    groupPhotoEntriesByDate,
    normalizePhotoDateKey,
} from './photoSheetEntries.js';

const LECTURES = [
    { id: 'l1', date: '2026-01-10', location: '가곡전수소', content: '새해 첫 정기 강습' },
    { id: 'l2', date: '2026-01-17', location: '가곡전수소', content: '사진 없는 1월 강습' },
    { id: 'l3', date: '2026-02-07', location: '가곡전수소', content: '2월 정기 강습' },
    { id: 'l4', date: '2026-02-14', location: '가곡전수소', content: '사진 없는 2월 강습' },
    { id: 'l5', date: '2026-03-07', location: '가곡전수소', content: '3월 정기 강습' },
];

const PHOTOS = {
    l1: [{ id: 'p1', photo_url: 'u1', attendee_name: '구여필' }],
    // l2 — 0장
    l3: [
        { id: 'p2', photo_url: 'u2', attendee_name: '김형곤' },
        { id: 'p3', photo_url: 'u3', attendee_name: null },
    ],
    // l4 — 0장
    l5: [{ id: 'p4', photo_url: 'u4', attendee_name: '원성원' }],
};

const HERITAGE = [{ id: 'h1', date: '2026-01-20', caption: '전승사진' }];

const getPhotos = (id) => PHOTOS[id] || [];

test('기본값은 건너뛰기 ON(true)이다', () => {
    assert.equal(DEFAULT_SKIP_EMPTY_PHOTOS, true);
    const omitted = buildPhotoSheetEntries(LECTURES, getPhotos, HERITAGE, {});
    const explicit = buildPhotoSheetEntries(LECTURES, getPhotos, HERITAGE, { skipEmptyPhotos: true });
    assert.deepEqual(
        omitted.map((e) => e.key),
        explicit.map((e) => e.key)
    );
});

test('ON: 사진 없는 강습 2건은 빠지고 사진 4장+전승 1장 = 5슬롯만 빈칸 없이 이어 붙는다', () => {
    const entries = buildPhotoSheetEntries(LECTURES, getPhotos, HERITAGE, { skipEmptyPhotos: true });
    assert.equal(entries.length, 5);
    assert.equal(entries.filter((e) => e.kind === 'empty').length, 0);
    assert.equal(entries.filter((e) => e.kind === 'lecture').length, 4);
    assert.equal(entries.filter((e) => e.kind === 'heritage').length, 1);

    // 슬롯 순서 — 날짜 오름차순, 사진 없는 강습(l2·l4)이 만든 빈칸 없음
    assert.deepEqual(
        entries.map((e) => `${e.key}|${e.dateKey}`),
        [
            'l-p1|2026-01-10',
            'h-h1|2026-01-20',
            'l-p2|2026-02-07',
            'l-p3|2026-02-07',
            'l-p4|2026-03-07',
        ]
    );
    // 각 슬롯 날짜 = 그 사진이 속한 강습의 실제 일자
    assert.equal(entries[0].lecture.id, 'l1');
    assert.equal(entries[2].lecture.id, 'l3');
    assert.equal(entries[3].lecture.id, 'l3');
    assert.equal(entries[4].lecture.id, 'l5');

    // 날짜 머리글 — 날짜가 바뀌는 첫 슬롯에만
    assert.deepEqual(
        entries.map((e) => e.showDate),
        [true, true, true, false, true]
    );
    assert.deepEqual(
        entries.filter((e) => e.showDate).map((e) => e.dateKey),
        ['2026-01-10', '2026-01-20', '2026-02-07', '2026-03-07']
    );
});

test('OFF: 사진 없는 강습 2건도 빈칸 슬롯으로 남아 7슬롯, 날짜 매핑도 그대로다', () => {
    const entries = buildPhotoSheetEntries(LECTURES, getPhotos, HERITAGE, { skipEmptyPhotos: false });
    assert.equal(entries.length, 7);
    const empties = entries.filter((e) => e.kind === 'empty');
    assert.equal(empties.length, 2);
    assert.deepEqual(
        empties.map((e) => `${e.key}|${e.lecture.id}|${e.dateKey}`),
        ['e-l2|l2|2026-01-17', 'e-l4|l4|2026-02-14']
    );
    assert.equal(entries.filter((e) => e.kind === 'lecture').length, 4);
    assert.equal(entries.filter((e) => e.kind === 'heritage').length, 1);

    assert.deepEqual(
        entries.map((e) => `${e.key}|${e.dateKey}`),
        [
            'l-p1|2026-01-10',
            'e-l2|2026-01-17',
            'h-h1|2026-01-20',
            'l-p2|2026-02-07',
            'l-p3|2026-02-07',
            'e-l4|2026-02-14',
            'l-p4|2026-03-07',
        ]
    );
    // 빈칸 슬롯 앞에서 날짜 머리글이 새로 붙는다 (2월 7일 두 번째 사진은 같은 날짜라 머리글 없음)
    assert.deepEqual(
        entries.map((e) => e.showDate),
        [true, true, true, true, false, true, true]
    );
});

test('ON 과 OFF 는 사진 슬롯 4장과 전승 1장이 같은 순서·같은 날짜로 들어 있다 (빈칸만 차이)', () => {
    const on = buildPhotoSheetEntries(LECTURES, getPhotos, HERITAGE, { skipEmptyPhotos: true });
    const off = buildPhotoSheetEntries(LECTURES, getPhotos, HERITAGE, { skipEmptyPhotos: false });
    assert.deepEqual(
        on.map((e) => `${e.kind}:${e.key}:${e.dateKey}`),
        off.filter((e) => e.kind !== 'empty').map((e) => `${e.kind}:${e.key}:${e.dateKey}`)
    );
});

test('미리보기 showDate 와 한글 날짜 묶음(groupPhotoEntriesByDate)이 같은 경계·표기를 쓴다', () => {
    [true, false].forEach((skipEmptyPhotos) => {
        const entries = buildPhotoSheetEntries(LECTURES, getPhotos, HERITAGE, { skipEmptyPhotos });
        const groups = groupPhotoEntriesByDate(entries);
        const headerKeys = entries.filter((e) => e.showDate).map((e) => e.dateKey);
        assert.deepEqual(
            groups.map((g) => g.dateKey),
            headerKeys
        );
        assert.equal(groups[0].entries[0], entries[0]);
        groups.forEach((g) => {
            assert.equal(g.dateLabel, formatPhotoSheetDate(g.dateKey));
            g.entries.forEach((e) => assert.equal(e.dateKey, g.dateKey));
            assert.equal(g.entries[0].showDate, true);
        });
        // 날짜 표기 — '2026. 1. 10.' (한글 format(parseISO, 'yyyy. M. d.') 와 같은 표기)
        assert.equal(formatPhotoSheetDate('2026-01-10'), '2026. 1. 10.');
        assert.equal(formatPhotoSheetDate('2026-12-31'), '2026. 12. 31.');
    });
});

test('사진 없는 강습 빈칸 문구·날짜 정규화', () => {
    assert.equal(EMPTY_PHOTO_LABEL, '사진 없음');
    assert.equal(
        emptyPhotoCaption({ location: '가곡전수소', content: '사진 없는 1월 강습\n둘째 줄' }),
        '사진 없는 일정 · 가곡전수소 · 사진 없는 1월 강습'
    );
    assert.equal(emptyPhotoCaption({}), '사진 없는 일정');
    assert.equal(normalizePhotoDateKey('2026-01-10'), '2026-01-10');
    assert.equal(normalizePhotoDateKey('2026-01-10T09:00:00'), '2026-01-10');
});

test('사진이 하나도 없어도 ON 이면 0슬롯(출력할 사진 없음), OFF 면 빈칸 슬롯이 남는다', () => {
    const emptyPhotos = () => [];
    const on = buildPhotoSheetEntries(LECTURES, emptyPhotos, [], { skipEmptyPhotos: true });
    assert.equal(on.length, 0);
    const off = buildPhotoSheetEntries(LECTURES, emptyPhotos, [], { skipEmptyPhotos: false });
    assert.equal(off.length, LECTURES.length);
    assert.ok(off.every((e) => e.kind === 'empty'));
});
