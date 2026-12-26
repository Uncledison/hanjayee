import { format, parseISO } from 'date-fns';
import { resolvePartTitles } from './reportSettings';
import { formatStudentCaption } from './studentRoles';

// A4 용지(59528) 좌우 여백(8504*2) 제외 본문 폭 = 42520 HWPUNIT
const COL_WIDTHS = [3500, 5400, 8200, 6400, 13820, 5200];
const TOTAL_WIDTH = COL_WIDTHS.reduce((sum, w) => sum + w, 0);
const LINE_HEIGHT = 1600; // 10pt × 줄간격 160%
const ROW_PADDING_Y = 150;
const MIN_ROW_HEIGHT = 2000;
const CELL_MARGIN_X = 283;
const CELL_MARGIN_Y = 141;

// ---------------------------------------------------------------------------
// 2부 · 전수장학생 사진 페이지 규격 (HWPUNIT: 1mm = 7200/25.4 ≈ 283.4646 hu)
//   A4(59528×84186 hu = 210×297mm)에서 좌우 여백 8504 hu(30mm)×2를 뺀 본문 폭 = 42520 hu(150mm).
//   사진 최대 폭은 본문 폭 그대로 150mm(PHOTO_MAX_W = 42520 hu) — 좌우가 꽉 차게.
//   표 없이 가운데 정렬 문단으로 사진 1장 + 캡션 1줄. 글꼴은 1부와 같은 '맑은 고딕'.
//   텍스트 위계는 1부 제목·본문과 맞춘다:
//     제목  '전수장학생 사진'  16pt 굵게 #000000 (1부 제목과 동일 · 2부 맨 처음 1번만)
//     날짜  '2026. 1. 10.'     12pt 굵게 #111111 (왼쪽 정렬 · 날짜가 바뀔 때마다)
//     캡션  '송철규 전수장학생'(전수장학생 5명) · '김영미'(일반 회원·게스트) · '단체'  10pt 보통 #222222 (가운데 정렬 · 장소·행사명 없음)
//   한 쪽에는 사진을 딱 2장만 둔다. 3번째·5번째… 사진 차례에 pageBreak="1"을 걸어
//   (새 날짜 문단이 앞에 있으면 그 날짜 문단에) 강제로 다음 쪽을 시작한다.
//   빈 줄(실제 빈 <hp:p> 1개, 1200 hu ≈ 4.2mm)은
//     · 날짜 ↔ 사진 사이,
//     · 캡션 ↔ 같은 쪽의 다음 사진 사이 — 같은 날짜여도 무조건, 다음 날짜 앞도 동일.
//   쪽의 마지막 사진 캡션 뒤에는 넣지 않는다(빈 줄만 다음 쪽으로 넘어가지 않게).
//   실제 한컴 한글 A4 세로(84186 hu, 위 5668 · 아래 4252 제외 본문 74266 hu = 262mm) 기준.
//   사진 세로 상한 96mm(PHOTO_MAX_H = 27213 hu)는 사용자가 실제 한글에서 확인한 값 —
//   96mm를 넘으면 사진이 다음 쪽으로 넘어간다. 쪽 높이 예산:
//     제목  1600 + 줄간격 480 + next 240                       = 2320
//     날짜  1200 + 줄간격 240 + next 160                       = 1600
//     빈줄  1000 + 줄간격 200                                   = 1200  (날짜 뒤·캡션 뒤 엔터 1줄)
//     사진  27213 + next 280                                    = 27493
//     캡션  prev 200 + 1000 + 줄간격 200 + next 200             = 1600
//   · 첫 쪽, 날짜 2개(제목+날짜A+빈줄+사진1+캡션1+빈줄+날짜B+빈줄+사진2+캡션2)
//       = 2320 + 2×1600 + 3×1200 + 2×27493 + 2×1600 = 67306 hu
//   · 첫 쪽, 같은 날짜 2장(제목+날짜+빈줄+사진1+캡션1+빈줄+사진2+캡션2)
//       = 2320 + 1600 + 2×1200 + 2×27493 + 2×1600 = 64506 hu
//   · 일반 쪽 같은 날짜 2장(날짜+빈줄+사진1+캡션1+빈줄+사진2+캡션2)
//       = 1600 + 2×1200 + 2×27493 + 2×1600 = 62186 hu
//   · 일반 쪽 날짜 2개 = 2×1600 + 3×1200 + 2×27493 + 2×1600 = 64986 hu
//   가장 큰 쪽 = 67306 hu ≤ 74266 hu (여유 6960 hu ≈ 24.6mm).
//   사진과 캡션 사이 = 사진 next 280 + 캡션 prev 200 = 480 hu (약 1.7mm).
//   사진 크기(비율 유지, PHOTO_MAX_W × PHOTO_MAX_H = 150mm × 96mm 상자 안):
//     가로 16:9 → 42520×23918 (150.0×84.4mm · 폭 그대로 150mm)
//     가로 4:3  → 36284×27213 (128.0×96.0mm) · 정사각 1:1 → 27213×27213 (96.0×96.0mm)
//     세로 3:4  → 20410×27213 (72.0×96.0mm) · 세로 9:16 → 15307×27213 (54.0×96.0mm)
// ---------------------------------------------------------------------------
const HWPUNIT_PER_MM = 7200 / 25.4; // 1inch = 25.4mm = 7200 hu
const PHOTO_MAX_W = Math.round(150 * HWPUNIT_PER_MM); // 150mm = 42520 hu — 본문 폭(42520)과 같다
const PHOTO_MAX_H = Math.round(96 * HWPUNIT_PER_MM); // 96mm = 27213 hu — 사용자가 실제 한글에서 확인한 세로 상한
const PHOTO_PER_PAGE = 2; // 한 쪽에 딱 2장 (강제 쪽 나눔)
const PHOTO_SHEET_BODY_LIMIT = 74266; // A4 본문 높이 84186 − 5668(위) − 4252(아래) (hu)
const PHOTO_TITLE_VERT = 1600; // 제목 16pt
const PHOTO_DATE_VERT = 1200; // 날짜 12pt
const PHOTO_CAPTION_VERT = 1000; // 캡션 글자 10pt
const PHOTO_TITLE_CHARPR = 4; // 16pt 굵게 #000000 (1부 제목 charPr 2와 동일 규격)
const PHOTO_DATE_CHARPR = 5; // 12pt 굵게 #111111
const PHOTO_CAPTION_CHARPR = 3; // 10pt 보통 #222222
const PHOTO_TITLE_SPACING = 480; // 16pt × 130% 줄간격
const PHOTO_DATE_SPACING = 240; // 12pt × 120% 줄간격
const PHOTO_CAPTION_SPACING = 200; // 10pt × 120% 줄간격
const PHOTO_TITLE_NEXT = 240; // 제목 아래 여백
const PHOTO_DATE_NEXT = 160; // 날짜 아래 여백
const PHOTO_IMAGE_NEXT = 280; // 사진 문단 next 여백 (200~280)
const PHOTO_CAPTION_PREV = 200; // 캡션 문단 prev 여백 (140~200) → 사진과 약 480 hu(≈1.7mm) 띄움
const PHOTO_CAPTION_NEXT = 200; // 캡션 문단 next 여백 — 캡션 뒤 빈 줄(1200)이 다음 사진과 띄운다
const PHOTO_TITLE_PARA = 2; // 가운데, 130%, next 240
const PHOTO_DATE_PARA = 3; // 왼쪽, 120%, next 160, keepWithNext
const PHOTO_IMAGE_PARA = 4; // 가운데, 100%, next 280, keepWithNext(사진이 캡션과 떨어지지 않게)
const PHOTO_CAPTION_PARA = 5; // 가운데, 120%, prev 200, next 200
const PHOTO_BLANK_PARA = 6; // 빈 줄 문단(10pt, 120%, 여백 0) — 날짜↔사진, 캡션↔같은 쪽 다음 사진(같은 날짜 포함) 사이 엔터 1줄
// 빈 줄 문단(실제 <hp:p> 1개) 높이: 10pt 글자 + 줄간격 200 hu = 1200 hu (약 4.2mm)
const PHOTO_BLANK_VERT = 1000; // 빈 줄 문단 글자 높이 10pt
const PHOTO_BLANK_SPACING = 200; // 빈 줄 문단 줄간격 10pt × 120%

