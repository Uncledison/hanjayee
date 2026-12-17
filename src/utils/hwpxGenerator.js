import { format, parseISO } from 'date-fns';

// A4 용지(59528) 좌우 여백(8504*2) 제외 본문 폭 = 42520 HWPUNIT
const COL_WIDTHS = [3500, 5400, 8200, 6400, 13820, 5200];
const TOTAL_WIDTH = COL_WIDTHS.reduce((sum, w) => sum + w, 0);
const ROW_HEIGHT = 1400;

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

const buildCellXml = ({ pId, text, colAddr, rowAddr, rowSpan = 1, width, height = ROW_HEIGHT, isHeader = false, bold = false, alignCenter = true }) => {
    const borderFillIDRef = isHeader ? 4 : 3;
    const paraPrIDRef = alignCenter ? 1 : 0;
    const charPrIDRef = bold || isHeader ? 1 : 0;

    return `<hp:tc name="" header="${isHeader ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${borderFillIDRef}">
  <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
    <hp:p id="${pId}" paraPrIDRef="${paraPrIDRef}" styleIDRef="0"><hp:run charPrIDRef="${charPrIDRef}"><hp:t>${escapeXml(text)}</hp:t></hp:run></hp:p>
  </hp:subList>
  <hp:cellAddr colAddr="${colAddr}" rowAddr="${rowAddr}"/>
  <hp:cellSpan colSpan="1" rowSpan="${rowSpan}"/>
  <hp:cellSz width="${width}" height="${height}"/>
  <hp:cellMargin left="283" right="283" top="141" bottom="141"/>
</hp:tc>`;
};

export const generateHwpxDocument = async (lectures) => {
    if (!lectures || lectures.length === 0) {
        alert('데이터가 없습니다.');
        return null;
    }

    const sortedLectures = [...lectures].sort((a, b) => new Date(a.date) - new Date(b.date));
    const groupedByMonth = {};
    sortedLectures.forEach((l) => {
        const month = format(parseISO(l.date), 'M월');
        if (!groupedByMonth[month]) groupedByMonth[month] = [];
        groupedByMonth[month].push(l);
    });

    const title = '2026 대전광역시 무형유산 전수교육 실적보고서';
    let pId = 2;
    const rowsXml = [];

    // Header Row (rowAddr = 0)
    const headers = ['월', '날짜', '시간', '장소 / 행사명', '참석자', '구분'];
    rowsXml.push(`<hp:tr>${headers
        .map((label, colIdx) =>
            buildCellXml({
                pId: pId++,
                text: label,
                colAddr: colIdx,
                rowAddr: 0,
                width: COL_WIDTHS[colIdx],
                isHeader: true,
                bold: true,
            })
        )
        .join('')}</hp:tr>`);

    // Body Rows
    let rowAddr = 1;
    Object.keys(groupedByMonth).forEach((month) => {
        const monthLectures = groupedByMonth[month];
        monthLectures.forEach((lecture, idx) => {
            const isFirst = idx === 0;
            const dateStr = format(parseISO(lecture.date), 'MM-dd');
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
            const cells = [];

            if (isFirst) {
                cells.push(
                    buildCellXml({
                        pId: pId++,
                        text: month,
                        colAddr: 0,
                        rowAddr,
                        rowSpan: monthLectures.length,
                        width: COL_WIDTHS[0],
                        height: ROW_HEIGHT * monthLectures.length,
                        bold: true,
                    })
                );
            }

            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: dateStr,
                    colAddr: 1,
                    rowAddr,
                    width: COL_WIDTHS[1],
                })
            );
            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: `${lecture.startTime} ~ ${lecture.endTime}`,
                    colAddr: 2,
                    rowAddr,
                    width: COL_WIDTHS[2],
                })
            );
            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: lecture.location || '',
                    colAddr: 3,
                    rowAddr,
                    width: COL_WIDTHS[3],
                })
            );
            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: attendeesString,
                    colAddr: 4,
                    rowAddr,
                    width: COL_WIDTHS[4],
                    alignCenter: false,
                })
            );
            cells.push(
                buildCellXml({
                    pId: pId++,
                    text: lecture.category || '교육',
                    colAddr: 5,
                    rowAddr,
                    width: COL_WIDTHS[5],
                })
            );

            rowsXml.push(`<hp:tr>${cells.join('')}</hp:tr>`);
            rowAddr++;
        });
    });

    const totalRows = rowAddr;
    const tableHeight = totalRows * ROW_HEIGHT;

    const versionXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" targetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="0" os="1" xmlVersion="1.5" application="Hancom Office Hangul" appVersion="11, 0, 0, 0"/>`;

    const containerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf">
  <ocf:rootfiles>
    <ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/>
  </ocf:rootfiles>
