// 내년도 전수교육계획서 — 2층 구조(연중 공통 + 특별 일정) 정규화·마이그레이션과 안 A .hwpx XML 검사.
//   · 예전 저장 구조(planScheduleText·planDefaultText·planItems 12칸)를 잃지 않고 옮긴다
//   · 계획표는 맨 위 「연중 (1~12월)」 1행 + 특별 일정 행들(기간 「5월 ~ 11월」 / 「11월」)
//   · 기존 핵심 서식(0.5mm #000000 외곽 · 0.12mm #787878 내부 · 서명 hp:pic 46301/12310·6891×3768·BEHIND_TEXT) 무회귀
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    DEFAULT_PLAN_NOTES,
    PLAN_COMMON_PERIOD_LABEL,
    buildPlanRows,
    createSpecialEvent,
    formatPlanPeriod,
    normalizeReportSettings,
    resolvePlanSettings,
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

const planTableXmlOf = (sectionXml) => {
    const start = sectionXml.indexOf('<hp:tbl id="2"');
    assert.ok(start >= 0, '2부 계획서 표(hp:tbl id="2")가 있어야 한다');
    const end = sectionXml.indexOf('</hp:tbl>', start);
    return sectionXml.slice(start, end + '</hp:tbl>'.length);
};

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
    // 새 구조 필드가 저장 객체에 그대로 들어간다
    const resolved = resolvePlanSettings(normalized);
    assert.equal(resolved.rows.length, 4);
    assert.equal(resolved.rows[0].period, PLAN_COMMON_PERIOD_LABEL);
    assert.equal(resolved.rows[1].period, '4월 ~ 5월');
    assert.equal(resolved.rows[3].period, '11월 ~ 12월');
});

test('계획서 정규화: 저장 값이 없으면 기본 계획(연중 공통 + 기본 특별 일정)으로 돌아간다', () => {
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
});