// 2부 쪽 높이 예산 계산식 — 검증 스크립트와 화면 계산에서 그대로 쓴다.
export const getPhotoSheetLayoutBudget = () => {
    const titleBlock = PHOTO_TITLE_VERT + PHOTO_TITLE_SPACING + PHOTO_TITLE_NEXT;
    const dateBlock = PHOTO_DATE_VERT + PHOTO_DATE_SPACING + PHOTO_DATE_NEXT;
    const blankBlock = PHOTO_BLANK_VERT + PHOTO_BLANK_SPACING;
    const photoBlock = PHOTO_MAX_H + PHOTO_IMAGE_NEXT;
    const captionBlock = PHOTO_CAPTION_PREV + PHOTO_CAPTION_VERT + PHOTO_CAPTION_SPACING + PHOTO_CAPTION_NEXT;
    // 한 쪽에 같은 날짜 사진 2장: (제목) + 날짜 + 빈 줄 2(날짜↔사진, 캡션1↔사진2) + 사진 2 + 캡션 2
    const normalPage = dateBlock + 2 * blankBlock + PHOTO_PER_PAGE * photoBlock + PHOTO_PER_PAGE * captionBlock;
    const firstPageSameDate = titleBlock + normalPage;
    // 한 쪽에 날짜 2개(사진 1장씩): (제목) + 날짜 2 + 빈 줄 3(날짜↔사진 2 + 캡션1↔날짜B 1) + 사진 2 + 캡션 2
    const twoDatesPage = 2 * dateBlock + 3 * blankBlock + PHOTO_PER_PAGE * photoBlock + PHOTO_PER_PAGE * captionBlock;
    const firstPage = titleBlock + twoDatesPage;
    const worstPage = Math.max(firstPage, firstPageSameDate, normalPage, twoDatesPage);
    return {
        titleBlock,
        dateBlock,
        blankBlock,
        photoBlock,
        captionBlock,
        firstPage,
        firstPageSameDate,
        normalPage,
        twoDatesPage,
        worstPage,
        limit: PHOTO_SHEET_BODY_LIMIT,
        headroom: PHOTO_SHEET_BODY_LIMIT - worstPage,
        fits: worstPage <= PHOTO_SHEET_BODY_LIMIT,
        photoMaxW: PHOTO_MAX_W,
        photoMaxH: PHOTO_MAX_H,
        photoMaxWmm: Number((PHOTO_MAX_W / HWPUNIT_PER_MM).toFixed(2)),
        photoMaxHmm: Number((PHOTO_MAX_H / HWPUNIT_PER_MM).toFixed(2)),
    };
};

const charOffsetWidth = (ch) => {
    if (ch === ' ') return 350;
    const code = ch.codePointAt(0);
    const isWide =
        (code >= 0x1100 && code <= 0x11ff) || // 한글 자모
        (code >= 0x2e80 && code <= 0xd7ff) || // CJK · 한글 음절
        (code >= 0xf900 && code <= 0xfaff) ||
        (code >= 0xff00 && code <= 0xff60);
    return isWide ? 1000 : 560;
};

// 셀 안에서 줄바꿈되었을 때의 줄 시작 위치(UTF-16 인덱스)를 보수적으로 계산한다.
const getLineStarts = (text, width) => {
    const innerWidth = Math.max(1, width - CELL_MARGIN_X * 2);
    const s = String(text ?? '');
    if (!s) return [0];
    const starts = [0];
    let lineWidth = 0;
    let offset = 0;
    for (const ch of s) {
        const w = charOffsetWidth(ch);
        if (lineWidth + w > innerWidth && lineWidth > 0) {
            starts.push(offset);
            lineWidth = 0;
        }
        lineWidth += w;
        offset += ch.length;
    }
    return starts;
};

const countWrappedLines = (text, width) => getLineStarts(text, width).length;

const calcRowHeight = (texts, widths) => {
    const maxLines = Math.max(
        1,
        ...texts.map((text, i) => countWrappedLines(text, widths[i]))
    );
    return Math.max(MIN_ROW_HEIGHT, maxLines * LINE_HEIGHT + CELL_MARGIN_Y * 2 + ROW_PADDING_Y);
};

const escapeXml = (str) =>
    String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

// CRC32 테이블 (순수 JS STORE ZIP 생성용)
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();

const crc32 = (bytes) => {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
};

const createZipBlob = (entries) => {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const { name, content } of entries) {
        const nameBytes = encoder.encode(name);
        const dataBytes = typeof content === 'string' ? encoder.encode(content) : content;
        const crc = crc32(dataBytes);
        const size = dataBytes.length;

        // Local file header (30 bytes + filename)
        const local = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true); // UTF-8
        lv.setUint16(8, 0, true); // STORE
        lv.setUint16(10, 0, true);
        lv.setUint16(12, 0, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, size, true);
        lv.setUint32(22, size, true);
        lv.setUint16(26, nameBytes.length, true);
        lv.setUint16(28, 0, true);
        local.set(nameBytes, 30);

        localParts.push(local, dataBytes);

        // Central directory header (46 bytes + filename)
        const central = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(central.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, 0, true);
        cv.setUint16(14, 0, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, size, true);
        cv.setUint32(24, size, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint16(30, 0, true);
        cv.setUint16(32, 0, true);
        cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true);
        cv.setUint32(38, 0, true);
        cv.setUint32(42, offset, true);
        central.set(nameBytes, 46);

        centralParts.push(central);
        offset += local.length + dataBytes.length;
    }

    const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], {
        type: 'application/hwp+zip',
    });
};

// ---------------------------------------------------------------------------
// HWPX(OWPML) 네임스페이스 — 한컴오피스 2024가 생성하는 헤더/섹션과 동일한 선언
// ---------------------------------------------------------------------------
const HWPX_NS =
    'xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" ' +
    'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" ' +
    'xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" ' +
    'xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" ' +
    'xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" ' +
    'xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" ' +
    'xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" ' +
    'xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" ' +
    'xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
    'xmlns:opf="http://www.idpf.org/2007/opf/" ' +
    'xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" ' +
    'xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" ' +
    'xmlns:epub="http://www.idpf.org/2007/ops" ' +
    'xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"';

const FONT_FACES = ['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER'];

const buildFontfacesXml = () => {
    const fontXml =
        '<hh:font id="0" face="맑은 고딕" type="TTF" isEmbedded="0">' +
        '<hh:typeInfo familyType="FCAT_GOTHIC" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/>' +
        '</hh:font>';
    return (
        `<hh:fontfaces itemCnt="${FONT_FACES.length}">` +
        FONT_FACES.map((lang) => `<hh:fontface lang="${lang}" fontCnt="1">${fontXml}</hh:fontface>`).join('') +
        '</hh:fontfaces>'
    );
};

