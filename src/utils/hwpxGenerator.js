import { format, parseISO } from 'date-fns';
import { PLAN_COMMON_FALLBACK_LABEL, resolvePlanSettings, resolveSubmissionDate } from './reportSettings.js';
import { INSTRUCTORS, formatRoleCaption } from './studentRoles.js';
import { normalizeRoster } from './rosterStorage.js';
import { dataUrlToBytes, loadCustomSignature } from './signatureProcessor.js';
import {
    buildPhotoSheetEntries,
    emptyPhotoCaption,
    EMPTY_PHOTO_LABEL,
    groupPhotoEntriesByDate,
} from './photoSheetEntries.js';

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
const getLineStarts = (text, width, fontScale = 1, marginX = CELL_MARGIN_X) => {
    const innerWidth = Math.max(1, (width - marginX * 2) / (fontScale || 1));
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

const countWrappedLines = (text, width, fontScale = 1, marginX = CELL_MARGIN_X) =>
    getLineStarts(text, width, fontScale, marginX).length;

const calcRowHeight = (
    texts,
    widths,
    { fontScale = 1, lineHeight = LINE_HEIGHT, marginX = CELL_MARGIN_X, indent = 0 } = {}
) => {
    const maxLines = Math.max(
        1,
        ...texts.map((text, i) => countWrappedLines(text, widths[i] - indent, fontScale, marginX))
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
//   · 2027 계획서 표는 전체 외곽 사방 0.5 mm 검정 · 안쪽 0.12 mm 회색(#787878)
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

// ---------------------------------------------------------------------------
// 1안 계획서 블록(① 개요표 · ② 연간 타임라인 · ③ 특별 일정 표 · 하단 제출 상자) 테두리/채움
//   · 블록마다 바깥 네 변 0.5 mm #000000 · 안쪽 0.12 mm #787878 — 각 블록은 따로 떨어진 상자다.
//   · 색은 공문서에서도 튀지 않는 낮은 채도 — 띠(연한 청회색) · 머리글(회색) · 라벨(한지 베이지)
//     · 타임라인 상시 칸(연한 청자/블루그레이) · 특별 일정 기간 칸(짙은 청회색).
//   sides 문자열 = 왼·오른·위·아래 순서, 'o' = 바깥 0.5 mm 검정, 'i' = 안쪽 0.12 mm 회색
// ---------------------------------------------------------------------------
const PLAN_BLOCK_FILLS = {
    band: '#EDF2F6',
    header: '#F2F2F2',
    label: '#F7F3EC',
    common: '#DCE5EE',
    special: '#B4C6D8',
};
const PLAN_FILL_START = 43;
const PLAN_FILL_SPECS = (() => {
    const specs = [];
    const add = (key, sides, fill = null) => specs.push({ key, sides, fill });
    // 머리글 상자 (5열 1행) — 아래 변도 바깥 0.5 mm
    add('HEAD_L', 'oioo');
    add('HEAD_M', 'iioo');
    add('HEAD_R', 'iooo');
    // 구역 제목 띠 (한 행 전체 병합) — 위·왼·오른쪽만 바깥(0.5 mm), 아래는 안쪽 선(아래 행과의 경계)
    add('BAND', 'oooi', PLAN_BLOCK_FILLS.band);
    // ① 개요표 — 라벨 칸(왼쪽 바깥) · 내용 칸(오른쪽 바깥), 마지막 행은 아래도 바깥
    add('OV_LABEL', 'oiii', PLAN_BLOCK_FILLS.label);
    add('OV_LABEL_B', 'oiio', PLAN_BLOCK_FILLS.label);
    add('OV_VALUE', 'ioii');
    add('OV_VALUE_B', 'ioio');
    // ② 타임라인 머리글 줄 (왼쪽 끝 · 가운데 · 오른쪽 끝)
    add('TL_HEAD_L', 'oiii', PLAN_BLOCK_FILLS.header);
    add('TL_HEAD_M', 'iiii', PLAN_BLOCK_FILLS.header);
    add('TL_HEAD_R', 'ioii', PLAN_BLOCK_FILLS.header);
    // ② 타임라인 데이터 칸 — 구분(왼쪽 바깥) · 아래 바깥 · 오른쪽 바깥
    add('TL_LEFT', 'oiii');
    add('TL_LEFT_B', 'oiio');
    add('TL_BOTTOM', 'iiio');
    add('TL_RIGHT', 'ioii');
    add('TL_RIGHT_B', 'ioio');
    // ② 월 칸 — 채움(없음/상시/특별) × 아래 바깥 × 오른쪽 바깥
    const monthFills = [
        ['none', null],
        ['common', PLAN_BLOCK_FILLS.common],
        ['special', PLAN_BLOCK_FILLS.special],
    ];
    monthFills.forEach(([name, color]) => {
        [
            [false, false],
            [false, true],
            [true, false],
            [true, true],
        ].forEach(([bottomOuter, rightOuter]) => {
            const key = `TL_M_${name}${bottomOuter ? '_B' : ''}${rightOuter ? '_R' : ''}`;
            add(key, `i${rightOuter ? 'o' : 'i'}i${bottomOuter ? 'o' : 'i'}`, color);
        });
    });
    // 하단 제출 상자 — 네 변 모두 바깥 0.5 mm
    add('SUBMIT', 'oooo');
    return specs;
})();
const PLAN_FILL_ID = Object.fromEntries(PLAN_FILL_SPECS.map((spec, index) => [spec.key, PLAN_FILL_START + index]));
// ③ 특별 일정 표의 머리글 칸은 타임라인 머리글과 같은 테두리/채움을 쓴다
PLAN_FILL_ID.SP_HEAD_L = PLAN_FILL_ID.TL_HEAD_L;
PLAN_FILL_ID.SP_HEAD_R = PLAN_FILL_ID.TL_HEAD_R;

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

        // 14~20: 계획서 표 — 전체 외곽 사방 0.5 mm 검정(사용자 지시로 두껍게), 안쪽 0.12 mm 회색(#787878)
        //   · 외곽 네 변: PLAN_INFO_L(왼·위) / PLAN_INFO_M(위) / PLAN_INFO_R(오른·위) /
        //     PLAN_LEFT(왼) / PLAN_RIGHT(오른) / PLAN_SUBMIT(왼·오른·아래)
        {
            id: BF_IDS.PLAN_INFO_L,
            sides: { left: black('0.5 mm'), right: gray('0.12 mm'), top: black('0.5 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_INFO_M,
            sides: { left: gray('0.12 mm'), right: gray('0.12 mm'), top: black('0.5 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_INFO_R,
            sides: { left: gray('0.12 mm'), right: black('0.5 mm'), top: black('0.5 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_LEFT,
            sides: { left: black('0.5 mm'), right: gray('0.12 mm'), top: gray('0.12 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_INNER,
            sides: { left: gray('0.12 mm'), right: gray('0.12 mm'), top: gray('0.12 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_RIGHT,
            sides: { left: gray('0.12 mm'), right: black('0.5 mm'), top: gray('0.12 mm'), bottom: gray('0.12 mm') },
        },
        {
            id: BF_IDS.PLAN_SUBMIT,
            sides: { left: black('0.5 mm'), right: black('0.5 mm'), top: gray('0.12 mm'), bottom: black('0.5 mm') },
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

        // 43~ : 1안 계획서 블록 테두리/채움 (PLAN_FILL_SPECS)
        ...PLAN_FILL_SPECS.map(({ key, sides, fill }) => {
            const [l, r, t, b] = sides.split('').map((ch) => (ch === 'o' ? black('0.5 mm') : gray('0.12 mm')));
            return {
                id: PLAN_FILL_ID[key],
                sides: { left: l, right: r, top: t, bottom: b },
                ...(fill ? { fill } : {}),
            };
        }),
    ];
    const fills = defs.map((def) => buildBorderFillXml(def.id, def));
    return `<hh:borderFills itemCnt="${fills.length}">${fills.join('')}</hh:borderFills>`;
};

const buildCharPrXml = (id, { height = 1000, bold = false, color = '#000000', letterSpacing = 0 } = {}) => (
    `<hh:charPr id="${id}" height="${height}" textColor="${color}" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">` +
    '<hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' +
    '<hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>' +
    `<hh:spacing hangul="${letterSpacing}" latin="${letterSpacing}" hanja="${letterSpacing}" japanese="${letterSpacing}" other="${letterSpacing}" symbol="${letterSpacing}" user="${letterSpacing}"/>` +
    '<hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>' +
    '<hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' +
    (bold ? '<hh:bold/>' : '') +
    '<hh:underline type="NONE" shape="SOLID" color="#000000"/>' +
    '<hh:strikeout shape="NONE" color="#000000"/>' +
    '<hh:outline type="NONE"/>' +
    '<hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>' +
    '</hh:charPr>'
);

// charPr id — 2027 계획서·1부 머리는 원본 「2026전수교육실적보고서및2027전승계획서」 header.xml 의
// charPr 수치를 그대로 옮겼다 (글꼴은 전부 맑은 고딕 = fontRef 0).
const CHAR_PLAN_BODY = 9; // 원본 charPr 24: 10pt 보통 · 자간 -3 (계획서 표 본문 10pt)
const CHAR_PLAN_HEAD_11 = 10; // 원본 charPr 5·7: 11pt 보통 (계획서 머리글 · 조례 문구)
const CHAR_PLAN_SIGN_14 = 11; // 원본 charPr 11: 14pt 보통 「한 자 이 (서명)」
const CHAR_PLAN_MAYOR_13 = 12; // 원본 charPr 13: 13pt 보통 「대전광역시장 귀하」
const CHAR_PLAN_BLANK_8 = 13; // 원본 charPr 12: 8pt 보통 (귀하 위 빈 줄)
const CHAR_REPORT_HEAD_11 = 14; // 원본 charPr 18: 11pt 굵게 (1부 「무형유산 명칭」·「보유자명…」 줄)
const CHAR_PLAN_BAND_12 = 15; // 1안 구역 제목 띠: 12pt 굵게 (① 연중 교육 개요 · ② 연간 추진 일정 · ③ 특별 일정)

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
        // 9~14: 2027 계획서 — 원본 header.xml charPr 수치 그대로
        buildCharPrXml(CHAR_PLAN_BODY, { height: 1000, bold: false, letterSpacing: -3 }),
        buildCharPrXml(CHAR_PLAN_HEAD_11, { height: 1100, bold: false }),
        buildCharPrXml(CHAR_PLAN_SIGN_14, { height: 1400, bold: false }),
        buildCharPrXml(CHAR_PLAN_MAYOR_13, { height: 1300, bold: false }),
        buildCharPrXml(CHAR_PLAN_BLANK_8, { height: 800, bold: false }),
        buildCharPrXml(CHAR_REPORT_HEAD_11, { height: 1100, bold: true }),
        buildCharPrXml(CHAR_PLAN_BAND_12, { height: 1200, bold: true }),
    ];
    return `<hh:charProperties itemCnt="${props.length}">${props.join('')}</hh:charProperties>`;
};

const buildParaPrXml = (
    id,
    horizontal,
    {
        lineSpacing = 160,
        prev = 0,
        next = 0,
        keepWithNext = false,
        left = 0,
        right = 0,
        intent = 0,
        breakNonLatinWord = 'BREAK_WORD',
    } = {}
) => {
    const margin =
        `<hh:margin><hc:intent value="${intent}" unit="HWPUNIT"/><hc:left value="${left}" unit="HWPUNIT"/><hc:right value="${right}" unit="HWPUNIT"/>` +
        `<hc:prev value="${prev}" unit="HWPUNIT"/><hc:next value="${next}" unit="HWPUNIT"/></hh:margin>`;
    const spacingLine = `<hh:lineSpacing type="PERCENT" value="${lineSpacing}" unit="HWPUNIT"/>`;
    return (
        `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0" textDir="LTR">` +
        `<hh:align horizontal="${horizontal}" vertical="BASELINE"/>` +
        '<hh:heading type="NONE" idRef="0" level="0"/>' +
        `<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="${breakNonLatinWord}" widowOrphan="0" keepWithNext="${keepWithNext ? 1 : 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>` +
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

// 2027 전수교육 계획서 문단 모양 — 원본 「…2027전승계획서」 header.xml paraPr 6·7·8·9·10·12 값을 그대로 옮겼다
// (2016 HwpUnitChar 쪽 수치: 좌우 여백 300 · 줄간격 130% · 「대전광역시장 귀하」만 왼쪽 1500 · 120%)
const PLAN_PARA_CENTER = 9; // 원본 paraPr 6: CENTER · 좌우 300 · 130%
const PLAN_PARA_BODY = 10; // 원본 paraPr 9: JUSTIFY · 좌우 300 · 130% · 단어 단위 줄바꿈(계획서 본문 10pt)
const PLAN_PARA_RIGHT = 11; // 원본 paraPr 8: RIGHT · 좌우 300 · 130% (서명 줄·날짜 줄)
const PLAN_PARA_SUBMIT = 12; // 원본 paraPr 10: JUSTIFY · 좌우 300 · 130% (하단 조례 문구 11pt)
const PLAN_PARA_MAYOR = 13; // 원본 paraPr 12: LEFT · 좌우 1500 · 120% (「대전광역시장 귀하」 13pt)
const PLAN_PARA_BLANK8 = 14; // 원본 paraPr 11: JUSTIFY · intent -1311 · 좌우 500 · 150% (8pt 빈 줄)
const PLAN_PARA_BLOCK = 15; // 1안 블록 표 문단 — LEFT · 100% · 다음 문단 앞 여백(next) 800 (블록 사이 빈틈)
const PLAN_PARA_LEFT = 16; // 구역 제목 띠 — LEFT · 좌우 300 · 130% (12pt 굵게)
const PLAN_PARA_CELL_CENTER = 17; // 표 칸 가운데 — CENTER · 130% (좌우 여백 없음, 칸 cellMargin 이 여백)
const PLAN_PARA_CELL_LEFT = 18; // 표 칸 왼쪽 — LEFT · 130% (줄바꿈은 단어 단위)

const buildParaPropertiesXml = () => (
    `<hh:paraProperties itemCnt="19">` +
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
    // 9~14: 2027 전수교육 계획서 — 원본 paraPr 수치 1:1
    buildParaPrXml(PLAN_PARA_CENTER, 'CENTER', { lineSpacing: 130, left: 300, right: 300 }) +
    buildParaPrXml(PLAN_PARA_BODY, 'JUSTIFY', {
        lineSpacing: 130,
        left: 300,
        right: 300,
        breakNonLatinWord: 'KEEP_WORD',
    }) +
    buildParaPrXml(PLAN_PARA_RIGHT, 'RIGHT', { lineSpacing: 130, left: 300, right: 300 }) +
    buildParaPrXml(PLAN_PARA_SUBMIT, 'JUSTIFY', { lineSpacing: 130, left: 300, right: 300 }) +
    buildParaPrXml(PLAN_PARA_MAYOR, 'LEFT', { lineSpacing: 120, left: 1500, right: 1500 }) +
    buildParaPrXml(PLAN_PARA_BLANK8, 'JUSTIFY', {
        lineSpacing: 150,
        left: 500,
        right: 500,
        intent: -1311,
        breakNonLatinWord: 'KEEP_WORD',
    }) +
    buildParaPrXml(PLAN_PARA_BLOCK, 'LEFT', { lineSpacing: 100, next: 800 }) +
    buildParaPrXml(PLAN_PARA_LEFT, 'LEFT', { lineSpacing: 130, left: 300, right: 300 }) +
    buildParaPrXml(PLAN_PARA_CELL_CENTER, 'CENTER', { lineSpacing: 130 }) +
    buildParaPrXml(PLAN_PARA_CELL_LEFT, 'LEFT', { lineSpacing: 130, breakNonLatinWord: 'KEEP_WORD' }) +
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

// 표를 담은 문단의 줄 정보 — 원본 한글 파일처럼 표 뒤에는 빈 글자(<hp:t/>)만 두고
// 줄은 표 높이만큼 내려놓는다(horzsize=0). 공백 글자(<hp:t> </hp:t>)를 두면 다음 요소가 16pt 밀린다.
const buildTableParagraphLinesegXml = (tableHeight) =>
    `<hp:linesegarray><hp:lineseg textpos="0" vertpos="${tableHeight}" vertsize="1000" textheight="1000" baseline="850" spacing="600" horzpos="0" horzsize="0" flags="393216"/></hp:linesegarray>`;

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
// indent = 문단 좌우 여백(paraPr left + right) 합 — 줄바꿈 폭 계산에서 뺀다
const buildCellParagraphXml = ({ pId, text, paraPrIDRef = 0, charPrIDRef = 7, vertsize = 900, lineHeight = null, width, fontScale = 1, marginX = CELL_MARGIN_X, indent = 0 }) => {
    const innerWidth = Math.max(0, width - marginX * 2 - indent);
    const lineStarts = getLineStarts(text, Math.max(1, width - indent), fontScale, marginX);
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
    paragraphXmls = null,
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
    hasMargin = false,
}) => {
    const parasXml = paragraphXmls
        ? paragraphXmls.join('\n    ')
        : paragraphs
              .map((para, i) => buildCellParagraphXml({ pId: pIds[i], width, marginX: cellMarginX, ...para }))
              .join('\n    ');
    return `<hp:tc name="" header="0" hasMargin="${hasMargin ? 1 : 0}" protect="0" editable="0" dirty="0" borderFillIDRef="${borderFillIDRef}">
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
    // 역할은 그 사진이 붙은 강의 날짜 기준 — 2026년 '김영미 전수장학생', 2027년부터 '김영미 전수자'
    const base = formatRoleCaption(photo && photo.attendee_name, roleLists, lecture && lecture.date);
    const place = String((lecture && lecture.location) || '').trim();
    if (place && isEventCategory(lecture && lecture.category)) return `${base} (${place})`;
    return base;
};

// 한컴오피스가 저장하는 그림 개체(hp:pic) 순서·태그를 그대로 따른다.
// treatAsChar="1"(글자처럼 취급)이라 문단 안에서 글자처럼 흐르고, 가운데 정렬 문단에서는 사진도 가운데 놓인다.
const buildPicXml = ({ picId, itemId, displayW, displayH, pixW, pixH, comment = '사진' }) => {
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
        '<hp:shapeComment>' +
        escapeXml(comment) +
        '</hp:shapeComment>' +
        '</hp:pic>';
};

// 사진 1장 — 가운데 정렬 문단(표 없음). pageBreak=true면 그 사진부터 새 쪽을 시작한다.
// entry.empty(사진 없는 강습 건너뛰기 OFF)는 사진 자리에 「사진 없음」 안내 문구를 둔다.
const buildPhotoParagraph = (alloc, entry, pageBreak = false) => {
    const breakAttr = pageBreak ? '1' : '0';
    if (entry && entry.empty) {
        return (
            `<hp:p id="${alloc.nextPid()}" paraPrIDRef="${PHOTO_CAPTION_PARA}" styleIDRef="0" pageBreak="${breakAttr}" columnBreak="0" merged="0">` +
                `<hp:run charPrIDRef="${PHOTO_CAPTION_CHARPR}"><hp:t>${escapeXml(EMPTY_PHOTO_LABEL)}</hp:t></hp:run>` +
                buildLinesegXml({ vertsize: PHOTO_CAPTION_VERT, baseline: Math.round(PHOTO_CAPTION_VERT * 0.85), horzsize: TOTAL_WIDTH, spacing: PHOTO_CAPTION_SPACING }) +
                '</hp:p>'
        );
    }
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

// 2부 계획서 머리글 상자 — 5열(무형유산 명칭·가 곡 / 보유자명·전승교육사명 / 한 자 이 (서명))을 본문 폭 42520 에 맞춘 너비
//   · 4번째(서명) 열은 원본과 같은 12494(w4) · 표 오른쪽 끝(전체 폭 42520)도 그대로라
//     14pt 「한 자 이 (서명)」의 오른쪽 끝 위치와 서명 그림 좌표(46301 / 12310)는 바뀌지 않는다.
//     (셀 안쪽 12494−282−600=11612 > 글자 폭 약 10000 → 한 줄)
//   · 1안에서는 이 머리글 상자만 이 열 너비를 쓰고, 아래 ①·②·③ 블록은 각자 너비를 쓴다
//     (① [11500, 31020] · ② [3800, 14804, 1~12월 1993×12] · ③ [10000, 32520] — 모두 합계 42520).
const PLAN_COL_WIDTHS = [6630, 8000, 7698, 7698, 12494];
const PLAN_TEXT_WIDTH = PLAN_COL_WIDTHS[2] + PLAN_COL_WIDTHS[3] + PLAN_COL_WIDTHS[4];
const PLAN_INFO_COL2_WIDTH = PLAN_COL_WIDTHS[0] + PLAN_COL_WIDTHS[1];
const PLAN_TABLE_WIDTH = PLAN_COL_WIDTHS.reduce((sum, w) => sum + w, 0);
// 2부 계획서 표 머리글 문구 — 원본 계획서처럼 두 줄로 나눠진 머리글
const PLAN_TABLE_HEADERS = {
    info: ['무형유산', '명    칭'],
    owner: ['보유자명/', '전승교육사명'],
    detail: '전수교육\n세부계획',
};

// ---------------------------------------------------------------------------
// 2부 · 2027 전수교육 계획서 — 원본 「2026전수교육실적보고서및2027전승계획서…hwpx」 의
//   Contents/header.xml (charPr·paraPr) 과 Contents/section0.xml (표·문단) 수치를 1:1 로 옮긴다.
//     · 글꼴(모든 글자) : 맑은 고딕
//     · 표 본문(교육대상자·교육일정·교육장소·교육지도자) : 10pt (height 1000) · 자간 -3 ·
//       줄간격 130%(1300hu) · JUSTIFY · 왼쪽 300(원본 paraPr 9)
//     · 머리글  「무형유산 / 명    칭」「가 곡」「전수교육 / 세부계획」 11pt(원본 charPr 5·7),
//       「보유자명/ / 전승교육사명」 10pt, 「한 자 이 (서명)」 14pt (원본 charPr 11)
//     · 달 행   「1월」~「12월」 10pt · 가운데 · 줄간격 130% (원본 paraPr 6)
//     · 하단 제출 문구 행(표 안 전체 병합 셀, 원본 cellMargin 좌우 567)
//         조례 문구 11pt · 왼쪽 300 + 첫 줄 앞 공백(원본과 같은 첫 줄 들여쓰기) · 130%
//         빈 줄 9pt · 날짜 9pt 오른쪽 정렬 · 빈 줄 8pt · 「대전광역시장 귀하」 13pt · 왼쪽 1500 · 120%
//     · 표 cellMargin 좌우 141 (원본 계획서 표) — 1부 실적표(283)와 다르다
// ---------------------------------------------------------------------------
const PLAN_CELL_MARGIN_X = 141;
const PLAN_CELL_MARGIN_Y = 141;
const PLAN_SUBMIT_CELL_MARGIN_X = 567; // 원본 하단 조례·날짜·귀하 행
const PLAN_TEXT_INDENT = 300; // 본문·머리글·조례 문구 좌우 여백(원본 paraPr left/right 300)
const PLAN_MAYOR_INDENT = 1500; // 「대전광역시장 귀하」 왼쪽 들여쓰기
const PLAN_BLANK8_INDENT = 500; // 8pt 빈 줄 좌우 여백(원본 paraPr 11)
const PLAN_LINE_130 = (vertsize) => vertsize + Math.round(vertsize * 0.3); // 130% 줄높이
const PLAN_LINE_120 = (vertsize) => vertsize + Math.round(vertsize * 0.2); // 120% 줄높이
const PLAN_BODY_VERTSIZE = 1000; // 10pt
const PLAN_BODY_LINE_HEIGHT = PLAN_LINE_130(PLAN_BODY_VERTSIZE); // 1300
const PLAN_HEAD_VERTSIZE = 1100; // 11pt
const PLAN_HEAD_LINE_HEIGHT = PLAN_LINE_130(PLAN_HEAD_VERTSIZE); // 1430
const PLAN_SIGN_VERTSIZE = 1400; // 14pt
const PLAN_SIGN_LINE_HEIGHT = PLAN_LINE_130(PLAN_SIGN_VERTSIZE); // 1820
const PLAN_MAYOR_VERTSIZE = 1300; // 13pt
const PLAN_MAYOR_LINE_HEIGHT = PLAN_LINE_120(PLAN_MAYOR_VERTSIZE); // 1560
const PLAN_DATE_VERTSIZE = 900; // 9pt (원본 charPr 6)
const PLAN_DATE_LINE_HEIGHT = PLAN_LINE_130(PLAN_DATE_VERTSIZE); // 1170
const PLAN_BLANK8_VERTSIZE = 800; // 8pt (원본 charPr 12)
const PLAN_BLANK8_LINE_HEIGHT = PLAN_LINE_130(PLAN_BLANK8_VERTSIZE) + 160; // 150% → 1200

// 2부 서명 — 원본 「2026전수교육실적보고서및2027전승계획서…hwpx」 의 Contents/section0.xml 맨 끝
//   <hp:pic>(표 </hp:tbl> 바로 뒤, 같은 문단·같은 run 안에 놓인 부유 그림)을 그대로 옮긴다.
//   · 원본 BinData/image1.png(534×242 RGBA, 한자이 서명)을 public/signature-hanjayee.png 로 둔다(같은 파일).
//   · textWrap="BEHIND_TEXT"(글 뒤로) · treatAsChar="0" → 정보표의 「한 자 이 (서명)」 글자가
//     그대로 보이고 그 뒤에 서명이 겹친다. 불러오지 못하면 그림만 빼고 「(서명)」 글자가 남는다.
const SIGNATURE_FILE = 'signature-hanjayee.png';
const SIGNATURE_ITEM_ID = 'image1';
const SIGNATURE_FETCH_TIMEOUT_MS = 8000;

// 원본 hp:pic 수치 (section0.xml, </hp:tbl> 바로 다음 <hp:pic id="1280232493" …>)
const SIGNATURE_PIC_ID = '1280232493';
const SIGNATURE_INST_ID = '206490670';
const SIGNATURE_Z_ORDER = '4';
const SIGNATURE_ORG_W = 5981; // hp:orgSz 5981×2707 (원본 그림 534×242px 기준 잘린 영역)
const SIGNATURE_ORG_H = 2707;
const SIGNATURE_W = 6891; // hp:sz · hp:curSz · hp:imgRect — 24.31×13.29mm
const SIGNATURE_H = 3768;
const SIGNATURE_SCALE_X = '1.152148'; // hc:scaMatrix e1 = 6891 / 5981
const SIGNATURE_SCALE_Y = '1.391947'; // hc:scaMatrix e4 = 3768 / 2707
const SIGNATURE_OFFSET_Y = '4294966722'; // 원본 hp:offset y (int32 로는 -574)
const SIGNATURE_IMG_DIM_W = 40080; // hp:imgClip right · hp:imgDim dimwidth
const SIGNATURE_IMG_DIM_H = 18180; // hp:imgClip bottom · hp:imgDim dimheight
// 종이(PAPER) 기준 절대 좌표 (1 HWPUNIT = 0.01pt)
//   원본 수치: horzOffset 46932(469.32pt) · vertOffset 14906(149.06pt) — 원본 2부 표 오른쪽 위
//   「한 자 이 (서명)」 글자 뒤에 서명이 걸치도록 잡힌 값이다.
//   우리 2부 표는 원본보다 위에서 시작해(표 머리글 행 y 124.8 ~ 157.7pt, 원본 150.7 ~ 183.7pt)
//   원본 수치를 그대로 쓰면 서명(149.1~186.7pt)이 「1월」 행 첫 줄을 가리게 된다.
//   그래서 원본에서 서명이 「한 자 이 (서명)」 글자에 대해 놓인 상대 위치를 그대로 옮겼다:
//     · 세로: 원본 서명 중심 167.90pt = 글자 중심 166.80pt + 1.10  →  우리 글자 중심 140.84pt + 1.10 = 141.94pt
//              → 위 = 141.94 − 37.68/2 = 123.10pt → vertOffset 12310
//     · 가로: 원본 서명 왼쪽 469.32pt = 글자 오른쪽 515.44pt − 46.12 → 우리 한 줄 글자 오른쪽 509.13pt − 46.12 = 463.01pt
//              → horzOffset 46301 (서명 오른쪽 끝 531.92pt — 원본처럼 표 오른쪽 테두리 밖으로 약 19pt 나온다)
//   서명 칸 폭을 원본과 같은 12494 로 넓혀 「한 자 이 (서명)」이 한 줄(409.14~509.13pt, 폭 99.99pt — 원본과 같다)로
//   놓이면, 「(서명)」 부분(472.1~509.13pt)이 서명(463.01~531.92pt) 한가운데에 그대로 겹친다.
const SIGNATURE_VERT_OFFSET = 12310;
const SIGNATURE_HORZ_OFFSET = 46301;

const readPngSize = (bytes) => {
    if (!bytes || bytes.length < 24) return null;
    if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const w = view.getUint32(16, false);
    const h = view.getUint32(20, false);
    return w > 0 && h > 0 ? { w, h } : null;
};

const resolvePublicAssetUrl = (file) => {
    let base = '/';
    try {
        base = (import.meta && import.meta.env && import.meta.env.BASE_URL) || '/';
    } catch {
        base = '/';
    }
    return `${String(base).replace(/\/?$/, '/')}${file}`;
};

/** 2부 계획서 서명 이미지 — 실패하면 null 로 넘어가 「(서명)」 글자가 남는다
 *  설정에서 올린 보유자 서명(로컬 저장)이 있으면 그것을, 없으면 지금까지 쓰던
 *  public/signature-hanjayee.png (어머님 서명)를 그대로 쓴다. */
const loadSignatureAsset = async () => {
    try {
        // ① 설정에서 올린 보유자 서명 — 브라우저에서 배경을 투명하게 다듬어 저장한 PNG data URL
        const custom = loadCustomSignature();
        if (custom) {
            const decoded = dataUrlToBytes(custom);
            if (decoded && decoded.mime === 'image/png') {
                const size = readPngSize(decoded.bytes);
                if (size && size.w && size.h) {
                    return { bytes: decoded.bytes, pixW: size.w, pixH: size.h, isPng: true, isCustom: true };
                }
            }
        }
    } catch (err) {
        console.warn('올린 서명 이미지를 읽지 못해 기본 서명으로 대체합니다:', err && err.message ? err.message : err);
    }
    try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), SIGNATURE_FETCH_TIMEOUT_MS) : null;
        let res;
        try {
            res = await fetch(resolvePublicAssetUrl(SIGNATURE_FILE), {
                credentials: 'same-origin',
                signal: controller ? controller.signal : undefined,
            });
        } finally {
            if (timer) clearTimeout(timer);
        }
        if (!res || !res.ok) return null;
        const bytes = new Uint8Array(await res.arrayBuffer());
        const size = readPngSize(bytes) || readJpegSize(bytes);
        if (!size || !size.w || !size.h) return null;
        const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
        return { bytes, pixW: size.w, pixH: size.h, isPng, isCustom: false };
    } catch (err) {
        console.warn(
            '서명 이미지를 불러오지 못해 「(서명)」 글자로 대체합니다:',
            err && err.message ? err.message : err
        );
        return null;
    }
};

// 2부 서명 그림 — 원본 <hp:pic> XML 을 태그·속성·수치 그대로 옮긴다(표 문단의 </hp:tbl> 바로 뒤에 둔다).
// 글자처럼 취급하지 않고(treatAsChar="0") 글 뒤로(BEHIND_TEXT) 종이 기준 절대 좌표에 띄운다.
//
// 기본 서명(public/signature-hanjayee.png)은 원본 수치를 한 자도 바꾸지 않는다.
// 설정에서 올린 커스텀 서명은 모양·비율이 달라서, 원본과 «같은 중심·같은 상자» 안에
// 비율을 지켜 맞춘 크기로 계산한다 — 「(서명)」 글자 뒤 같은 자리에 놓인다.
const SIGNATURE_BOX_CENTER_X = SIGNATURE_HORZ_OFFSET + SIGNATURE_W / 2;
const SIGNATURE_BOX_CENTER_Y = SIGNATURE_VERT_OFFSET + SIGNATURE_H / 2;

const computeCustomSignatureGeometry = (signature) => {
    const pixW = Math.max(1, Math.round(signature.pixW));
    const pixH = Math.max(1, Math.round(signature.pixH));
    const fit = Math.min(SIGNATURE_W / pixW, SIGNATURE_H / pixH);
    const dispW = Math.max(1, Math.round(pixW * fit));
    const dispH = Math.max(1, Math.round(pixH * fit));
    const dimW = Math.max(1, Math.round(pixW * 75)); // 96dpi → 1px = 0.75pt = 75 HWPUNIT
    const dimH = Math.max(1, Math.round(pixH * 75));
    return {
        dispW,
        dispH,
        dimW,
        dimH,
        horzOffset: Math.round(SIGNATURE_BOX_CENTER_X - dispW / 2),
        vertOffset: Math.round(SIGNATURE_BOX_CENTER_Y - dispH / 2),
        scaleX: (dispW / dimW).toFixed(6),
        scaleY: (dispH / dimH).toFixed(6),
    };
};

const buildPlanSignaturePicXml = (signature = null) => {
    const custom = !!(signature && signature.isCustom);
    const g = custom
        ? computeCustomSignatureGeometry(signature)
        : {
              dispW: SIGNATURE_W,
              dispH: SIGNATURE_H,
              dimW: SIGNATURE_IMG_DIM_W,
              dimH: SIGNATURE_IMG_DIM_H,
              horzOffset: SIGNATURE_HORZ_OFFSET,
              vertOffset: SIGNATURE_VERT_OFFSET,
              scaleX: SIGNATURE_SCALE_X,
              scaleY: SIGNATURE_SCALE_Y,
          };
    const orgW = custom ? g.dimW : SIGNATURE_ORG_W;
    const orgH = custom ? g.dimH : SIGNATURE_ORG_H;
    const rotationCx = custom ? Math.round(g.dispW / 2) : 3445; // 기본 서명 원본 값 그대로
    const rotationCy = custom ? Math.round(g.dispH / 2) : 1884;
    const comment = custom
        ? `그림입니다.\n원본 그림의 이름: 보유자 서명.png\n원본 그림의 크기: 가로 ${signature.pixW}pixel, 세로 ${signature.pixH}pixel`
        : '그림입니다.\n원본 그림의 이름: 어머니 사인.png\n원본 그림의 크기: 가로 534pixel, 세로 242pixel';
    return (
        `<hp:pic id="${SIGNATURE_PIC_ID}" zOrder="${SIGNATURE_Z_ORDER}" numberingType="PICTURE" textWrap="BEHIND_TEXT" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${SIGNATURE_INST_ID}" reverse="0">` +
        `<hp:offset x="0" y="${SIGNATURE_OFFSET_Y}"/>` +
        `<hp:orgSz width="${orgW}" height="${orgH}"/>` +
        `<hp:curSz width="${g.dispW}" height="${g.dispH}"/>` +
        '<hp:flip horizontal="0" vertical="0"/>' +
        `<hp:rotationInfo angle="0" centerX="${rotationCx}" centerY="${rotationCy}" rotateimage="1"/>` +
        '<hp:renderingInfo>' +
        '<hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="-574"/>' +
        `<hc:scaMatrix e1="${g.scaleX}" e2="0" e3="0" e4="0" e5="${g.scaleY}" e6="574"/>` +
        '<hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>' +
        '</hp:renderingInfo>' +
        `<hc:img binaryItemIDRef="${SIGNATURE_ITEM_ID}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>` +
        `<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${orgW}" y="0"/><hc:pt2 x="${orgW}" y="${orgH}"/><hc:pt3 x="0" y="${orgH}"/></hp:imgRect>` +
        `<hp:imgClip left="0" right="${g.dimW}" top="0" bottom="${g.dimH}"/>` +
        '<hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
        `<hp:imgDim dimwidth="${g.dimW}" dimheight="${g.dimH}"/>` +
        '<hp:effects/>' +
        `<hp:sz width="${g.dispW}" widthRelTo="ABSOLUTE" height="${g.dispH}" heightRelTo="ABSOLUTE" protect="0"/>` +
        `<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="1" holdAnchorAndSO="0" vertRelTo="PAPER" horzRelTo="PAPER" vertAlign="TOP" horzAlign="LEFT" vertOffset="${g.vertOffset}" horzOffset="${g.horzOffset}"/>` +
        '<hp:outMargin left="0" right="0" top="0" bottom="0"/>' +
        `<hp:shapeComment>${escapeXml(comment)}</hp:shapeComment>` +
        '</hp:pic>'
    );
};

// 2부 · {year+1}년 전수교육 계획서 — 1안(개요 2열 표 + 1~12월 연간 타임라인 바 + 정렬된 특별 일정 표)
//   레이아웃(블록 높이·줄바꿈·글자 크기·여백)을 HWPUNIT 그대로 계산한다.
//     · buildPlanSheetXml(실제 .hwpx)과 ReportPreviewModal 의 PlanPage(미리보기)가
//       이 함수 하나를 같이 써서 블록 위치·높이·글자 크기·줄바꿈이 1:1 로 같다.
//     · 1 px = 75 hu (96dpi 기준) → 미리보기는 hu × 96/7200 으로 px 로 바꾼다.
//   구성(위에서 아래로, 각 블록은 0.5 mm 검정 외곽 상자 · 사이에 800 hu(≈2.8 mm) 빈 줄):
//     ⓗ 정보 머리글 상자 (무형유산 명칭 | 가 곡 | 보유자명/전승교육사명 | 한 자 이 (서명)) — 원래 수치·서명 좌표 그대로
//     ① 연중 교육 개요 — 항목(라벨) | 내용 2열 표 (교육대상자·교육일정·교육장소·교육지도자 …)
//     ② {nextYear}년 연간 추진 일정 — 구분 | 항목 | 1 2 … 12 월별 격자 (상시 = 12칸 전부, 특별 일정 = 기간 칸만 음영)
//     ③ 주요 행사 및 특별 일정 — 기간 | 세부 내용 2열 표 (시작월 → 끝월 순 정렬)
//     ⓣ 하단 제출 상자 — 조례 문구 · 제출일 · 대전광역시장 귀하
export const HWPX_HU_PER_PX = 75;

// 줄바꿈 시작 인덱스(getLineStarts) → 줄 문자열 배열 ('\n' 제거)
const splitByLineStarts = (text, starts) => {
    const s = String(text ?? '');
    if (!s) return [''];
    const out = [];
    for (let i = 0; i < starts.length; i += 1) {
        const from = starts[i];
        const to = i + 1 < starts.length ? starts[i + 1] : s.length;
        out.push(s.slice(from, to).replace(/\n$/, ''));
    }
    return out;
};

// 용지·여백 — 원본 secPr 수치 그대로.
//   한글은 머리말 내용이 없어도 머리말 영역(header 4252) 높이만큼 띄우고 본문을 시작한다(한컴 도움말).
//   → 본문 시작 = 위 여백(5668) + 머리말(4252) = 9920 hu (132.27px)
const PLAN_PAGE_HU = {
    width: 59528,
    height: 84186,
    marginLeft: 8504,
    marginRight: 8504,
    marginTop: 5668,
    marginBottom: 4252,
    header: 4252,
    footer: 4252,
    tableOutMargin: 283,
};
const PLAN_TITLE_VERTSIZE = 1600; // 제목 16pt 굵게 (charPr 2)
const PLAN_TITLE_SPACING = 960; // 160% 줄간격
const PLAN_TITLE_LINE_HEIGHT = PLAN_TITLE_VERTSIZE + PLAN_TITLE_SPACING; // 2560

// ── 1안 블록 수치 (comfort = 1 일 때) ─────────────────────────────────────────
// 블록 사이 빈틈 — .hwpx 는 표 문단의 next 여백 800 + 표 뒤 글줄(≈520) = 1320 hu (rhwp 렌더로 실측)
const PLAN_BLOCK_GAP = 1320; // ≈ 4.7 mm
const PLAN_PAGE_TRAILING = 600; // 마지막 표 문단 뒤 글줄 — rhwp 렌더 실측 보정
const PLAN_BAND_MARGIN_X = 360;
const PLAN_BAND_MARGIN_Y = 280;
const PLAN_BAND_PAD = 180;
const PLAN_BAND_LINE_HEIGHT = PLAN_LINE_130(1200); // 12pt · 130% = 1560
const PLAN_BAND_HEIGHT = PLAN_BAND_LINE_HEIGHT + PLAN_BAND_MARGIN_Y * 2 + PLAN_BAND_PAD; // 2300

const PLAN_OVERVIEW_COL_WIDTHS = [11500, 31020]; // 라벨 | 내용 = 42520
const PLAN_OVERVIEW = { marginX: 360, marginY: 280, pad: 180, lineHeight: PLAN_BODY_LINE_HEIGHT, minRow: 2040 };

const PLAN_TIMELINE_COL_WIDTHS = [3800, 14804, ...Array.from({ length: 12 }, () => 1993)]; // 구분 | 항목 | 1~12월 = 42520
const PLAN_TIMELINE = {
    marginX: 141,
    marginY: 300,
    headMarginY: 220,
    headPad: 120,
    pad: 200,
    lineHeight: 1170, // 9pt · 130%
    vertsize: 900,
    fontScale: 0.9,
    minRow: 2040,
};

const PLAN_SPECIAL_COL_WIDTHS = [10000, 32520]; // 기간 | 세부 내용 = 42520
const PLAN_SPECIAL = { marginX: 360, marginY: 340, headMarginY: 240, headPad: 160, pad: 220, lineHeight: PLAN_BODY_LINE_HEIGHT, minRow: 2200 };

const PLAN_SUBMIT_MARGIN_Y = 400;
const PLAN_SUBMIT_PAD = 150;

// A4 한 장 88%(74084 hu)를 넘으면 여백(행 위·아래, 여분)을 비례로 줄여 한 장에 꼭 맞춘다.
const PLAN_PAGE_TARGET_BOTTOM = Math.round(PLAN_PAGE_HU.height * 0.88);

const PLAN_TBL_ID = { header: 2, overview: 31, timeline: 32, special: 33, submit: 34 };

const clampPlanMonth = (value, fallback = 1) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(12, Math.max(1, Math.trunc(n)));
};

// 한 문단이 이 폭 안에서 몇 줄로 접히는지
const planTextLineCount = (text, width, marginX, fontScale = 1) =>
    Math.max(1, getLineStarts(text, width, fontScale, marginX).length);

// plan — resolvePlanSettings() 결과 { sections, timelineRows, rows, commonPlan, specialEvents }
//   · 예전처럼 배열(행 목록)만 넘기면 ③ 특별 일정 표의 행으로 읽는다(호환).
//   · 미리보기(PlanPage)와 .hwpx(buildPlanSheetXml)가 이 모델 하나를 같이 써서 블록·줄바꿈·높이가 1:1 이다.
export const getPlanLayoutModel = (
    planInput = {},
    { planYear = null, reportDate = null, heritageTitle = '가 곡' } = {}
) => {
    const plan = Array.isArray(planInput) ? { sections: [], timelineRows: [], rows: planInput } : planInput || {};
    const sectionsInput = Array.isArray(plan.sections) ? plan.sections : [];
    const timelineInput =
        Array.isArray(plan.timelineRows) && plan.timelineRows.length > 0
            ? plan.timelineRows
            : [
                  {
                      id: 'annual',
                      kind: 'common',
                      group: '정기',
                      label: '정기 전수교육 (상시)',
                      startMonth: 1,
                      endMonth: 12,
                  },
              ];
    const specialInput = Array.isArray(plan.rows) ? plan.rows : [];

    const planTitle = `대전광역시 무형유산 ${planYear}년 전수교육 계획서`;
    const yearPrefix = planYear ? `${planYear}년 ` : '';
    const bandTitles = {
        overview: '① 연중 교육 개요',
        timeline: `② ${yearPrefix}연간 추진 일정`,
        special: '③ 주요 행사 및 특별 일정',
    };

    // ── 정보 머리글 상자 높이 (원래 수치 — 서명 좌표 46301 / 12310 이 그대로 맞도록 바꾸지 않는다) ──
    const infoHeight =
        Math.max(
            PLAN_TABLE_HEADERS.info.length * PLAN_HEAD_LINE_HEIGHT,
            PLAN_TABLE_HEADERS.owner.length * PLAN_BODY_LINE_HEIGHT,
            PLAN_SIGN_LINE_HEIGHT
        ) +
        PLAN_CELL_MARGIN_Y * 2 +
        ROW_PADDING_Y;

    // ── 맨 마지막 제출 상자 문단: 조례 문구 → 빈 줄 → 날짜(우측) → 빈 줄 → 대전광역시장 귀하 ──
    const signName = formatSpacedName((INSTRUCTORS[0] && INSTRUCTORS[0].name) || '');
    const signText = `${signName} (서명)`;
    const dateText = reportDate ? formatKoreanDate(reportDate) : '';
    const submitText = ` 「대전광역시 무형유산 보전 및 진흥 조례 시행규칙」 제17조에 따라 위와 같이\n${planYear}년도 전수교육 계획서를 제출합니다.`;
    const submitParas = [
        {
            key: 'clause',
            text: submitText,
            lines: splitByLineStarts(
                submitText,
                getLineStarts(submitText, PLAN_TABLE_WIDTH - PLAN_TEXT_INDENT * 2, 1, PLAN_SUBMIT_CELL_MARGIN_X)
            ),
            align: 'justify',
            paraPr: PLAN_PARA_SUBMIT,
            charPr: CHAR_PLAN_HEAD_11,
            vertsize: PLAN_HEAD_VERTSIZE,
            lineHeight: PLAN_HEAD_LINE_HEIGHT,
            indent: PLAN_TEXT_INDENT * 2,
        },
        {
            key: 'blank9',
            text: '',
            lines: [''],
            align: 'center',
            paraPr: PLAN_PARA_CENTER,
            charPr: 7,
            vertsize: PLAN_DATE_VERTSIZE,
            lineHeight: PLAN_DATE_LINE_HEIGHT,
            indent: PLAN_TEXT_INDENT * 2,
        },
        {
            key: 'date',
            text: dateText,
            lines: [dateText],
            align: 'right',
            paraPr: PLAN_PARA_RIGHT,
            charPr: 7,
            vertsize: PLAN_DATE_VERTSIZE,
            lineHeight: PLAN_DATE_LINE_HEIGHT,
            indent: PLAN_TEXT_INDENT * 2,
        },
        {
            key: 'blank8',
            text: '',
            lines: [''],
            align: 'justify',
            paraPr: PLAN_PARA_BLANK8,
            charPr: CHAR_PLAN_BLANK_8,
            vertsize: PLAN_BLANK8_VERTSIZE,
            lineHeight: PLAN_BLANK8_LINE_HEIGHT,
            indent: PLAN_BLANK8_INDENT * 2,
        },
        {
            key: 'mayor',
            text: '대전광역시장 귀하',
            lines: ['대전광역시장 귀하'],
            align: 'left',
            paraPr: PLAN_PARA_MAYOR,
            charPr: CHAR_PLAN_MAYOR_13,
            vertsize: PLAN_MAYOR_VERTSIZE,
            lineHeight: PLAN_MAYOR_LINE_HEIGHT,
            indent: PLAN_MAYOR_INDENT * 2,
        },
    ];

    // comfort — 1 이면 넉넉한 기본 여백, 한 장을 넘길 것 같으면 여백만 비례로 줄인다(글자 크기·줄높이는 그대로)
    const buildAtComfort = (comfort) => {
        const sy = (value) => Math.round(value * comfort);

        // ① 연중 교육 개요 — 항목별 2열 표
        const ovMarginY = sy(PLAN_OVERVIEW.marginY);
        const ovPad = sy(PLAN_OVERVIEW.pad);
        const ovValueW = PLAN_OVERVIEW_COL_WIDTHS[1];
        const overviewSections =
            sectionsInput.length > 0
                ? sectionsInput
                : [{ id: 'common-empty', label: PLAN_COMMON_FALLBACK_LABEL, items: [], lines: [''] }];
        const overviewRows = overviewSections.map((section, index) => {
            const lines = (
                Array.isArray(section && section.lines) && section.lines.length > 0 ? section.lines : ['']
            ).map((line) => String(line ?? ''));
            const lineCount = Math.max(
                1,
                lines.reduce((sum, line) => sum + planTextLineCount(line, ovValueW, PLAN_OVERVIEW.marginX, 1), 0)
            );
            const height = Math.max(
                Math.round(PLAN_OVERVIEW.minRow * comfort),
                lineCount * PLAN_OVERVIEW.lineHeight + ovMarginY * 2 + ovPad
            );
            return {
                id: (section && section.id) || `ov-${index + 1}`,
                label: String((section && section.label) ?? ''),
                items: [...((section && section.items) || [])],
                lines,
                lineCount,
                height,
            };
        });
        const overviewHeight = PLAN_BAND_HEIGHT + overviewRows.reduce((sum, row) => sum + row.height, 0);

        // ② 연간 타임라인 — 구분 | 항목 | 1~12월
        const tlCols = PLAN_TIMELINE_COL_WIDTHS;
        const tlMarginY = sy(PLAN_TIMELINE.marginY);
        const tlPad = sy(PLAN_TIMELINE.pad);
        const tlHeadMarginY = sy(PLAN_TIMELINE.headMarginY);
        const tlHeadHeight = PLAN_TIMELINE.lineHeight + tlHeadMarginY * 2 + sy(PLAN_TIMELINE.headPad);
        const timelineRows = timelineInput.map((row, index) => {
            let startMonth = clampPlanMonth(row && row.startMonth, 1);
            let endMonth = clampPlanMonth(row && row.endMonth, startMonth);
            if (endMonth < startMonth) [startMonth, endMonth] = [endMonth, startMonth];
            const label = String((row && row.label) ?? '').trim();
            const lineCount = planTextLineCount(label, tlCols[1], PLAN_TIMELINE.marginX, PLAN_TIMELINE.fontScale);
            const height = Math.max(
                Math.round(PLAN_TIMELINE.minRow * comfort),
                lineCount * PLAN_TIMELINE.lineHeight + tlMarginY * 2 + tlPad
            );
            const isCommon = (row && row.kind) === 'common';
            const cells = Array.from({ length: 12 }, (_, monthIndex) => {
                const month = monthIndex + 1;
                const filled = month >= startMonth && month <= endMonth;
                return {
                    month,
                    filled,
                    kind: filled ? (isCommon ? 'common' : 'special') : null,
                };
            });
            return {
                id: (row && row.id) || `tl-${index + 1}`,
                kind: isCommon ? 'common' : 'special',
                group: String((row && row.group) ?? (isCommon ? '정기' : '특별')),
                label,
                startMonth,
                endMonth,
                lineCount,
                height,
                cells,
            };
        });
        const timelineHeight =
            PLAN_BAND_HEIGHT + tlHeadHeight + timelineRows.reduce((sum, row) => sum + row.height, 0);

        // ③ 주요 행사 및 특별 일정 — 기간 | 세부 내용
        const spCols = PLAN_SPECIAL_COL_WIDTHS;
        const spMarginY = sy(PLAN_SPECIAL.marginY);
        const spPad = sy(PLAN_SPECIAL.pad);
        const spHeadHeight = PLAN_SPECIAL.lineHeight + sy(PLAN_SPECIAL.headMarginY) * 2 + sy(PLAN_SPECIAL.headPad);
        const specialSource =
            specialInput.length > 0 ? specialInput : [{ id: 'special-empty', period: '', content: '' }];
        const specialRows = specialSource.map((row, index) => {
            const period = String((row && row.period) ?? '');
            const content = String((row && row.content) ?? '');
            const lineCount = planTextLineCount(content, spCols[1], PLAN_SPECIAL.marginX, 1);
            const height = Math.max(
                Math.round(PLAN_SPECIAL.minRow * comfort),
                lineCount * PLAN_SPECIAL.lineHeight + spMarginY * 2 + spPad
            );
            return {
                id: (row && row.id) || `sp-${index + 1}`,
                period,
                content,
                startMonth: row && row.startMonth,
                endMonth: row && row.endMonth,
                lineCount,
                height,
            };
        });
        const specialHeight =
            PLAN_BAND_HEIGHT + spHeadHeight + specialRows.reduce((sum, row) => sum + row.height, 0);

        // 하단 제출 상자
        const submitMarginY = sy(PLAN_SUBMIT_MARGIN_Y);
        const submitPad = sy(PLAN_SUBMIT_PAD);
        const submitHeight =
            submitParas.reduce((sum, para) => sum + Math.max(1, para.lines.length) * para.lineHeight, 0) +
            submitMarginY * 2 +
            submitPad;

        const bodyTop = PLAN_PAGE_HU.marginTop + PLAN_PAGE_HU.header;
        const left = PLAN_PAGE_HU.marginLeft + PLAN_PAGE_HU.tableOutMargin;
        let y = bodyTop + PLAN_TITLE_LINE_HEIGHT;
        const headerTop = y;
        y += infoHeight + PLAN_BLOCK_GAP;
        const overviewTop = y;
        y += overviewHeight + PLAN_BLOCK_GAP;
        const timelineTop = y;
        y += timelineHeight + PLAN_BLOCK_GAP;
        const specialTop = y;
        y += specialHeight + PLAN_BLOCK_GAP;
        const submitTop = y;
        const contentBottom = submitTop + submitHeight + PLAN_PAGE_TRAILING;

        return {
            comfort,
            page: PLAN_PAGE_HU,
            body: {
                left: PLAN_PAGE_HU.marginLeft,
                top: bodyTop,
                width: PLAN_PAGE_HU.width - PLAN_PAGE_HU.marginLeft - PLAN_PAGE_HU.marginRight,
            },
            title: {
                text: planTitle,
                align: 'center',
                vertsize: PLAN_TITLE_VERTSIZE,
                lineHeight: PLAN_TITLE_LINE_HEIGHT,
            },
            // 정보 머리글 상자 — 원래 수치(열 너비·높이) 그대로라 서명 좌표가 맞는다
            table: {
                left,
                top: headerTop,
                width: PLAN_TABLE_WIDTH,
                colWidths: PLAN_COL_WIDTHS,
                infoHeight,
                height: infoHeight,
            },
            info: {
                header: {
                    lines: [...PLAN_TABLE_HEADERS.info],
                    align: 'center',
                    vertsize: PLAN_HEAD_VERTSIZE,
                    lineHeight: PLAN_HEAD_LINE_HEIGHT,
                },
                heritage: {
                    text: heritageTitle,
                    align: 'center',
                    vertsize: PLAN_HEAD_VERTSIZE,
                    lineHeight: PLAN_HEAD_LINE_HEIGHT,
                },
                owner: {
                    lines: [...PLAN_TABLE_HEADERS.owner],
                    align: 'center',
                    vertsize: PLAN_BODY_VERTSIZE,
                    lineHeight: PLAN_BODY_LINE_HEIGHT,
                },
                sign: {
                    lines: [signText],
                    align: 'right',
                    vertsize: PLAN_SIGN_VERTSIZE,
                    lineHeight: PLAN_SIGN_LINE_HEIGHT,
                },
            },
            overview: {
                top: overviewTop,
                left,
                width: PLAN_TABLE_WIDTH,
                colWidths: PLAN_OVERVIEW_COL_WIDTHS,
                bandTitle: bandTitles.overview,
                bandHeight: PLAN_BAND_HEIGHT,
                bandMarginX: PLAN_BAND_MARGIN_X,
                bandMarginY: PLAN_BAND_MARGIN_Y,
                marginX: PLAN_OVERVIEW.marginX,
                marginY: ovMarginY,
                vertsize: PLAN_BODY_VERTSIZE,
                lineHeight: PLAN_OVERVIEW.lineHeight,
                rowHeights: overviewRows.map((row) => row.height),
                rows: overviewRows,
                height: overviewHeight,
            },
            timeline: {
                top: timelineTop,
                left,
                width: PLAN_TABLE_WIDTH,
                colWidths: tlCols,
                bandTitle: bandTitles.timeline,
                bandHeight: PLAN_BAND_HEIGHT,
                bandMarginX: PLAN_BAND_MARGIN_X,
                bandMarginY: PLAN_BAND_MARGIN_Y,
                headHeight: tlHeadHeight,
                headMarginY: tlHeadMarginY,
                marginX: PLAN_TIMELINE.marginX,
                marginY: tlMarginY,
                lineHeight: PLAN_TIMELINE.lineHeight,
                vertsize: PLAN_TIMELINE.vertsize,
                months: Array.from({ length: 12 }, (_, i) => i + 1),
                rowHeights: timelineRows.map((row) => row.height),
                rows: timelineRows,
                height: timelineHeight,
            },
            special: {
                top: specialTop,
                left,
                width: PLAN_TABLE_WIDTH,
                colWidths: PLAN_SPECIAL_COL_WIDTHS,
                bandTitle: bandTitles.special,
                bandHeight: PLAN_BAND_HEIGHT,
                bandMarginX: PLAN_BAND_MARGIN_X,
                bandMarginY: PLAN_BAND_MARGIN_Y,
                headHeight: spHeadHeight,
                headMarginY: sy(PLAN_SPECIAL.headMarginY),
                marginX: PLAN_SPECIAL.marginX,
                marginY: spMarginY,
                vertsize: PLAN_BODY_VERTSIZE,
                lineHeight: PLAN_SPECIAL.lineHeight,
                rowHeights: specialRows.map((row) => row.height),
                rows: specialRows,
                height: specialHeight,
            },
            submit: {
                top: submitTop,
                left,
                width: PLAN_TABLE_WIDTH,
                height: submitHeight,
                marginX: PLAN_SUBMIT_CELL_MARGIN_X,
                marginY: submitMarginY,
                paras: submitParas,
            },
            submitParas,
            contentBottom,
            gap: PLAN_BLOCK_GAP,
            signature: {
                horzOffset: SIGNATURE_HORZ_OFFSET,
                vertOffset: SIGNATURE_VERT_OFFSET,
                width: SIGNATURE_W,
                height: SIGNATURE_H,
            },
            insets: {
                cellMarginX: PLAN_CELL_MARGIN_X,
                cellMarginY: PLAN_CELL_MARGIN_Y,
                submitCellMarginX: PLAN_SUBMIT_CELL_MARGIN_X,
                para: PLAN_TEXT_INDENT * 2,
            },
        };
    };

    let comfort = 1;
    let model = buildAtComfort(comfort);
    while (model.contentBottom > PLAN_PAGE_TARGET_BOTTOM && comfort > 0.05) {
        comfort = Math.round((comfort - 0.05) * 100) / 100;
        model = buildAtComfort(comfort);
    }
    return model;
};

// ── 1안 .hwpx XML — 표마다 문단 하나, 사이에 빈 줄 문단(800 hu) ───────────────────────
// 한 표를 담은 문단 — 기존 계획서 표와 같은 방식(표 뒤 빈 글자 + 표 높이만큼 줄).
//   블록 문단은 paraPr(PLAN_PARA_BLOCK)의 next 800 여백으로 다음 블록과 빈틈을 만든다.
//   (빈 줄 문단을 따로 끼우면 rhwp 쪽 나눔이 어긋나서 — 표 문단의 next 여백으로 띄운다.)
const buildPlanTableParagraphXml = (ids, innerXml, tableHeight, paraPrIDRef = PLAN_PARA_BLOCK) =>
    `<hp:p id="${ids.nextPid()}" paraPrIDRef="${paraPrIDRef}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
    `<hp:run charPrIDRef="0">${innerXml}<hp:t/></hp:run>` +
    buildTableParagraphLinesegXml(tableHeight) +
    '</hp:p>';

const planTableXml = ({ id, colCnt, width, height, rowsXml }) =>
    `<hp:tbl id="${id}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rowsXml.length}" colCnt="${colCnt}" cellSpacing="0" borderFillIDRef="3" noAdjust="0">` +
    `<hp:sz width="${width}" widthRelTo="ABSOLUTE" height="${height}" heightRelTo="ABSOLUTE" protect="0"/>` +
    '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
    '<hp:outMargin left="283" right="283" top="283" bottom="283"/>' +
    '<hp:inMargin left="141" right="141" top="141" bottom="141"/>' +
    rowsXml.join('\n') +
    '</hp:tbl>';

// 구역 제목 띠 한 줄 (한 행 전체 병합 셀)
const planBandRowXml = (ids, { rowAddr, colSpan, width, height, text }) =>
    `<hp:tr>${buildRichCellXml({
        pIds: [ids.nextPid()],
        paragraphs: [
            {
                text,
                paraPrIDRef: PLAN_PARA_LEFT,
                charPrIDRef: CHAR_PLAN_BAND_12,
                vertsize: 1200,
                lineHeight: PLAN_BAND_LINE_HEIGHT,
                indent: PLAN_TEXT_INDENT * 2,
            },
        ],
        colAddr: 0,
        rowAddr,
        colSpan,
        rowSpan: 1,
        width,
        height,
        borderFillIDRef: PLAN_FILL_ID.BAND,
        vertAlign: 'CENTER',
        cellMarginX: PLAN_BAND_MARGIN_X,
        cellMarginY: PLAN_BAND_MARGIN_Y,
        hasMargin: true,
    })}</hp:tr>`;

// 정보 머리글 상자 — 원래 5열·수치 그대로(서명 좌표 46301 / 12310 유지)
const buildPlanHeaderTableXml = (ids, layout) => {
    const [, , w2, w3, w4] = PLAN_COL_WIDTHS;
    const infoHeight = layout.table.infoHeight;
    const planIndent = PLAN_TEXT_INDENT * 2;
    const infoHeadParas = (lines, charPrIDRef, vertsize, lineHeight) =>
        lines.map((text) => ({
            text,
            paraPrIDRef: PLAN_PARA_CENTER,
            charPrIDRef,
            vertsize,
            lineHeight,
            indent: planIndent,
        }));
    const signParagraphs = layout.info.sign.lines.map((text) => ({
        text,
        paraPrIDRef: PLAN_PARA_RIGHT,
        charPrIDRef: CHAR_PLAN_SIGN_14,
        vertsize: PLAN_SIGN_VERTSIZE,
        lineHeight: PLAN_SIGN_LINE_HEIGHT,
        indent: planIndent,
    }));
    const margins = { cellMarginX: PLAN_CELL_MARGIN_X, cellMarginY: PLAN_CELL_MARGIN_Y, hasMargin: true };
    const row = `<hp:tr>${[
        buildRichCellXml({
            pIds: PLAN_TABLE_HEADERS.info.map(() => ids.nextPid()),
            paragraphs: infoHeadParas(
                PLAN_TABLE_HEADERS.info,
                CHAR_PLAN_HEAD_11,
                PLAN_HEAD_VERTSIZE,
                PLAN_HEAD_LINE_HEIGHT
            ),
            colAddr: 0,
            rowAddr: 0,
            colSpan: 2,
            width: PLAN_INFO_COL2_WIDTH,
            height: infoHeight,
            borderFillIDRef: PLAN_FILL_ID.HEAD_L,
            ...margins,
        }),
        buildRichCellXml({
            pIds: [ids.nextPid()],
            paragraphs: [
                {
                    text: layout.info.heritage.text,
                    paraPrIDRef: PLAN_PARA_CENTER,
                    charPrIDRef: CHAR_PLAN_HEAD_11,
                    vertsize: PLAN_HEAD_VERTSIZE,
                    lineHeight: PLAN_HEAD_LINE_HEIGHT,
                    indent: planIndent,
                },
            ],
            colAddr: 2,
            rowAddr: 0,
            width: w2,
            height: infoHeight,
            borderFillIDRef: PLAN_FILL_ID.HEAD_M,
            ...margins,
        }),
        buildRichCellXml({
            pIds: PLAN_TABLE_HEADERS.owner.map(() => ids.nextPid()),
            paragraphs: infoHeadParas(PLAN_TABLE_HEADERS.owner, 0, PLAN_BODY_VERTSIZE, PLAN_BODY_LINE_HEIGHT),
            colAddr: 3,
            rowAddr: 0,
            width: w3,
            height: infoHeight,
            borderFillIDRef: PLAN_FILL_ID.HEAD_M,
            ...margins,
        }),
        buildRichCellXml({
            pIds: signParagraphs.map(() => ids.nextPid()),
            paragraphs: signParagraphs,
            colAddr: 4,
            rowAddr: 0,
            width: w4,
            height: infoHeight,
            borderFillIDRef: PLAN_FILL_ID.HEAD_R,
            ...margins,
        }),
    ].join('')}</hp:tr>`;
    return planTableXml({ id: PLAN_TBL_ID.header, colCnt: 5, width: PLAN_TABLE_WIDTH, height: infoHeight, rowsXml: [row] });
};

// ① 연중 교육 개요 — 항목(라벨) | 내용 2열 표
const buildPlanOverviewTableXml = (ids, layout) => {
    const { overview } = layout;
    const [w0, w1] = overview.colWidths;
    const rowsXml = [
        planBandRowXml(ids, {
            rowAddr: 0,
            colSpan: 2,
            width: overview.width,
            height: overview.bandHeight,
            text: overview.bandTitle,
        }),
    ];
    overview.rows.forEach((row, i) => {
        const rowAddr = i + 1;
        const last = i === overview.rows.length - 1;
        const cells = [
            buildRichCellXml({
                pIds: [ids.nextPid()],
                paragraphs: [
                    {
                        text: row.label,
                        paraPrIDRef: PLAN_PARA_CELL_CENTER,
                        charPrIDRef: 1,
                        vertsize: PLAN_BODY_VERTSIZE,
                        lineHeight: PLAN_BODY_LINE_HEIGHT,
                        indent: 0,
                    },
                ],
                colAddr: 0,
                rowAddr,
                width: w0,
                height: row.height,
                borderFillIDRef: PLAN_FILL_ID[last ? 'OV_LABEL_B' : 'OV_LABEL'],
                cellMarginX: overview.marginX,
                cellMarginY: overview.marginY,
                hasMargin: true,
            }),
            buildRichCellXml({
                pIds: row.lines.map(() => ids.nextPid()),
                paragraphs: row.lines.map((line) => ({
                    text: line,
                    paraPrIDRef: PLAN_PARA_CELL_LEFT,
                    charPrIDRef: CHAR_PLAN_BODY,
                    vertsize: PLAN_BODY_VERTSIZE,
                    lineHeight: PLAN_BODY_LINE_HEIGHT,
                    indent: 0,
                })),
                colAddr: 1,
                rowAddr,
                width: w1,
                height: row.height,
                borderFillIDRef: PLAN_FILL_ID[last ? 'OV_VALUE_B' : 'OV_VALUE'],
                cellMarginX: overview.marginX,
                cellMarginY: overview.marginY,
                hasMargin: true,
            }),
        ];
        rowsXml.push(`<hp:tr>${cells.join('')}</hp:tr>`);
    });
    return planTableXml({ id: PLAN_TBL_ID.overview, colCnt: 2, width: overview.width, height: overview.height, rowsXml });
};

// ② 연간 타임라인 — 구분 | 항목 | 1~12월 (음영 칸 = 그 달에 운영)
const buildPlanTimelineTableXml = (ids, layout) => {
    const { timeline } = layout;
    const cols = timeline.colWidths;
    const rowsXml = [
        planBandRowXml(ids, {
            rowAddr: 0,
            colSpan: 14,
            width: timeline.width,
            height: timeline.bandHeight,
            text: timeline.bandTitle,
        }),
    ];
    const marg = { cellMarginX: timeline.marginX, hasMargin: true };
    const headPara = (text) => ({
        text,
        paraPrIDRef: PLAN_PARA_CELL_CENTER,
        charPrIDRef: 8,
        vertsize: timeline.vertsize,
        lineHeight: timeline.lineHeight,
        indent: 0,
    });
    const headCells = [
        buildRichCellXml({
            pIds: [ids.nextPid()],
            paragraphs: [headPara('구분')],
            colAddr: 0,
            rowAddr: 1,
            width: cols[0],
            height: timeline.headHeight,
            borderFillIDRef: PLAN_FILL_ID.TL_HEAD_L,
            cellMarginY: timeline.headMarginY,
            ...marg,
        }),
        buildRichCellXml({
            pIds: [ids.nextPid()],
            paragraphs: [headPara('항목')],
            colAddr: 1,
            rowAddr: 1,
            width: cols[1],
            height: timeline.headHeight,
            borderFillIDRef: PLAN_FILL_ID.TL_HEAD_M,
            cellMarginY: timeline.headMarginY,
            ...marg,
        }),
    ];
    timeline.months.forEach((month, idx) => {
        const colAddr = 2 + idx;
        headCells.push(
            buildRichCellXml({
                pIds: [ids.nextPid()],
                paragraphs: [headPara(String(month))],
                colAddr,
                rowAddr: 1,
                width: cols[colAddr],
                height: timeline.headHeight,
                borderFillIDRef: PLAN_FILL_ID[colAddr === 13 ? 'TL_HEAD_R' : 'TL_HEAD_M'],
                cellMarginY: timeline.headMarginY,
                ...marg,
            })
        );
    });
    rowsXml.push(`<hp:tr>${headCells.join('')}</hp:tr>`);

    timeline.rows.forEach((row, i) => {
        const rowAddr = 2 + i;
        const last = i === timeline.rows.length - 1;
        const cells = [
            buildRichCellXml({
                pIds: [ids.nextPid()],
                paragraphs: [
                    {
                        text: row.group,
                        paraPrIDRef: PLAN_PARA_CELL_CENTER,
                        charPrIDRef: 8,
                        vertsize: timeline.vertsize,
                        lineHeight: timeline.lineHeight,
                        indent: 0,
                    },
                ],
                colAddr: 0,
                rowAddr,
                width: cols[0],
                height: row.height,
                borderFillIDRef: PLAN_FILL_ID[last ? 'TL_LEFT_B' : 'TL_LEFT'],
                cellMarginY: timeline.marginY,
                ...marg,
            }),
            buildRichCellXml({
                pIds: [ids.nextPid()],
                paragraphs: [
                    {
                        text: row.label,
                        paraPrIDRef: PLAN_PARA_CELL_LEFT,
                        charPrIDRef: 7,
                        vertsize: timeline.vertsize,
                        lineHeight: timeline.lineHeight,
                        indent: 0,
                        fontScale: PLAN_TIMELINE.fontScale,
                    },
                ],
                colAddr: 1,
                rowAddr,
                width: cols[1],
                height: row.height,
                borderFillIDRef: PLAN_FILL_ID[last ? 'TL_BOTTOM' : 'TL_M_none'],
                cellMarginY: timeline.marginY,
                ...marg,
            }),
        ];
        row.cells.forEach((cell, idx) => {
            const colAddr = 2 + idx;
            const fillKey = `TL_M_${cell.filled ? cell.kind : 'none'}${last ? '_B' : ''}${
                colAddr === 13 ? '_R' : ''
            }`;
            cells.push(
                buildRichCellXml({
                    pIds: [ids.nextPid()],
                    paragraphs: [
                        {
                            text: '',
                            paraPrIDRef: PLAN_PARA_CELL_CENTER,
                            charPrIDRef: 7,
                            vertsize: timeline.vertsize,
                            lineHeight: timeline.lineHeight,
                            indent: 0,
                        },
                    ],
                    colAddr,
                    rowAddr,
                    width: cols[colAddr],
                    height: row.height,
                    borderFillIDRef: PLAN_FILL_ID[fillKey],
                    cellMarginY: timeline.marginY,
                    ...marg,
                })
            );
        });
        rowsXml.push(`<hp:tr>${cells.join('')}</hp:tr>`);
    });
    return planTableXml({
        id: PLAN_TBL_ID.timeline,
        colCnt: 14,
        width: timeline.width,
        height: timeline.height,
        rowsXml,
    });
};

// ③ 주요 행사 및 특별 일정 — 기간 | 세부 내용 2열 표 (정렬된 순서 그대로)
const buildPlanSpecialTableXml = (ids, layout) => {
    const { special } = layout;
    const [w0, w1] = special.colWidths;
    const rowsXml = [
        planBandRowXml(ids, {
            rowAddr: 0,
            colSpan: 2,
            width: special.width,
            height: special.bandHeight,
            text: special.bandTitle,
        }),
    ];
    const headPara = (text) => ({
        text,
        paraPrIDRef: PLAN_PARA_CELL_CENTER,
        charPrIDRef: 1,
        vertsize: PLAN_BODY_VERTSIZE,
        lineHeight: PLAN_BODY_LINE_HEIGHT,
        indent: 0,
    });
    rowsXml.push(
        `<hp:tr>${[
            buildRichCellXml({
                pIds: [ids.nextPid()],
                paragraphs: [headPara('기간')],
                colAddr: 0,
                rowAddr: 1,
                width: w0,
                height: special.headHeight,
                borderFillIDRef: PLAN_FILL_ID.SP_HEAD_L,
                cellMarginX: special.marginX,
                cellMarginY: layout.special.headMarginY ?? PLAN_SPECIAL.headMarginY,
                hasMargin: true,
            }),
            buildRichCellXml({
                pIds: [ids.nextPid()],
                paragraphs: [headPara('세부 내용')],
                colAddr: 1,
                rowAddr: 1,
                width: w1,
                height: special.headHeight,
                borderFillIDRef: PLAN_FILL_ID.SP_HEAD_R,
                cellMarginX: special.marginX,
                cellMarginY: layout.special.headMarginY ?? PLAN_SPECIAL.headMarginY,
                hasMargin: true,
            }),
        ].join('')}</hp:tr>`
    );
    special.rows.forEach((row, i) => {
        const rowAddr = 2 + i;
        const last = i === special.rows.length - 1;
        const cells = [
            buildRichCellXml({
                pIds: [ids.nextPid()],
                paragraphs: [
                    {
                        text: row.period,
                        paraPrIDRef: PLAN_PARA_CELL_CENTER,
                        charPrIDRef: 0,
                        vertsize: PLAN_BODY_VERTSIZE,
                        lineHeight: PLAN_BODY_LINE_HEIGHT,
                        indent: 0,
                    },
                ],
                colAddr: 0,
                rowAddr,
                width: w0,
                height: row.height,
                borderFillIDRef: PLAN_FILL_ID[last ? 'TL_LEFT_B' : 'TL_LEFT'],
                cellMarginX: special.marginX,
                cellMarginY: special.marginY,
                hasMargin: true,
            }),
            buildRichCellXml({
                pIds: [ids.nextPid()],
                paragraphs: [
                    {
                        text: row.content,
                        paraPrIDRef: PLAN_PARA_CELL_LEFT,
                        charPrIDRef: CHAR_PLAN_BODY,
                        vertsize: PLAN_BODY_VERTSIZE,
                        lineHeight: PLAN_BODY_LINE_HEIGHT,
                        indent: 0,
                    },
                ],
                colAddr: 1,
                rowAddr,
                width: w1,
                height: row.height,
                borderFillIDRef: PLAN_FILL_ID[last ? 'TL_RIGHT_B' : 'TL_RIGHT'],
                cellMarginX: special.marginX,
                cellMarginY: special.marginY,
                hasMargin: true,
            }),
        ];
        rowsXml.push(`<hp:tr>${cells.join('')}</hp:tr>`);
    });
    return planTableXml({ id: PLAN_TBL_ID.special, colCnt: 2, width: special.width, height: special.height, rowsXml });
};

// 하단 제출 상자 — 조례 문구 · 제출일 · 대전광역시장 귀하 (1열 1행, 네 변 0.5 mm 검정)
const buildPlanSubmitTableXml = (ids, layout) => {
    const { submit } = layout;
    const cell = buildRichCellXml({
        pIds: submit.paras.map(() => ids.nextPid()),
        paragraphs: submit.paras.map((para) => ({
            text: para.text,
            paraPrIDRef: para.paraPr,
            charPrIDRef: para.charPr,
            vertsize: para.vertsize,
            lineHeight: para.lineHeight,
            indent: para.indent,
        })),
        colAddr: 0,
        rowAddr: 0,
        width: submit.width,
        height: submit.height,
        borderFillIDRef: PLAN_FILL_ID.SUBMIT,
        cellMarginX: submit.marginX,
        cellMarginY: submit.marginY,
        hasMargin: true,
    });
    return planTableXml({
        id: PLAN_TBL_ID.submit,
        colCnt: 1,
        width: submit.width,
        height: submit.height,
        rowsXml: [`<hp:tr>${cell}</hp:tr>`],
    });
};

// 2부 · 1안 계획서 전체 — 제목 문단 다음에 오는 여러 표를 문단으로 이어 붙인다.
//   머리글 상자(+서명 그림 BEHIND_TEXT) → ① 개요 → ② 타임라인 → ③ 특별 일정 → 하단 제출 상자
const buildPlanSheetXml = (ids, { heritageTitle, plan, planYear, reportDate, signature = null }) => {
    const layout = getPlanLayoutModel(plan, { planYear, reportDate, heritageTitle });
    let xml = '';
    xml += buildPlanTableParagraphXml(
        ids,
        buildPlanHeaderTableXml(ids, layout) + (signature ? buildPlanSignaturePicXml(signature) : ''),
        layout.table.infoHeight
    );
    xml += buildPlanTableParagraphXml(ids, buildPlanOverviewTableXml(ids, layout), layout.overview.height);
    xml += buildPlanTableParagraphXml(ids, buildPlanTimelineTableXml(ids, layout), layout.timeline.height);
    xml += buildPlanTableParagraphXml(ids, buildPlanSpecialTableXml(ids, layout), layout.special.height);
    xml += buildPlanTableParagraphXml(ids, buildPlanSubmitTableXml(ids, layout), layout.submit.height, PARA_LEFT);
    return { layout, xml };
};
// 1부 머리 정보표 — 원본 1부처럼 「무형유산 명칭 : 가 곡」 다음 줄에 「보유자명/전승교육사명 :」 과
//   두 이름(「한 자 이 보유자」 / 「김 재 락 전승교육사」)이 세로로 같은 x 위치에서 시작한다.
//   무테두리 2열 1행 표: 왼쪽 칸 = 라벨, 오른쪽 칸 = 이름 두 줄(문단 2개).
//   원본 charPr 18(11pt 굵게) · 원본 230% 줄간격(줄높이 2530hu) · 왼쪽 정렬.
const INFO_HEAD_CHARPR = CHAR_REPORT_HEAD_11;
const INFO_HEAD_VERTSIZE = 1100; // 11pt
const INFO_HEAD_LINE_HEIGHT = 2530; // 230% 줄간격 (글자 1100 + 1430)

const buildInfoHeaderTableXml = (ids) => {
    const ownerLabel = '보유자명/전승교육사명 :';
    const names = INSTRUCTORS.map((instructor) => `${formatSpacedName(instructor.name)} ${instructor.role}`);
    if (names.length < 2) names.push('');

    const rowH = INFO_HEAD_LINE_HEIGHT; // 11pt 한 줄 (글자 1100 + 230% 줄간격 1430)
    // 왼쪽 칸 = 라벨 폭(11pt 로 환산) + 두 칸 띄움 — 원본처럼 「:」 뒤 약 2칸 뒤에서 이름이 시작한다
    const labelWidth = Math.round(textWidthOf(ownerLabel) * (INFO_HEAD_VERTSIZE / 1000)) + 800;
    const w0 = Math.min(TOTAL_WIDTH - 6000, Math.max(labelWidth, 6000));
    const w1 = TOTAL_WIDTH - w0;

    const para = (text) => ({
        text,
        paraPrIDRef: PARA_LEFT,
        charPrIDRef: INFO_HEAD_CHARPR,
        vertsize: INFO_HEAD_VERTSIZE,
        lineHeight: INFO_HEAD_LINE_HEIGHT,
        indent: 0,
    });

    const labelCell = buildRichCellXml({
        pIds: [ids.nextPid()],
        paragraphs: [para(ownerLabel)],
        colAddr: 0,
        rowAddr: 0,
        width: w0,
        height: rowH * Math.max(2, names.length),
        borderFillIDRef: BF_IDS.BORDERLESS,
        vertAlign: 'TOP',
        cellMarginX: 0,
        cellMarginY: 0,
    });
    const namesCell = buildRichCellXml({
        pIds: names.map(() => ids.nextPid()),
        paragraphs: names.map(para),
        colAddr: 1,
        rowAddr: 0,
        width: w1,
        height: rowH * Math.max(2, names.length),
        borderFillIDRef: BF_IDS.BORDERLESS,
        vertAlign: 'TOP',
        cellMarginX: 0,
        cellMarginY: 0,
    });

    return {
        height: rowH * Math.max(2, names.length),
        xml:
            `<hp:tbl id="3" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="1" colCnt="2" cellSpacing="0" borderFillIDRef="${BF_IDS.BORDERLESS}" noAdjust="0">` +
            `<hp:sz width="${TOTAL_WIDTH}" widthRelTo="ABSOLUTE" height="${rowH * Math.max(2, names.length)}" heightRelTo="ABSOLUTE" protect="0"/>` +
            '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
            '<hp:outMargin left="0" right="0" top="0" bottom="0"/>' +
            '<hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
            `<hp:tr>${labelCell}${namesCell}</hp:tr>` +
            '</hp:tbl>',
    };
};

export const generateHwpxDocument = async (lectures, options = {}) => {
    if (!lectures || lectures.length === 0) {
        alert('데이터가 없습니다.');
        return null;
    }

    // 제출 날짜 — 접속한 날짜가 아니라 설정의 「제출 날짜」로 고정한다(기본 2026-12-22).
    const reportDate = resolveSubmissionDate(options.reportSettings);
    const requestedYear = Number(options.year);
    const year =
        Number.isFinite(requestedYear) && requestedYear > 0
            ? Math.trunc(requestedYear)
            : getReportYear(lectures, reportDate.getFullYear());
    const nextYear = year + 1;
    const heritageTitle = resolveHeritageTitle(options);
    const heritageName = heritageShortName(heritageTitle);
    const plan = resolvePlanSettings(options.reportSettings);

    // 2부 계획서 서명(public/signature-hanjayee.png) — 못 불러오면 null 로 넘어가 「(서명)」 글자가 남는다
    const signature = await loadSignatureAsset();
    const binDataEntries = [];
    const photoManifestItems = [];
    if (signature) {
        const fileName = `signature-hanjayee.${signature.isPng ? 'png' : 'jpg'}`;
        binDataEntries.push({ name: `BinData/${fileName}`, content: signature.bytes });
        photoManifestItems.push(
            `<opf:item id="${SIGNATURE_ITEM_ID}" href="BinData/${fileName}" media-type="${
                signature.isPng ? 'image/png' : 'image/jpeg'
            }" isEmbeded="1"/>`
        );
    }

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
    // 1부 문단: 제목 → 빈 줄 → 「무형유산 명칭 : 가 곡」 → 「보유자명/전승교육사명 :」+이름 두 줄(무테두리 표)
    //           → 실적 표 → 빈 줄 → 조례 제출 문구 → 빈 줄 → 날짜 → 빈 줄 → 귀하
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
    // 원본처럼 「무형유산 명칭 : 가 곡」은 한 줄, 다음 줄에 「보유자명/전승교육사명 :」 (11pt 굵게 · 230% 줄간격)
    part1Xml += buildParagraphXml(ids.nextPid(), {
        paraPr: PARA_LEFT,
        charPr: INFO_HEAD_CHARPR,
        text: `무형유산 명칭 : ${heritageTitle}`,
        vertsize: INFO_HEAD_VERTSIZE,
        spacing: INFO_HEAD_LINE_HEIGHT - INFO_HEAD_VERTSIZE,
    });
    const infoHeader = buildInfoHeaderTableXml(ids);
    part1Xml +=
        `<hp:p id="${ids.nextPid()}" paraPrIDRef="${PARA_LEFT}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
        '<hp:run charPrIDRef="0">' +
        infoHeader.xml +
        '<hp:t/>' +
        '</hp:run>' +
        buildTableParagraphLinesegXml(infoHeader.height) +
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
        '<hp:t/>' +
        '</hp:run>' +
        buildTableParagraphLinesegXml(tableHeight) +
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
    // 1안 — 머리글 상자(+서명) · ① 개요표 · ② 연간 타임라인 · ③ 특별 일정 표 · 하단 제출 상자
    const planSheet = buildPlanSheetXml(ids, {
        heritageTitle,
        plan,
        planYear: nextYear,
        reportDate,
        signature,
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
    part2Xml += planSheet.xml;

    const sectionXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' +
        `<hs:sec ${HWPX_NS}>` +
        part1Xml +
        part2Xml +
        '</hs:sec>';

    const previewText =
        `${title}\r\n${previewLines.join('\r\n')}\r\n` +
        `\r\n[${nextYear}년 전수교육 계획서]\r\n` +
        (plan.sections || [])
            .map((section) => `${section.label} | ${String((section.items || []).join(' / ')).replace(/\n/g, ' ')}`)
            .join('\r\n') +
        `\r\n` +
        plan.rows.map((row) => `${row.period} | ${String(row.content).replace(/\n/g, ' ')}`).join('\r\n') +
        `\r\n제출일 ${formatKoreanDate(reportDate)}\r\n`;

    return assembleHwpxBlob({ title, sectionXml, binDataEntries, photoManifestItems, previewText });
};

// ===========================================================================
// ② 전수·공연사진 통합 보고서 — 모든 사진을 날짜 오름차순(1월→12월) 한 줄로
// ===========================================================================

export const generatePhotosHwpxDocument = async (lectures, photosByLecture = {}, options = {}) => {
    const getPhotos =
        typeof photosByLecture === 'function'
            ? photosByLecture
            : (id) => (photosByLecture && (photosByLecture[String(id)] ?? photosByLecture[id])) || [];

    // 슬롯 목록 — 화면 미리보기·인쇄와 같은 공용 규칙(photoSheetEntries)을 쓴다.
    //   options.skipEmptyPhotos 기본 ON: 사진 0장 강습은 건너뛰어 빈칸 없이 이어 붙인다.
    //   options.skipEmptyPhotos === false: 사진 0장 강습도 「사진 없음」 빈칸으로 남긴다.
    const entries = buildPhotoSheetEntries(lectures, getPhotos, options.heritagePhotos || [], {
        skipEmptyPhotos: options.skipEmptyPhotos,
    });

    if (entries.length === 0) return null;

    const prepared = await Promise.all(
        entries.map(async (entry) => {
            if (entry.kind === 'empty') {
                return { ...entry, ok: false, empty: true, caption: emptyPhotoCaption(entry.lecture) };
            }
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

    const dateGroups = groupPhotoEntriesByDate(prepared).map((group) => ({
        date: group.dateLabel,
        entries: group.entries,
    }));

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
    const realCount = prepared.filter((entry) => !entry.empty).length;
    const emptyCount = prepared.length - realCount;
    const previewText =
        `${title}\r\n` +
        dateGroups
            .map((group) => {
                const groupEmpty = group.entries.filter((entry) => entry.empty).length;
                const groupReal = group.entries.length - groupEmpty;
                return `${group.date}: ${groupReal}장${groupEmpty > 0 ? ` · ${EMPTY_PHOTO_LABEL} ${groupEmpty}칸` : ''}`;
            })
            .join('\r\n') +
        `\r\n` +
        (okCount === realCount ? `총 ${realCount}장` : `총 ${realCount}장 중 ${okCount}장 포함`) +
        (emptyCount > 0 ? ` · ${EMPTY_PHOTO_LABEL} ${emptyCount}칸` : '') +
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
    // 원본 명단 「계좌번호 : 농협 808-02-030452」 처럼 은행명과 계좌번호를 한 칸에 띄어쓰기로 잇는다
    const accountText = [pick(change.bankName), pick(change.bankAccount)].filter(Boolean).join(' ');
    if (accountText) rows.push(['계좌번호', accountText]);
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
    // 통장번호 칸은 원본처럼 「은행명 / 계좌번호」 두 줄(은행명이 없으면 계좌번호만)
    const formatRosterAccount = (member) =>
        [String(member.bankName ?? '').trim(), String(member.bankAccount ?? '').trim()]
            .filter(Boolean)
            .join('\n');
    const memberRows = roster.members.map((member) => [
        formatRosterRole(member.role),
        member.name,
        member.rrn,
        member.address,
        member.skill,
        member.job,
        formatRosterAccount(member),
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
        // 「변경 및 신규」 섹션은 명단표와 붙이지 않고 무조건 다음 쪽에서 시작한다.
        //   → 섹션 제목 문단에 pageBreak="1"(문단 앞 쪽 나눔)을 건다. 사진 문서의 강제 쪽 나눔과 같은 속성.
        //   제목 앞 빈 문단은 두지 않는다 — 다음 쪽 맨 위가 빈 줄로 시작하게 되기 때문.
        bodyXml += buildParagraphXml(ids.nextPid(), {
            paraPr: PARA_CENTER,
            charPr: 6,
            text: `${targetYear}년 전수장학생 변경 및 신규`,
            vertsize: 1200,
            pageBreak: true,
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

/** ③ 명단·변경 — 보유자·전수장학생 명단 + 변경 및 신규 (이 기기의 명단만 사용)
 *  · options.silentEmpty: true 이면 빈 양식 안내(alert) 없이 바로 내려받는다 */
export const downloadRosterHwpxFile = async (roster, options = {}) => {
    try {
        const normalized = normalizeRoster(roster);
        if (!options.silentEmpty && normalized.members.length === 0 && normalized.changes.length === 0) {
            alert('입력된 명단이 없어 빈 양식으로 내려받습니다.\n설정의 「보유자·전수장학생 명단」에서 이름을 입력하면 채워집니다.');
        }
        const blob = generateRosterHwpxDocument(normalized);
        triggerDownload(blob, `보유자_및_전수장학생_명단_${normalized.targetYear}.hwpx`);
    } catch (error) {
        console.error('Error generating HWPX roster document:', error);
        alert('명단 한글(HWPX) 문서 생성 중 오류가 발생했습니다.');
    }
};
