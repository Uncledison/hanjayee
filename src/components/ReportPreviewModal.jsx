import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    X,
    FileDown,
    Printer,
    ChevronDown,
    FileText,
    Loader2,
    Check,
    AlertTriangle,
    ImageOff,
    UserX,
    CalendarClock,
    Mail,
    Copy,
    Lock,
    Settings as SettingsIcon,
} from 'lucide-react';
import { useLecture } from '../context/useLecture';
import {
    downloadHwpxFile,
    downloadPhotosHwpxFile,
    downloadRosterHwpxFile,
    getReportYear,
} from '../utils/hwpxGenerator';
import { downloadWordFile } from '../utils/wordGenerator';
import { resolvePlanSettings, resolveSubmissionDate, resolveOrganizationName } from '../utils/reportSettings';
import { emptyRoster, normalizeRoster } from '../utils/rosterStorage';
import { INSTRUCTORS } from '../utils/studentRoles';
import {
    attendeeListOf,
    formatDotDate,
    formatKoreanDate,
    formatSpacedName,
    lecturePhotoCaption,
} from '../utils/reportHelpers';
import { resolveSignatureSrc } from '../utils/signatureProcessor';

// A4(210×297mm)을 96dpi CSS 픽셀로 — 794×1123px. 인쇄에서도 같은 px 이 그대로 A4 가 된다.
const A4_W = 794;
const A4_H = 1123;
const A4_PAD_X = 113; // 30mm 좌우 여백
const A4_PAD_TOP = 76;
const A4_PAD_BOTTOM = 57;

// 2부 계획서 서명 — 미리보기에서는 「한 자 이 (서명)」 글자 상자 정중앙 뒤에 서명이 자연스럽게 겹치도록
// 글자 상자 기준으로 가운데 맞춤한다. 크기는 hwpxGenerator 의 서명 상자(68.91×37.68pt)와 같은 비율.
// (실물 .hwpx 의 기본 좌표 46301 / 12310 은 hwpxGenerator.js 에서 그대로 보존한다)
const PT_TO_PX = 96 / 72;
const SIG_BOX_W = 68.91 * PT_TO_PX;
const SIG_BOX_H = 37.68 * PT_TO_PX;

const TABS = [
    { key: 'report', label: '실적·계획' },
    { key: 'photos', label: '사진 통합' },
    { key: 'roster', label: '명단·변경' },
];

// ───────────────────── A4 페이지 공통 ─────────────────────

const A4Page = ({ children, pageKey, style }) => (
    <div className="a4-page" data-a4-page={pageKey} style={style}>
        {children}
    </div>
);

// 화면에서는 페이지 영역 폭에 맞춰 페이지 전체를 비율로 줄인다(CSS zoom — 레이아웃 높이도 함께 줄어든다).
// 인쇄 포털에서는 원래 크기(794×1123px = A4 210×297mm) 그대로 쓴다.
const useFitScale = (ref) => {
    const [scale, setScale] = useState(1);
    useEffect(() => {
        const el = ref.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const update = () => {
            const w = el.clientWidth || A4_W;
            setScale(Math.min(1, w / A4_W));
        };
        const raf = requestAnimationFrame(update);
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => {
            cancelAnimationFrame(raf);
            ro.disconnect();
        };
    }, [ref]);
    return scale;
};

// ───────────────────── 1부 실적보고서 계산 ─────────────────────

const textUnits = (text) =>
    [...String(text ?? '')].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.56), 0);

const REPORT_COL_W = [46.7, 72, 109.4, 85.4, 184.3, 69.4]; // 합계 567px = 425.2pt(본문 폭)
const REPORT_FONT = 12.6; // 10pt ≈ 13.3px — 조금 촘촘하게(한글 줄바꿈 고려)
const REPORT_LINE_H = 19;

const linesFor = (text, colPx) => {
    const usable = Math.max(20, colPx - 10);
    return Math.max(1, Math.ceil((textUnits(text) * REPORT_FONT) / usable));
};

const estimateReportRowH = (row) => {
    const lines = Math.max(
        linesFor(row.dateStr, REPORT_COL_W[1]),
        linesFor(row.timeStr, REPORT_COL_W[2]),
        linesFor(row.locationStr, REPORT_COL_W[3]),
        linesFor(row.attendeesString, REPORT_COL_W[4]),
        linesFor(row.categoryStr, REPORT_COL_W[5])
    );
    return lines * REPORT_LINE_H + 9;
};

const buildReportModel = (lectures, reportSettings, roster) => {
    const reportDate = resolveSubmissionDate(reportSettings);
    const year = getReportYear(lectures, reportDate.getFullYear());
    const nextYear = year + 1;
    const heritageTitle = (roster && String(roster.heritageTitle || '').trim()) || '가 곡';
    const heritageName = heritageTitle.replace(/\s+/g, '') || '가곡';
    const plan = resolvePlanSettings(reportSettings);
    const yearLectures = (lectures || []).filter((l) => String(l.date || '').startsWith(String(year)));
    const target = yearLectures.length > 0 ? yearLectures : lectures || [];
    const sorted = [...target].sort((a, b) => new Date(a.date) - new Date(b.date));
    const grouped = [];
    const byMonth = new Map();
    sorted.forEach((lecture) => {
        const month = `${Number(String(lecture.date || '').slice(5, 7))}월`;
        if (!byMonth.has(month)) {
            byMonth.set(month, []);
            grouped.push({ month, rows: byMonth.get(month) });
        }
        const attendees = attendeeListOf(lecture).join(', ');
        byMonth.get(month).push({
            id: lecture.id,
            dateStr: String(lecture.date || '').slice(5, 10),
            timeStr: `${lecture.startTime || ''} ~ ${lecture.endTime || ''}`.trim(),
            locationStr: lecture.location || '',
            attendeesString: attendees,
            categoryStr: lecture.category || '교육',
        });
    });
    return {
        reportDate,
        year,
        nextYear,
        heritageTitle,
        heritageName,
        plan,
        monthGroups: grouped,
        title: `${year} 대전광역시 무형유산 ${heritageName} 전수교육 실적보고서`,
        planTitle: `대전광역시 무형유산 ${nextYear}년 전수교육 계획서`,
    };
};