const buildBorderFillXml = (id, { line = 'NONE', width = '0.1 mm', fill = null } = {}) => {
    const side = `<hh:leftBorder type="${line}" width="${width}" color="#000000"/>` +
        `<hh:rightBorder type="${line}" width="${width}" color="#000000"/>` +
        `<hh:topBorder type="${line}" width="${width}" color="#000000"/>` +
        `<hh:bottomBorder type="${line}" width="${width}" color="#000000"/>` +
        `<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>`;
    const fillXml = fill
        ? `<hc:fillBrush><hc:winBrush faceColor="${fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>`
        : '';
    return (
        `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">` +
        `<hh:slash type="NONE" Crooked="0" isCounter="0"/>` +
        `<hh:backSlash type="NONE" Crooked="0" isCounter="0"/>` +
        side +
        fillXml +
        '</hh:borderFill>'
    );
};

const buildBorderFillsXml = () => {
    const fills = [
        // id 1: 페이지 테두리(없음)
        buildBorderFillXml(1, { line: 'NONE', width: '0.1 mm' }),
        // id 2: 글자/문단 테두리(없음) + 배경 없음
        buildBorderFillXml(2, { line: 'NONE', width: '0.1 mm', fill: 'none' }),
        // id 3: 표 본문 셀 테두리(실선)
        buildBorderFillXml(3, { line: 'SOLID', width: '0.12 mm' }),
        // id 4: 표 머리글 셀 테두리(실선) + 회색 배경
        buildBorderFillXml(4, { line: 'SOLID', width: '0.12 mm', fill: '#E0E0E0' }),
    ];
    return `<hh:borderFills itemCnt="${fills.length}">${fills.join('')}</hh:borderFills>`;
};

const buildCharPrXml = (id, { height = 1000, bold = false, color = '#000000' } = {}) => (
    `<hh:charPr id="${id}" height="${height}" textColor="${color}" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">` +
    '<hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' +
    '<hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>' +
    '<hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' +
    '<hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>' +
    '<hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' +
    (bold ? '<hh:bold/>' : '') +
    '<hh:underline type="NONE" shape="SOLID" color="#000000"/>' +
    '<hh:strikeout shape="NONE" color="#000000"/>' +
    '<hh:outline type="NONE"/>' +
    '<hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>' +
    '</hh:charPr>'
);

const buildCharPropertiesXml = () => {
    const props = [
        buildCharPrXml(0, { height: 1000, bold: false }),
        buildCharPrXml(1, { height: 1000, bold: true }),
        // 2: 1부·2부 제목(16pt 굵게 #000000) — 2부 제목 charPr 4와 같은 규격
        buildCharPrXml(2, { height: 1600, bold: true }),
        // 3: 사진 캡션(10pt 보통 #222222)  4: 사진 페이지 제목(16pt 굵게 #000000)  5: 날짜(12pt 굵게 #111111)
        buildCharPrXml(3, { height: PHOTO_CAPTION_VERT, bold: false, color: '#222222' }),
        buildCharPrXml(4, { height: PHOTO_TITLE_VERT, bold: true, color: '#000000' }),
        buildCharPrXml(5, { height: PHOTO_DATE_VERT, bold: true, color: '#111111' }),
    ];
    return `<hh:charProperties itemCnt="${props.length}">${props.join('')}</hh:charProperties>`;
};

const buildParaPrXml = (
    id,
    horizontal,
    { lineSpacing = 160, prev = 0, next = 0, keepWithNext = false } = {}
) => {
    const margin =
        `<hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/>` +
        `<hc:prev value="${prev}" unit="HWPUNIT"/><hc:next value="${next}" unit="HWPUNIT"/></hh:margin>`;
    const spacingLine = `<hh:lineSpacing type="PERCENT" value="${lineSpacing}" unit="HWPUNIT"/>`;
    return (
        `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0" textDir="LTR">` +
        `<hh:align horizontal="${horizontal}" vertical="BASELINE"/>` +
        '<hh:heading type="NONE" idRef="0" level="0"/>' +
        `<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="BREAK_WORD" widowOrphan="0" keepWithNext="${keepWithNext ? 1 : 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>` +
        '<hh:autoSpacing eAsianEng="0" eAsianNum="0"/>' +
        '<hp:switch>' +
        '<hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">' +
        margin +
        spacingLine +
        '</hp:case>' +
        '<hp:default>' +
        margin +
        spacingLine +
        '</hp:default>' +
        '</hp:switch>' +
        '<hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/>' +
        '</hh:paraPr>'
    );
};

const buildParaPropertiesXml = () => (
    `<hh:paraProperties itemCnt="7">` +
    buildParaPrXml(0, 'LEFT') +
    buildParaPrXml(1, 'CENTER') +
    // 2부 사진 페이지 전용 — 사진-캡션 사이 여백(next 280 + prev 200)을 두고,
    // 캡션 아래에는 빈 줄 문단(1200 hu)이 다음 사진과의 한 줄을 만든다.
    // 한 쪽 예산(PHOTO_SHEET_BODY_LIMIT) 안에 2장씩 들어간다.
    buildParaPrXml(PHOTO_TITLE_PARA, 'CENTER', { lineSpacing: 130, next: PHOTO_TITLE_NEXT }) +
    buildParaPrXml(PHOTO_DATE_PARA, 'LEFT', { lineSpacing: 120, next: PHOTO_DATE_NEXT, keepWithNext: true }) +
    buildParaPrXml(PHOTO_IMAGE_PARA, 'CENTER', { lineSpacing: 100, next: PHOTO_IMAGE_NEXT, keepWithNext: true }) +
    buildParaPrXml(PHOTO_CAPTION_PARA, 'CENTER', { lineSpacing: 120, prev: PHOTO_CAPTION_PREV, next: PHOTO_CAPTION_NEXT }) +
    // 6: 빈 줄(엔터) — 날짜/빈줄/사진이 쪽 경계에서 떨어지지 않게 keepWithNext
    buildParaPrXml(PHOTO_BLANK_PARA, 'LEFT', { lineSpacing: 120, keepWithNext: true }) +
    '</hh:paraProperties>'
);

const TAB_PROPERTIES_XML =
    '<hh:tabProperties itemCnt="3">' +
    '<hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/>' +
    '<hh:tabPr id="1" autoTabLeft="1" autoTabRight="0"/>' +
    '<hh:tabPr id="2" autoTabLeft="0" autoTabRight="1"/>' +
    '</hh:tabProperties>';

const NUMBERINGS_XML =
    '<hh:numberings itemCnt="1">' +
    '<hh:numbering id="1" start="0">' +
    '<hh:paraHead start="1" level="1" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0">^1.</hh:paraHead>' +
    '<hh:paraHead start="1" level="2" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="HANGUL_SYLLABLE" charPrIDRef="4294967295" checkable="0">^2.</hh:paraHead>' +
    '<hh:paraHead start="1" level="3" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0">^3)</hh:paraHead>' +
    '<hh:paraHead start="1" level="4" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="HANGUL_SYLLABLE" charPrIDRef="4294967295" checkable="0">^4)</hh:paraHead>' +
    '<hh:paraHead start="1" level="5" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0">(^5)</hh:paraHead>' +
    '<hh:paraHead start="1" level="6" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="HANGUL_SYLLABLE" charPrIDRef="4294967295" checkable="0">(^6)</hh:paraHead>' +
    '<hh:paraHead start="1" level="7" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="CIRCLED_DIGIT" charPrIDRef="4294967295" checkable="1">^7</hh:paraHead>' +
    '<hh:paraHead start="1" level="8" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="CIRCLED_HANGUL_SYLLABLE" charPrIDRef="4294967295" checkable="1">^8</hh:paraHead>' +
    '<hh:paraHead start="1" level="9" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="HANGUL_JAMO" charPrIDRef="4294967295" checkable="0"/>' +
    '<hh:paraHead start="1" level="10" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="ROMAN_SMALL" charPrIDRef="4294967295" checkable="1"/>' +
    '</hh:numbering>' +
    '</hh:numberings>';

