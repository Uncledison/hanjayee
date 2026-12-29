// 내년도 전수교육계획서 — 1안(개요 2열 표 + 1~12월 연간 타임라인 바 + 정렬된 특별 일정 표) 검사.
//   · 예전 저장 구조(planScheduleText·planDefaultText·planItems 12칸)를 잃지 않고 옮긴다
//   · 「라벨 : 내용」 줄(스페이스 들여쓰기 포함)을 개요표 항목으로 자동 정리, 자유 문장은 1항목 폴백
//   · 특별 일정은 시작월 오름차순 → 끝월 오름차순으로 출력(미리보기·PDF·.hwpx 공통)
//   · 기존 핵심 서식(0.5mm #000000 외곽 · 0.12mm #787878 내부 · 서명 hp:pic 46301/12310·6891×3768·BEHIND_TEXT) 무회귀
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    DEFAULT_PLAN_NOTES,
    DEFAULT_PLAN_TEXT,
    PLAN_ANNUAL_ROW_LABEL,
    PLAN_COMMON_FALLBACK_LABEL,
    buildPlanRows,
    buildTimelineRows,
    createSpecialEvent,
    formatPlanPeriod,
    normalizeReportSettings,
    parseCommonPlanSections,
    resolvePlanSettings,
    sortSpecialEvents,
} from './reportSettings.js';
import { generateHwpxDocument, getPlanLayoutModel } from './hwpxGenerator.js';

const readZipEntry = async (blob, name) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const nameBytes = new TextEncoder().encode(name);
    for (let i = 0; i + 30 <= bytes.length; i += 1) {
        if (view.getUint32(i, true) !== 0x04034b50) continue;
        const nameLen = view.getUint16(i + 26, true);
        const size = view.getUint32(i + 18, true);
        if (nameLen !== nameBytes.length) continue;
        let same = true;
        for (let k = 0; k < nameBytes.length; k += 1) {
            if (bytes[i + 30 + k] !== nameBytes[k]) {
                same = false;
                break;
            }
        }
        if (!same) continue;
        const start = i + 30 + nameLen;
        return new TextDecoder().decode(bytes.subarray(start, start + size));
    }
    return null;
};

const sampleLectures = () => [
    {
        id: 'l-1',
        date: '2026-05-09',
        startTime: '10:00',
        endTime: '11:00',
        location: '한자이 가곡전수소',
        category: '교육',
        attendees: ['한자이', '구여필'],
        customAttendees: '',
        content: '5월 정기 강습',
    },
];

const withSignatureFetch = async (run) => {
    const originalFetch = globalThis.fetch;
    const sigBytes = await readFile(new URL('../../public/signature-hanjayee.png', import.meta.url));
    globalThis.fetch = async () => new Response(sigBytes, { status: 200 });
    try {
        return await run();
    } finally {
        globalThis.fetch = originalFetch;
    }
};

// 1안 계획서는 블록마다 표가 하나씩이다 — 머리글 2 · ① 개요 31 · ② 타임라인 32 · ③ 특별 일정 33 · 하단 제출 34
const PLAN_TBL_IDS = { header: 2, overview: 31, timeline: 32, special: 33, submit: 34 };

const planTableById = (sectionXml, id) => {
    const marker = `<hp:tbl id="${id}" zOrder="0"`;
    const start = sectionXml.indexOf(marker);
    assert.ok(start >= 0, `계획서 표(hp:tbl id=${id})가 있어야 한다`);
    const end = sectionXml.indexOf('</hp:tbl>', start);
    return sectionXml.slice(start, end + '</hp:tbl>'.length);
};

// 표 한 개의 행(<hp:tr>) 마다 칸 하나의 borderFillIDRef 를 순서대로 모은다
const tableRowFillIds = (tableXml) =>
    tableXml
        .split('<hp:tr>')
        .slice(1)
        .map((tr) => [...tr.matchAll(/<hp:tc [^>]*borderFillIDRef="(\d+)"/g)].map((m) => m[1]));

const tableRowTexts = (tableXml) =>
    tableXml
        .split('<hp:tr>')
        .slice(1)
        .map((tr) => [...tr.matchAll(/<hp:t>([\s\S]*?)<\/hp:t>/g)].map((m) => m[1]));