const paginateReport = (monthGroups) => {
    // 페이지 본문 높이(px) — 위/아래 여백을 뺀 999px
    const PAGE_BODY = A4_H - A4_PAD_TOP - A4_PAD_BOTTOM;
    const FIRST_FIXED = 22 + 12 + 34 + 10 + 30 + 10; // 제목 + 정보 + 표 머리글
    const NEXT_FIXED = 14 + 4 + 30 + 8; // 이어지는 쪽 「N쪽」 라벨 + 표 머리글
    const FOOTER_RESERVE = 150; // 조례 문구·날짜·귀하 자리
    const pages = [];
    let page = null;
    let used = 0;
    let budget = 0;
    let runAnchor = null;
    let currentMonth = '';
    const startPage = (first) => {
        page = { rows: [], first };
        used = first ? FIRST_FIXED : NEXT_FIXED;
        budget = PAGE_BODY - FOOTER_RESERVE;
        runAnchor = null;
        currentMonth = '';
        pages.push(page);
    };
    startPage(true);
    monthGroups.forEach((group) => {
        group.rows.forEach((row) => {
            const h = estimateReportRowH(row);
            if (page.rows.length > 0 && used + h > budget) startPage(false);
            const isNewMonthRun = currentMonth !== group.month || !runAnchor;
            const outRow = isNewMonthRun ? { ...row, monthLabel: group.month, monthSpan: 1 } : { ...row };
            page.rows.push(outRow);
            if (isNewMonthRun) {
                runAnchor = outRow;
                currentMonth = group.month;
            } else {
                runAnchor.monthSpan += 1;
            }
            used += h;
        });
    });
    return pages;
};

// ───────────────────── 1부 실적 보고서 페이지 ─────────────────────

const ReportHeaderTable = ({ rows, showMonthColumn }) => (
    <table className="a4-table" style={{ tableLayout: 'fixed' }}>
        <colgroup>
            {REPORT_COL_W.map((w, i) => (
                <col key={i} style={{ width: w }} />
            ))}
        </colgroup>
        <thead>
            <tr>
                {['월', '날짜', '시간', '장소 / 행사명', '참석자', '구분'].map((h) => (
                    <th key={h} style={{ fontSize: REPORT_FONT, lineHeight: 1.45, padding: '4px 4px' }}>
                        {h}
                    </th>
                ))}
            </tr>
        </thead>
        <tbody>
            {rows.map((row, idx) => (
                <tr key={`${row.id}-${idx}`}>
                    {showMonthColumn && row.monthLabel !== undefined && (
                        <td
                            rowSpan={row.monthSpan}
                            style={{ textAlign: 'center', fontWeight: 700, fontSize: REPORT_FONT, padding: '4px' }}
                        >
                            {row.monthLabel}
                        </td>
                    )}
                    <td style={{ textAlign: 'center', fontSize: REPORT_FONT }}>{row.dateStr}</td>
                    <td style={{ textAlign: 'center', fontSize: REPORT_FONT }}>{row.timeStr}</td>
                    <td style={{ fontSize: REPORT_FONT }}>{row.locationStr}</td>
                    <td style={{ fontSize: REPORT_FONT }}>{row.attendeesString}</td>
                    <td style={{ textAlign: 'center', fontSize: REPORT_FONT }}>{row.categoryStr}</td>
                </tr>
            ))}
        </tbody>
    </table>
);

const ReportPages = ({ model }) => {
    const pages = useMemo(() => paginateReport(model.monthGroups), [model.monthGroups]);
    if (pages.length === 0 || pages.every((p) => p.rows.length === 0)) {
        return (
            <A4Page pageKey="report-empty">
                <div style={{ padding: `${A4_PAD_TOP}px ${A4_PAD_X}px`, textAlign: 'center' }}>
                    <h1 style={{ fontSize: 21, fontWeight: 800, marginBottom: 24 }}>{model.title}</h1>
                    <p style={{ fontSize: 14, color: '#5C6F82' }}>등록된 강습이 없어 실적 표가 비어 있습니다.</p>
                </div>
            </A4Page>
        );
    }
    return (
        <>
            {pages.map((page, pi) => {
                const isLast = pi === pages.length - 1;
                return (
                    <A4Page
                        key={`report-${pi}`}
                        pageKey={`report-${pi + 1}`}
                        style={{ padding: `${A4_PAD_TOP}px ${A4_PAD_X}px ${A4_PAD_BOTTOM}px` }}
                    >
                        {page.first ? (
                            <>
                                <h1
                                    style={{
                                        fontSize: 21,
                                        fontWeight: 800,
                                        textAlign: 'center',
                                        letterSpacing: '-0.02em',
                                        marginBottom: 12,
                                    }}
                                >
                                    {model.title}
                                </h1>
                                <div
                                    style={{
                                        fontSize: 13,
                                        lineHeight: 1.75,
                                        marginBottom: 10,
                                        paddingLeft: 4,
                                    }}
                                >
                                    <div>무형유산 명칭 : {model.heritageTitle}</div>
                                    {/* 실물 .hwpx 와 같게 — 이름 두 줄이 같은 x 위치에서 시작한다 */}
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                                        <span style={{ whiteSpace: 'nowrap' }}>보유자명/전승교육사명 :</span>
                                        <span style={{ display: 'flex', flexDirection: 'column' }}>
                                            {INSTRUCTORS.slice(0, 2).map((instructor) => (
                                                <span key={instructor.name}>
                                                    {formatSpacedName(instructor.name)} {instructor.role}
                                                </span>
                                            ))}
                                        </span>
                                    </div>
                                </div>
                            </>
                        ) : (
                            <div
                                data-page-label
                                style={{
                                    fontSize: 10,
                                    lineHeight: '14px',
                                    textAlign: 'right',
                                    color: '#9AA7B4',
                                    marginBottom: 4,
                                }}
                            >
                                {pi + 1}쪽
                            </div>
                        )}

                        <ReportHeaderTable rows={page.rows} showMonthColumn />

                        {isLast && (
                            <div style={{ marginTop: 26, fontSize: 13, lineHeight: 1.8 }}>
                                <p style={{ textAlign: 'center' }}>
                                    「대전광역시 무형유산 보전 및 진흥 조례 시행규칙」 제17조에 따라 위와 같이{' '}
                                    {model.year}년도 전수교육 실적 보고서를 제출합니다.
                                </p>
                                <p style={{ textAlign: 'right', marginTop: 10 }}>{formatKoreanDate(model.reportDate)}</p>
                                <p style={{ fontSize: 15, fontWeight: 700, marginTop: 10 }}>대전광역시장 귀하</p>
                            </div>
                        )}

                        <div
                            style={{
                                position: 'absolute',
                                bottom: 24,
                                left: 0,
                                right: 0,
                                textAlign: 'center',
                                fontSize: 9.5,
                                color: '#8393A2',
                            }}
                        >
                            {pi + 1} / {pages.length}
                        </div>
                    </A4Page>
                );
            })}
        </>
    );
};