</ocf:container>`;

    const manifestXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`;

    const contentHpf = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<opf:package xmlns:opf="http://www.idpf.org/2007/opf/" version="" unique-identifier="" id="">
  <opf:metadata>
    <opf:title>${escapeXml(title)}</opf:title>
    <opf:language>ko</opf:language>
  </opf:metadata>
  <opf:manifest>
    <opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>
    <opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/>
  </opf:manifest>
  <opf:spine>
    <opf:itemref idref="header" linear="yes"/>
    <opf:itemref idref="section0" linear="yes"/>
  </opf:spine>
</opf:package>`;

    const headerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hh:head xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" version="1.5" secCnt="1">
  <hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/>
  <hh:refList>
    <hh:fontfaces itemCnt="1">
      <hh:fontface lang="HANGUL" fontCnt="1">
        <hh:font id="0" face="맑은 고딕" type="TTF" isEmbedded="0"/>
      </hh:fontface>
    </hh:fontfaces>
    <hh:borderFills itemCnt="4">
      <hh:borderFill id="1" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/>
        <hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:rightBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:topBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:bottomBorder type="NONE" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="2" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/>
        <hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:rightBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:topBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:bottomBorder type="NONE" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="3" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/>
        <hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:rightBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:topBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:bottomBorder type="SOLID" width="0.12 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="4" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/>
        <hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:rightBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:topBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:bottomBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hc:fillBrush>
          <hc:winBrush faceColor="#E0E0E0" hatchColor="#999999" alpha="0"/>
        </hc:fillBrush>
      </hh:borderFill>
    </hh:borderFills>
    <hh:charProperties itemCnt="3">
      <hh:charPr id="0" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
      </hh:charPr>
      <hh:charPr id="1" height="1000" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:bold/>
      </hh:charPr>
      <hh:charPr id="2" height="1600" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">
        <hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>
        <hh:bold/>
      </hh:charPr>
    </hh:charProperties>
    <hh:paraProperties itemCnt="2">
      <hh:paraPr id="0" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="LEFT" vertical="BASELINE"/>
        <hh:lineSpacing type="PERCENT" value="160" unit="HWPUNIT"/>
      </hh:paraPr>
      <hh:paraPr id="1" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">
        <hh:align horizontal="CENTER" vertical="BASELINE"/>
        <hh:lineSpacing type="PERCENT" value="160" unit="HWPUNIT"/>
      </hh:paraPr>
    </hh:paraProperties>
  </hh:refList>
</hh:head>`;

    const sectionXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
  <hp:p id="0" paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="2">
      <hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
        <hp:pagePr landscape="WIDELY" width="59528" height="84186" gutterType="LEFT_ONLY">
          <hp:margin header="4252" footer="4252" gutter="0" left="8504" right="8504" top="5668" bottom="4252"/>
        </hp:pagePr>
      </hp:secPr>
      <hp:t>${escapeXml(title)}</hp:t>
    </hp:run>
  </hp:p>
  <hp:p id="1" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="0">
      <hp:tbl id="1" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${totalRows}" colCnt="6" cellSpacing="0" borderFillIDRef="3" noAdjust="0">
        <hp:sz width="${TOTAL_WIDTH}" widthRelTo="ABSOLUTE" height="${tableHeight}" heightRelTo="ABSOLUTE" protect="0"/>
        <hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
        <hp:outMargin left="0" right="0" top="283" bottom="283"/>
        <hp:inMargin left="283" right="283" top="141" bottom="141"/>
        ${rowsXml.join('\n        ')}
      </hp:tbl>
    </hp:run>
  </hp:p>
</hs:sec>`;

    return createZipBlob([
        { name: 'mimetype', content: 'application/hwp+zip' },
        { name: 'version.xml', content: versionXml },
        { name: 'META-INF/container.xml', content: containerXml },
        { name: 'META-INF/manifest.xml', content: manifestXml },
        { name: 'Contents/content.hpf', content: contentHpf },
        { name: 'Contents/header.xml', content: headerXml },
        { name: 'Contents/section0.xml', content: sectionXml },
    ]);
};

export const downloadHwpxFile = async (lectures) => {
    try {
        const blob = await generateHwpxDocument(lectures);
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