// header.xml 의 borderFill id → 채움색(없으면 null)
const borderFillColors = (headerXml) => {
    const map = new Map();
    headerXml
        .split('<hh:borderFill ')
        .slice(1)
        .forEach((block) => {
            const id = /^id="(\d+)"/.exec(block);
            const color = /faceColor="(#[0-9A-Fa-f]{6})"/.exec(block);
            if (id) map.set(id[1], color ? color[1].toUpperCase() : null);
        });
    return map;
};

// 캡처(사용자 화면) 그대로의 입력 — 개요 6줄(스페이스 들여쓰기 포함), 특별 일정은 뒤죽박죽 순서
const CAPTURE_COMMON = DEFAULT_PLAN_TEXT;
const CAPTURE_EVENTS = [
    { id: 'e1', startMonth: 4, endMonth: 8, content: '대전무형유산 공개행사 5월 예정' },
    { id: 'e2', startMonth: 10, endMonth: 10, content: '(이수자, 전수자 모두 참여 넷째주 토요일 계획)' },
    { id: 'e3', startMonth: 11, endMonth: 12, content: '한자이 정가연구원 정기공연 11월 예정-' },
    { id: 'e4', startMonth: 5, endMonth: 11, content: '전수학교 강의' },
];
const SORTED_PERIODS = ['4월 ~ 8월', '5월 ~ 11월', '10월', '11월 ~ 12월'];

// ───────────────────── 정규화 · 마이그레이션 ─────────────────────

test('계획서 정규화: 새 구조(commonPlan·specialEvents)를 그대로 읽는다', () => {
    const normalized = normalizeReportSettings({
        commonPlan: '매주 목요일 개별교육',
        specialEvents: [
            { id: 'e1', startMonth: 5, endMonth: 11, content: '전수학교 출강' },
            { id: 'e2', startMonth: 11, endMonth: 11, content: '정기 공연' },
        ],
    });
    assert.equal(normalized.commonPlan, '매주 목요일 개별교육');
    assert.equal(normalized.specialEvents.length, 2);
    assert.deepEqual(normalized.specialEvents[0], {
        id: 'e1',
        startMonth: 5,
        endMonth: 11,
        content: '전수학교 출강',
    });
    assert.deepEqual(normalized.specialEvents[1], {
        id: 'e2',
        startMonth: 11,
        endMonth: 11,
        content: '정기 공연',
    });
});

test('계획서 정규화: 예전 월별 저장 구조를 잃지 않고 마이그레이션한다', () => {
    const legacy = {
        part2Title: '전수장학생 사진',
        part3Title: '전승사진',
        submissionDate: '2026-12-22',
        planScheduleText: '매주 화요일 오후 2시~4시',
        planDefaultText: '교육대상자 : 이수자\n교육일정 : 매주 목요일 오후 2시~4시\n교육장소 : 전수소',
        planItems: [
            '',
            '',
            '',
            '5월 공개행사',
            '5월 공개행사',
            '',
            '',
            '',
            '',
            '10월 전체교육',
            '11월 정기공연',
            '11월 정기공연',
        ],
        organizationName: '가곡전수소 · 한자이',
        contactEmail: '',
    };
    const normalized = normalizeReportSettings(legacy);
    // 공통 일정이 기본 문구의 「교육일정 :」 줄에 반영된다
    assert.match(normalized.commonPlan, /교육일정 : 매주 화요일 오후 2시~4시/);
    assert.match(normalized.commonPlan, /교육대상자 : 이수자/);
    // 이어지는 달의 같은 메모는 하나의 기간 일정으로 묶인다
    assert.deepEqual(
        normalized.specialEvents.map(({ startMonth, endMonth, content }) => ({ startMonth, endMonth, content })),
        [
            { startMonth: 4, endMonth: 5, content: '5월 공개행사' },
            { startMonth: 10, endMonth: 10, content: '10월 전체교육' },
            { startMonth: 11, endMonth: 12, content: '11월 정기공연' },
        ]
    );
    // 1안 — 개요 3항목 + 정렬된 특별 일정 3행 + 타임라인(상시 1 + 특별 3)
    const resolved = resolvePlanSettings(normalized);
    assert.deepEqual(
        resolved.sections.map((s) => s.label),
        ['교육대상자', '교육일정', '교육장소']
    );
    assert.deepEqual(
        resolved.rows.map((r) => r.period),
        ['4월 ~ 5월', '10월', '11월 ~ 12월']
    );
    assert.equal(resolved.timelineRows.length, 4);
    assert.equal(resolved.timelineRows[0].label, PLAN_ANNUAL_ROW_LABEL);
});