// ───────────────────── 2부 계획서 페이지 ─────────────────────

const SignatureField = ({ src, customSize }) => {
    // 기본 서명은 HWPX 와 같은 상자 크기로, 커스텀 서명은 비율을 지켜 상자 안 가운데 — 둘 다 글자 정중앙에 겹친다
    let w = SIG_BOX_W;
    let h = SIG_BOX_H;
    if (customSize && customSize.width && customSize.height) {
        const fit = Math.min(SIG_BOX_W / customSize.width, SIG_BOX_H / customSize.height);
        w = customSize.width * fit;
        h = customSize.height * fit;
    }
    return (
        <img
            src={src}
            alt=""
            aria-hidden="true"
            draggable="false"
            data-plan-signature
            style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                marginLeft: -w / 2,
                marginTop: -h / 2,
                width: w,
                height: h,
                objectFit: 'fill',
                zIndex: 0,
                pointerEvents: 'none',
                userSelect: 'none',
            }}
        />
    );
};

// 2부 계획서 표 — CSS grid 로 그린다(테이블 고정틀에서 행·열 병합이 꼬이는 문제를 피하고,
//   HWPX 계획서 표와 같은 열 비율 15.59 / 12.42 / 21.3 / 21.3 / 29.39% 를 그대로 쓴다)
const PLAN_LINE = '1px solid #2c3436';
const planCell = (extra = {}) => ({
    borderRight: PLAN_LINE,
    borderBottom: PLAN_LINE,
    padding: '4px 6px',
    minWidth: 0,
    boxSizing: 'border-box',
    ...extra,
});