const STYLES_XML =
    '<hh:styles itemCnt="1">' +
    '<hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/>' +
    '</hh:styles>';

const buildHeaderXml = () => (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
    `<hh:head ${HWPX_NS} version="1.5" secCnt="1">` +
    '<hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/>' +
    '<hh:refList>' +
    buildFontfacesXml() +
    buildBorderFillsXml() +
    buildCharPropertiesXml() +
    TAB_PROPERTIES_XML +
    NUMBERINGS_XML +
    buildParaPropertiesXml() +
    STYLES_XML +
    '</hh:refList>' +
    '<hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument>' +
    '<hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption>' +
    '<hh:metaTag>{"name":""}</hh:metaTag>' +
    '<hh:trackchageConfig flags="56"/>' +
    '</hh:head>'
);

const buildLinesegXml = ({ vertsize = 1000, baseline = 850, horzsize = TOTAL_WIDTH, lineStarts = null, spacing: spacingOverride = null, textheight = null } = {}) => {
    const spacing = spacingOverride != null ? spacingOverride : Math.round(vertsize * 0.6);
    const th = textheight != null ? textheight : vertsize;
    if (!lineStarts || lineStarts.length === 0) {
        return `<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="${vertsize}" textheight="${th}" baseline="${baseline}" spacing="${spacing}" horzpos="0" horzsize="${horzsize}" flags="393216"/></hp:linesegarray>`;
    }
    const lineHeight = Math.round(vertsize * 1.6);
    const segs = lineStarts
        .map(
            (textpos, i) =>
                `<hp:lineseg textpos="${textpos}" vertpos="${i * lineHeight}" vertsize="${vertsize}" textheight="${th}" baseline="${baseline}" spacing="${spacing}" horzpos="0" horzsize="${horzsize}" flags="393216"/>`
        )
        .join('');
    return `<hp:linesegarray>${segs}</hp:linesegarray>`;
};

const buildCellXml = ({ pId, text, colAddr, rowAddr, rowSpan = 1, width, height, isHeader = false, bold = false, alignCenter = true }) => {
    const borderFillIDRef = isHeader ? 4 : 3;
    const paraPrIDRef = alignCenter ? 1 : 0;
    const charPrIDRef = bold || isHeader ? 1 : 0;
    const textXml = text === '' ? '<hp:t/>' : `<hp:t>${escapeXml(text)}</hp:t>`;
    const innerWidth = Math.max(0, width - CELL_MARGIN_X * 2);
    const lineStarts = getLineStarts(text, width);

    return `<hp:tc name="" header="${isHeader ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${borderFillIDRef}">
  <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
    <hp:p id="${pId}" paraPrIDRef="${paraPrIDRef}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="${charPrIDRef}">${textXml}</hp:run>
      ${buildLinesegXml({ horzsize: innerWidth, lineStarts })}
    </hp:p>
  </hp:subList>
  <hp:cellAddr colAddr="${colAddr}" rowAddr="${rowAddr}"/>
  <hp:cellSpan colSpan="1" rowSpan="${rowSpan}"/>
  <hp:cellSz width="${width}" height="${height}"/>
  <hp:cellMargin left="${CELL_MARGIN_X}" right="${CELL_MARGIN_X}" top="${CELL_MARGIN_Y}" bottom="${CELL_MARGIN_Y}"/>
</hp:tc>`;
};

const buildSecPrXml = () => (
    '<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">' +
    '<hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>' +
    '<hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>' +
    '<hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>' +
    '<hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>' +
    '<hp:pagePr landscape="WIDELY" width="59528" height="84186" gutterType="LEFT_ONLY">' +
    '<hp:margin header="4252" footer="4252" gutter="0" left="8504" right="8504" top="5668" bottom="4252"/>' +
    '</hp:pagePr>' +
    '<hp:footNotePr>' +
    '<hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/>' +
    '<hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/>' +
    '<hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/>' +
    '<hp:numbering type="CONTINUOUS" newNum="1"/>' +
    '<hp:placement place="EACH_COLUMN" beneathText="0"/>' +
    '</hp:footNotePr>' +
    '<hp:endNotePr>' +
    '<hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/>' +
    '<hp:noteLine length="14692344" type="SOLID" width="0.12 mm" color="#000000"/>' +
    '<hp:noteSpacing betweenNotes="0" belowLine="567" aboveLine="850"/>' +
    '<hp:numbering type="CONTINUOUS" newNum="1"/>' +
    '<hp:placement place="END_OF_DOCUMENT" beneathText="0"/>' +
    '</hp:endNotePr>' +
    '<hp:pageBorderFill type="BOTH" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>' +
    '<hp:pageBorderFill type="EVEN" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>' +
    '<hp:pageBorderFill type="ODD" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>' +
    '</hp:secPr>'
);

// ---------------------------------------------------------------------------
// 2부 · 전수장학생 사진 페이지 — 사진 불러오기 · 이미지 조각(hp:pic) · 가운데 정렬 문단(표 없음)
// ---------------------------------------------------------------------------

const PHOTO_FETCH_TIMEOUT_MS = 20000;

const readJpegSize = (bytes) => {
    if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) {
            i += 1;
            continue;
        }
        const marker = bytes[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            i += 2;
            continue;
        }
        const len = (bytes[i + 2] << 8) | bytes[i + 3];
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            const h = (bytes[i + 5] << 8) | bytes[i + 6];
            const w = (bytes[i + 7] << 8) | bytes[i + 8];
            return { w, h };
        }
        i += 2 + len;
    }
    return null;
};

const decodeImage = async (blob) => {
    if (typeof createImageBitmap === 'function') {
        try {
            const bmp = await createImageBitmap(blob);
            return {
                src: bmp,
                w: bmp.width,
                h: bmp.height,
                close: () => {
                    if (typeof bmp.close === 'function') bmp.close();
                },
            };
        } catch {
            // 아래 Image 경로로 재시도
        }
    }
    if (typeof document === 'undefined') return null;
    return new Promise((resolve) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve({ src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => {} });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(null);
        };
        img.src = url;
    });
};

const canvasToJpegBytes = (source, w, h) =>
    new Promise((resolve) => {
        if (typeof document === 'undefined') {
            resolve(null);
            return;
        }
        try {
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(source, 0, 0, w, h);
            canvas.toBlob(async (blob) => {
                if (!blob) {
                    resolve(null);
                    return;
                }
                resolve(new Uint8Array(await blob.arrayBuffer()));
            }, 'image/jpeg', 0.85);
        } catch {
            resolve(null);
        }
    });

/** 사진 URL → JPEG 바이트 + 픽셀 크기. 실패하면 throw (해당 칸만 안내 문구로 넘어감) */
const loadPhotoAsset = async (url) => {
    if (!url) throw new Error('사진 주소가 없습니다.');
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), PHOTO_FETCH_TIMEOUT_MS) : null;
    let res;
    try {
        res = await fetch(url, {
            mode: 'cors',
            credentials: 'omit',
            signal: controller ? controller.signal : undefined,
        });
    } finally {
        if (timer) clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`사진 응답 오류 (${res.status})`);

    const blob = await res.blob();
    const mime = String(blob.type || '').toLowerCase();
    let bytes = new Uint8Array(await blob.arrayBuffer());

    const decoded = await decodeImage(mime ? blob : new Blob([bytes], { type: 'image/jpeg' }));
    let pixW = decoded ? decoded.w : 0;
    let pixH = decoded ? decoded.h : 0;

    if (decoded && mime && !mime.includes('jpeg') && !mime.includes('jpg')) {
        const jpg = await canvasToJpegBytes(decoded.src, pixW, pixH);
        if (!jpg) {
            decoded.close();
            throw new Error(`JPEG로 변환할 수 없는 사진 형식: ${mime}`);
        }
        bytes = jpg;
    }
    if (decoded) decoded.close();

    if (!pixW || !pixH) {
        const parsed = readJpegSize(bytes);
        if (parsed) {
            pixW = parsed.w;
            pixH = parsed.h;
        }
    }
    if (!pixW || !pixH) {
        pixW = 1200;
        pixH = 900;
    }
    return { bytes, pixW, pixH };
};

