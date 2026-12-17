import { Document, Packer, Paragraph, Table, TableCell, TableRow, TableLayoutType, WidthType, HeadingLevel, TextRun, AlignmentType, VerticalAlign } from 'docx';
import { format, parseISO } from 'date-fns';

// A4 세로 본문 폭(9026 twips) 기준 고정 열 너비 (합계 9000 dxa)
const COL_WIDTHS = [750, 1150, 1750, 1350, 2900, 1100];
const TOTAL_TABLE_WIDTH = COL_WIDTHS.reduce((sum, w) => sum + w, 0);
const CELL_MARGINS = { top: 80, bottom: 80, left: 100, right: 100 };

export const generateWordDocument = async (lectures) => {
    if (!lectures || lectures.length === 0) {
        alert("데이터가 없습니다.");
        return;
    }

    // Sort lectures by date
    const sortedLectures = [...lectures].sort((a, b) => new Date(a.date) - new Date(b.date));

    // 1. Group by Month to calculate row spans
    const groupedByMonth = {};
    sortedLectures.forEach(l => {
        const month = format(parseISO(l.date), 'M월');
        if (!groupedByMonth[month]) groupedByMonth[month] = [];
        groupedByMonth[month].push(l);
    });

    const tableRows = [];

    // Header Row
    const headers = ["월", "날짜", "시간", "장소 / 행사명", "참석자", "구분"];
    tableRows.push(
        new TableRow({
            tableHeader: true,
            children: headers.map((label, idx) =>
                new TableCell({
                    children: [
                        new Paragraph({
                            children: [new TextRun({ text: label, bold: true })],
                            alignment: AlignmentType.CENTER,
                        }),
                    ],
                    width: { size: COL_WIDTHS[idx], type: WidthType.DXA },
                    margins: CELL_MARGINS,
                    shading: { fill: "E0E0E0" },
                    verticalAlign: VerticalAlign.CENTER,
                })
            ),
        })
    );

    // Body Rows
    Object.keys(groupedByMonth).forEach(month => {
        const monthLectures = groupedByMonth[month];

        monthLectures.forEach((lecture, index) => {
            const isFirstOfGroup = index === 0;

            // Format Date (MM-DD)
            const dateStr = format(parseISO(lecture.date), 'MM-dd');

            // Format Attendees
            const attendeesList = [...(lecture.attendees || [])];
            if (lecture.customAttendees) {
                attendeesList.push(...lecture.customAttendees.split(',').map(s => s.trim()).filter(Boolean));
            }
            const attendeesString = attendeesList.join(', ');

            const cells = [];

            // 1. Month Cell (Merged)
            // 1. Month Cell (Merged)
            // Using verticalMerge below to ensuring consistent table grid for every row

            // But wait, the table row structure must be consistent. 
            // If I omit a cell, the columns shift.
            // Correct way for 'docx': Use verticalMerge.
            // First cell: verticalMerge: 'restart'
            // Subsequent cells: verticalMerge: 'continue'

            cells.push(new TableCell({
                children: [
                    new Paragraph({
                        children: [new TextRun({ text: isFirstOfGroup ? month : "", bold: true })],
                        alignment: AlignmentType.CENTER,
                    }),
                ],
                width: { size: COL_WIDTHS[0], type: WidthType.DXA },
                margins: CELL_MARGINS,
                verticalMerge: isFirstOfGroup ? "restart" : "continue",
                verticalAlign: VerticalAlign.CENTER,
            }));


            // 2. Date
            cells.push(new TableCell({ children: [new Paragraph({ text: dateStr, alignment: AlignmentType.CENTER })], width: { size: COL_WIDTHS[1], type: WidthType.DXA }, margins: CELL_MARGINS, verticalAlign: VerticalAlign.CENTER }));

            // 3. Time
            cells.push(new TableCell({ children: [new Paragraph({ text: `${lecture.startTime} ~ ${lecture.endTime}`, alignment: AlignmentType.CENTER })], width: { size: COL_WIDTHS[2], type: WidthType.DXA }, margins: CELL_MARGINS, verticalAlign: VerticalAlign.CENTER }));

            // 4. Location
            cells.push(new TableCell({ children: [new Paragraph({ text: lecture.location, alignment: AlignmentType.CENTER })], width: { size: COL_WIDTHS[3], type: WidthType.DXA }, margins: CELL_MARGINS, verticalAlign: VerticalAlign.CENTER }));

            // 5. Attendees
            cells.push(new TableCell({ children: [new Paragraph({ text: attendeesString })], width: { size: COL_WIDTHS[4], type: WidthType.DXA }, margins: CELL_MARGINS, verticalAlign: VerticalAlign.CENTER }));

            // 6. Category
            cells.push(new TableCell({ children: [new Paragraph({ text: lecture.category || '교육', alignment: AlignmentType.CENTER })], width: { size: COL_WIDTHS[5], type: WidthType.DXA }, margins: CELL_MARGINS, verticalAlign: VerticalAlign.CENTER }));

            tableRows.push(new TableRow({ children: cells }));
        });
    });

    const doc = new Document({
        sections: [
            {
                properties: {},
                children: [
                    new Paragraph({
                        text: `2026 대전광역시 무형유산 전수교육 실적보고서`,
                        heading: HeadingLevel.HEADING_1,
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 500 },
                    }),
                    new Table({
                        rows: tableRows,
                        width: { size: TOTAL_TABLE_WIDTH, type: WidthType.DXA },
                        columnWidths: COL_WIDTHS,
                        layout: TableLayoutType.FIXED,
                    }),
                ],
            },
        ],
    });

    const blob = await Packer.toBlob(doc);
    return blob;
};

export const downloadWordFile = async (lectures) => {
    try {
        const blob = await generateWordDocument(lectures);
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `전수교육실적보고서_${format(new Date(), 'yyyyMMdd')}.docx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
    } catch (error) {
        console.error("Error generating document:", error);
        alert("문서 생성 중 오류가 발생했습니다.");
    }
};