test('계획서 정규화: 저장 값이 없으면 기본 계획(개요 + 기본 특별 일정)으로 돌아간다', () => {
    const normalized = normalizeReportSettings(null);
    assert.match(normalized.commonPlan, /교육대상자 : 이수자, 장학전수자, 전수자, 일반회원/);
    assert.ok(normalized.commonPlan.includes('매주 목요일 오후 2시~4시'));
    assert.ok(normalized.specialEvents.length > 0);
    // 기본 메모의 이어지는 구간(4~8월)이 하나의 기간 일정으로 묶인다
    assert.deepEqual(
        normalized.specialEvents.map(({ startMonth, endMonth }) => [startMonth, endMonth]),
        [
            [4, 8],
            [10, 10],
            [11, 12],
        ]
    );
    assert.equal(normalized.specialEvents[0].content, DEFAULT_PLAN_NOTES[3]);
    // 기본 개요는 4항목으로 정리된다
    const { sections } = resolvePlanSettings(null);
    assert.deepEqual(
        sections.map((s) => s.label),
        ['교육대상자', '교육일정', '교육장소', '교육지도자']
    );
});

test('계획서 정규화: 확실히 비운 새 구조(commonPlan "" · specialEvents [])는 빈 값 그대로 둔다', () => {
    const normalized = normalizeReportSettings({ commonPlan: '', specialEvents: [] });
    assert.equal(normalized.commonPlan, '');
    assert.deepEqual(normalized.specialEvents, []);
    const resolved = resolvePlanSettings(normalized);
    assert.deepEqual(resolved.sections, []);
    assert.deepEqual(resolved.rows, []);
    // 타임라인 첫 행(상시)은 늘 있다
    assert.equal(resolved.timelineRows.length, 1);
    assert.equal(resolved.timelineRows[0].kind, 'common');
});

test('계획서 정규화: 월 범위를 1~12 로 자르고 시작월>끝월은 바꾼다', () => {
    const normalized = normalizeReportSettings({
        commonPlan: '',
        specialEvents: [
            { id: 'a', startMonth: 11, endMonth: 5, content: '역방향' },
            { id: 'b', startMonth: 0, endMonth: 13, content: '범위 밖' },
        ],
    });
    assert.deepEqual(
        normalized.specialEvents.map((e) => [e.startMonth, e.endMonth]),
        [
            [5, 11],
            [1, 12],
        ]
    );
});

test('기간 문구 — 단일 월은 "11월", 기간은 "5월 ~ 11월"', () => {
    assert.equal(formatPlanPeriod(11, 11), '11월');
    assert.equal(formatPlanPeriod(5, 11), '5월 ~ 11월');
    assert.equal(formatPlanPeriod(11, 5), '5월 ~ 11월');
    assert.equal(formatPlanPeriod('5', '11'), '5월 ~ 11월');
});

// ───────────────────── 개요표 파싱 · 특별 일정 정렬 ─────────────────────

test('개요표 파싱: 스페이스 들여쓰기 줄을 앞 항목에 이어 붙이고, 두 줄 이상은 • 글머리표로 정리한다', () => {
    const sections = parseCommonPlanSections(CAPTURE_COMMON);
    assert.deepEqual(
        sections.map((s) => s.label),
        ['교육대상자', '교육일정', '교육장소', '교육지도자']
    );
    assert.deepEqual(sections[0].lines, ['이수자, 장학전수자, 전수자, 일반회원']);
    // 이어지는 줄의 선행 스페이스는 사라지고 • 글머리표가 붙는다
    assert.deepEqual(sections[1].lines, [
        '• 매주 목요일 오후 2시~4시 이수자 및 전수자 개별교육',
        '• 마지막주 토요일 이수자 및 전수자 전체교육 및 연습',
    ]);
    // 「한자이 가곡전수소(개별교육),」 끝의 쉼표는 떼고 다음 줄을 이어 붙인다
    assert.deepEqual(sections[2].lines, [
        '• 한자이 가곡전수소(개별교육)',
        '• 대전무형문화재 전수회관(전체교육)',
    ]);
    assert.deepEqual(sections[3].lines, ['보유자 및 전승교육사']);
    // 어느 줄에도 앞 공백이 남지 않는다
    sections.forEach((s) => s.lines.forEach((line) => assert.equal(line, line.trim())));
    // 한 줄짜리 항목은 글머리표 없이 그대로
    assert.equal(sections[0].lines[0].startsWith('•'), false);
});