const computePhotoDisplay = (pixW, pixH) => {
    const w = Math.max(1, pixW || 1200);
    const h = Math.max(1, pixH || 900);
    const scale = Math.min(PHOTO_MAX_W / w, PHOTO_MAX_H / h);
    return {
        displayW: Math.max(1, Math.round(w * scale)),
        displayH: Math.max(1, Math.round(h * scale)),
    };
};

const buildPhotoCaption = ({ photo }) => {
    // 전수장학생 5명: "{이름} 전수장학생" / 일반 회원·게스트: "{이름}" / 단체 사진(빈 이름): "단체"
    // — 장소·행사명은 넣지 않는다.
    return formatStudentCaption(photo.attendee_name);
};

// 한컴오피스가 저장하는 그림 개체(hp:pic) 순서·태그를 그대로 따른다.
// treatAsChar="1"(글자처럼 취급)이라 문단 안에서 글자처럼 흐르고, 가운데 정렬 문단에서는 사진도 가운데 놓인다.
const buildPicXml = ({ picId, itemId, displayW, displayH, pixW, pixH }) => {
    const halfW = Math.round(displayW / 2);
    const halfH = Math.round(displayH / 2);
    const dimW = Math.max(1, Math.round(pixW * 75));
    const dimH = Math.max(1, Math.round(pixH * 75));
    return `<hp:pic id="${picId}" zOrder="${picId}" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${500000 + picId}" reverse="0">` +
        '<hp:offset x="0" y="0"/>' +
        `<hp:orgSz width="${displayW}" height="${displayH}"/>` +
        `<hp:curSz width="${displayW}" height="${displayH}"/>` +
        '<hp:flip horizontal="0" vertical="0"/>' +
        `<hp:rotationInfo angle="0" centerX="${halfW}" centerY="${halfH}" rotateimage="1"/>` +
        '<hp:renderingInfo>' +
        '<hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>' +
        '<hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>' +
        '<hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>' +
        '</hp:renderingInfo>' +
        `<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${displayW}" y="0"/><hc:pt2 x="${displayW}" y="${displayH}"/><hc:pt3 x="0" y="${displayH}"/></hp:imgRect>` +
        `<hp:imgClip left="0" right="${dimW}" top="0" bottom="${dimH}"/>` +
        '<hp:effects/>' +
        '<hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
        `<hp:imgDim dimwidth="${dimW}" dimheight="${dimH}"/>` +
        `<hc:img binaryItemIDRef="${itemId}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>` +
        `<hp:sz width="${displayW}" widthRelTo="ABSOLUTE" height="${displayH}" heightRelTo="ABSOLUTE" protect="0"/>` +
        '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
        '<hp:outMargin left="0" right="0" top="0" bottom="0"/>' +
        '<hp:shapeComment>사진</hp:shapeComment>' +
        '</hp:pic>';
};

// 사진 1장 — 가운데 정렬 문단(표 없음). pageBreak=true면 그 사진부터 새 쪽을 시작한다.
const buildPhotoParagraph = (alloc, entry, pageBreak = false) => {
    const breakAttr = pageBreak ? '1' : '0';
    if (entry && entry.ok) {
        const picXml = buildPicXml({
            picId: alloc.nextPic(),
            itemId: entry.itemId,
            displayW: entry.displayW,
            displayH: entry.displayH,
            pixW: entry.pixW,
            pixH: entry.pixH,
        });
        return (
            `<hp:p id="${alloc.nextPid()}" paraPrIDRef="${PHOTO_IMAGE_PARA}" styleIDRef="0" pageBreak="${breakAttr}" columnBreak="0" merged="0">` +
                `<hp:run charPrIDRef="0">${picXml}<hp:t/></hp:run>` +
                buildLinesegXml({
                    vertsize: entry.displayH,
                    textheight: entry.displayH,
                    baseline: Math.round(entry.displayH * 0.85),
                    horzsize: TOTAL_WIDTH,
                    spacing: 0,
                }) +
                '</hp:p>'
        );
    }
    return (
        `<hp:p id="${alloc.nextPid()}" paraPrIDRef="${PHOTO_CAPTION_PARA}" styleIDRef="0" pageBreak="${breakAttr}" columnBreak="0" merged="0">` +
            `<hp:run charPrIDRef="${PHOTO_CAPTION_CHARPR}"><hp:t>사진을 불러오지 못했습니다</hp:t></hp:run>` +
            buildLinesegXml({ vertsize: PHOTO_CAPTION_VERT, baseline: Math.round(PHOTO_CAPTION_VERT * 0.85), horzsize: TOTAL_WIDTH, spacing: PHOTO_CAPTION_SPACING }) +
            '</hp:p>'
    );
};

// 빈 줄 문단(엔터 1줄) — 날짜↔사진, 캡션↔같은 쪽의 다음 사진(같은 날짜 포함)·다음 날짜 사이에 넣는다.
// 실제 빈 <hp:p> 문단 1개라 한글에서 커서로 지우거나 줄여 보기 쉽다. 높이 1200 hu(약 4.2mm).
const buildPhotoBlankParagraph = (alloc) => (
    `<hp:p id="${alloc.nextPid()}" paraPrIDRef="${PHOTO_BLANK_PARA}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
    '<hp:run charPrIDRef="0"><hp:t/></hp:run>' +
    buildLinesegXml({ vertsize: PHOTO_BLANK_VERT, baseline: Math.round(PHOTO_BLANK_VERT * 0.85), horzsize: TOTAL_WIDTH, spacing: PHOTO_BLANK_SPACING }) +
    '</hp:p>'
);

// 사진 바로 아래 캡션 — 가운데 정렬 문단. 위 여백은 paraPr 5의 prev(200 hu)가 맡는다.
const buildPhotoCaptionParagraph = (alloc, caption) => (
    `<hp:p id="${alloc.nextPid()}" paraPrIDRef="${PHOTO_CAPTION_PARA}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
    `<hp:run charPrIDRef="${PHOTO_CAPTION_CHARPR}"><hp:t>${escapeXml(caption)}</hp:t></hp:run>` +
    buildLinesegXml({ vertsize: PHOTO_CAPTION_VERT, baseline: Math.round(PHOTO_CAPTION_VERT * 0.85), horzsize: TOTAL_WIDTH, spacing: PHOTO_CAPTION_SPACING }) +
    '</hp:p>'
);