const PlanPage = ({ model, signatureSrc, customSize }) => {
    const groups = useMemo(() => {
        const out = [];
        (model.plan.months || []).forEach((text, idx) => {
            const last = out[out.length - 1];
            if (last && last.text === text) last.count += 1;
            else out.push({ start: idx, count: 1, text });
        });
        return out;
    }, [model.plan.months]);
    const signName = formatSpacedName(INSTRUCTORS[0]?.name || '');
    const headCell = (extra = {}) =>
        planCell({
            background: '#ececec',
            textAlign: 'center',
            fontWeight: 700,
            fontSize: 13,
            lineHeight: 1.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            ...extra,
        });

    return (
        <A4Page
            pageKey="plan-1"
            style={{ padding: `${A4_PAD_TOP}px ${A4_PAD_X}px ${A4_PAD_BOTTOM}px` }}
        >
            <h1 style={{ fontSize: 21, fontWeight: 800, textAlign: 'center', marginBottom: 78 }}>
                {model.planTitle}
            </h1>
            <div
                data-plan-table
                style={{
                    display: 'grid',
                    gridTemplateColumns: '15.59% 12.42% 21.3% 21.3% 29.39%',
                    border: PLAN_LINE,
                }}
            >
                {/* 정보 머리글 행 (1행) */}
                <div style={headCell({ gridColumn: '1 / span 2', gridRow: 1 })}>
                    무형유산
                    <br />
                    명&nbsp;&nbsp;&nbsp;&nbsp;칭
                </div>
                <div style={headCell({ gridColumn: 3, gridRow: 1 })}>{model.heritageTitle}</div>
                <div style={headCell({ gridColumn: 4, gridRow: 1, fontSize: 11.5, lineHeight: 1.4 })}>
                    보유자명/
                    <br />
                    전승교육사명
                </div>
                <div
                    data-plan-sign-cell
                    style={headCell({
                        gridColumn: 5,
                        gridRow: 1,
                        position: 'relative',
                        overflow: 'visible',
                        borderRight: 'none',
                        paddingRight: 6,
                        justifyContent: 'flex-end',
                    })}
                >
                    <span
                        data-plan-sign-text
                        style={{
                            position: 'relative',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <SignatureField src={signatureSrc} customSize={customSize} />
                        <span
                            style={{
                                position: 'relative',
                                zIndex: 1,
                                fontSize: 17.5,
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {signName} (서명)
                        </span>
                    </span>
                </div>

                {/* 왼쪽 세로 머리글 (2~13행 = 12개월) */}
                <div
                    style={planCell({
                        gridColumn: 1,
                        gridRow: '2 / span 12',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        textAlign: 'center',
                        fontWeight: 700,
                        fontSize: 12.5,
                        lineHeight: 1.5,
                    })}
                >
                    전수교육
                    <br />
                    세부계획
                </div>

                {/* 월별 구간 — 내용이 같은 연속 월은 한 칸으로 병합 */}
                {groups.map((group, gi) => {
                    const rowStart = 2 + group.start;
                    return (
                        <Fragment key={gi}>
                            <div
                                style={planCell({
                                    gridColumn: 2,
                                    gridRow: `${rowStart} / span ${group.count}`,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    textAlign: 'center',
                                    fontWeight: 700,
                                    fontSize: 12.5,
                                    minHeight: group.count * 36,
                                })}
                            >
                                {group.start + 1}월
                            </div>
                            <div
                                style={planCell({
                                    gridColumn: '3 / span 3',
                                    gridRow: `${rowStart} / span ${group.count}`,
                                    borderRight: 'none',
                                    display: 'flex',
                                    alignItems: 'center',
                                    fontSize: 11.5,
                                    lineHeight: 1.5,
                                    whiteSpace: 'pre-wrap',
                                })}
                            >
                                {group.text}
                            </div>
                        </Fragment>
                    );
                })}

                {/* 하단 제출 문구 행 (14행) */}
                <div
                    style={planCell({
                        gridColumn: '1 / span 5',
                        gridRow: 14,
                        borderRight: 'none',
                        borderBottom: 'none',
                        padding: '12px 14px',
                    })}
                >
                    <p style={{ fontSize: 12.5, lineHeight: 1.7, textIndent: 4 }}>
                        &nbsp;「대전광역시 무형유산 보전 및 진흥 조례 시행규칙」 제17조에 따라 위와 같이
                        <br />
                        {model.nextYear}년도 전수교육 계획서를 제출합니다.
                    </p>
                    <p style={{ fontSize: 10.5, textAlign: 'right', marginTop: 8 }}>
                        {formatKoreanDate(model.reportDate)}
                    </p>
                    <p style={{ fontSize: 15, fontWeight: 700, marginTop: 10, paddingLeft: 20 }}>
                        대전광역시장 귀하
                    </p>
                </div>
            </div>
        </A4Page>
    );
};

// ───────────────────── 사진 통합 페이지 ─────────────────────

const buildPhotoEntries = (lectures, getPhotosForLecture, heritagePhotos, roleLists) => {
    const entries = [];
    const sorted = [...(lectures || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
    sorted.forEach((lecture) => {
        getPhotosForLecture(lecture.id).forEach((photo) => {
            entries.push({
                key: `l-${photo.id}`,
                date: lecture.date,
                url: photo.photo_url,
                caption: lecturePhotoCaption(lecture, photo, roleLists),
            });
        });
    });
    const heritageSorted = [...(heritagePhotos || [])].sort(
        (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.order ?? 0) - (b.order ?? 0)
    );
    heritageSorted.forEach((photo) => {
        entries.push({
            key: `h-${photo.id}`,
            date: photo.date,
            url: photo.previewUrl,
            caption: String(photo.caption || '').trim() || '사진',
        });
    });
    entries.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    // 날짜가 바뀌는 첫 사진에 날짜 머리글을 단다
    let prevDate = '';
    entries.forEach((entry) => {
        entry.showDate = entry.date !== prevDate;
        prevDate = entry.date;
    });
    return entries;
};

const PhotosPages = ({ entries }) => {
    const pages = useMemo(() => {
        const out = [];
        for (let i = 0; i < entries.length; i += 2) {
            // 쪽이 바뀔 때마다 그 쪽 첫 사진 위에 날짜 머리글을 다시 보여 준다
            out.push(entries.slice(i, i + 2).map((entry, ei) => ({
                ...entry,
                showDate: ei === 0 ? true : entry.showDate,
            })));
        }
        return out;
    }, [entries]);
    if (pages.length === 0) {
        return (
            <A4Page pageKey="photos-empty">
                <div style={{ padding: `${A4_PAD_TOP}px ${A4_PAD_X}px`, textAlign: 'center' }}>
                    <h1 style={{ fontSize: 21, fontWeight: 800, marginBottom: 24 }}>전수장학생 사진</h1>
                    <p style={{ fontSize: 14, color: '#5C6F82' }}>
                        아직 사진이 없습니다. 설정의 전승사진이나 일정 사진을 추가하면 여기에 날짜순으로 실립니다.
                    </p>
                </div>
            </A4Page>
        );
    }
    return (
        <>
            {pages.map((page, pi) => (
                <A4Page
                    key={`photos-${pi}`}
                    pageKey={`photos-${pi + 1}`}
                    style={{ padding: `76px 113px 40px` }}
                >
                    {pi === 0 && (
                        <h1 style={{ fontSize: 21, fontWeight: 800, textAlign: 'center', marginBottom: 12 }}>
                            전수장학생 사진
                        </h1>
                    )}
                    {page.map((entry, ei) => (
                        <div key={entry.key} style={{ marginBottom: 16 }}>
                            {entry.showDate && (
                                <div
                                    style={{
                                        fontSize: 15,
                                        fontWeight: 700,
                                        color: '#1a2425',
                                        marginTop: pi === 0 && ei === 0 ? 4 : 8,
                                        marginBottom: 8,
                                    }}
                                >
                                    {formatDotDate(entry.date)}
                                </div>
                            )}
                            <div
                                style={{
                                    height: 363,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    background: '#f6f6f4',
                                    overflow: 'hidden',
                                }}
                            >
                                <img
                                    src={entry.url}
                                    alt={entry.caption}
                                    loading={pi === 0 ? 'eager' : 'lazy'}
                                    style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }}
                                />
                            </div>
                            <div style={{ textAlign: 'center', fontSize: 13.3, marginTop: 8 }}>{entry.caption}</div>
                        </div>
                    ))}
                    <div
                        style={{
                            position: 'absolute',
                            bottom: 24,
                            left: 0,
                            right: 0,
                            textAlign: 'center',
                            fontSize: 9.5,
                            color: '#8393A2',
                        }}
                    >
                        {pi + 1} / {pages.length}
                    </div>
                </A4Page>
            ))}
        </>
    );
};

// ───────────────────── 명단·변경 페이지 ─────────────────────

const ROSTER_HEADERS = ['구분', '성명', '주민번호', '주소', '기예능', '직업', '통장번호'];
const ROSTER_WIDTHS = ['9.2%', '9.8%', '17.6%', '17.8%', '9.6%', '13.6%', '22.4%'];
const CHANGE_ROWS_OF = (change) => {
    const pick = (v) => String(v ?? '').trim();
    const rows = [];
    if (pick(change.name)) rows.push(['성명', pick(change.name)]);
    if (pick(change.rrn)) rows.push(['주민번호', pick(change.rrn)]);
    if (pick(change.address)) rows.push(['주소', pick(change.address)]);
    if (pick(change.phone)) rows.push(['전화번호', pick(change.phone)]);
    const account = [pick(change.bankName), pick(change.bankAccount)].filter(Boolean).join(' ');
    if (account) rows.push(['계좌번호', account]);
    if (pick(change.reason)) rows.push(['변경사유', pick(change.reason)]);
    return rows;
};
const CHANGE_HEADING = { 신규: '신규', 변경: '변경', 해지: '해지' };

const RosterPages = ({ roster }) => {
    const members = roster.members || [];
    const changes = (roster.changes || []).filter((c) => CHANGE_ROWS_OF(c).length > 0);
    const memberPages = [];
    const CHUNK = 18;
    if (members.length === 0) memberPages.push([]);
    else for (let i = 0; i < members.length; i += CHUNK) memberPages.push(members.slice(i, i + CHUNK));

    return (
        <>
            {memberPages.map((chunk, pi) => (
                <A4Page
                    key={`roster-${pi}`}
                    pageKey={`roster-${pi + 1}`}
                    style={{ padding: `${A4_PAD_TOP}px ${A4_PAD_X}px ${A4_PAD_BOTTOM}px` }}
                >
                    <h1 style={{ fontSize: 19, fontWeight: 800, textAlign: 'center', marginBottom: 12 }}>
                        {pi === 0 ? `${roster.targetYear}년 대전무형유산 보유자 및 전수장학생 대상자 명단` : '보유자 및 전수장학생 대상자 명단 (계속)'}
                    </h1>
                    {pi === 0 && (
                        <p style={{ textAlign: 'right', fontSize: 12, marginBottom: 8 }}>
                            종목명 : {roster.heritageTitle}
                        </p>
                    )}
                    <table className="a4-table" style={{ tableLayout: 'fixed' }}>
                        <colgroup>
                            {ROSTER_WIDTHS.map((w, i) => (
                                <col key={i} style={{ width: w }} />
                            ))}
                        </colgroup>
                        <thead>
                            <tr>
                                {ROSTER_HEADERS.map((h) => (
                                    <th key={h} style={{ fontSize: 12 }}>
                                        {h}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {chunk.length === 0 ? (
                                <tr>
                                    {ROSTER_HEADERS.map((h) => (
                                        <td key={h} style={{ height: 30, textAlign: 'center', fontSize: 12 }}>
                                            &nbsp;
                                        </td>
                                    ))}
                                </tr>
                            ) : (
                                chunk.map((member) => (
                                    <tr key={member.id}>
                                        <td style={{ textAlign: 'center', fontSize: 10.5, lineHeight: 1.35, whiteSpace: 'pre-wrap' }}>
                                            {member.role === '전승교육사'
                                                ? '전승\n교육사'
                                                : member.role === '전수장학생'
                                                  ? '전수\n장학생'
                                                  : member.role}
                                        </td>
                                        <td style={{ textAlign: 'center', fontSize: 11.5 }}>{member.name}</td>
                                        <td style={{ textAlign: 'center', fontSize: 10.5 }}>{member.rrn}</td>
                                        <td style={{ fontSize: 10.5 }}>{member.address}</td>
                                        <td style={{ textAlign: 'center', fontSize: 10.5 }}>{member.skill}</td>
                                        <td style={{ textAlign: 'center', fontSize: 10.5 }}>{member.job}</td>
                                        <td style={{ textAlign: 'center', fontSize: 10.5, lineHeight: 1.35, whiteSpace: 'pre-wrap' }}>
                                            {[String(member.bankName || '').trim(), String(member.bankAccount || '').trim()]
                                                .filter(Boolean)
                                                .join('\n')}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </A4Page>
            ))}
            {changes.length > 0 && (
                <A4Page pageKey="roster-changes" style={{ padding: `${A4_PAD_TOP}px ${A4_PAD_X}px ${A4_PAD_BOTTOM}px` }}>
                    <h1 style={{ fontSize: 18, fontWeight: 800, textAlign: 'center', marginBottom: 16 }}>
                        {roster.targetYear}년 전수장학생 변경 및 신규
                    </h1>
                    {changes.map((change, ci) => (
                        <div key={change.id} style={{ marginBottom: 18 }}>
                            <p style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                                {ci + 1}. {CHANGE_HEADING[String(change.changeType || '').trim()] || '변경'}
                            </p>
                            <table className="a4-table" style={{ tableLayout: 'fixed' }}>
                                <colgroup>
                                    <col style={{ width: '18%' }} />
                                    <col style={{ width: '82%' }} />
                                </colgroup>
                                <tbody>
                                    {CHANGE_ROWS_OF(change).map(([label, value]) => (
                                        <tr key={label}>
                                            <th style={{ fontSize: 11.5 }}>{label}</th>
                                            <td style={{ fontSize: 11.5 }}>{value}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ))}
                </A4Page>
            )}
        </>
    );
};

// ───────────────────── 미리보기 모달 ─────────────────────

const CheckChip = ({ tone = 'ok', icon, children, onClick, title, ...rest }) => {
    const base =
        'inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11.5px] sm:text-[12px] font-semibold whitespace-nowrap transition-colors border';
    const tones = {
        ok: 'bg-[#1E3552]/[0.06] border-[#1E3552]/10 text-[#2E6768]',
        warn: 'bg-[#B0362B]/[0.07] border-[#B0362B]/25 text-[#8F2C23] hover:bg-[#B0362B]/[0.13]',
        muted: 'bg-white/60 border-white/80 text-[#68798A]',
    };
    const cls = `${base} ${tones[tone]} ${onClick ? 'cursor-pointer active:scale-[0.98]' : 'cursor-default'}`;
    if (onClick) {
        return (
            <button type="button" onClick={onClick} title={title} className={cls} {...rest}>
                {icon}
                {children}
            </button>
        );
    }
    return (
        <span title={title} className={cls} {...rest}>
            {icon}
            {children}
        </span>
    );
};

const ReportPreviewModal = ({
    reportSettings,
    heritagePhotos = [],
    roster,
    roleLists,
    vaultStatus = 'none',
    customSignature = '',
    onOpenSettings,
    onEditLecture,
    suspended = false,
    onClose,
}) => {
    const { lectures, getPhotosForLecture } = useLecture();
    const [tab, setTab] = useState('report');
    const [moreOpen, setMoreOpen] = useState(false);
    const [exporting, setExporting] = useState(null);
    const [checkPhase, setCheckPhase] = useState('checking'); // 'checking' | 'done'
    const [rosterPrompt, setRosterPrompt] = useState(false);
    const [copied, setCopied] = useState(false);
    const [customSize, setCustomSize] = useState(null);
    const copyTimerRef = useRef(null);
    const pagesWrapRef = useRef(null);
    const bodyScrollRef = useRef(null);
    const previewScale = useFitScale(pagesWrapRef);

    const organizationName = resolveOrganizationName(reportSettings);
    const contactEmail = String((reportSettings && reportSettings.contactEmail) || '').trim();
    const signatureSrc = resolveSignatureSrc(customSignature);
    const rosterLocked = vaultStatus === 'locked' || vaultStatus === 'checking';

    // 3초 안에 끝나는 자동 점검 — 잠깐 «점검 중» 을 보여 주고 결과 칩을 띄운다
    useEffect(() => {
        const t = setTimeout(() => setCheckPhase('done'), 900);
        return () => clearTimeout(t);
    }, []);

    // 커스텀 서명의 원본 픽셀 크기(비율 맞춤용)
    useEffect(() => {
        if (!customSignature) return undefined;
        let cancelled = false;
        const img = new Image();
        img.onload = () => {
            if (!cancelled) setCustomSize({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.src = customSignature;
        return () => {
            cancelled = true;
            img.onload = null;
        };
    }, [customSignature]);

    useEffect(
        () => () => {
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        },
        []
    );

    const model = useMemo(
        () => buildReportModel(lectures, reportSettings, roster),
        [lectures, reportSettings, roster]
    );

    const normalizedRoster = useMemo(() => normalizeRoster(roster), [roster]);

    const photoEntries = useMemo(
        () => buildPhotoEntries(lectures, getPhotosForLecture, heritagePhotos, roleLists),
        [lectures, getPhotosForLecture, heritagePhotos, roleLists]
    );

    const missingPhotoLectures = useMemo(
        () => lectures.filter((l) => getPhotosForLecture(l.id).length === 0),
        [lectures, getPhotosForLecture]
    );
    const missingAttendeeLectures = useMemo(
        () => lectures.filter((l) => attendeeListOf(l).length === 0),
        [lectures]
    );
    const submissionLabel = formatKoreanDate(resolveSubmissionDate(reportSettings));
    const signatureLabel = customSignature ? '내 서명' : '기본 서명';

    // ESC 닫기 — 위에 설정 모달이 덮여 있으면(suspended) 미리보기는 닫지 않는다
    useEffect(() => {
        if (suspended) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, suspended]);

    // 금고가 열리면(잠금 해제) 앞서 뜸었던 잠금 안내를 거둔다
    useEffect(() => {
        if (!rosterLocked) setRosterPrompt(false);
    }, [rosterLocked]);

    const runExport = async (kind, task) => {
        if (exporting) return;
        setExporting(kind);
        try {
            await task();
        } finally {
            setExporting(null);
        }
    };

    const handleHwpx = () => {
        if (tab === 'report') {
            runExport('report', () => downloadHwpxFile(lectures, { reportSettings, roster }));
            return;
        }
        if (tab === 'photos') {
            runExport('photos', () =>
                downloadPhotosHwpxFile(lectures, getPhotosForLecture, { heritagePhotos, roster, roleLists })
            );
            return;
        }
        if (rosterLocked) {
            setRosterPrompt(true);
            return;
        }
        setRosterPrompt(false);
        runExport('roster', () => downloadRosterHwpxFile(roster));
    };

    const handleBlankRoster = () => {
        setRosterPrompt(false);
        runExport('roster', () => downloadRosterHwpxFile(emptyRoster(), { silentEmpty: true }));
    };

    const handleWord = () => {
        setMoreOpen(false);
        runExport('word', () => downloadWordFile(lectures));
    };

    const handlePrint = () => {
        if (tab === 'roster' && rosterLocked) {
            setRosterPrompt(true);
            return;
        }
        // 인쇄는 «지금 보고 있는 탭» 그대로 — print-portal 이 A4 크기로 그려지고 #root 는 @media print 에서 숨는다
        window.setTimeout(() => window.print(), 30);
    };

    const copyEmail = async () => {
        if (!contactEmail) return;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(contactEmail);
            } else {
                const ta = document.createElement('textarea');
                ta.value = contactEmail;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                ta.remove();
            }
            setCopied(true);
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
        } catch {
            setCopied(false);
        }
    };

    const mailtoHref = contactEmail
        ? `mailto:${contactEmail}?subject=${encodeURIComponent(
              `[전수노트] ${model.year}년 전수교육 실적보고서·계획서`
          )}&body=${encodeURIComponent(
              `${organizationName ? `${organizationName} ` : ''}${model.year}년 전수교육 실적보고서·계획서를 보내드립니다.\n\n` +
                  '※ 첨부 파일은 메일 앱에서 직접 첨부해 주세요.'
          )}`
        : '#';

    const hwpxLabel =
        exporting === tab || (tab === 'roster' && exporting === 'roster')
            ? '생성 중...'
            : '한글 다운';

    const renderPages = () => {
        if (tab === 'report') {
            return (
                <>
                    <ReportPages model={model} />
                    <PlanPage model={model} signatureSrc={signatureSrc} customSize={customSize} />
                </>
            );
        }
        if (tab === 'photos') {
            return <PhotosPages entries={photoEntries} />;
        }
        if (rosterLocked) {
            return (
                <div className="mx-auto w-full max-w-md rounded-3xl border border-white/80 bg-white/75 backdrop-blur-xl p-6 text-center shadow-glass">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                        <Lock size={22} />
                    </div>
                    <h3 className="text-[15px] font-bold text-[#1C2B3A]">명단 금고가 잠겨 있어요</h3>
                    <p className="mt-2 text-[12.5px] leading-relaxed text-[#5C6F82]">
                        명단·변경 문서는 이 기기의 암호화 금고를 열면 미리보기와 출력이 가능합니다.
                        <br />
                        설정에서 금고를 먼저 열어 주세요.
                    </p>
                    <div className="mt-4 flex flex-col gap-2">
                        <button
                            type="button"
                            onClick={() => onOpenSettings && onOpenSettings('vault')}
                            className="jn-btn jn-btn-primary w-full"
                        >
                            설정에서 금고 열기
                        </button>
                        <button type="button" onClick={handleBlankRoster} className="jn-btn w-full">
                            빈 양식 다운
                        </button>
                    </div>
                </div>
            );
        }
        return <RosterPages roster={normalizedRoster} />;
    };

    // 인쇄 전용 포털 — 화면에서는 숨고 인쇄에서만 A4로 그려진다
    const printPortal =
        typeof document !== 'undefined'
            ? createPortal(
                  <div className="print-portal" data-print-portal data-print-tab={tab}>
                      {tab === 'report' && (
                          <>
                              <ReportPages model={model} />
                              <PlanPage model={model} signatureSrc={signatureSrc} customSize={customSize} />
                          </>
                      )}
                      {tab === 'photos' && <PhotosPages entries={photoEntries} />}
                      {tab === 'roster' && !rosterLocked && <RosterPages roster={normalizedRoster} />}
                  </div>,
                  document.body
              )
            : null;

    const tabNote =
        tab === 'photos'
            ? photoEntries.length > 0
                ? `총 ${photoEntries.length}장 · ${Math.ceil(photoEntries.length / 2)}쪽`
                : ''
            : tab === 'report'
              ? `${model.monthGroups.reduce((sum, g) => sum + g.rows.length, 0)}건의 강습 · ${model.year}년`
              : '';

    return (
        <>
            <div
                className="fixed inset-0 z-[80] flex items-stretch sm:items-center justify-center bg-[#101B2A]/45 backdrop-blur-md sm:p-4"
                data-preview-overlay
                onClick={onClose}
            >
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="미리보기"
                    data-preview-modal
                    onClick={(e) => e.stopPropagation()}
                    className="relative w-full sm:max-w-6xl h-[100dvh] sm:h-[94dvh] flex flex-col overflow-hidden bg-[#F8F4EE] sm:rounded-[28px] border border-white/70 shadow-2xl animate-fade-in"
                >
                    {/* 머리글 */}
                    <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-3.5 pb-2.5 sm:pt-4 sm:pb-3 border-b border-white/70 shrink-0">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="h-9 w-9 rounded-xl bg-[#1E3552] text-white shadow-glass-sm flex items-center justify-center shrink-0">
                                <FileDown size={17} />
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-[17px] font-bold text-[#1C2B3A] leading-tight tracking-tight">
                                    미리보기
                                </h2>
                                <p className="text-[11.5px] font-medium text-[#68798A] truncate">
                                    {organizationName ? `${organizationName} · ` : ''}
                                    {model.year}년 전수교육 보고서
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="미리보기 닫기"
                            data-preview-close
                            className="p-2 rounded-full text-[#68798A] hover:bg-white hover:text-[#1C2B3A] transition-colors shrink-0"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    {/* 3초 자동 점검 바 — 모바일은 칩이 잘리지 않게 줄바꿈, PC는 한 줄 가로 스크롤 */}
                    <div
                        data-preview-checkbar
                        data-check-phase={checkPhase}
                        className="flex flex-wrap items-center gap-1.5 sm:gap-2 sm:flex-nowrap px-3 sm:px-6 py-2 sm:py-2.5 border-b border-white/70 bg-white/40 shrink-0 sm:overflow-x-auto custom-scrollbar"
                    >
                        {checkPhase === 'checking' ? (
                            <span
                                data-check-running
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#1E3552]/[0.06] border border-[#1E3552]/10 px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11.5px] sm:text-[12px] font-semibold text-[#2E6768] whitespace-nowrap"
                            >
                                <Loader2 size={13} className="animate-spin" />
                                자동 점검 중… 잠시만 기다려 주세요
                            </span>
                        ) : (
                            <>
                                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold tracking-wide text-[#7A8B9B] shrink-0 sm:mr-0.5">
                                    <Check size={13} className="text-[#2E6768]" />
                                    자동 점검
                                </span>
                                {missingPhotoLectures.length > 0 ? (
                                    <CheckChip
                                        tone="warn"
                                        data-check-missing-photos
                                        icon={<ImageOff size={13} />}
                                        onClick={() => onEditLecture && onEditLecture(missingPhotoLectures[0])}
                                        title={`${missingPhotoLectures[0].date} ${missingPhotoLectures[0].location || ''}`}
                                    >
                                        사진 없는 일정 {missingPhotoLectures.length}건
                                    </CheckChip>
                                ) : (
                                    <CheckChip tone="ok" icon={<Check size={13} />}>
                                        사진 없는 일정 없음
                                    </CheckChip>
                                )}
                                {missingAttendeeLectures.length > 0 ? (
                                    <CheckChip
                                        tone="warn"
                                        data-check-missing-attendees
                                        icon={<UserX size={13} />}
                                        onClick={() => onEditLecture && onEditLecture(missingAttendeeLectures[0])}
                                        title={`${missingAttendeeLectures[0].date} ${missingAttendeeLectures[0].location || ''}`}
                                    >
                                        참석자 빠진 일정 {missingAttendeeLectures.length}건
                                    </CheckChip>
                                ) : (
                                    <CheckChip tone="ok" icon={<Check size={13} />}>
                                        참석자 빠진 일정 없음
                                    </CheckChip>
                                )}
                                <CheckChip
                                    tone="ok"
                                    data-check-settings
                                    icon={<CalendarClock size={13} />}
                                    onClick={() => onOpenSettings && onOpenSettings('submission')}
                                    title="설정에서 제출일·서명을 바꿉니다"
                                >
                                    제출일 {submissionLabel} · 서명 {signatureLabel}
                                </CheckChip>
                            </>
                        )}
                    </div>

                    {/* 탭 + 출력 버튼 — 모바일은 탭 한 줄 + 버튼 3개 한 줄 균등 배치 */}
                    <div className="flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-2.5 lg:justify-between px-3 sm:px-6 py-2.5 sm:py-3 border-b border-white/70 shrink-0">
                        <div
                            role="tablist"
                            aria-label="미리보기 문서"
                            className="flex w-full lg:w-auto items-center gap-1 p-1 rounded-2xl bg-[#1E3552]/[0.06] border border-white/70"
                        >
                            {TABS.map((t) => (
                                <button
                                    key={t.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={tab === t.key}
                                    data-preview-tab={t.key}
                                    onClick={() => {
                                        setTab(t.key);
                                        setRosterPrompt(false);
                                        setMoreOpen(false);
                                        if (bodyScrollRef.current) bodyScrollRef.current.scrollTop = 0;
                                    }}
                                    className={`flex-1 lg:flex-none rounded-xl px-2 sm:px-4 py-2 text-[12.5px] sm:text-[13px] font-bold whitespace-nowrap transition-all ${
                                        tab === t.key
                                            ? 'bg-white text-[#1E3552] shadow-[0_2px_8px_rgba(30,53,82,0.14)] ring-1 ring-[#C9A45C]/50'
                                            : 'text-[#68798A] hover:text-[#1E3552]'
                                    }`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2 w-full lg:w-auto">
                            <button
                                type="button"
                                data-preview-hwpx
                                onClick={handleHwpx}
                                disabled={!!exporting}
                                className="jn-btn jn-btn-primary flex-1 lg:flex-none min-w-0 !px-2.5 sm:!px-3.5 !py-2.5 !text-[12.5px] sm:!text-[13px] disabled:opacity-60"
                            >
                                {exporting && (exporting === tab || tab === 'roster') ? (
                                    <Loader2 size={14} className="animate-spin" />
                                ) : (
                                    <FileDown size={14} />
                                )}
                                {hwpxLabel}
                            </button>
                            <button
                                type="button"
                                data-preview-pdf
                                onClick={handlePrint}
                                className="jn-btn flex-1 lg:flex-none min-w-0 !px-2.5 sm:!px-3.5 !py-2.5 !text-[12.5px] sm:!text-[13px]"
                            >
                                <Printer size={14} />
                                PDF 저장
                            </button>
                            <div className="relative flex-1 lg:flex-none min-w-0">
                                <button
                                    type="button"
                                    data-preview-more
                                    aria-expanded={moreOpen}
                                    onClick={() => setMoreOpen((v) => !v)}
                                    className="jn-btn jn-btn-soft w-full !px-2 sm:!px-3 !py-2.5 !text-[12.5px] sm:!text-[13px]"
                                >
                                    더보기
                                    <ChevronDown size={14} className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
                                </button>
                                {moreOpen && (
                                    <div
                                        data-preview-more-menu
                                        className="absolute right-0 mt-1.5 z-20 w-52 rounded-2xl border border-white/90 bg-white/95 backdrop-blur-xl p-2 shadow-glass animate-fade-in"
                                    >
                                        <button
                                            type="button"
                                            data-preview-word
                                            onClick={handleWord}
                                            disabled={!!exporting}
                                            className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-[12.5px] font-semibold text-[#1E3552] hover:bg-[#1E3552]/[0.06] transition-colors disabled:opacity-60"
                                        >
                                            <FileText size={14} />
                                            {exporting === 'word' ? '생성 중...' : '워드 다운'}
                                        </button>
                                        <p className="px-2.5 pt-1 pb-1 text-[10.5px] leading-relaxed text-[#8393A2]">
                                            기존 워드 출력은 여기 보조 메뉴로 옮겼습니다.
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* 본문 — A4 페이지 */}
                    <div
                        ref={bodyScrollRef}
                        className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-2.5 sm:px-6 py-4 sm:py-5 bg-[#EEE9E1]/60"
                    >
                        {tabNote && (
                            <p className="mb-3 text-center text-[11.5px] font-medium text-[#7A8B9B]">{tabNote}</p>
                        )}
                        {rosterPrompt && (
                            <div
                                data-preview-roster-prompt
                                role="status"
                                className="mx-auto mb-4 max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800"
                            >
                                <p className="font-semibold leading-relaxed">
                                    금고가 잠겨 있어요. 명단을 출력하려면 설정에서 금고를 먼저 열어 주세요.
                                </p>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => onOpenSettings && onOpenSettings('vault')}
                                        className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-3 py-2"
                                    >
                                        설정에서 금고 열기
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleBlankRoster}
                                        className="rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-amber-700 text-xs font-semibold px-3 py-2"
                                    >
                                        빈 양식 다운
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRosterPrompt(false)}
                                        className="rounded-xl px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-100"
                                    >
                                        닫기
                                    </button>
                                </div>
                            </div>
                        )}
                        <div ref={pagesWrapRef} className="mx-auto w-full max-w-[794px]">
                            <div
                                data-preview-pages
                                className="flex flex-col gap-5"
                                style={{ zoom: previewScale }}
                            >
                                {renderPages()}
                            </div>
                        </div>
                    </div>

                    {/* 담당자 이메일 — 1차: mailto 안내 (서버 자동 발송은 2차 예정) */}
                    <div data-preview-emailbar className="px-4 sm:px-6 py-2.5 sm:py-3 border-t border-white/70 bg-white/50 shrink-0">
                        <div className="flex items-center justify-between gap-2 sm:gap-3">
                            <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-[#3d5b5d]">
                                <Mail size={14} className="shrink-0 text-[#A8362B]" />
                                <span className="truncate">담당자 이메일 바로 보내기</span>
                            </div>
                            {contactEmail ? (
                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
                                    <span className="hidden sm:inline text-[12px] font-medium text-[#5C6F82] truncate max-w-[220px]">
                                        {contactEmail}
                                    </span>
                                    <a
                                        href={mailtoHref}
                                        data-preview-mailto
                                        className="jn-btn jn-btn-soft !px-2.5 sm:!px-3 !py-1.5 sm:!py-2 !text-[11.5px] sm:!text-[12px]"
                                    >
                                        메일 앱으로 열기
                                    </a>
                                    <button
                                        type="button"
                                        data-preview-copy-email
                                        onClick={copyEmail}
                                        className="jn-btn !px-2.5 sm:!px-3 !py-1.5 sm:!py-2 !text-[11.5px] sm:!text-[12px]"
                                    >
                                        {copied ? <Check size={13} /> : <Copy size={13} />}
                                        {copied ? '복사됨' : '주소 복사'}
                                    </button>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    data-preview-open-contact
                                    onClick={() => onOpenSettings && onOpenSettings('contact')}
                                    className="jn-btn shrink-0 !px-2.5 sm:!px-3 !py-1.5 sm:!py-2 !text-[11.5px] sm:!text-[12px]"
                                >
                                    <SettingsIcon size={13} />
                                    설정에서 이메일 입력
                                </button>
                            )}
                        </div>
                        {contactEmail ? (
                            <>
                                <p className="mt-1 text-[11px] font-medium text-[#5C6F82] break-all sm:hidden">{contactEmail}</p>
                                <p className="mt-1 text-[10.5px] leading-snug text-[#8393A2]">
                                    메일 앱에 제목·본문이 채워집니다. 만든 파일은 메일 앱에서 직접 첨부해 주세요.
                                    <span className="hidden sm:inline"> (서버 자동 발송은 2차 예정)</span>
                                </p>
                            </>
                        ) : (
                            <p className="mt-1 text-[10.5px] leading-snug text-[#7A8B9B]">
                                설정에서 담당자 이메일을 입력하면 메일 앱으로 열 수 있어요. 서버 자동 발송은 2차 예정입니다.
                            </p>
                        )}
                    </div>
                </div>
            </div>
            {printPortal}
        </>
    );
};

// 인쇄 포털에서만 쓰는 아이콘 참조 유지 방지용으로 Eye 는 더보기 힌트에 사용하지 않는다 — 제거
export default ReportPreviewModal;