test('계획서 정규화: 확실히 비운 새 구조(commonPlan "" · specialEvents [])는 빈 값 그대로 둔다', () => {
    const normalized = normalizeReportSettings({ commonPlan: '', specialEvents: [] });
    assert.equal(normalized.commonPlan, '');
    assert.deepEqual(normalized.specialEvents, []);
    assert.deepEqual(resolvePlanSettings(normalized).rows, []);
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

test('안 A 행 모델 — 맨 위 「연중 (1~12월)」 1행 + 특별 일정 행, 빈 내용은 빠진다', () => {
    const rows = buildPlanRows({
        commonPlan: '연중 공통 계획',
        specialEvents: [
            { id: 'e1', startMonth: 5, endMonth: 11, content: '전수학교 출강' },
            { id: 'e2', startMonth: 11, endMonth: 11, content: '   ' },
            { id: 'e3', startMonth: 11, endMonth: 11, content: '정기 공연' },
        ],
    });
    assert.deepEqual(
        rows.map((r) => ({ kind: r.kind, period: r.period, content: r.content })),
        [
            { kind: 'common', period: '연중 (1~12월)', content: '연중 공통 계획' },
            { kind: 'special', period: '5월 ~ 11월', content: '전수학교 출강' },
            { kind: 'special', period: '11월', content: '정기 공연' },
        ]
    );
    // commonPlan 이 비면 연중 행이 없다
    const noCommon = buildPlanRows({
        commonPlan: '  ',
        specialEvents: [{ id: 'e1', startMonth: 11, endMonth: 11, content: '정기 공연' }],
    });
    assert.equal(noCommon.length, 1);
    assert.equal(noCommon[0].period, '11월');
    // 새 일정 기본값 — 단일 월, 빈 내용
    const created = createSpecialEvent();
    assert.equal(created.startMonth, 1);
    assert.equal(created.endMonth, 1);
    assert.equal(created.content, '');
    assert.ok(created.id);
});

test('계획서 레이아웃 모델 — 행은 내용 줄 수로 높이가 정해지고 서명 좌표는 그대로다', () => {
    const layout = getPlanLayoutModel(
        [
            { id: 'common', kind: 'common', period: '연중 (1~12월)', content: '교육대상자 : 이수자' },
            { id: 'e1', kind: 'special', period: '5월 ~ 11월', content: '전수학교 출강' },
        ],
        { planYear: 2027, reportDate: new Date(2026, 11, 22), heritageTitle: '가 곡' }
    );
    assert.equal(layout.rows.length, 2);
    assert.deepEqual(layout.rows[0].periodLines, ['연중 (1~12월)']);
    assert.equal(layout.table.rowHeights.length, 2);
    assert.equal(layout.table.rowsTotalH, layout.table.rowHeights[0] + layout.table.rowHeights[1]);
    assert.equal(layout.signature.horzOffset, 46301);
    assert.equal(layout.signature.vertOffset, 12310);
    assert.equal(layout.signature.width, 6891);
    assert.equal(layout.signature.height, 3768);
    // 내용이 없으면 빈 행 1개로 표 양식을 유지한다
    const empty = getPlanLayoutModel([]);
    assert.equal(empty.rows.length, 1);
    assert.equal(empty.rows[0].content, '');
});

// ───────────────────── 안 A .hwpx XML ─────────────────────

test('안 A .hwpx: 계획표가 「연중 (1~12월)」 1행 + 특별 일정 행으로 나오고 월별 12행은 없다', async () => {
    await withSignatureFetch(async () => {
        const blob = await generateHwpxDocument(sampleLectures(), {
            reportSettings: {
                commonPlan: '교육대상자 : 이수자, 장학전수자, 전수자, 일반회원\n교육일정 : 매주 목요일 오후 2시~4시',
                specialEvents: [
                    { id: 'e1', startMonth: 5, endMonth: 11, content: '전수학교 출강' },
                    { id: 'e2', startMonth: 11, endMonth: 11, content: '정기 공연' },
                ],
            },
        });
        const section = await readZipEntry(blob, 'Contents/section0.xml');
        assert.ok(section);
        const planXml = planTableXmlOf(section);

        // 정보 행 1 + 세부 행 3(연중 + 특별 2) + 제출 행 1 = 5행
        assert.match(planXml, /rowCnt="5"/);
        assert.ok(planXml.includes('<hp:t>연중 (1~12월)</hp:t>'), '연중 (1~12월) 기간 칸');
        assert.ok(planXml.includes('<hp:t>5월 ~ 11월</hp:t>'), '5월 ~ 11월 기간 칸');
        assert.ok(planXml.includes('<hp:t>11월</hp:t>'), '11월 기간 칸');
        assert.ok(planXml.includes('전수학교 출강'));
        assert.ok(planXml.includes('정기 공연'));
        assert.ok(planXml.includes('교육대상자 : 이수자, 장학전수자, 전수자, 일반회원'));
        // 월별 1~12월 행은 더 이상 없다 — 「11월」 칸은 이번 시험의 특별 일정(11월 정기 공연) 기간 칸 하나뿐
        for (let m = 1; m <= 12; m += 1) {
            if (m === 11) continue;
            assert.ok(!planXml.includes(`<hp:t>${m}월</hp:t>`), `${m}월 단독 행이 없어야 한다`);
        }
        assert.equal(planXml.split('<hp:t>11월</hp:t>').length - 1, 1, '11월 기간 칸은 특별 일정 1행뿐');
        // 왼쪽 세로 머리글(전수교육 세부계획)이 세부 행 전체(3행)를 덮는다
        assert.match(planXml, /<hp:cellSpan colSpan="1" rowSpan="3"\/>/);
        // 계획서 제목 문단은 새 쪽에서 시작한다(pageBreak="1")
        assert.match(section, /pageBreak="1"[^>]*>[\s\S]{0,200}?2027년 전수교육 계획서/);
    });
});

test('안 A .hwpx: commonPlan 이 비면 연중 행 없이 특별 일정만, 모두 비면 빈 행 1개', async () => {
    await withSignatureFetch(async () => {
        const onlySpecial = await generateHwpxDocument(sampleLectures(), {
            reportSettings: {
                commonPlan: '',
                specialEvents: [{ id: 'e1', startMonth: 11, endMonth: 11, content: '정기 공연' }],
            },
        });
        const xml1 = planTableXmlOf(await readZipEntry(onlySpecial, 'Contents/section0.xml'));
        assert.match(xml1, /rowCnt="3"/);
        assert.ok(!xml1.includes('연중 (1~12월)'));
        assert.ok(xml1.includes('정기 공연'));

        const blank = await generateHwpxDocument(sampleLectures(), {
            reportSettings: { commonPlan: '', specialEvents: [] },
        });
        const xml2 = planTableXmlOf(await readZipEntry(blank, 'Contents/section0.xml'));
        assert.match(xml2, /rowCnt="3"/);
        assert.ok(!xml2.includes('연중 (1~12월)'));
    });
});

test('안 A .hwpx: 예전 저장 값(월별 구조)으로 만들어도 공통·특별 일정으로 나온다', async () => {
    await withSignatureFetch(async () => {
        const blob = await generateHwpxDocument(sampleLectures(), {
            reportSettings: {
                planScheduleText: '매주 목요일 오후 2시~4시',
                planDefaultText: '교육대상자 : 이수자\n교육일정 : 매주 목요일 오후 2시~4시',
                planItems: ['', '', '', '5월 공개행사', '5월 공개행사', '', '', '', '', '', '11월 정기공연', '11월 정기공연'],
            },
        });
        const planXml = planTableXmlOf(await readZipEntry(blob, 'Contents/section0.xml'));
        assert.ok(planXml.includes('<hp:t>연중 (1~12월)</hp:t>'));
        assert.ok(planXml.includes('<hp:t>4월 ~ 5월</hp:t>'));
        assert.ok(planXml.includes('5월 공개행사'));
        assert.ok(planXml.includes('<hp:t>11월 ~ 12월</hp:t>'));
        assert.ok(planXml.includes('11월 정기공연'));
        // 정보 1 + (연중 1 + 특별 2) + 제출 1 = 5행
        assert.match(planXml, /rowCnt="5"/);
    });
});

test('.hwpx 핵심 서식 무회귀: 0.5mm #000000 외곽 · 0.12mm #787878 내부 · 서명 46301/12310·6891×3768·BEHIND_TEXT', async () => {
    await withSignatureFetch(async () => {
        const blob = await generateHwpxDocument(sampleLectures(), {
            reportSettings: {
                commonPlan: '연중 공통',
                specialEvents: [{ id: 'e1', startMonth: 5, endMonth: 11, content: '전수학교 출강' }],
            },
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
        // 하단 조례·제출 문구(11pt) · 날짜(9pt) · 대전광역시장 귀하(13pt) 글자 크기
        assert.ok(section.includes('제17조에 따라 위와 같이'));
        assert.ok(section.includes('<hp:t>대전광역시장 귀하</hp:t>'));
    });
});
