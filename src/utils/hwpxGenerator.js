import { format, parseISO } from 'date-fns';
import { DEFAULT_PLAN_TEXT, resolvePlanSettings } from './reportSettings';
import { INSTRUCTORS, formatRoleCaption } from './studentRoles';
import { normalizeRoster } from './rosterStorage';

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
//     캡션  '송철규 전수장학생' · '김영미 전수자' · '김소연 이수자' · '한자이 보유자' · '단체' (역할 묶음에 없는 손님은 이름만)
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

// 글자 폭 합 — 무테두리 머리 정보표의 열 너비 계산용 (10pt 기준 HWPUNIT)
const textWidthOf = (text) => [...String(text ?? '')].reduce((sum, ch) => sum + charOffsetWidth(ch), 0);

// 셀 안에서 줄바꿈되었을 때의 줄 시작 위치(UTF-16 인덱스)를 보수적으로 계산한다.
// '\n' 은 <hp:lineBreak/> 로 들어가므로 글자 폭과 상관없이 무조건 새 줄을 시작한다.
// fontScale(예: 9pt 표 = 0.9) 이 1보다 작으면 글자 폭이 그만큼 작아진 것으로 보고 더 많은 글자가 들어간다.
const getLineStarts = (text, width, fontScale = 1) => {
    const innerWidth = Math.max(1, (width - CELL_MARGIN_X * 2) / (fontScale || 1));
    const s = String(text ?? '');
    if (!s) return [0];
    const starts = [0];
    let lineWidth = 0;
    let offset = 0;
    for (const ch of s) {
        if (ch === '\n') {
            starts.push(offset + 1);
            lineWidth = 0;
            offset += 1;
            continue;
        }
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

const countWrappedLines = (text, width, fontScale = 1) => getLineStarts(text, width, fontScale).length;

const calcRowHeight = (texts, widths, { fontScale = 1, lineHeight = LINE_HEIGHT } = {}) => {
    const maxLines = Math.max(
        1,
        ...texts.map((text, i) => countWrappedLines(text, widths[i], fontScale))
    );
    return Math.max(MIN_ROW_HEIGHT, maxLines * lineHeight + CELL_MARGIN_Y * 2 + ROW_PADDING_Y);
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

// 테두리 한 변 — [type, width, color]
const BF_BLACK = '#000000';
const BF_GRAY = '#787878';
const bfSolid = (width, color = BF_BLACK) => ['SOLID', width, color];
const bfNone = (width = '0.1 mm') => ['NONE', width, BF_BLACK];

const buildBorderFillXml = (id, { line = 'NONE', width = '0.1 mm', fill = null, sides = null } = {}) => {
    const left = sides ? sides.left : [line, width, BF_BLACK];
    const right = sides ? sides.right : [line, width, BF_BLACK];
    const top = sides ? sides.top : [line, width, BF_BLACK];
    const bottom = sides ? sides.bottom : [line, width, BF_BLACK];
    const side = (tag, [type, w, color]) => `<hh:${tag} type="${type}" width="${w}" color="${color}"/>`;
    const sideXml =
        side('leftBorder', left) + side('rightBorder', right) + side('topBorder', top) + side('bottomBorder', bottom) +
        '<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>';
    const fillXml = fill
        ? `<hc:fillBrush><hc:winBrush faceColor="${fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>`
        : '';
    return (
        `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">` +
        `<hh:slash type="NONE" Crooked="0" isCounter="0"/>` +
        `<hh:backSlash type="NONE" Crooked="0" isCounter="0"/>` +
        sideXml +
        fillXml +
        '</hh:borderFill>'
    );
};

// 원본 한글 파일(실적보고서·계획서 / 명단)의 hh:borderFill 두께를 그대로 옮긴다.
//   · 바깥 외곽선 0.6 mm 검정, 안쪽 선 0.12 mm, 머리글 칸은 회색 채움(#E0E0E0 / #F2F2F2)
//   · 실적표 머리글 위 0.6 mm, 명단표 머리글 아래·구획선 0.5 mm
//   · 2027 계획서 표는 좌우 0.12 mm 검정 · 안쪽 0.12 mm 회색(#787878) · 위 0.7 mm 회색 · 아래 0.7 mm #5D5D5D
const BF_IDS = {
    NONE: 1,
    NO_FILL: 2,
    INNER: 3, // 0.12 mm 검정 사방 (표 안쪽 기본)
    HEADER_GRAY: 4, // 0.12 mm + #E0E0E0 (기존 호환)
    BORDERLESS: 5, // 무테두리 (1부 머리 정보표)

    // 1부 실적보고서 표 — 원본 bf17~24
    ACT_HEAD_L: 6,
    ACT_HEAD_M: 7,
    ACT_HEAD_R: 8,
    ACT_LEFT: 9,
    ACT_RIGHT: 10,
    ACT_LEFT_BOTTOM: 11,
    ACT_BOTTOM: 12,
    ACT_RIGHT_BOTTOM: 13,

    // 2부 계획서 표 — 원본 bf8~16
    PLAN_INFO_L: 14,
    PLAN_INFO_M: 15,
    PLAN_INFO_R: 16,
    PLAN_LEFT: 17,
    PLAN_INNER: 18,
    PLAN_RIGHT: 19,
    PLAN_SUBMIT: 20,

    // 명단표 — 원본 bf6~17
    ROS_HEAD_L: 21,
    ROS_HEAD_M: 22,
    ROS_HEAD_R: 23,
    ROS_TOP05_L: 24,
    ROS_TOP05_M: 25,
    ROS_TOP05_R: 26,
    ROS_BOT05_L: 27,
    ROS_BOT05_M: 28,
    ROS_BOT05_R: 29,
    ROS_LEFT: 30,
    ROS_RIGHT: 31,
    ROS_LEFT_BOTTOM: 32,
    ROS_BOTTOM: 33,
    ROS_RIGHT_BOTTOM: 34,

    // 변경·신규 2열표 — 바깥 0.6 mm, 라벨 칸 #E0E0E0, 안쪽 0.12 mm
    CHG_LABEL_TOP: 35,
    CHG_LABEL_BOTTOM: 36,
    CHG_LABEL_BOTH: 37,
    CHG_LABEL_MID: 38,
    CHG_VALUE_TOP: 39,
    CHG_VALUE_BOTTOM: 40,
    CHG_VALUE_BOTH: 41,
    CHG_VALUE_MID: 42,
};

const buildBorderFillsXml = () => {
    const black = (w) => bfSolid(w);
    const gray = (w) => bfSolid(w, BF_GRAY);
    const none = bfNone();
    const defs = [
        // 1: 페이지 테두리(없음)
        { id: BF_IDS.NONE, sides: { left: none, right: none, top: none, bottom: none } },
        // 2: 글자/문단 테두리(없음) + 배경 none
        { id: BF_IDS.NO_FILL, sides: { left: none, right: none, top: none, bottom: none }, fill: 'none' },
        // 3: 표 내부 얇은 선(0.12 mm 검정)
        { id: BF_IDS.INNER, sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.12 mm') } },
        // 4: 표 머리글(0.12 mm + #E0E0E0)
        {
            id: BF_IDS.HEADER_GRAY,
            sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.12 mm') },
            fill: '#E0E0E0',
        },
        // 5: 무테두리 (1부 머리 정보표)
        { id: BF_IDS.BORDERLESS, sides: { left: none, right: none, top: none, bottom: none } },

        // 6~13: 실적표 — 원본 bf17(머리 왼쪽) 18 19 / 20(왼쪽) 21(오른쪽) / 22·23·24(마지막 줄)
        {
            id: BF_IDS.ACT_HEAD_L,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.6 mm'), bottom: black('0.12 mm') },
            fill: '#E0E0E0',
        },
        {
            id: BF_IDS.ACT_HEAD_M,
            sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: black('0.6 mm'), bottom: black('0.12 mm') },
            fill: '#E0E0E0',
        },
        {
            id: BF_IDS.ACT_HEAD_R,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.6 mm'), bottom: black('0.12 mm') },
            fill: '#E0E0E0',
        },
        {
            id: BF_IDS.ACT_LEFT,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.12 mm') },
        },
        {
            id: BF_IDS.ACT_RIGHT,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.12 mm'), bottom: black('0.12 mm') },
        },
        {
            id: BF_IDS.ACT_LEFT_BOTTOM,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.6 mm') },
        },
        {
            id: BF_IDS.ACT_BOTTOM,
            sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.6 mm') },
        },
        {
            id: BF_IDS.ACT_RIGHT_BOTTOM,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.12 mm'), bottom: black('0.6 mm') },
        },

        // 14~20: 계획서 표 — 원본 bf8~16 (안쪽 0.12 mm 회색, 좌우 0.12 mm 검정, 위 0.7 mm 회색, 아래 0.7 mm #5D5D5D)
        {
            id: BF_IDS.PLAN_INFO_L,
            sides: { left: black('0.12 mm'), right: gray('0.12 mm'), top: gray('0.7 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_INFO_M,
            sides: { left: gray('0.12 mm'), right: gray('0.12 mm'), top: gray('0.7 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_INFO_R,
            sides: { left: gray('0.12 mm'), right: black('0.12 mm'), top: gray('0.7 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_LEFT,
            sides: { left: black('0.12 mm'), right: gray('0.12 mm'), top: gray('0.12 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_INNER,
            sides: { left: gray('0.12 mm'), right: gray('0.12 mm'), top: gray('0.12 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_RIGHT,
            sides: { left: gray('0.12 mm'), right: black('0.12 mm'), top: gray('0.12 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_SUBMIT,
            sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: gray('0.12 mm'), bottom: bfSolid('0.7 mm', '#5D5D5D') },
        },

        // 21~34: 명단표 — 원본 bf6~17
        {
            id: BF_IDS.ROS_HEAD_L,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.6 mm'), bottom: black('0.5 mm') },
            fill: '#F2F2F2',
        },
        {
            id: BF_IDS.ROS_HEAD_M,
            sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: black('0.6 mm'), bottom: black('0.5 mm') },
            fill: '#F2F2F2',
        },
        {
            id: BF_IDS.ROS_HEAD_R,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.6 mm'), bottom: black('0.5 mm') },
            fill: '#F2F2F2',
        },
        {
            id: BF_IDS.ROS_TOP05_L,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.5 mm'), bottom: black('0.12 mm') },
        },
        {
            id: BF_IDS.ROS_TOP05_M,
            sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: black('0.5 mm'), bottom: black('0.12 mm') },
        },
        {
            id: BF_IDS.ROS_TOP05_R,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.5 mm'), bottom: black('0.12 mm') },
        },
        {
            id: BF_IDS.ROS_BOT05_L,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.5 mm') },
        },
        {
            id: BF_IDS.ROS_BOT05_M,
            sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.5 mm') },
        },
        {
            id: BF_IDS.ROS_BOT05_R,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.12 mm'), bottom: black('0.5 mm') },
        },
        {
            id: BF_IDS.ROS_LEFT,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.12 mm') },
        },
        {
            id: BF_IDS.ROS_RIGHT,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.12 mm'), bottom: black('0.12 mm') },
        },
        {
            id: BF_IDS.ROS_LEFT_BOTTOM,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.6 mm') },
        },
        {
            id: BF_IDS.ROS_BOTTOM,
            sides: { left: black('0.12 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.6 mm') },
        },
        {
            id: BF_IDS.ROS_RIGHT_BOTTOM,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.12 mm'), bottom: black('0.6 mm') },
        },

        // 35~41: 변경·신규 2열표
        {
            id: BF_IDS.CHG_LABEL_TOP,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.6 mm'), bottom: black('0.12 mm') },
            fill: '#E0E0E0',
        },
        {
            id: BF_IDS.CHG_LABEL_BOTTOM,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.6 mm') },
            fill: '#E0E0E0',
        },
        {
            id: BF_IDS.CHG_LABEL_BOTH,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.6 mm'), bottom: black('0.6 mm') },
            fill: '#E0E0E0',
        },
        {
            id: BF_IDS.CHG_LABEL_MID,
            sides: { left: black('0.6 mm'), right: black('0.12 mm'), top: black('0.12 mm'), bottom: black('0.12 mm') },
            fill: '#E0E0E0',
        },
        {
            id: BF_IDS.CHG_VALUE_TOP,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.6 mm'), bottom: black('0.12 mm') },
        },
        {
            id: BF_IDS.CHG_VALUE_BOTTOM,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.12 mm'), bottom: black('0.6 mm') },
        },
        {
            id: BF_IDS.CHG_VALUE_BOTH,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.6 mm'), bottom: black('0.6 mm') },
        },
        {
            id: BF_IDS.CHG_VALUE_MID,
            sides: { left: black('0.12 mm'), right: black('0.6 mm'), top: black('0.12 mm'), bottom: black('0.12 mm') },
        },
    ];
    const fills = defs.map((def) => buildBorderFillXml(def.id, def));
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
        // 6: 명단 '변경 및 신규' 머리글(12pt 굵게 #000000)
        buildCharPrXml(6, { height: 1200, bold: true, color: '#000000' }),
        // 7·8: 계획서·명단 표 본문(9pt) — 원본 양식과 같은 글자 크기
        buildCharPrXml(7, { height: 900, bold: false, color: '#000000' }),
        buildCharPrXml(8, { height: 900, bold: true, color: '#000000' }),
    ];
    return `<hh:charProperties itemCnt="${props.length}">${props.join('')}</hh:charProperties>`;
};

const buildParaPrXml = (
    id,
    horizontal,
    { lineSpacing = 160, prev = 0, next = 0, keepWithNext = false, left = 0 } = {}
) => {
    const margin =
        `<hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="${left}" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/>` +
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

// 문단 모양 id
const PARA_LEFT = 0;
const PARA_CENTER = 1;
const PARA_PLAN = 7; // LEFT + 왼쪽 들여쓰기 1700(약 15mm) — 명단 '변경 및 신규' 항목 줄
const PARA_RIGHT = 8; // RIGHT — 종목명·날짜 줄
const CHANGE_LINE_INDENT = 1700;

const buildParaPropertiesXml = () => (
    `<hh:paraProperties itemCnt="9">` +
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
    buildParaPrXml(PARA_PLAN, 'LEFT', { left: CHANGE_LINE_INDENT }) +
    buildParaPrXml(PARA_RIGHT, 'RIGHT') +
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

const buildLinesegXml = ({ vertsize = 1000, baseline = 850, horzsize = TOTAL_WIDTH, lineStarts = null, spacing: spacingOverride = null, textheight = null, lineHeight: lineHeightOverride = null } = {}) => {
    const spacing = spacingOverride != null ? spacingOverride : Math.round(vertsize * 0.6);
    const th = textheight != null ? textheight : vertsize;
    if (!lineStarts || lineStarts.length === 0) {
        return `<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="${vertsize}" textheight="${th}" baseline="${baseline}" spacing="${spacing}" horzpos="0" horzsize="${horzsize}" flags="393216"/></hp:linesegarray>`;
    }
    const lineHeight = lineHeightOverride != null ? lineHeightOverride : Math.round(vertsize * 1.6);
    const segs = lineStarts
        .map(
            (textpos, i) =>
                `<hp:lineseg textpos="${textpos}" vertpos="${i * lineHeight}" vertsize="${vertsize}" textheight="${th}" baseline="${baseline}" spacing="${spacing}" horzpos="0" horzsize="${horzsize}" flags="393216"/>`
        )
        .join('');
    return `<hp:linesegarray>${segs}</hp:linesegarray>`;
};

// 셀 글자 — '\n' 은 한글 줄바꿈(<hp:lineBreak/>)으로 바꾼다.
const buildCellTextXml = (text) => {
    const s = String(text ?? '');
    if (s === '') return '<hp:t/>';
    const inner = s.split('\n').map(escapeXml).join('<hp:lineBreak/>');
    return `<hp:t>${inner}</hp:t>`;
};

const buildCellXml = ({ pId, text, colAddr, rowAddr, colSpan = 1, rowSpan = 1, width, height, isHeader = false, bold = false, alignCenter = true, fontScale = 1, borderFillIDRef = null, vertAlign = 'CENTER', cellMarginX = CELL_MARGIN_X, cellMarginY = CELL_MARGIN_Y }) => {
    const borderFill = borderFillIDRef ?? (isHeader ? BF_IDS.HEADER_GRAY : BF_IDS.INNER);
    const paraPrIDRef = alignCenter ? 1 : 0;
    const small = fontScale < 1;
    const charPrIDRef = small ? (bold || isHeader ? 8 : 7) : bold || isHeader ? 1 : 0;
    const vertsize = small ? Math.round(1000 * fontScale) : 1000;
    const lineHeight = small ? Math.round(1600 * fontScale) : null;
    const textXml = buildCellTextXml(text);
    const innerWidth = Math.max(0, width - cellMarginX * 2);
    const lineStarts = getLineStarts(text, width, fontScale);

    return `<hp:tc name="" header="${isHeader ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${borderFill}">
  <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${vertAlign}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
    <hp:p id="${pId}" paraPrIDRef="${paraPrIDRef}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="${charPrIDRef}">${textXml}</hp:run>
      ${buildLinesegXml({ horzsize: innerWidth, lineStarts, vertsize, baseline: Math.round(vertsize * 0.85), lineHeight, spacing: lineHeight != null ? lineHeight - vertsize : null })}
    </hp:p>
  </hp:subList>
  <hp:cellAddr colAddr="${colAddr}" rowAddr="${rowAddr}"/>
  <hp:cellSpan colSpan="${colSpan}" rowSpan="${rowSpan}"/>
  <hp:cellSz width="${width}" height="${height}"/>
  <hp:cellMargin left="${cellMarginX}" right="${cellMarginX}" top="${cellMarginY}" bottom="${cellMarginY}"/>
</hp:tc>`;
};

// 한 셀 안에 문단 여러 개(정렬·굵기를 문단마다 다르게) — 2부 계획서 표 하단 제출 문구 행
const buildCellParagraphXml = ({ pId, text, paraPrIDRef = 0, charPrIDRef = 7, vertsize = 900, lineHeight = null, width, fontScale = 1, marginX = CELL_MARGIN_X }) => {
    const innerWidth = Math.max(0, width - marginX * 2);
    const lineStarts = getLineStarts(text, width, fontScale);
    const spacing = lineHeight != null ? lineHeight - vertsize : null;
    return (
        `<hp:p id="${pId}" paraPrIDRef="${paraPrIDRef}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
        `<hp:run charPrIDRef="${charPrIDRef}">${buildCellTextXml(text)}</hp:run>` +
        buildLinesegXml({ horzsize: innerWidth, lineStarts, vertsize, baseline: Math.round(vertsize * 0.85), lineHeight, spacing }) +
        '</hp:p>'
    );
};

const buildRichCellXml = ({
    pIds,
    paragraphs,
    colAddr,
    rowAddr,
    colSpan = 1,
    rowSpan = 1,
    width,
    height,
    borderFillIDRef = BF_IDS.INNER,
    vertAlign = 'CENTER',
    cellMarginX = CELL_MARGIN_X,
    cellMarginY = CELL_MARGIN_Y,
}) => {
    const parasXml = paragraphs
        .map((para, i) => buildCellParagraphXml({ pId: pIds[i], width, marginX: cellMarginX, ...para }))
        .join('\n    ');
    return `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${borderFillIDRef}">
  <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${vertAlign}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
    ${parasXml}
  </hp:subList>
  <hp:cellAddr colAddr="${colAddr}" rowAddr="${rowAddr}"/>
  <hp:cellSpan colSpan="${colSpan}" rowSpan="${rowSpan}"/>
  <hp:cellSz width="${width}" height="${height}"/>
  <hp:cellMargin left="${cellMarginX}" right="${cellMarginX}" top="${cellMarginY}" bottom="${cellMarginY}"/>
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

// '사진 통합' 보고서 캡션 — "{이름} {역할}" (예: '구여필 전수장학생', '김춘교 이수자')
// 강의 구분이 교육·전체모임이 아니면(공연·발표회·경연대회·심사·수상 등) 줄 오른쪽에 장소/행사명을 붙인다.
//   예: '구여필 전수장학생 (가곡 이음공연)'
const isEventCategory = (category) => {
    const c = String(category || '').trim();
    return Boolean(c) && c !== '교육' && c !== '전체모임';
};

const buildLecturePhotoCaption = (lecture, photo, roleLists) => {
    const base = formatRoleCaption(photo && photo.attendee_name, roleLists);
    const place = String((lecture && lecture.location) || '').trim();
    if (place && isEventCategory(lecture && lecture.category)) return `${base} (${place})`;
    return base;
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
const buildPhotoSheetXml = (dateGroups, alloc, titleText, { firstPageBreak = true, sectionRunXml = '' } = {}) => {
    let xml = '';
    let photosOnPage = 0;

    dateGroups.forEach(({ date, entries }, groupIndex) => {
        // 페이지 제목 — 가운데 정렬, 맨 처음 1번만. 사진 문서만으로 시작하면(firstPageBreak=false)
        // 첫 문단에 secPr·쪽 번호 꼬리말을 넣는다.
        if (groupIndex === 0) {
            xml +=
                `<hp:p id="${alloc.nextPid()}" paraPrIDRef="${PHOTO_TITLE_PARA}" styleIDRef="0" pageBreak="${firstPageBreak ? '1' : '0'}" columnBreak="0" merged="0">` +
                sectionRunXml +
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
// ===========================================================================
// 공통 패키지 조립 · 다운로드 도우미
// ===========================================================================

const buildVersionXml = () =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
    '<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="1" buildNumber="0" os="1" xmlVersion="1.5" application="Hancom Office Hangul" appVersion="12, 0, 0, 535 WIN32LEWindows_10"/>';

const buildContainerXml = () =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
    '<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf">' +
    '<ocf:rootfiles>' +
    '<ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/>' +
    '<ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/>' +
    '<ocf:rootfile full-path="META-INF/container.rdf" media-type="application/rdf+xml"/>' +
    '</ocf:rootfiles>' +
    '</ocf:container>';

const buildManifestXml = () =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
    '<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>';

const buildContainerRdfXml = () =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/header.xml"/></rdf:Description>' +
    '<rdf:Description rdf:about="Contents/header.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#HeaderFile"/></rdf:Description>' +
    '<rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/section0.xml"/></rdf:Description>' +
    '<rdf:Description rdf:about="Contents/section0.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#SectionFile"/></rdf:Description>' +
    '<rdf:Description rdf:about=""><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#Document"/></rdf:Description>' +
    '</rdf:RDF>';

const buildSettingsXml = () =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
    '<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">' +
    '<ha:CaretPosition listIDRef="0" paraIDRef="0" pos="16"/>' +
    '</ha:HWPApplicationSetting>';

const assembleHwpxBlob = ({ title, sectionXml, binDataEntries = [], photoManifestItems = [], previewText = '' }) => {
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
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

    return createZipBlob([
        { name: 'mimetype', content: 'application/hwp+zip' },
        { name: 'version.xml', content: buildVersionXml() },
        { name: 'Contents/header.xml', content: buildHeaderXml() },
        { name: 'Contents/section0.xml', content: sectionXml },
        ...binDataEntries,
        { name: 'Preview/PrvText.txt', content: previewText },
        { name: 'settings.xml', content: buildSettingsXml() },
        { name: 'META-INF/container.rdf', content: buildContainerRdfXml() },
        { name: 'Contents/content.hpf', content: contentHpf },
        { name: 'META-INF/container.xml', content: buildContainerXml() },
        { name: 'META-INF/manifest.xml', content: buildManifestXml() },
    ]);
};

const triggerDownload = (blob, fileName) => {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
};

const formatKoreanDate = (date) => `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`;

const lectureYearOf = (lecture) => {
    const s = String((lecture && lecture.date) || '');
    const m = /^(\d{4})/.exec(s);
    if (m) return Number(m[1]);
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.getFullYear();
};

/** 실적보고서의 기준 연도 — 강의가 가장 많은 해(같으면 더 최근 해), 강의가 없으면 올해 */
export const getReportYear = (lectures, fallback = new Date().getFullYear()) => {
    const counts = new Map();
    (lectures || []).forEach((lecture) => {
        const y = lectureYearOf(lecture);
        if (y) counts.set(y, (counts.get(y) || 0) + 1);
    });
    if (counts.size === 0) return fallback;
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
};

const resolveHeritageTitle = (options = {}) => {
    const raw =
        options.heritageTitle !== undefined
            ? options.heritageTitle
            : options.roster && options.roster.heritageTitle;
    const text = String(raw ?? '').trim();
    return text || '가 곡';
};

const heritageShortName = (title) => String(title || '').replace(/\s+/g, '') || '가곡';

const formatSpacedName = (name) => String(name || '').trim().split('').join(' ');

// ---------------------------------------------------------------------------
// 문단 도우미
// ---------------------------------------------------------------------------

const textToRunXml = (text) =>
    text === '' || text == null ? '<hp:t/>' : `<hp:t>${escapeXml(text).split('\n').join('<hp:lineBreak/>')}</hp:t>`;

const buildSectionPrRunXml = () =>
    `<hp:run charPrIDRef="0">${buildSecPrXml()}<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl></hp:run>`;

const buildParagraphXml = (
    id,
    { paraPr = PARA_LEFT, charPr = 0, text = '', vertsize = 1000, spacing = null, pageBreak = false, extraRunXml = '' }
) => {
    const sp = spacing != null ? spacing : Math.round(vertsize * 0.6);
    return (
        `<hp:p id="${id}" paraPrIDRef="${paraPr}" styleIDRef="0" pageBreak="${pageBreak ? '1' : '0'}" columnBreak="0" merged="0">` +
        extraRunXml +
        `<hp:run charPrIDRef="${charPr}">${textToRunXml(text)}</hp:run>` +
        buildLinesegXml({ vertsize, baseline: Math.round(vertsize * 0.85), horzsize: TOTAL_WIDTH, spacing: sp, lineStarts: getLineStarts(text, TOTAL_WIDTH) }) +
        '</hp:p>'
    );
};

const makeIdAlloc = () => ({
    p: 0,
    pic: 0,
    nextPid() {
        return this.p++;
    },
    nextPic() {
        return this.pic++;
    },
});

// ===========================================================================
// ① 실적보고서(1부) + 내년도 전수교육 계획서(2부)
// ===========================================================================

// 계획서·명단 표 글자 크기 — 원본 양식과 같은 9pt (1부 실적 표는 기존 10pt 그대로)
const TABLE_FONT_SCALE = 0.9;
const TABLE_LINE_HEIGHT = Math.round(LINE_HEIGHT * TABLE_FONT_SCALE); // 1440
const TABLE_ROW_OPTIONS = { fontScale: TABLE_FONT_SCALE, lineHeight: TABLE_LINE_HEIGHT };

// 2부 계획서 표 — 원본 5열 비율(전수교육 세부계획 / 월 / 세부계획 3열)을 본문 폭 42520 에 맞춘 너비
const PLAN_COL_WIDTHS = [6630, 5280, 10204, 10204, 10202];
const PLAN_TEXT_WIDTH = PLAN_COL_WIDTHS[2] + PLAN_COL_WIDTHS[3] + PLAN_COL_WIDTHS[4];
const PLAN_INFO_COL2_WIDTH = PLAN_COL_WIDTHS[0] + PLAN_COL_WIDTHS[1];
const PLAN_TABLE_WIDTH = PLAN_COL_WIDTHS.reduce((sum, w) => sum + w, 0);
const PLAN_TABLE_HEADERS = { info: '무형유산 명칭', owner: '보유자명/전승교육사명', detail: '전수교육 세부계획' };

const groupConsecutiveMonths = (months) => {
    const groups = [];
    months.forEach((text, index) => {
        const last = groups[groups.length - 1];
        if (last && last.text === text) {
            last.count += 1;
        } else {
            groups.push({ start: index, count: 1, text });
        }
    });
    return groups;
};

// 2부 · {year+1}년 전수교육 계획서 표 (1월~12월 + 하단 제출 문구 행)
const buildPlanTableXml = (ids, { heritageTitle, months, planYear, reportDate }) => {
    const [w0, w1, w2, w3, w4] = PLAN_COL_WIDTHS;
    const cell = (opts) => buildCellXml({ fontScale: TABLE_FONT_SCALE, ...opts });
    const signatureText = `${formatSpacedName((INSTRUCTORS[0] && INSTRUCTORS[0].name) || '')} (서명)`;
    const infoTexts = [PLAN_TABLE_HEADERS.info, heritageTitle, PLAN_TABLE_HEADERS.owner, signatureText];
    const infoWidths = [PLAN_INFO_COL2_WIDTH, w2, w3, w4];
    const infoHeight = calcRowHeight(infoTexts, infoWidths, TABLE_ROW_OPTIONS);

    // ── 월별 행 높이 ────────────────────────────────────────────────────────
    // 병합 구간(예: 1~3월, 4~8월, 11~12월)은 오른쪽 세부계획 칸 내용에 필요한 총 높이를
    // 구간의 월 수(rowSpan)로 똑같이 나눠 모든 월 행에 같은 높이를 준다.
    // (첫 월 행만 길어지고 나머지 월 행이 좁아지던 문제 수정)
    const baseMonthH = calcRowHeight(['12월'], [w1], TABLE_ROW_OPTIONS);
    const groups = groupConsecutiveMonths(months);
    const rowHeights = new Array(12).fill(baseMonthH);
    groups.forEach((group) => {
        const textH = calcRowHeight([group.text], [PLAN_TEXT_WIDTH], TABLE_ROW_OPTIONS);
        const totalH = Math.max(textH, group.count * baseMonthH);
        const perRow = Math.ceil(totalH / group.count);
        for (let k = 0; k < group.count; k += 1) rowHeights[group.start + k] = perRow;
    });
    const monthsTotalH = rowHeights.reduce((sum, h) => sum + h, 0);

    // ── 맨 마지막 병합 셀: 제출 문구(조례 문구 → 빈 줄 → 날짜(우측) → 대전광역시장 귀하) ──
    // 표 바깥 문단에서 표 안의 마지막 행(전체 열 병합)으로 옮겼다.
    const submitText = `「대전광역시 무형유산 보전 및 진흥 조례 시행규칙」 제17조에 따라 위와 같이\n${planYear}년도 전수교육 계획서를 제출합니다.`;
    const submitParas = [
        { text: submitText, paraPrIDRef: PARA_LEFT, charPrIDRef: 7 },
        { text: '', paraPrIDRef: PARA_LEFT, charPrIDRef: 7 },
        { text: formatKoreanDate(reportDate), paraPrIDRef: PARA_RIGHT, charPrIDRef: 7 },
        { text: '', paraPrIDRef: PARA_LEFT, charPrIDRef: 7 },
        { text: '대전광역시장 귀하', paraPrIDRef: PARA_LEFT, charPrIDRef: 8 },
    ].map((para) => ({ ...para, vertsize: 900, lineHeight: TABLE_LINE_HEIGHT, fontScale: TABLE_FONT_SCALE }));
    const submitLines = submitParas.reduce(
        (sum, para) => sum + countWrappedLines(para.text, PLAN_TABLE_WIDTH, TABLE_FONT_SCALE),
        0
    );
    const submitHeight = submitLines * TABLE_LINE_HEIGHT + CELL_MARGIN_Y * 2 + ROW_PADDING_Y;

    const tableHeight = infoHeight + monthsTotalH + submitHeight;
    const totalRows = 1 + 12 + 1;

    const rowsXml = [];
    rowsXml.push(
        `<hp:tr>${[
            cell({
                pId: ids.nextPid(),
                text: infoTexts[0],
                colAddr: 0,
                rowAddr: 0,
                colSpan: 2,
                width: infoWidths[0],
                height: infoHeight,
                bold: true,
                borderFillIDRef: BF_IDS.PLAN_INFO_L,
            }),
            cell({
                pId: ids.nextPid(),
                text: infoTexts[1],
                colAddr: 2,
                rowAddr: 0,
                width: infoWidths[1],
                height: infoHeight,
                bold: true,
                borderFillIDRef: BF_IDS.PLAN_INFO_M,
            }),
            cell({
                pId: ids.nextPid(),
                text: infoTexts[2],
                colAddr: 3,
                rowAddr: 0,
                width: infoWidths[2],
                height: infoHeight,
                bold: true,
                borderFillIDRef: BF_IDS.PLAN_INFO_M,
            }),
            cell({
                pId: ids.nextPid(),
                text: infoTexts[3],
                colAddr: 4,
                rowAddr: 0,
                width: infoWidths[3],
                height: infoHeight,
                alignCenter: true,
                borderFillIDRef: BF_IDS.PLAN_INFO_R,
            }),
        ].join('')}</hp:tr>`
    );

    const groupAtStart = new Map(groups.map((group) => [group.start, group]));
    for (let i = 0; i < 12; i += 1) {
        const rowAddr = i + 1;
        const cells = [];
        if (i === 0) {
            cells.push(
                cell({
                    pId: ids.nextPid(),
                    text: PLAN_TABLE_HEADERS.detail,
                    colAddr: 0,
                    rowAddr,
                    rowSpan: 12,
                    width: w0,
                    height: monthsTotalH,
                    bold: true,
                    borderFillIDRef: BF_IDS.PLAN_LEFT,
                })
            );
        }
        cells.push(
            cell({
                pId: ids.nextPid(),
                text: `${i + 1}월`,
                colAddr: 1,
                rowAddr,
                width: w1,
                height: rowHeights[i],
                bold: true,
                borderFillIDRef: BF_IDS.PLAN_INNER,
            })
        );
        const group = groupAtStart.get(i);
        if (group) {
            const groupHeight = rowHeights.slice(i, i + group.count).reduce((sum, h) => sum + h, 0);
            cells.push(
                cell({
                    pId: ids.nextPid(),
                    text: group.text,
                    colAddr: 2,
                    rowAddr,
                    colSpan: 3,
                    rowSpan: group.count,
                    width: PLAN_TEXT_WIDTH,
                    height: groupHeight,
                    alignCenter: false,
                    borderFillIDRef: BF_IDS.PLAN_RIGHT,
                })
            );
        }
        rowsXml.push(`<hp:tr>${cells.join('')}</hp:tr>`);
    }

    // 마지막 행 — 전체 5열 병합 셀 (좌·우·하단 테두리 포함)
    rowsXml.push(
        `<hp:tr>${buildRichCellXml({
            pIds: submitParas.map(() => ids.nextPid()),
            paragraphs: submitParas,
            colAddr: 0,
            rowAddr: 13,
            colSpan: 5,
            rowSpan: 1,
            width: PLAN_TABLE_WIDTH,
            height: submitHeight,
            borderFillIDRef: BF_IDS.PLAN_SUBMIT,
        })}</hp:tr>`
    );

    return {
        rowCount: totalRows,
        height: tableHeight,
        xml:
            `<hp:tbl id="2" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${totalRows}" colCnt="5" cellSpacing="0" borderFillIDRef="3" noAdjust="0">` +
            `<hp:sz width="${PLAN_TABLE_WIDTH}" widthRelTo="ABSOLUTE" height="${tableHeight}" heightRelTo="ABSOLUTE" protect="0"/>` +
            '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
            '<hp:outMargin left="283" right="283" top="283" bottom="283"/>' +
            '<hp:inMargin left="283" right="283" top="141" bottom="141"/>' +
            `${rowsXml.join('\n        ')}` +
            '</hp:tbl>',
    };
};

// 1부 머리 정보표 — 테두리 없는 3열 2행 표.
//   왼쪽 칸 : 「무형유산 명칭 : 가 곡」 (2행 병합)
//   가운데  : 「보유자명/전승교육사명 :」 (2행 병합)
//   오른쪽  : 1행 「한 자 이 보유자」 · 2행 「김 재 락 전승교육사」
// → 두 이름이 같은 열 왼쪽 끝에서 시작해 한컴 한글·뷰어 어디서나 세로줄이 픽셀 단위로 맞는다.
const buildInfoHeaderTableXml = (ids, { heritageTitle }) => {
    const infoText = `무형유산 명칭 : ${heritageTitle}`;
    const ownerLabel = '보유자명/전승교육사명 :';
    const names = INSTRUCTORS.map((instructor) => `${formatSpacedName(instructor.name)} ${instructor.role}`);
    if (names.length < 2) names.push('');

    const rowH = 1600; // 10pt 한 줄 (글자 1000 + 줄간격 600)
    const w0 = textWidthOf(infoText) + 1200;
    let w1 = textWidthOf(ownerLabel) + 900;
    const nameMax = Math.max(textWidthOf(names[0]), textWidthOf(names[1]));
    let w2 = TOTAL_WIDTH - w0 - w1;
    if (w2 < nameMax + 600) {
        w2 = nameMax + 600;
        w1 = TOTAL_WIDTH - w0 - w2;
    }
    const cellText = (text, extra) =>
        buildRichCellXml({
            pIds: [ids.nextPid()],
            paragraphs: [{ text, paraPrIDRef: PARA_LEFT, charPrIDRef: 1, vertsize: 1000, lineHeight: null, fontScale: 1 }],
            borderFillIDRef: BF_IDS.BORDERLESS,
            vertAlign: 'TOP',
            cellMarginX: 0,
            cellMarginY: 0,
            ...extra,
        });

    const row0 = `<hp:tr>${[
        cellText(infoText, { colAddr: 0, rowAddr: 0, rowSpan: 2, width: w0, height: rowH * 2 }),
        cellText(ownerLabel, { colAddr: 1, rowAddr: 0, rowSpan: 2, width: w1, height: rowH * 2 }),
        cellText(names[0], { colAddr: 2, rowAddr: 0, width: w2, height: rowH }),
    ].join('')}</hp:tr>`;
    const row1 = `<hp:tr>${cellText(names[1], { colAddr: 2, rowAddr: 1, width: w2, height: rowH })}</hp:tr>`;

    return {
        height: rowH * 2,
        xml:
            `<hp:tbl id="3" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="2" colCnt="3" cellSpacing="0" borderFillIDRef="${BF_IDS.BORDERLESS}" noAdjust="0">` +
            `<hp:sz width="${TOTAL_WIDTH}" widthRelTo="ABSOLUTE" height="${rowH * 2}" heightRelTo="ABSOLUTE" protect="0"/>` +
            '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
            '<hp:outMargin left="0" right="0" top="0" bottom="0"/>' +
            '<hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
            row0 +
            row1 +
            '</hp:tbl>',
    };
};

export const generateHwpxDocument = async (lectures, options = {}) => {
    if (!lectures || lectures.length === 0) {
        alert('데이터가 없습니다.');
        return null;
    }

    const reportDate =
        options.reportDate instanceof Date && !Number.isNaN(options.reportDate.getTime())
            ? options.reportDate
            : new Date();
    const requestedYear = Number(options.year);
    const year =
        Number.isFinite(requestedYear) && requestedYear > 0
            ? Math.trunc(requestedYear)
            : getReportYear(lectures, reportDate.getFullYear());
    const nextYear = year + 1;
    const heritageTitle = resolveHeritageTitle(options);
    const heritageName = heritageShortName(heritageTitle);
    const plan = resolvePlanSettings(options.reportSettings);

    const yearLectures = lectures.filter((lecture) => lectureYearOf(lecture) === year);
    const targetLectures = yearLectures.length > 0 ? yearLectures : lectures;

    const sortedLectures = [...targetLectures].sort((a, b) => new Date(a.date) - new Date(b.date));
    const groupedByMonth = {};
    sortedLectures.forEach((l) => {
        const month = format(parseISO(l.date), 'M월');
        if (!groupedByMonth[month]) groupedByMonth[month] = [];
        groupedByMonth[month].push(l);
    });

    const title = `${year} 대전광역시 무형유산 ${heritageName} 전수교육 실적보고서`;

    const ids = makeIdAlloc();
    const pTitle = ids.nextPid();
    const pTable = ids.nextPid();
    const footerPid = ids.nextPid();

    const rowsXml = [];
    const previewLines = [];
    const rowHeights = [];

    // Header Row (rowAddr = 0) — 원본처럼 바깥 위·좌·우 0.6 mm, 머리글 회색(#E0E0E0)
    const headers = ['월', '날짜', '시간', '장소 / 행사명', '참석자', '구분'];
    const headerHeight = calcRowHeight(headers, COL_WIDTHS);
    previewLines.push(headers.join('\t'));
    rowsXml.push(`<hp:tr>${headers
        .map((label, colIdx) =>
            buildCellXml({
                pId: ids.nextPid(),
                text: label,
                colAddr: colIdx,
                rowAddr: 0,
                width: COL_WIDTHS[colIdx],
                height: headerHeight,
                isHeader: true,
                bold: true,
                borderFillIDRef:
                    colIdx === 0
                        ? BF_IDS.ACT_HEAD_L
                        : colIdx === headers.length - 1
                          ? BF_IDS.ACT_HEAD_R
                          : BF_IDS.ACT_HEAD_M,
            })
        )
        .join('')}</hp:tr>`);
    rowHeights.push(headerHeight);

    // Body Rows — 표 바깥 좌·우·아래 0.6 mm, 안쪽 0.12 mm
    const monthKeys = Object.keys(groupedByMonth);
    let rowAddr = 1;
    monthKeys.forEach((month, monthIdx) => {
        const isLastMonth = monthIdx === monthKeys.length - 1;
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
        const monthHeight = plans.reduce((sum, planItem) => sum + planItem.height, 0);

        plans.forEach((planItem, idx) => {
            const isFirst = idx === 0;
            const isLastRow = isLastMonth && idx === plans.length - 1;
            const cells = [];
            const rowTexts = [];

            if (isFirst) {
                cells.push(
                    buildCellXml({
                        pId: ids.nextPid(),
                        text: month,
                        colAddr: 0,
                        rowAddr,
                        rowSpan: monthLectures.length,
                        width: COL_WIDTHS[0],
                        height: monthHeight,
                        bold: true,
                        borderFillIDRef: isLastMonth ? BF_IDS.ACT_LEFT_BOTTOM : BF_IDS.ACT_LEFT,
                    })
                );
                rowTexts.push(month);
            }

            const innerBorder = isLastRow ? BF_IDS.ACT_BOTTOM : BF_IDS.INNER;
            cells.push(
                buildCellXml({
                    pId: ids.nextPid(),
                    text: planItem.dateStr,
                    colAddr: 1,
                    rowAddr,
                    width: COL_WIDTHS[1],
                    height: planItem.height,
                    borderFillIDRef: innerBorder,
                })
            );
            cells.push(
                buildCellXml({
                    pId: ids.nextPid(),
                    text: planItem.timeStr,
                    colAddr: 2,
                    rowAddr,
                    width: COL_WIDTHS[2],
                    height: planItem.height,
                    borderFillIDRef: innerBorder,
                })
            );
            cells.push(
                buildCellXml({
                    pId: ids.nextPid(),
                    text: planItem.locationStr,
                    colAddr: 3,
                    rowAddr,
                    width: COL_WIDTHS[3],
                    height: planItem.height,
                    borderFillIDRef: innerBorder,
                })
            );
            cells.push(
                buildCellXml({
                    pId: ids.nextPid(),
                    text: planItem.attendeesString,
                    colAddr: 4,
                    rowAddr,
                    width: COL_WIDTHS[4],
                    height: planItem.height,
                    alignCenter: false,
                    borderFillIDRef: innerBorder,
                })
            );
            cells.push(
                buildCellXml({
                    pId: ids.nextPid(),
                    text: planItem.categoryStr,
                    colAddr: 5,
                    rowAddr,
                    width: COL_WIDTHS[5],
                    height: planItem.height,
                    borderFillIDRef: isLastRow ? BF_IDS.ACT_RIGHT_BOTTOM : BF_IDS.ACT_RIGHT,
                })
            );

            rowTexts.push(
                planItem.dateStr,
                planItem.timeStr,
                planItem.locationStr,
                planItem.attendeesString,
                planItem.categoryStr
            );
            previewLines.push(rowTexts.join('\t'));
            rowHeights.push(planItem.height);

            rowsXml.push(`<hp:tr>${cells.join('')}</hp:tr>`);
            rowAddr++;
        });
    });

    const totalRows = rowAddr;
    const tableHeight = rowHeights.reduce((sum, h) => sum + h, 0);

    // -----------------------------------------------------------------------
    // 1부 문단: 제목 → 빈 줄 → 명칭·보유자 정보표(무테두리) → 실적 표 → 빈 줄 → 조례 제출 문구 → 빈 줄 → 날짜 → 빈 줄 → 귀하
    // -----------------------------------------------------------------------
    let part1Xml = '';
    part1Xml += buildParagraphXml(pTitle, {
        paraPr: PARA_CENTER,
        charPr: 2,
        text: title,
        vertsize: 1600,
        spacing: 960,
        extraRunXml: buildSectionPrRunXml() + buildPageNumberFooterXml(footerPid),
    });
    // 제목 다음 빈 줄(엔터) 1개 — 원본처럼 제목과 같은 16pt 줄
    part1Xml += buildParagraphXml(ids.nextPid(), {
        paraPr: PARA_CENTER,
        charPr: 2,
        text: '',
        vertsize: 1600,
        spacing: 960,
    });
    const infoHeader = buildInfoHeaderTableXml(ids, { heritageTitle });
    part1Xml +=
        `<hp:p id="${ids.nextPid()}" paraPrIDRef="${PARA_LEFT}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
        '<hp:run charPrIDRef="0">' +
        infoHeader.xml +
        '<hp:t> </hp:t>' +
        '</hp:run>' +
        buildLinesegXml({ horzsize: TOTAL_WIDTH }) +
        '</hp:p>';
    part1Xml +=
        `<hp:p id="${pTable}" paraPrIDRef="${PARA_LEFT}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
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
        '</hp:p>';

    part1Xml += buildParagraphXml(ids.nextPid(), { text: '' });
    part1Xml += buildParagraphXml(ids.nextPid(), {
        paraPr: PARA_CENTER,
        charPr: 0,
        text: `「대전광역시 무형유산 보전 및 진흥 조례 시행규칙」 제17조에 따라 위와 같이 ${year}년도 전수교육 실적 보고서를 제출합니다.`,
    });
    // 조례 문구 다음 빈 줄(엔터) 1개 → 날짜 → 빈 줄(엔터) 1개 → 대전광역시장 귀하
    part1Xml += buildParagraphXml(ids.nextPid(), { text: '' });
    part1Xml += buildParagraphXml(ids.nextPid(), { paraPr: PARA_RIGHT, charPr: 0, text: formatKoreanDate(reportDate) });
    part1Xml += buildParagraphXml(ids.nextPid(), { text: '' });
    part1Xml += buildParagraphXml(ids.nextPid(), { paraPr: PARA_LEFT, charPr: 1, text: '대전광역시장 귀하' });

    // -----------------------------------------------------------------------
    // 2부 · {year+1}년 전수교육 계획서 (새 쪽에서 시작)
    // -----------------------------------------------------------------------
    const planTitle = `대전광역시 무형유산 ${nextYear}년 전수교육 계획서`;
    const planTable = buildPlanTableXml(ids, {
        heritageTitle,
        months: plan.months,
        planYear: nextYear,
        reportDate,
    });

    let part2Xml = '';
    part2Xml += buildParagraphXml(ids.nextPid(), {
        paraPr: PARA_CENTER,
        charPr: 2,
        text: planTitle,
        vertsize: 1600,
        spacing: 960,
        pageBreak: true,
    });
    part2Xml +=
        `<hp:p id="${ids.nextPid()}" paraPrIDRef="${PARA_LEFT}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
        '<hp:run charPrIDRef="0">' +
        planTable.xml +
        '<hp:t> </hp:t>' +
        '</hp:run>' +
        buildLinesegXml({ horzsize: TOTAL_WIDTH }) +
        '</hp:p>';

    const sectionXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        `<hs:sec ${HWPX_NS}>` +
        part1Xml +
        part2Xml +
        '</hs:sec>';

    const previewText =
        `${title}\r\n${previewLines.join('\r\n')}\r\n` +
        `\r\n[${nextYear}년 전수교육 계획서]\r\n` +
        plan.months.map((_, i) => `${i + 1}월`).join(', ') +
        '\r\n';

    return assembleHwpxBlob({ title, sectionXml, previewText });
};

// ===========================================================================
// ② 전수·공연사진 통합 보고서 — 모든 사진을 날짜 오름차순(1월→12월) 한 줄로
// ===========================================================================

const lectureDateKeyOf = (value) => normalizeHeritageDate(value);

export const generatePhotosHwpxDocument = async (lectures, photosByLecture = {}, options = {}) => {
    const getPhotos =
        typeof photosByLecture === 'function'
            ? photosByLecture
            : (id) => (photosByLecture && (photosByLecture[String(id)] ?? photosByLecture[id])) || [];

    const sortedLectures = [...(lectures || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
    const entries = [];
    let seq = 0;
    sortedLectures.forEach((lecture) => {
        (getPhotos(lecture.id) || []).forEach((photo) => {
            entries.push({
                kind: 'lecture',
                seq: seq++,
                dateKey: lectureDateKeyOf(lecture.date),
                lecture,
                photo,
            });
        });
    });

    const heritagePhotos = Array.isArray(options.heritagePhotos) ? [...options.heritagePhotos] : [];
    heritagePhotos
        .sort(
            (a, b) =>
                normalizeHeritageDate(a.date).localeCompare(normalizeHeritageDate(b.date)) ||
                (a.order ?? 0) - (b.order ?? 0)
        )
        .forEach((photo) => {
            entries.push({ kind: 'heritage', seq: seq++, dateKey: normalizeHeritageDate(photo.date), heritage: photo });
        });

    if (entries.length === 0) return null;

    entries.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.seq - b.seq);

    const prepared = await Promise.all(
        entries.map(async (entry) => {
            const caption =
                entry.kind === 'lecture'
                    ? buildLecturePhotoCaption(entry.lecture, entry.photo, options.roleLists)
                    : String((entry.heritage && entry.heritage.caption) ?? '').trim() || '사진';
            try {
                let asset;
                if (entry.kind === 'lecture') {
                    asset = await loadPhotoAsset(entry.photo && entry.photo.photo_url);
                } else {
                    if (!entry.heritage || !entry.heritage.blob) throw new Error('사진 데이터가 없습니다.');
                    asset = await loadHeritageAsset(entry.heritage.blob);
                }
                const { displayW, displayH } = computePhotoDisplay(asset.pixW, asset.pixH);
                return {
                    ...entry,
                    ok: true,
                    bytes: asset.bytes,
                    pixW: asset.pixW,
                    pixH: asset.pixH,
                    displayW,
                    displayH,
                    caption,
                };
            } catch (err) {
                console.warn(
                    '사진을 불러오지 못해 안내 문구로 대체합니다:',
                    caption,
                    err && err.message ? err.message : err
                );
                return { ...entry, ok: false, caption };
            }
        })
    );

    const binDataEntries = [];
    const photoManifestItems = [];
    let binSeq = 0;
    prepared.forEach((entry) => {
        if (!entry.ok) return;
        binSeq += 1;
        entry.itemId = `image${binSeq}`;
        entry.fileName = `img_${String(binSeq).padStart(3, '0')}.jpg`;
        binDataEntries.push({ name: `BinData/${entry.fileName}`, content: entry.bytes });
        photoManifestItems.push(
            `<opf:item id="${entry.itemId}" href="BinData/${entry.fileName}" media-type="image/jpeg" isEmbeded="1"/>`
        );
    });

    const dateGroups = [];
    const dateIndex = new Map();
    prepared.forEach((entry) => {
        const key = entry.dateKey;
        if (!dateIndex.has(key)) {
            dateIndex.set(key, dateGroups.length);
            dateGroups.push({ date: format(parseISO(key), 'yyyy. M. d.'), entries: [] });
        }
        dateGroups[dateIndex.get(key)].entries.push(entry);
    });

    const year = Number.isFinite(Number(options.year)) && Number(options.year) > 0
        ? Math.trunc(Number(options.year))
        : getReportYear(lectures, new Date().getFullYear());
    const heritageName = heritageShortName(resolveHeritageTitle(options));
    const title = options.title || `${year}년 대전무형유산 ${heritageName} 전수장학생 전수 및 공연사진`;

    const ids = makeIdAlloc();
    const footerPid = ids.nextPid();
    const sectionRunXml = buildSectionPrRunXml() + buildPageNumberFooterXml(footerPid);

    const sectionXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        `<hs:sec ${HWPX_NS}>` +
        buildPhotoSheetXml(dateGroups, ids, title, { firstPageBreak: false, sectionRunXml }) +
        '</hs:sec>';

    const okCount = prepared.filter((entry) => entry.ok).length;
    const previewText =
        `${title}\r\n` +
        dateGroups.map((group) => `${group.date}: ${group.entries.length}장`).join('\r\n') +
        `\r\n` +
        (okCount === prepared.length ? `총 ${prepared.length}장` : `총 ${prepared.length}장 중 ${okCount}장 포함`) +
        '\r\n';

    return assembleHwpxBlob({ title, sectionXml, binDataEntries, photoManifestItems, previewText });
};

// ===========================================================================
// ③ 보유자·전수장학생 명단 + 변경 및 신규
// ===========================================================================

// 원본 7열 너비(4367/4374/8887/10560/5216/8335/11816)를 본문 폭 42520 에 맞춘 값
const ROSTER_COL_WIDTHS = [3700, 3450, 7900, 7550, 4200, 6000, 9720];
const ROSTER_TOTAL_WIDTH = ROSTER_COL_WIDTHS.reduce((sum, w) => sum + w, 0);
const ROSTER_HEADERS = ['구분', '성명', '주민번호', '주소', '기예능', '직업', '통장번호'];

const formatRosterRole = (role) => {
    const text = String(role ?? '').trim();
    if (!text) return '';
    if (text === '전승교육사' || text === '전승') return '전승\n교육사';
    if (text === '전수장학생' || text === '전수') return '전수\n장학생';
    return text;
};

// 명단표 본문 행 테두리 — 원본 bf9~17 흐름을 그대로 따른다.
//   1행: 위 0.5 mm · 2행: 아래 0.5 mm · 3행: 위 0.5 mm · 나머지: 0.12 mm
//   마지막 행: 아래 0.6 mm (바깥 외곽선)
const rosterRowBorderFills = (rowAddr, lastRowAddr) => {
    if (rowAddr === lastRowAddr) {
        return { left: BF_IDS.ROS_LEFT_BOTTOM, mid: BF_IDS.ROS_BOTTOM, right: BF_IDS.ROS_RIGHT_BOTTOM };
    }
    if (rowAddr === 1 || rowAddr === 3) {
        return { left: BF_IDS.ROS_TOP05_L, mid: BF_IDS.ROS_TOP05_M, right: BF_IDS.ROS_TOP05_R };
    }
    if (rowAddr === 2) {
        return { left: BF_IDS.ROS_BOT05_L, mid: BF_IDS.ROS_BOT05_M, right: BF_IDS.ROS_BOT05_R };
    }
    return { left: BF_IDS.ROS_LEFT, mid: BF_IDS.INNER, right: BF_IDS.ROS_RIGHT };
};

const buildRosterRowXml = (ids, rowAddr, row, height, lastRowAddr) => {
    const borders = rosterRowBorderFills(rowAddr, lastRowAddr);
    return `<hp:tr>${row
        .map((text, colIdx) =>
            buildCellXml({
                fontScale: TABLE_FONT_SCALE,
                pId: ids.nextPid(),
                text: text ?? '',
                colAddr: colIdx,
                rowAddr,
                width: ROSTER_COL_WIDTHS[colIdx],
                height,
                isHeader: false,
                bold: false,
                alignCenter: colIdx !== 3,
                borderFillIDRef:
                    colIdx === 0 ? borders.left : colIdx === row.length - 1 ? borders.right : borders.mid,
            })
        )
        .join('')}</hp:tr>`;
};

// 변경·신규 항목 → 소제목 + 2열 표 행 (값이 있는 항목만)
//  상단 제목이 이미 '전수장학생 변경 및 신규'라 소제목은 '1. 신규'·'2. 변경'·'3. 해지'로 짧게 쓴다.
const CHANGE_HEADINGS = { 신규: '신규', 변경: '변경', 해지: '해지' };
// 2열 고정 너비 — 왼쪽 라벨(연회색 굵게) / 오른쪽 값
const CHANGE_COL_WIDTHS = [6600, ROSTER_TOTAL_WIDTH - 6600];

const buildChangeHeading = (changeType) =>
    CHANGE_HEADINGS[String(changeType ?? '').trim()] || CHANGE_HEADINGS.변경;

const buildChangeRows = (change) => {
    const pick = (value) => String(value ?? '').trim();
    const rows = [];
    if (pick(change.name)) rows.push(['성명', pick(change.name)]);
    if (pick(change.rrn)) rows.push(['주민번호', pick(change.rrn)]);
    if (pick(change.address)) rows.push(['주소', pick(change.address)]);
    if (pick(change.phone)) rows.push(['전화번호', pick(change.phone)]);
    if (pick(change.bankAccount)) rows.push(['계좌번호', pick(change.bankAccount)]);
    if (pick(change.reason)) rows.push(['변경사유', pick(change.reason)]);
    return rows;
};

// 사람 1명의 변경 내용 — 2열 고정 너비 표. 세로선이 모두 같은 x 위치에 맞는다.
const buildChangeTableXml = (ids, tableId, rows) => {
    const [labelW, valueW] = CHANGE_COL_WIDTHS;
    const heights = rows.map((row) => calcRowHeight(row, CHANGE_COL_WIDTHS, TABLE_ROW_OPTIONS));
    const tableHeight = heights.reduce((sum, h) => sum + h, 0);
    const rowsXml = rows
        .map(
            (row, rowAddr) => {
                const isTop = rowAddr === 0;
                const isBottom = rowAddr === rows.length - 1;
                const labelBorder = isTop && isBottom
                    ? BF_IDS.CHG_LABEL_BOTH
                    : isTop
                      ? BF_IDS.CHG_LABEL_TOP
                      : isBottom
                        ? BF_IDS.CHG_LABEL_BOTTOM
                        : BF_IDS.CHG_LABEL_MID;
                const valueBorder = isTop && isBottom
                    ? BF_IDS.CHG_VALUE_BOTH
                    : isTop
                      ? BF_IDS.CHG_VALUE_TOP
                      : isBottom
                        ? BF_IDS.CHG_VALUE_BOTTOM
                        : BF_IDS.CHG_VALUE_MID;
                return (
                    '<hp:tr>' +
                    buildCellXml({
                        fontScale: TABLE_FONT_SCALE,
                        pId: ids.nextPid(),
                        text: row[0],
                        colAddr: 0,
                        rowAddr,
                        width: labelW,
                        height: heights[rowAddr],
                        isHeader: true,
                        bold: true,
                        borderFillIDRef: labelBorder,
                    }) +
                    buildCellXml({
                        fontScale: TABLE_FONT_SCALE,
                        pId: ids.nextPid(),
                        text: row[1],
                        colAddr: 1,
                        rowAddr,
                        width: valueW,
                        height: heights[rowAddr],
                        alignCenter: false,
                        borderFillIDRef: valueBorder,
                    }) +
                    '</hp:tr>'
                );
            }
        )
        .join('\n        ');
    return (
        `<hp:tbl id="${tableId}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="${rows.length}" colCnt="2" cellSpacing="0" borderFillIDRef="3" noAdjust="0">` +
        `<hp:sz width="${ROSTER_TOTAL_WIDTH}" widthRelTo="ABSOLUTE" height="${tableHeight}" heightRelTo="ABSOLUTE" protect="0"/>` +
        '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
        '<hp:outMargin left="283" right="283" top="283" bottom="283"/>' +
        '<hp:inMargin left="283" right="283" top="141" bottom="141"/>' +
        rowsXml +
        '</hp:tbl>'
    );
};

export const generateRosterHwpxDocument = (rosterInput) => {
    const roster = normalizeRoster(rosterInput);
    const targetYear = roster.targetYear;
    const heritageTitle = roster.heritageTitle;
    const titleText = `${targetYear}년 대전무형유산 보유자 및 전수장학생 대상자 명단`;

    const ids = makeIdAlloc();
    const pTitle = ids.nextPid();
    const pHeritage = ids.nextPid();
    const pTable = ids.nextPid();

    // 표 행 — 입력된 구성원, 없으면 빈 양식 1행
    const memberRows = roster.members.map((member) => [
        formatRosterRole(member.role),
        member.name,
        member.rrn,
        member.address,
        member.skill,
        member.job,
        member.bankAccount,
    ]);
    if (memberRows.length === 0) memberRows.push(ROSTER_HEADERS.map(() => ''));

    const headerHeight = calcRowHeight(ROSTER_HEADERS, ROSTER_COL_WIDTHS, TABLE_ROW_OPTIONS);
    const dataHeights = memberRows.map((row) => calcRowHeight(row, ROSTER_COL_WIDTHS, TABLE_ROW_OPTIONS));
    const tableHeight = headerHeight + dataHeights.reduce((sum, h) => sum + h, 0);
    const totalRows = 1 + memberRows.length;

    const rowsXml = [];
    rowsXml.push(
        `<hp:tr>${ROSTER_HEADERS.map((label, colIdx) =>
            buildCellXml({
                pId: ids.nextPid(),
                text: label,
                colAddr: colIdx,
                rowAddr: 0,
                width: ROSTER_COL_WIDTHS[colIdx],
                height: headerHeight,
                isHeader: true,
                bold: true,
                fontScale: TABLE_FONT_SCALE,
                borderFillIDRef:
                    colIdx === 0
                        ? BF_IDS.ROS_HEAD_L
                        : colIdx === ROSTER_HEADERS.length - 1
                          ? BF_IDS.ROS_HEAD_R
                          : BF_IDS.ROS_HEAD_M,
            })
        ).join('')}</hp:tr>`
    );
    const lastRowAddr = memberRows.length;
    memberRows.forEach((row, idx) => {
        rowsXml.push(buildRosterRowXml(ids, idx + 1, row, dataHeights[idx], lastRowAddr));
    });

    let bodyXml = '';
    bodyXml += buildParagraphXml(pTitle, {
        paraPr: PARA_CENTER,
        charPr: 2,
        text: titleText,
        vertsize: 1600,
        spacing: 960,
        extraRunXml: buildSectionPrRunXml(),
    });
    bodyXml += buildParagraphXml(pHeritage, {
        paraPr: PARA_RIGHT,
        charPr: 6,
        text: `종목명 : ${heritageTitle}`,
        vertsize: 1200,
    });
    bodyXml +=
        `<hp:p id="${pTable}" paraPrIDRef="${PARA_LEFT}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
        '<hp:run charPrIDRef="0">' +
        `<hp:tbl id="1" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${totalRows}" colCnt="7" cellSpacing="0" borderFillIDRef="3" noAdjust="0">` +
        `<hp:sz width="${ROSTER_TOTAL_WIDTH}" widthRelTo="ABSOLUTE" height="${tableHeight}" heightRelTo="ABSOLUTE" protect="0"/>` +
        '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
        '<hp:outMargin left="283" right="283" top="283" bottom="283"/>' +
        '<hp:inMargin left="283" right="283" top="141" bottom="141"/>' +
        `${rowsXml.join('\n        ')}` +
        '</hp:tbl>' +
        '<hp:t> </hp:t>' +
        '</hp:run>' +
        buildLinesegXml({ horzsize: TOTAL_WIDTH }) +
        '</hp:p>';

    // 변경 및 신규 — 항목이 있을 때만. 사람마다 「1. 신규 전수장학생」 소제목 + 2열 표
    const changeItems = roster.changes
        .map((change) => ({ change, rows: buildChangeRows(change) }))
        .filter((item) => item.rows.length > 0);
    if (changeItems.length > 0) {
        bodyXml += buildParagraphXml(ids.nextPid(), { text: '' });
        bodyXml += buildParagraphXml(ids.nextPid(), {
            paraPr: PARA_CENTER,
            charPr: 6,
            text: `${targetYear}년 전수장학생 변경 및 신규`,
            vertsize: 1200,
        });
        bodyXml += buildParagraphXml(ids.nextPid(), { text: '' });
        changeItems.forEach(({ change, rows }, changeIndex) => {
            bodyXml += buildParagraphXml(ids.nextPid(), {
                paraPr: PARA_LEFT,
                charPr: 1,
                text: `${changeIndex + 1}. ${buildChangeHeading(change.changeType)}`,
            });
            bodyXml +=
                `<hp:p id="${ids.nextPid()}" paraPrIDRef="${PARA_LEFT}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
                '<hp:run charPrIDRef="0">' +
                buildChangeTableXml(ids, changeIndex + 2, rows) +
                '<hp:t> </hp:t>' +
                '</hp:run>' +
                buildLinesegXml({ horzsize: TOTAL_WIDTH }) +
                '</hp:p>';
            if (changeIndex < changeItems.length - 1) bodyXml += buildParagraphXml(ids.nextPid(), { text: '' });
        });
    }

    const sectionXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' + `<hs:sec ${HWPX_NS}>` + bodyXml + '</hs:sec>';

    const previewText =
        `${titleText}\r\n` +
        `종목명 : ${heritageTitle}\r\n` +
        `구성원 ${roster.members.length}명` +
        (roster.members.length > 0 ? ` (${roster.members.map((m) => m.name).filter(Boolean).join(', ')})` : '') +
        '\r\n' +
        (changeItems.length > 0
            ? `${targetYear}년 전수장학생 변경 및 신규 ${changeItems.length}건: ${changeItems
                  .map((item) => item.change.name)
                  .filter(Boolean)
                  .join(', ')}`
            : '') +
        '\r\n';

    return assembleHwpxBlob({ title: titleText, sectionXml, previewText });
};

// ===========================================================================
// 다운로드 버튼 3종
// ===========================================================================

/** ① 실적·계획 — {year} 실적보고서(1부) + {year+1} 전수교육 계획서(2부) */
export const downloadHwpxFile = async (lectures, options = {}) => {
    try {
        const blob = await generateHwpxDocument(lectures, options);
        if (!blob) return;
        const requestedYear = Number(options.year);
        const year =
            Number.isFinite(requestedYear) && requestedYear > 0
                ? Math.trunc(requestedYear)
                : getReportYear(lectures, new Date().getFullYear());
        triggerDownload(blob, `전수교육실적보고서_계획서_${year}.hwpx`);
    } catch (error) {
        console.error('Error generating HWPX document:', error);
        alert('한글(HWPX) 문서 생성 중 오류가 발생했습니다.');
    }
};

/** ② 전수·공연사진 — 모든 사진을 날짜순으로 통합한 보고서 */
export const downloadPhotosHwpxFile = async (lectures, getPhotosForLecture, options = {}) => {
    try {
        const blob = await generatePhotosHwpxDocument(lectures, getPhotosForLecture, options);
        if (!blob) {
            alert('출력할 사진이 없습니다.\n일정에 사진을 추가하거나 설정의 전승사진에 사진을 넣어 주세요.');
            return;
        }
        const requestedYear = Number(options.year);
        const year =
            Number.isFinite(requestedYear) && requestedYear > 0
                ? Math.trunc(requestedYear)
                : getReportYear(lectures, new Date().getFullYear());
        triggerDownload(blob, `전수장학생_전수_및_공연사진_${year}.hwpx`);
    } catch (error) {
        console.error('Error generating HWPX photo document:', error);
        alert('사진 한글(HWPX) 문서 생성 중 오류가 발생했습니다.');
    }
};

/** ③ 명단·변경 — 보유자·전수장학생 명단 + 변경 및 신규 (이 기기의 명단만 사용) */
export const downloadRosterHwpxFile = async (roster) => {
    try {
        const normalized = normalizeRoster(roster);
        if (normalized.members.length === 0 && normalized.changes.length === 0) {
            alert('입력된 명단이 없어 빈 양식으로 내려받습니다.\n설정의 「보유자·전수장학생 명단」에서 이름을 입력하면 채워집니다.');
        }
        const blob = generateRosterHwpxDocument(normalized);
        triggerDownload(blob, `보유자_및_전수장학생_명단_${normalized.targetYear}.hwpx`);
    } catch (error) {
        console.error('Error generating HWPX roster document:', error);
        alert('명단 한글(HWPX) 문서 생성 중 오류가 발생했습니다.');
    }
};