test('개요표 파싱: 「라벨 : 내용」이 없는 자유 문장은 「연중 공통 계획」 1항목으로 폴백한다', () => {
    const free = parseCommonPlanSections('  매주 목요일 오후 2시~4시 개별교육\n  마지막주 토요일 전체교육  ');
    assert.equal(free.length, 1);
    assert.equal(free[0].label, PLAN_COMMON_FALLBACK_LABEL);
    assert.deepEqual(free[0].lines, ['매주 목요일 오후 2시~4시 개별교육', '마지막주 토요일 전체교육']);
    // 시각 표기(14:00)가 들어간 문장도 라벨로 잘못 잡지 않는다
    const time = parseCommonPlanSections('매주 목요일 14:00 개별교육');
    assert.equal(time.length, 1);
    assert.equal(time[0].label, PLAN_COMMON_FALLBACK_LABEL);
    // 빈 문자열이면 항목 없음
    assert.deepEqual(parseCommonPlanSections('   \n  '), []);
});

test('특별 일정 정렬: 뒤죽박죽 입력 순서와 상관없이 시작월 → 끝월 오름차순', () => {
    const sorted = sortSpecialEvents(CAPTURE_EVENTS);
    assert.deepEqual(
        sorted.map((e) => [e.id, e.startMonth, e.endMonth]),
        [
            ['e1', 4, 8],
            ['e4', 5, 11],
            ['e2', 10, 10],
            ['e3', 11, 12],
        ]
    );
    // 시작월이 같으면 끝월 오름차순
    const sameStart = sortSpecialEvents([
        { id: 'x', startMonth: 5, endMonth: 11, content: '긴 기간' },
        { id: 'y', startMonth: 5, endMonth: 6, content: '짧은 기간' },
    ]);
    assert.deepEqual(sameStart.map((e) => e.id), ['y', 'x']);
    // 원본 배열은 바뀌지 않는다
    assert.deepEqual(CAPTURE_EVENTS.map((e) => e.id), ['e1', 'e2', 'e3', 'e4']);
});

test('1안 행 모델 — 특별 일정 표는 정렬된 특별 일정만, 타임라인은 상시 1행 + 특별 일정 행', () => {
    const rows = buildPlanRows({ specialEvents: CAPTURE_EVENTS });
    assert.deepEqual(rows.map((r) => r.period), SORTED_PERIODS);
    assert.deepEqual(rows.map((r) => r.kind), ['special', 'special', 'special', 'special']);
    // 내용이 빈 일정은 빠진다
    const filtered = buildPlanRows({
        specialEvents: [{ id: 'e', startMonth: 11, endMonth: 11, content: '   ' }],
    });
    assert.deepEqual(filtered, []);

    const timeline = buildTimelineRows({ specialEvents: CAPTURE_EVENTS });
    assert.equal(timeline.length, 5);
    assert.deepEqual(
        { kind: timeline[0].kind, group: timeline[0].group, label: timeline[0].label },
        { kind: 'common', group: '정기', label: '정기 전수교육 (상시)' }
    );
    assert.deepEqual([timeline[0].startMonth, timeline[0].endMonth], [1, 12]);
    assert.deepEqual(
        timeline.slice(1).map((r) => [r.group, r.startMonth, r.endMonth]),
        [
            ['특별', 4, 8],
            ['특별', 5, 11],
            ['특별', 10, 10],
            ['특별', 11, 12],
        ]
    );
    // 새 일정 기본값 — 단일 월, 빈 내용
    const created = createSpecialEvent();
    assert.equal(created.startMonth, 1);
    assert.equal(created.endMonth, 1);
    assert.equal(created.content, '');
    assert.ok(created.id);
});

// ───────────────────── 레이아웃 모델 ─────────────────────