// 2부 · 전수장학생 사진 — 제목은 맨 처음 1번만(새 쪽 시작) 출력하고 날짜가 바뀌면 날짜 소제목.
// 한 쪽에 사진은 딱 PHOTO_PER_PAGE(2)장만 둔다. 3번째·5번째… 사진 차례가 되면
//   · 그 사진 앞에 새 날짜 문단이 있으면 그 날짜 문단에,
//   · 같은 날짜가 이어지면 그 사진 문단에
// pageBreak="1"을 걸어 강제로 다음 쪽을 시작한다.
// 빈 줄은 날짜 바로 아래(날짜↔사진)와, 같은 쪽에 다음 사진(같은 날짜든 다음 날짜든)이 이어지는
// 캡션 바로 뒤에 넣는다. 쪽이 찬 사진의 캡션 뒤에는 넣지 않는다(다음 장은 새 쪽에서 시작).
const buildPhotoSheetXml = (dateGroups, alloc, titleText) => {
    let xml = '';
    let photosOnPage = 0;

    dateGroups.forEach(({ date, entries }, groupIndex) => {
        // 페이지 제목 — 가운데 정렬, 2부 맨 처음에만 새 쪽으로 시작한다.
        if (groupIndex === 0) {
            xml +=
                `<hp:p id="${alloc.nextPid()}" paraPrIDRef="${PHOTO_TITLE_PARA}" styleIDRef="0" pageBreak="1" columnBreak="0" merged="0">` +
                `<hp:run charPrIDRef="${PHOTO_TITLE_CHARPR}"><hp:t>${escapeXml(titleText)}</hp:t></hp:run>` +
                buildLinesegXml({ vertsize: PHOTO_TITLE_VERT, baseline: Math.round(PHOTO_TITLE_VERT * 0.85), horzsize: TOTAL_WIDTH, spacing: PHOTO_TITLE_SPACING }) +
                '</hp:p>';
        }

        // 날짜 — 왼쪽 정렬, 날짜가 바뀔 때마다 한 줄. 바로 뒤 빈 줄을 거쳐 사진과 떨어지지 않게 keepWithNext.
        // 앞 쪽에 사진이 이미 2장 찼다면 날짜 문단에서 새 쪽을 시작한다(날짜만 남는 고아 줄 방지).
        // 앞 사진 캡션 뒤의 빈 줄은 그 사진이 쪽의 마지막이었으면 이미 생략했으므로 여기서 따로 넣지 않는다.
        let datePageBreak = false;
        if (groupIndex > 0 && photosOnPage >= PHOTO_PER_PAGE) {
            datePageBreak = true;
            photosOnPage = 0;
        }
        xml +=
            `<hp:p id="${alloc.nextPid()}" paraPrIDRef="${PHOTO_DATE_PARA}" styleIDRef="0" pageBreak="${datePageBreak ? '1' : '0'}" columnBreak="0" merged="0">` +
            `<hp:run charPrIDRef="${PHOTO_DATE_CHARPR}"><hp:t>${escapeXml(date)}</hp:t></hp:run>` +
            buildLinesegXml({ vertsize: PHOTO_DATE_VERT, baseline: Math.round(PHOTO_DATE_VERT * 0.85), horzsize: TOTAL_WIDTH, spacing: PHOTO_DATE_SPACING }) +
            '</hp:p>';

        // 날짜 ↔ 사진 사이: 빈 줄 1개 (날짜 쓰고 엔터 치고 사진)
        xml += buildPhotoBlankParagraph(alloc);

        // 사진 + 캡션 — 한 쪽에 2장까지만. 3번째 사진부터 새 쪽을 강제한다.
        entries.forEach((entry, entryIndex) => {
            let photoPageBreak = false;
            if (photosOnPage >= PHOTO_PER_PAGE) {
                photoPageBreak = true;
                photosOnPage = 0;
            }
            xml += buildPhotoParagraph(alloc, entry, photoPageBreak);
            xml += buildPhotoCaptionParagraph(alloc, entry.caption);
            photosOnPage += 1;

            // 캡션 ↔ 같은 쪽의 다음 사진: 같은 날짜의 다음 장이든 다음 날짜의 첫 장이든
            // 무조건 빈 줄 1개를 넣는다. 쪽이 이미 2장으로 찼으면 넣지 않는다.
            const hasMoreInGroup = entryIndex < entries.length - 1;
            const hasNextGroup = groupIndex < dateGroups.length - 1;
            if (photosOnPage < PHOTO_PER_PAGE && (hasMoreInGroup || hasNextGroup)) {
                xml += buildPhotoBlankParagraph(alloc);
            }
        });
    });

    return xml;
};

// 3부 · 전승사진 — 메모리(Blob)에 있는 JPEG 사진 바이트와 픽셀 크기를 읽는다.
const loadHeritageAsset = async (blob) => {
    const mime = String(blob.type || '').toLowerCase();
    let bytes = new Uint8Array(await blob.arrayBuffer());
    const decoded = await decodeImage(blob);
    let pixW = decoded ? decoded.w : 0;
    let pixH = decoded ? decoded.h : 0;
    const isJpeg = bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
    if (decoded && !isJpeg) {
        const jpg = await canvasToJpegBytes(decoded.src, pixW, pixH);
        if (!jpg) {
            decoded.close();
            throw new Error(`JPEG로 변환할 수 없는 사진 형식: ${mime || 'unknown'}`);
        }
        bytes = jpg;
    }
    if (decoded) decoded.close();
    if (!pixW || !pixH) {
        const parsed = readJpegSize(bytes);
        if (parsed) {
            pixW = parsed.w;
            pixH = parsed.h;
        }
    }
    if (!pixW || !pixH) {
        pixW = 1200;
        pixH = 900;
    }
    return { bytes, pixW, pixH };
};

const normalizeHeritageDate = (value) => {
    const s = String(value || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const parsed = new Date(s);
    return Number.isNaN(parsed.getTime()) ? format(new Date(), 'yyyy-MM-dd') : format(parsed, 'yyyy-MM-dd');
};

// 쪽 번호 꼬리말 — 1·2·3부 모든 쪽 아래 가운데에 자동 쪽 번호(1, 2, 3…).
// rhwp 0.8.7 이 실제로 렌더하는 OWPML 표준 필드(hp:autoNum numType="PAGE")를
// 가운데 정렬(paraPr 1) 꼬리말 문단에 둔다. 꼬리말 문단 id 는 본문과 겹치지 않게 따로 받는다.
const PAGE_NUMBER_PARA = 1;
const buildPageNumberFooterXml = (paraId) =>
    '<hp:run charPrIDRef="0"><hp:ctrl><hp:footer id="0" applyPageType="BOTH">' +
    '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' +
    `<hp:p id="${paraId}" paraPrIDRef="${PAGE_NUMBER_PARA}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
    '<hp:run charPrIDRef="0"><hp:ctrl><hp:autoNum num="1" numType="PAGE"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar="" supscript="0"/></hp:autoNum></hp:ctrl></hp:run>' +
    buildLinesegXml({ vertsize: 1000, baseline: 850, horzsize: TOTAL_WIDTH, spacing: 600 }) +
    '</hp:p></hp:subList></hp:footer></hp:ctrl></hp:run>';

export const generateHwpxDocument = async (lectures, photosByLecture = {}, options = {}) => {
    if (!lectures || lectures.length === 0) {
        alert('데이터가 없습니다.');
        return null;
    }

    const getPhotos =
        typeof photosByLecture === 'function'
            ? photosByLecture
            : (id) => (photosByLecture && (photosByLecture[String(id)] ?? photosByLecture[id])) || [];

    const sortedLectures = [...lectures].sort((a, b) => new Date(a.date) - new Date(b.date));
    const groupedByMonth = {};
    sortedLectures.forEach((l) => {
        const month = format(parseISO(l.date), 'M월');
        if (!groupedByMonth[month]) groupedByMonth[month] = [];
        groupedByMonth[month].push(l);
    });

    const title = '2026 대전광역시 무형유산 전수교육 실적보고서';
    let pId = 2; // 0: 제목 문단, 1: 표 문단
    const rowsXml = [];
    const previewLines = [];
    const rowHeights = [];

    // Header Row (rowAddr = 0)
    const headers = ['월', '날짜', '시간', '장소 / 행사명', '참석자', '구분'];
    const headerHeight = calcRowHeight(headers, COL_WIDTHS);
    previewLines.push(headers.join('\t'));
    rowsXml.push(`<hp:tr>${headers
        .map((label, colIdx) =>
            buildCellXml({
                pId: pId++,
                text: label,
                colAddr: colIdx,
                rowAddr: 0,
                width: COL_WIDTHS[colIdx],
                height: headerHeight,
                isHeader: true,
                bold: true,
            })
        )
        .join('')}</hp:tr>`);
    rowHeights.push(headerHeight);

    // Body Rows
    let rowAddr = 1;
    Object.keys(groupedByMonth).forEach((month) => {
        const monthLectures = groupedByMonth[month];
        const plans = monthLectures.map((lecture) => {
            const dateStr = format(parseISO(lecture.date), 'MM-dd');
            const timeStr = `${lecture.startTime} ~ ${lecture.endTime}`;
            const locationStr = lecture.location || '';
            const attendeesList = [...(lecture.attendees || [])];
            if (lecture.customAttendees) {
                attendeesList.push(
                    ...lecture.customAttendees
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                );
            }
            const attendeesString = attendeesList.join(', ');
            const categoryStr = lecture.category || '교육';
            const height = calcRowHeight(
                [dateStr, timeStr, locationStr, attendeesString, categoryStr],
                COL_WIDTHS.slice(1)
            );
            return { dateStr, timeStr, locationStr, attendeesString, categoryStr, height };
        });
        const monthHeight = plans.reduce((sum, plan) => sum + plan.height, 0);

        plans.forEach((plan, idx) => {
            const isFirst = idx === 0;
            const cells = [];
            const rowTexts = [];

            if (isFirst) {
                cells.push(
                    buildCellXml({
                        pId: pId++,
                        text: month,
                        colAddr: 0,
                        rowAddr,
                        rowSpan: monthLectures.length,
                        width: COL_WIDTHS[0],
                        height: monthHeight,
                        bold: true,
                    })
                );
                rowTexts.push(month);
            }

            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: plan.dateStr,
                    colAddr: 1,
                    rowAddr,
                    width: COL_WIDTHS[1],
                    height: plan.height,
                })
            );
            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: plan.timeStr,
                    colAddr: 2,
                    rowAddr,
                    width: COL_WIDTHS[2],
                    height: plan.height,
                })
            );
            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: plan.locationStr,
                    colAddr: 3,
                    rowAddr,
                    width: COL_WIDTHS[3],
                    height: plan.height,
                })
            );
            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: plan.attendeesString,
                    colAddr: 4,
                    rowAddr,
                    width: COL_WIDTHS[4],
                    height: plan.height,
                    alignCenter: false,
                })
            );
            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: plan.categoryStr,
                    colAddr: 5,
                    rowAddr,
                    width: COL_WIDTHS[5],
                    height: plan.height,
                })
            );

            rowTexts.push(
                plan.dateStr,
                plan.timeStr,
                plan.locationStr,
                plan.attendeesString,
                plan.categoryStr
            );
            previewLines.push(rowTexts.join('\t'));
            rowHeights.push(plan.height);

            rowsXml.push(`<hp:tr>${cells.join('')}</hp:tr>`);
            rowAddr++;
        });
    });

    const totalRows = rowAddr;
    const tableHeight = rowHeights.reduce((sum, h) => sum + h, 0);

    // 주의: 'tagetApplication'은 오타가 아니다. 한컴오피스가 실제로 쓰는 속성명이며,
    // 'targetApplication'으로 바로잡으면 한글이 파일을 열다가 그대로 종료된다.
    const versionXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        '<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="1" buildNumber="0" os="1" xmlVersion="1.5" application="Hancom Office Hangul" appVersion="12, 0, 0, 535 WIN32LEWindows_10"/>';

    const containerXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        '<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf">' +
        '<ocf:rootfiles>' +
        '<ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/>' +
        '<ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/>' +
        '<ocf:rootfile full-path="META-INF/container.rdf" media-type="application/rdf+xml"/>' +
        '</ocf:rootfiles>' +
        '</ocf:container>';

    const manifestXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        '<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>';

    const containerRdf =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
        '<rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/header.xml"/></rdf:Description>' +
        '<rdf:Description rdf:about="Contents/header.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#HeaderFile"/></rdf:Description>' +
        '<rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/section0.xml"/></rdf:Description>' +
        '<rdf:Description rdf:about="Contents/section0.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#SectionFile"/></rdf:Description>' +
        '<rdf:Description rdf:about=""><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#Document"/></rdf:Description>' +
        '</rdf:RDF>';

    const settingsXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        '<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">' +
        '<ha:CaretPosition listIDRef="0" paraIDRef="0" pos="16"/>' +
        '</ha:HWPApplicationSetting>';

    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

    // -----------------------------------------------------------------------
    // 2부 · 전수장학생 사진 + 3부 · 전승사진 페이지 준비
    //   · 2부: 강의(일정)에 연결된 사진 — 1장 이상일 때만
    //   · 3부: 설정 모달에서 넣은 전승사진 — 1장 이상일 때만, 새 쪽에서 시작
    //   두 부 모두 같은 제목·날짜·빈 줄·사진·캡션 규격, 쪽당 2장 강제 나눔,
    //   같은 BinData 번호(image1, image2…)를 이어서 쓴다.
    // -----------------------------------------------------------------------
    const titles = resolvePartTitles(options.reportSettings);
    const heritagePhotos = Array.isArray(options.heritagePhotos) ? options.heritagePhotos : [];

    const photoEntries = [];
    sortedLectures.forEach((lecture) => {
        (getPhotos(lecture.id) || []).forEach((photo) => {
            photoEntries.push({ lecture, photo });
        });
    });

    let photoSectionXml = '';
    const binDataEntries = [];
    const photoManifestItems = [];
    let photoPreviewText = '';
    let binSeq = 0;
    const registerPhotoAsset = (entry) => {
        binSeq += 1;
        entry.itemId = `image${binSeq}`;
        entry.fileName = `img_${String(binSeq).padStart(3, '0')}.jpg`;
        binDataEntries.push({ name: `BinData/${entry.fileName}`, content: entry.bytes });
        photoManifestItems.push(
            `<opf:item id="${entry.itemId}" href="BinData/${entry.fileName}" media-type="image/jpeg" isEmbeded="1"/>`
        );
    };

    // 1부에서 이미 쓴 문단 id 다음부터 이어서 부여한다 (2부 → 3부 → 꼬리말 순서)
    const alloc = {
        pId,
        picId: 0,
        nextPid() {
            return this.pId++;
        },
        nextPic() {
            return this.picId++;
        },
    };

    // --- 2부 · 전수장학생 사진 ------------------------------------------------
    if (photoEntries.length > 0) {
        const prepared = await Promise.all(
            photoEntries.map(async (entry) => {
                try {
                    const asset = await loadPhotoAsset(entry.photo.photo_url);
                    const { displayW, displayH } = computePhotoDisplay(asset.pixW, asset.pixH);
                    return {
                        ...entry,
                        ok: true,
                        bytes: asset.bytes,
                        pixW: asset.pixW,
                        pixH: asset.pixH,
                        displayW,
                        displayH,
                        caption: buildPhotoCaption(entry),
                    };
                } catch (err) {
                    console.warn(
                        '사진을 불러오지 못해 안내 문구로 대체합니다:',
                        entry.photo && entry.photo.photo_url,
                        err && err.message ? err.message : err
                    );
                    return { ...entry, ok: false, caption: buildPhotoCaption(entry) };
                }
            })
        );

        prepared.forEach((entry) => {
            if (entry.ok) registerPhotoAsset(entry);
        });

        const dateGroups = [];
        const dateIndex = new Map();
        prepared.forEach((entry) => {
            const key = format(parseISO(entry.lecture.date), 'yyyy-MM-dd');
            if (!dateIndex.has(key)) {
                dateIndex.set(key, dateGroups.length);
                dateGroups.push({ date: format(parseISO(entry.lecture.date), 'yyyy. M. d.'), entries: [] });
            }
            dateGroups[dateIndex.get(key)].entries.push(entry);
        });

        photoSectionXml += buildPhotoSheetXml(dateGroups, alloc, titles.part2Title);

        const okCount = prepared.filter((e) => e.ok).length;
        photoPreviewText +=
            `\r\n[${titles.part2Title}]\r\n` +
            dateGroups.map((g) => `${g.date}: ${g.entries.length}장`).join('\r\n') +
            `\r\n`;
        photoPreviewText += okCount === prepared.length ? `총 ${prepared.length}장` : `총 ${prepared.length}장 중 ${okCount}장 포함`;
        photoPreviewText += '\r\n';
    }

    // --- 3부 · 전승사진 -------------------------------------------------------
    if (heritagePhotos.length > 0) {
        const sortedHeritage = [...heritagePhotos].sort((a, b) => {
            const da = normalizeHeritageDate(a.date);
            const db = normalizeHeritageDate(b.date);
            return da.localeCompare(db) || (a.order ?? 0) - (b.order ?? 0);
        });

        const preparedHeritage = await Promise.all(
            sortedHeritage.map(async (photo) => {
                const caption = String(photo.caption ?? '').trim() || '사진';
                const date = normalizeHeritageDate(photo.date);
                try {
                    if (!photo.blob) throw new Error('사진 데이터가 없습니다.');
                    const asset = await loadHeritageAsset(photo.blob);
                    const { displayW, displayH } = computePhotoDisplay(asset.pixW, asset.pixH);
                    return {
                        ok: true,
                        date,
                        caption,
                        bytes: asset.bytes,
                        pixW: asset.pixW,
                        pixH: asset.pixH,
                        displayW,
                        displayH,
                    };
                } catch (err) {
                    console.warn(
                        '전승사진을 불러오지 못해 안내 문구로 대체합니다:',
                        photo && (photo.sourceName || photo.caption),
                        err && err.message ? err.message : err
                    );
                    return { ok: false, date, caption };
                }
            })
        );

        preparedHeritage.forEach((entry) => {
            if (entry.ok) registerPhotoAsset(entry);
        });

        const heritageDateGroups = [];
        const heritageDateIndex = new Map();
        preparedHeritage.forEach((entry) => {
            const key = entry.date;
            if (!heritageDateIndex.has(key)) {
                heritageDateIndex.set(key, heritageDateGroups.length);
                heritageDateGroups.push({ date: format(parseISO(key), 'yyyy. M. d.'), entries: [] });
            }
            heritageDateGroups[heritageDateIndex.get(key)].entries.push(entry);
        });

        // 3부 제목 문단은 pageBreak="1" 이라 2부가 끝난 쪽(또는 1부가 끝난 쪽) 다음 새 쪽에서 시작한다.
        photoSectionXml += buildPhotoSheetXml(heritageDateGroups, alloc, titles.part3Title);

        const okCount = preparedHeritage.filter((e) => e.ok).length;
        photoPreviewText +=
            `\r\n[${titles.part3Title}]\r\n` +
            heritageDateGroups.map((g) => `${g.date}: ${g.entries.length}장`).join('\r\n') +
            `\r\n`;
        photoPreviewText += okCount === preparedHeritage.length ? `총 ${preparedHeritage.length}장` : `총 ${preparedHeritage.length}장 중 ${okCount}장 포함`;
        photoPreviewText += '\r\n';
    }

    // 쪽 번호(가운데 하단) 꼬리말 — 1·2·3부 모든 쪽에 1, 2, 3… 이 찍힌다.
    const pageNumberRunXml = buildPageNumberFooterXml(alloc.nextPid());

    const contentHpf =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        `<opf:package ${HWPX_NS} version="" unique-identifier="" id="">` +
        '<opf:metadata>' +
        `<opf:title>${escapeXml(title)}</opf:title>` +
        '<opf:language>ko</opf:language>' +
        '<opf:meta name="creator" content="text">hanjayee</opf:meta>' +
        '<opf:meta name="subject" content="text"/>' +
        '<opf:meta name="description" content="text"/>' +
        '<opf:meta name="lastsaveby" content="text">hanjayee</opf:meta>' +
        `<opf:meta name="CreatedDate" content="text">${nowIso}</opf:meta>` +
        `<opf:meta name="ModifiedDate" content="text">${nowIso}</opf:meta>` +
        '<opf:meta name="date" content="text"/>' +
        '<opf:meta name="keyword" content="text"/>' +
        '</opf:metadata>' +
        '<opf:manifest>' +
        '<opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>' +
        '<opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/>' +
        '<opf:item id="settings" href="settings.xml" media-type="application/xml"/>' +
        photoManifestItems.join('') +
        '</opf:manifest>' +
        '<opf:spine>' +
        '<opf:itemref idref="header" linear="yes"/>' +
        '<opf:itemref idref="section0" linear="yes"/>' +
        '</opf:spine>' +
        '</opf:package>';

    const headerXml = buildHeaderXml();

    const previewText = `${title}\r\n${previewLines.join('\r\n')}\r\n` + photoPreviewText;

    const sectionXml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        `<hs:sec ${HWPX_NS}>` +
        // 제목 문단: secPr + colPr + 꼬리말(쪽 번호) + 제목 텍스트
        '<hp:p id="0" paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">' +
        `<hp:run charPrIDRef="0">${buildSecPrXml()}<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl></hp:run>` +
        pageNumberRunXml +
        `<hp:run charPrIDRef="2"><hp:t>${escapeXml(title)}</hp:t></hp:run>` +
        buildLinesegXml({ vertsize: 1600, baseline: 1360, horzsize: TOTAL_WIDTH }) +
        '</hp:p>' +
        // 표 문단
        '<hp:p id="1" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">' +
        '<hp:run charPrIDRef="0">' +
        `<hp:tbl id="1" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${totalRows}" colCnt="6" cellSpacing="0" borderFillIDRef="3" noAdjust="0">` +
        `<hp:sz width="${TOTAL_WIDTH}" widthRelTo="ABSOLUTE" height="${tableHeight}" heightRelTo="ABSOLUTE" protect="0"/>` +
        '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
        '<hp:outMargin left="283" right="283" top="283" bottom="283"/>' +
        '<hp:inMargin left="283" right="283" top="141" bottom="141"/>' +
        `${rowsXml.join('\n        ')}` +
        '</hp:tbl>' +
        '<hp:t> </hp:t>' +
        '</hp:run>' +
        buildLinesegXml({ horzsize: TOTAL_WIDTH }) +
        '</hp:p>' +
        photoSectionXml +
        '</hs:sec>'
    );

    return createZipBlob([
        { name: 'mimetype', content: 'application/hwp+zip' },
        { name: 'version.xml', content: versionXml },
        { name: 'Contents/header.xml', content: headerXml },
        { name: 'Contents/section0.xml', content: sectionXml },
        ...binDataEntries,
        { name: 'Preview/PrvText.txt', content: previewText },
        { name: 'settings.xml', content: settingsXml },
        { name: 'META-INF/container.rdf', content: containerRdf },
        { name: 'Contents/content.hpf', content: contentHpf },
        { name: 'META-INF/container.xml', content: containerXml },
        { name: 'META-INF/manifest.xml', content: manifestXml },
    ]);
};

export const downloadHwpxFile = async (lectures, photosByLecture = {}, options = {}) => {
    try {
        const blob = await generateHwpxDocument(lectures, photosByLecture, options);
        if (!blob) return;
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `전수교육실적보고서_${format(new Date(), 'yyyyMMdd')}.hwpx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
    } catch (error) {
        console.error('Error generating HWPX document:', error);
        alert('한글(HWPX) 문서 생성 중 오류가 발생했습니다.');
    }
};