test('1안 레이아웃 모델 — 4블록 순서·타임라인 음영 칸·서명 좌표 그대로·A4 한 장 75~88%', () => {
    const plan = resolvePlanSettings({ commonPlan: CAPTURE_COMMON, specialEvents: CAPTURE_EVENTS });
    const layout = getPlanLayoutModel(plan, {
        planYear: 2027,
        reportDate: new Date(2026, 11, 22),
        heritageTitle: '가 곡',
    });
    const blocks = ['table', 'overview', 'timeline', 'special', 'submit'];
    blocks.forEach((key, i) => {
        assert.ok(layout[key].top > 0);
        assert.ok(layout[key].height > 0);
        if (i > 0) assert.ok(layout[key].top >= layout[blocks[i - 1]].top + layout[blocks[i - 1]].height);
    });
    // 서명 좌표·크기 무회귀
    assert.equal(layout.signature.horzOffset, 46301);
    assert.equal(layout.signature.vertOffset, 12310);
    assert.equal(layout.signature.width, 6891);
    assert.equal(layout.signature.height, 3768);

    // ① 개요 4항목 (교육일정·교육장소는 2줄)
    assert.deepEqual(
        layout.overview.rows.map((r) => [r.label, r.lines.length]),
        [
            ['교육대상자', 1],
            ['교육일정', 2],
            ['교육장소', 2],
            ['교육지도자', 1],
        ]
    );
    assert.equal(layout.overview.colWidths.length, 2);

    // ② 타임라인 — 구분·항목 + 12개월 = 14열, 상시 행은 12칸 모두, 특별 일정은 기간 칸만
    assert.equal(layout.timeline.colWidths.length, 14);
    assert.deepEqual(layout.timeline.months, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal(layout.timeline.rows.length, 5);
    assert.deepEqual(
        layout.timeline.rows[0].cells.map((c) => c.filled),
        Array(12).fill(true)
    );
    assert.ok(layout.timeline.rows[0].cells.every((c) => c.kind === 'common'));
    const filledMonths = (row) => row.cells.filter((c) => c.filled).map((c) => c.month);
    assert.deepEqual(filledMonths(layout.timeline.rows[1]), [4, 5, 6, 7, 8]);
    assert.deepEqual(filledMonths(layout.timeline.rows[2]), [5, 6, 7, 8, 9, 10, 11]);
    assert.deepEqual(filledMonths(layout.timeline.rows[3]), [10]);
    assert.deepEqual(filledMonths(layout.timeline.rows[4]), [11, 12]);
    assert.ok(layout.timeline.rows.slice(1).every((r) => r.cells.filter((c) => c.filled).every((c) => c.kind === 'special')));

    // ③ 특별 일정 표 — 정렬된 4행
    assert.deepEqual(layout.special.rows.map((r) => r.period), SORTED_PERIODS);
    assert.deepEqual(layout.special.rows.map((r) => r.content), [
        '대전무형유산 공개행사 5월 예정',
        '전수학교 강의',
        '(이수자, 전수자 모두 참여 넷째주 토요일 계획)',
        '한자이 정가연구원 정기공연 11월 예정-',
    ]);

    // A4 한 장 75~88% 높이
    const fillRatio = layout.contentBottom / layout.page.height;
    assert.ok(fillRatio >= 0.75 && fillRatio <= 0.88, `fillRatio=${fillRatio.toFixed(3)}`);
    assert.equal(layout.comfort, 1);
});

test('1안 레이아웃 모델 — 빈 값이어도 표 틀은 유지하고, 특별 일정이 많으면 여백을 줄여 한 장에 맞춘다', () => {
    const blank = getPlanLayoutModel(resolvePlanSettings({ commonPlan: '', specialEvents: [] }), {
        planYear: 2027,
        reportDate: new Date(2026, 11, 22),
    });
    assert.equal(blank.overview.rows.length, 1);
    assert.equal(blank.overview.rows[0].label, PLAN_COMMON_FALLBACK_LABEL);
    assert.equal(blank.timeline.rows.length, 1);
    assert.equal(blank.special.rows.length, 1);
    assert.equal(blank.special.rows[0].content, '');

    // 8개까지는 여백을 비례로 줄여 A4 88%(74084 hu) 안에 넣는다
    const many = Array.from({ length: 8 }, (_, i) => ({
        id: `m${i}`,
        startMonth: (i % 12) + 1,
        endMonth: Math.min(12, ((i % 12) + 1) + (i % 3)),
        content: `특별 일정 ${i + 1}`,
    }));
    const dense = getPlanLayoutModel(resolvePlanSettings({ commonPlan: CAPTURE_COMMON, specialEvents: many }), {
        planYear: 2027,
        reportDate: new Date(2026, 11, 22),
    });
    assert.ok(dense.comfort < 1, '여백을 줄여야 한다');
    assert.ok(dense.contentBottom / dense.page.height <= 0.88, `fill=${dense.contentBottom / dense.page.height}`);
});

// ───────────────────── 1안 .hwpx XML ─────────────────────

test('1안 .hwpx: 머리글 상자 · ① 개요표(2열·불릿) · ② 타임라인(14열) · ③ 특별 일정 표 · 하단 제출 상자가 차례로 나온다', async () => {
    await withSignatureFetch(async () => {
        const blob = await generateHwpxDocument(sampleLectures(), {
            reportSettings: { commonPlan: CAPTURE_COMMON, specialEvents: CAPTURE_EVENTS },
        });
        const section = await readZipEntry(blob, 'Contents/section0.xml');
        const header = await readZipEntry(blob, 'Contents/header.xml');
        assert.ok(section && header);

        const order = [PLAN_TBL_IDS.header, PLAN_TBL_IDS.overview, PLAN_TBL_IDS.timeline, PLAN_TBL_IDS.special, PLAN_TBL_IDS.submit].map(
            (id) => section.indexOf(`<hp:tbl id="${id}" zOrder="0"`)
        );
        order.forEach((pos) => assert.ok(pos > 0));
        assert.deepEqual([...order].sort((a, b) => a - b), order, '머리글 → ① → ② → ③ → 하단 순서');
        // 계획서 제목 문단은 새 쪽에서 시작한다(pageBreak="1")
        assert.match(section, /pageBreak="1"[^>]*>[\s\S]{0,200}?2027년 전수교육 계획서/);

        // ⓗ 머리글 상자 — 원래 5열 1행 그대로
        const headerTbl = planTableById(section, PLAN_TBL_IDS.header);
        assert.match(headerTbl, /rowCnt="1" colCnt="5"/);
        assert.ok(headerTbl.includes('<hp:t>가 곡</hp:t>'));
        assert.ok(headerTbl.includes('<hp:t>한 자 이 (서명)</hp:t>'));
        assert.ok(headerTbl.includes('<hp:t>무형유산</hp:t>'));
        assert.ok(headerTbl.includes('<hp:t>보유자명/</hp:t>'));

        // ① 개요표 — 띠 1행 + 항목 4행 = 5행, 라벨 | 내용 2열
        const overviewTbl = planTableById(section, PLAN_TBL_IDS.overview);
        assert.match(overviewTbl, /rowCnt="5" colCnt="2"/);
        assert.ok(overviewTbl.includes('<hp:t>① 연중 교육 개요</hp:t>'));
        const ovTexts = tableRowTexts(overviewTbl);
        assert.deepEqual(ovTexts[1].slice(0, 2), ['교육대상자', '이수자, 장학전수자, 전수자, 일반회원']);
        assert.deepEqual(ovTexts[2].slice(0, 2), ['교육일정', '• 매주 목요일 오후 2시~4시 이수자 및 전수자 개별교육']);
        assert.ok(overviewTbl.includes('<hp:t>• 마지막주 토요일 이수자 및 전수자 전체교육 및 연습</hp:t>'));
        assert.deepEqual(ovTexts[3].slice(0, 2), ['교육장소', '• 한자이 가곡전수소(개별교육)']);
        assert.ok(overviewTbl.includes('<hp:t>• 대전무형문화재 전수회관(전체교육)</hp:t>'));
        assert.deepEqual(ovTexts[4].slice(0, 2), ['교육지도자', '보유자 및 전승교육사']);
        // 스페이스 들여쓰기하던 옛 줄(앞 공백)이 그대로 남아 있지 않다
        assert.ok(!overviewTbl.includes('<hp:t>           마지막주'));
        assert.ok(!overviewTbl.includes('<hp:t>           대전무형문화재'));
        // 라벨 칸은 한지 베이지(#F7F3EC), 띠 칸은 연한 청회색(#EDF2F6)
        const fillColors = borderFillColors(header);
        const ovFills = tableRowFillIds(overviewTbl);
        assert.equal(fillColors.get(ovFills[0][0]), '#EDF2F6');
        for (let r = 1; r <= 4; r += 1) assert.equal(fillColors.get(ovFills[r][0]), '#F7F3EC');

        // ② 타임라인 — 띠 1 + 머리글 1 + (상시 1 + 특별 4) = 7행, 구분 | 항목 | 1~12월 = 14열
        const timelineTbl = planTableById(section, PLAN_TBL_IDS.timeline);
        assert.match(timelineTbl, /rowCnt="7" colCnt="14"/);
        assert.ok(timelineTbl.includes('<hp:t>② 2027년 연간 추진 일정</hp:t>'));
        const tlTexts = tableRowTexts(timelineTbl);
        assert.deepEqual(tlTexts[1], ['구분', '항목', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
        assert.deepEqual(tlTexts[2].slice(0, 2), ['정기', '정기 전수교육 (상시)']);
        assert.deepEqual(tlTexts[3].slice(0, 2), ['특별', '대전무형유산 공개행사 5월 예정']);
        assert.deepEqual(tlTexts[4].slice(0, 2), ['특별', '전수학교 강의']);
        assert.ok(tlTexts[5][1].includes('이수자, 전수자 모두 참여'));
        assert.ok(tlTexts[6][1].includes('한자이 정가연구원 정기공연 11월 예정'));
        // 칸 채움 — 상시 행(3행)은 12칸 모두 상시 색(#DCE5EE), 특별 행(4행)은 4~8월만 특별 색(#B4C6D8)
        const tlFills = tableRowFillIds(timelineTbl);
        const cellColor = (row, col) => fillColors.get(tlFills[row][col]) ?? null;
        for (let col = 2; col < 14; col += 1) assert.equal(cellColor(2, col), '#DCE5EE', `상시 ${col - 1}월`);
        for (let col = 2; col < 14; col += 1) {
            const month = col - 1;
            const expected = month >= 4 && month <= 8 ? '#B4C6D8' : null;
            assert.equal(cellColor(3, col), expected, `4~8월 ${month}월 칸`);
        }
        for (let col = 2; col < 14; col += 1) {
            const month = col - 1;
            const expected = month >= 5 && month <= 11 ? '#B4C6D8' : null;
            assert.equal(cellColor(4, col), expected, `5~11월 ${month}월 칸`);
        }
        // 머리글 줄은 회색(#F2F2F2) 채움
        assert.equal(cellColor(1, 0), '#F2F2F2');
        assert.equal(cellColor(1, 13), '#F2F2F2');

        // ③ 특별 일정 표 — 띠 1 + 머리글 1 + 4행 = 6행, 입력 순서와 상관없이 정렬되어 나온다
        const specialTbl = planTableById(section, PLAN_TBL_IDS.special);
        assert.match(specialTbl, /rowCnt="6" colCnt="2"/);
        assert.ok(specialTbl.includes('<hp:t>③ 주요 행사 및 특별 일정</hp:t>'));
        const spTexts = tableRowTexts(specialTbl);
        assert.deepEqual(spTexts[1], ['기간', '세부 내용']);
        assert.deepEqual(spTexts.slice(2).map((row) => row[0]), SORTED_PERIODS);
        assert.deepEqual(spTexts.slice(2).map((row) => row[1]), [
            '대전무형유산 공개행사 5월 예정',
            '전수학교 강의',
            '(이수자, 전수자 모두 참여 넷째주 토요일 계획)',
            '한자이 정가연구원 정기공연 11월 예정-',
        ]);

        // ⓣ 하단 제출 상자 — 1열 1행
        const submitTbl = planTableById(section, PLAN_TBL_IDS.submit);
        assert.match(submitTbl, /rowCnt="1" colCnt="1"/);
        assert.ok(submitTbl.includes('제17조에 따라 위와 같이'));
        assert.ok(submitTbl.includes('<hp:t>대전광역시장 귀하</hp:t>'));
        assert.match(submitTbl, /2026년 12월 22일/);
    });
});

test('1안 .hwpx: 개요가 비면 「연중 공통 계획」 빈 행, 특별 일정이 없으면 빈 행 1개로 표 틀을 유지한다', async () => {
    await withSignatureFetch(async () => {
        const blob = await generateHwpxDocument(sampleLectures(), {
            reportSettings: { commonPlan: '', specialEvents: [] },
        });
        const section = await readZipEntry(blob, 'Contents/section0.xml');
        const overviewTbl = planTableById(section, PLAN_TBL_IDS.overview);
        assert.match(overviewTbl, /rowCnt="2" colCnt="2"/);
        assert.ok(overviewTbl.includes(`<hp:t>${PLAN_COMMON_FALLBACK_LABEL}</hp:t>`));
        // 타임라인: 띠 + 머리글 + 상시 1행
        const timelineTbl = planTableById(section, PLAN_TBL_IDS.timeline);
        assert.match(timelineTbl, /rowCnt="3" colCnt="14"/);
        assert.ok(timelineTbl.includes('<hp:t>정기 전수교육 (상시)</hp:t>'));
        // 특별 일정 표: 띠 + 머리글 + 빈 행 1개
        const specialTbl = planTableById(section, PLAN_TBL_IDS.special);
        assert.match(specialTbl, /rowCnt="3" colCnt="2"/);
    });
});

test('1안 .hwpx: 예전 저장 값(월별 구조)으로 만들어도 개요·정렬된 특별 일정으로 나온다', async () => {
    await withSignatureFetch(async () => {
        const blob = await generateHwpxDocument(sampleLectures(), {
            reportSettings: {
                planScheduleText: '매주 목요일 오후 2시~4시',
                planDefaultText: '교육대상자 : 이수자\n교육일정 : 매주 목요일 오후 2시~4시',
                planItems: ['', '', '', '5월 공개행사', '5월 공개행사', '', '', '', '', '', '11월 정기공연', '11월 정기공연'],
            },
        });
        const section = await readZipEntry(blob, 'Contents/section0.xml');
        const overviewTbl = planTableById(section, PLAN_TBL_IDS.overview);
        assert.ok(overviewTbl.includes('<hp:t>교육대상자</hp:t>'));
        assert.ok(overviewTbl.includes('<hp:t>이수자</hp:t>'));
        assert.ok(overviewTbl.includes('<hp:t>교육일정</hp:t>'));
        assert.ok(overviewTbl.includes('<hp:t>매주 목요일 오후 2시~4시</hp:t>'));
        const spTexts = tableRowTexts(planTableById(section, PLAN_TBL_IDS.special));
        assert.deepEqual(spTexts.slice(2).map((row) => row[0]), ['4월 ~ 5월', '11월 ~ 12월']);
        assert.ok(spTexts.slice(2)[0][1].includes('5월 공개행사'));
        assert.ok(spTexts.slice(2)[1][1].includes('11월 정기공연'));
    });
});

test('.hwpx 핵심 서식 무회귀: 0.5mm #000000 외곽 · 0.12mm #787878 내부 · 서명 46301/12310·6891×3768·BEHIND_TEXT', async () => {
    await withSignatureFetch(async () => {
        const blob = await generateHwpxDocument(sampleLectures(), {
            reportSettings: { commonPlan: CAPTURE_COMMON, specialEvents: CAPTURE_EVENTS },
        });
        const header = await readZipEntry(blob, 'Contents/header.xml');
        assert.ok(header);
        assert.ok(header.includes('width="0.5 mm" color="#000000"'), '0.5mm #000000 외곽 테두리');
        assert.ok(header.includes('width="0.12 mm" color="#787878"'), '0.12mm #787878 내부 테두리');

        const section = await readZipEntry(blob, 'Contents/section0.xml');
        assert.ok(section);
        const pic = section.slice(section.indexOf('<hp:pic '), section.lastIndexOf('</hp:pic>') + '</hp:pic>'.length);
        assert.ok(pic.includes('textWrap="BEHIND_TEXT"'));
        assert.match(pic, /horzOffset="46301"/);
        assert.match(pic, /vertOffset="12310"/);
        assert.match(pic, /<hp:sz width="6891" widthRelTo="ABSOLUTE" height="3768"/);
        assert.match(pic, /<hp:curSz width="6891" height="3768"\/>/);
        // 서명 그림은 머리글 상자 표 바로 뒤(같은 문단·같은 run)에 있다
        const headerEnd = section.indexOf('</hp:tbl>', section.indexOf('<hp:tbl id="2" zOrder="0"'));
        assert.ok(section.indexOf('<hp:pic id="1280232493"') > headerEnd);
        // 명단 「변경 및 신규」 강제 쪽 나눔은 그대로(별도 생성기) — 계획서 블록 문단은 next 여백으로 띄운다
        assert.ok(header.includes('<hh:paraPr id="15"'));
    });
});
