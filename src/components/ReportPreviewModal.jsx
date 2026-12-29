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
    Pencil,
    ImagePlus,
    Camera,
    RefreshCw,
    UserPlus,
    CalendarPlus,
    Plus,
    Trash2,
    Search,
    Sparkles,
} from 'lucide-react';
import { useLecture } from '../context/useLecture';
import {
    downloadHwpxFile,
    downloadPhotosHwpxFile,
    downloadRosterHwpxFile,
    getPlanLayoutModel,
    getReportYear,
    HWPX_HU_PER_PX,
} from '../utils/hwpxGenerator';
import { downloadWordFile } from '../utils/wordGenerator';
import {
    DEFAULT_PLAN_TEXT,
    createSpecialEvent,
    formatPlanPeriod,
    normalizeReportSettings,
    parseCommonPlanSections,
    resolvePlanSettings,
    resolveSubmissionDate,
    resolveOrganizationName,
} from '../utils/reportSettings';
import {
    BANK_NAMES,
    CHANGE_TYPES,
    MEMBER_ROLES,
    createChange,
    createMember,
    emptyRoster,
    normalizeRoster,
} from '../utils/rosterStorage';
import { INSTRUCTORS, getRoleForDate, getRoleGroupsForDate, isInstructor } from '../utils/studentRoles';
import {
    attendeeListOf,
    formatKoreanDate,
    formatSpacedName,
    lecturePhotoCaption,
} from '../utils/reportHelpers';
import {
    buildPhotoSheetEntries,
    DEFAULT_SKIP_EMPTY_PHOTOS,
    emptyPhotoCaption,
    EMPTY_PHOTO_LABEL,
    formatPhotoSheetDate,
} from '../utils/photoSheetEntries';
import { resolveSignatureSrc } from '../utils/signatureProcessor';
import { compressImage } from '../utils/imageCompress';
import {
    HERITAGE_PHOTO_MAX_SIZE,
    asTypedFile,
    dragHasFiles,
    isHeritageImageFile,
} from '../utils/heritagePhotos';
import {
    buildAutoCaptionForName,
    buildCalendarProposal,
    dateSourceLabel,
    isCalendarDateMissing,
} from '../utils/heritagePhotoIntake';
import SignatureSettingsSection from './SignatureSettingsSection';
import PostcodeSearchModal from './PostcodeSearchModal';
import {
    FACE_MODEL_LOAD_ERROR,
    detectLargestFace,
    listFaceProfiles,
    loadFaceModels,
    matchFaceDescriptor,
} from '../utils/faceTools';

// A4(210×297mm)을 96dpi CSS 픽셀로 — 794×1123px. 인쇄에서도 같은 px 이 그대로 A4 가 된다.
const A4_W = 794;
const A4_H = 1123;
const A4_PAD_X = 113; // 30mm 좌우 여백
const A4_PAD_TOP = 76;
const A4_PAD_BOTTOM = 57;

// 2부 계획서 서명 상자는 hwpxGenerator.getPlanLayoutModel 이 준다(실제 .hwpx 와 같은 좌표 46301 / 12310).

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
            lecture,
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

// ───────────────────── 인라인 참석 명단 편집기 ─────────────────────

const parseCustomNames = (text) =>
    String(text || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

// 문서 작성 화면 안에서 바로 쓰는 참석 명단 편집 — 추가·제거·토글 후 「저장」을 누르면
// 그 강의 데이터(attendees·customAttendees)를 고쳐 문서 표와 한글·PDF 출력에 그대로 반영된다.
const AttendeeEditor = ({ lecture, roleLists, saving = false, error = '', onClose, onSave }) => {
    // 이 일정 날짜에 유효한 역할 묶음 — 2026년 일정이면 김영미·윤혜림이 전수장학생, 2027년 일정이면 전수자
    const groups = useMemo(() => {
        const lists = getRoleGroupsForDate(lecture.date, roleLists);
        return [
            { key: 'instructor', label: '강사', names: INSTRUCTORS.map((i) => i.name) },
            { key: 'scholarship', label: '전수장학생', names: lists.scholarship },
            { key: 'graduate', label: '이수자', names: lists.graduate },
            { key: 'transfer', label: '전수자', names: lists.transfer },
        ];
    }, [lecture.date, roleLists]);
    const fixedNames = useMemo(() => groups.flatMap((g) => g.names), [groups]);
    // 저장 값에 고정 목록에 없는 이름이 있으면(예전 데이터·다른 기기에서 역할이 바뀐 경우) 잃지 않도록 추가 명단으로 옮긴다
    const [selected, setSelected] = useState(() => new Set(lecture.attendees || []));
    const [custom, setCustom] = useState(() => [
        ...new Set([
            ...parseCustomNames(lecture.customAttendees),
            ...(lecture.attendees || []).filter((n) => !fixedNames.includes(n)),
        ]),
    ]);
    const [addInput, setAddInput] = useState('');

    const toggle = (name) =>
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(name)) next.delete(name);
            else next.add(name);
            return next;
        });

    const addCustom = () => {
        const names = [...new Set(parseCustomNames(addInput))];
        if (names.length === 0) return;
        setSelected((prev) => {
            const next = new Set(prev);
            names.forEach((n) => {
                if (fixedNames.includes(n)) next.add(n);
            });
            return next;
        });
        setCustom((prev) => [...new Set([...prev, ...names.filter((n) => !fixedNames.includes(n))])]);
        setAddInput('');
    };

    const removeCustom = (name) => setCustom((prev) => prev.filter((n) => n !== name));

    const handleSave = () => {
        // 저장 형식은 기존과 같게: 강사 → 장수장학생 → 이수자 → 전수자 순서 + 추가 참석자(쉼표 구분)
        const attendees = fixedNames.filter((n) => selected.has(n));
        onSave({ attendees, customAttendees: custom.join(', ') });
    };

    const title = `${String(lecture.date || '').slice(5, 10)} ${lecture.location || ''}`.trim();

    return (
        <div
            data-attendee-editor={lecture.id}
            className="space-y-2.5 p-3 text-left"
            style={{ fontFamily: "'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', sans-serif" }}
        >
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#1E3552] text-white shrink-0">
                        <UserPlus size={13} />
                    </span>
                    <div className="min-w-0">
                        <p className="text-[12px] font-bold text-[#1C2B3A] leading-tight">참석 명단 편집</p>
                        <p className="text-[10.5px] font-medium text-[#68798A] truncate">{title}</p>
                    </div>
                </div>
                <button
                    type="button"
                    data-attendee-editor-close
                    aria-label="참석 명단 편집 닫기"
                    onClick={onClose}
                    className="p-1 rounded-full text-[#68798A] hover:bg-white hover:text-[#1C2B3A] transition-colors shrink-0"
                >
                    <X size={16} />
                </button>
            </div>

            <div className="space-y-1.5">
                {groups.map((group) => (
                    <div key={group.key} data-editor-group={group.key} className="flex items-start gap-1.5">
                        <span className="w-[52px] shrink-0 pt-1 text-[10px] font-semibold text-[#68798A]">
                            {group.label}
                        </span>
                        <div className="flex flex-wrap gap-1 min-w-0">
                            {group.names.map((name) => {
                                const on = selected.has(name);
                                return (
                                    <button
                                        key={name}
                                        type="button"
                                        data-editor-attendee={name}
                                        aria-pressed={on}
                                        onClick={() => toggle(name)}
                                        className={`inline-flex items-center gap-0.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-all active:scale-95 ${
                                            on
                                                ? 'bg-[#1E3552] border-[#1E3552] text-white shadow-sm'
                                                : 'bg-white border-[#1E3552]/15 text-[#5C6F82] hover:border-[#1E3552]/35 hover:text-[#1E3552]'
                                        }`}
                                    >
                                        {on && <Check size={10} strokeWidth={2.6} />}
                                        {name}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ))}
                {custom.length > 0 && (
                    <div className="flex items-start gap-1.5" data-editor-group="custom">
                        <span className="w-[52px] shrink-0 pt-1 text-[10px] font-semibold text-[#68798A]">
                            추가
                        </span>
                        <div className="flex flex-wrap gap-1 min-w-0">
                            {custom.map((name) => (
                                <span
                                    key={name}
                                    data-editor-custom-attendee={name}
                                    className="inline-flex items-center gap-0.5 rounded-lg border border-[#2E6768]/30 bg-[#2E6768]/[0.08] px-2 py-1 text-[11px] font-semibold text-[#2E6768]"
                                >
                                    {name}
                                    <button
                                        type="button"
                                        data-editor-remove-attendee={name}
                                        aria-label={`${name} 제거`}
                                        onClick={() => removeCustom(name)}
                                        className="ml-0.5 rounded p-0.5 hover:bg-white/70"
                                    >
                                        <X size={11} />
                                    </button>
                                </span>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            <div className="flex gap-1.5">
                <input
                    type="text"
                    data-editor-attendee-input
                    placeholder="이름 추가 (쉼표로 구분)"
                    value={addInput}
                    onChange={(e) => setAddInput(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        e.preventDefault();
                        if (!e.nativeEvent.isComposing) addCustom();
                    }}
                    className="flex-1 min-w-0 rounded-lg border border-[#1E3552]/15 bg-white px-2.5 py-1.5 text-[11.5px] text-[#1C2B3A] focus:outline-none focus:ring-2 focus:ring-[#1E3552]/20"
                />
                <button
                    type="button"
                    data-editor-attendee-add
                    onClick={addCustom}
                    className="shrink-0 rounded-lg bg-[#1E3552] hover:bg-[#16283E] px-3 py-1.5 text-[11px] font-bold text-white transition-colors active:scale-95"
                >
                    + 추가
                </button>
            </div>

            {error && (
                <p role="alert" className="text-[11px] font-semibold text-rose-600">
                    {error}
                </p>
            )}

            <div className="flex items-center justify-end gap-1.5">
                <button
                    type="button"
                    data-attendee-editor-cancel
                    onClick={onClose}
                    disabled={saving}
                    className="rounded-lg px-3 py-1.5 text-[11.5px] font-semibold text-[#68798A] hover:bg-white transition-colors disabled:opacity-50"
                >
                    취소
                </button>
                <button
                    type="button"
                    data-attendee-editor-save
                    onClick={handleSave}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#A8362B] hover:bg-[#8E2C22] px-3.5 py-1.5 text-[11.5px] font-bold text-white transition-colors active:scale-95 disabled:opacity-60"
                >
                    {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                    {saving ? '저장 중…' : '저장'}
                </button>
            </div>
        </div>
    );
};

// ───────────────────── 1부 실적 보고서 페이지 ─────────────────────

const ReportHeaderTable = ({ rows, showMonthColumn, editor = null, editingLectureId = null }) => {
    // 인라인 참석 명단 편집 — 지금 고치는 일정이 이 쪽에 있으면 표 아래(같은 표 안)에 편집 칸을 붙인다.
    // (월 칸 rowSpan 받침이 있는 첫 줄이 아니라 마지막 줄 뒤라 병합 칸이 그대로 유지된다)
    const editingRow =
        editor && editingLectureId ? rows.find((row) => row.id === editingLectureId) || null : null;
    return (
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
                {rows.map((row, idx) => {
                    const isEditing = !!editingLectureId && row.id === editingLectureId;
                    return (
                        <tr key={`${row.id}-${idx}`} data-report-row={row.id} data-row-editing={isEditing ? 'true' : undefined}>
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
                            <td
                                data-report-attendees={row.id}
                                style={{
                                    fontSize: REPORT_FONT,
                                    background: isEditing && editor ? 'rgba(30,53,82,0.07)' : undefined,
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                                        {row.attendeesString || (editor ? '참석자 없음' : '')}
                                    </span>
                                    {editor && row.lecture && (
                                        <button
                                            type="button"
                                            data-row-edit-attendees={row.id}
                                            title="이 일정의 참석 명단 고치기"
                                            aria-label={`${row.dateStr} 참석 명단 편집`}
                                            aria-expanded={isEditing}
                                            onClick={() =>
                                                editor.onStart(isEditing ? null : row.lecture)
                                            }
                                            className="no-print shrink-0 inline-flex items-center justify-center rounded-md border border-[#1E3552]/20 bg-white text-[#1E3552] hover:bg-[#EEF2F7] transition-colors"
                                            style={{ width: 19, height: 19, padding: 0 }}
                                        >
                                            <Pencil size={11} />
                                        </button>
                                    )}
                                </div>
                            </td>
                            <td style={{ textAlign: 'center', fontSize: REPORT_FONT }}>{row.categoryStr}</td>
                        </tr>
                    );
                })}
                {editingRow && (
                    <tr data-attendee-editor-row>
                        <td
                            colSpan={7}
                            style={{ padding: 0, border: '1px solid #2c3436', background: '#F8F4EE' }}
                        >
                            <AttendeeEditor
                                lecture={editingRow.lecture}
                                roleLists={editor.roleLists}
                                saving={editor.saving}
                                error={editor.error}
                                onClose={editor.onClose}
                                onSave={(payload) => editor.onSave(editingRow.lecture, payload)}
                            />
                        </td>
                    </tr>
                )}
            </tbody>
        </table>
    );
};

const ReportPages = ({ model, editor = null }) => {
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

                        <ReportHeaderTable
                            rows={page.rows}
                            showMonthColumn
                            editor={editor}
                            editingLectureId={editor ? editor.editingId : null}
                        />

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
// 실제 .hwpx(hwpxGenerator.js)와 **같은 레이아웃 모델**(getPlanLayoutModel)을 그대로 쓰고,
// HWPUNIT(1/7200in)을 96dpi px 로 바꿔(1 hu = 1/75 px) 그린다. → .hwpx 와 1:1 일치:
//   · 표 전체 외곽 테두리 0.5mm 검정(#000000), 안쪽 선 0.12mm 회색(#787878)
//   · 글자 크기 — 제목 16pt 굵게 · 머리글 11pt · 본문/월 10pt(자간 -3%) ·
//     「한 자 이 (서명)」 14pt 우측 정렬 · 하단 조례 문구 11pt · 날짜 9pt · 「대전광역시장 귀하」 13pt
//   · 서명 그림 — 종이 절대 좌표 horzOffset 46301 · vertOffset 12310, 크기 6891×3768 hu
//     (글자보다 위에 그려 글자 뒤에 깔린다 — .hwpx 의 BEHIND_TEXT)
//   · 줄바꿈·행 높이 — .hwpx 에 저장된 줄바꿈(getLineStarts)과 같은 줄을 그대로 그린다.
const HU_TO_PX = 1 / HWPX_HU_PER_PX;
const huPx = (hu) => hu * HU_TO_PX;
// 표 외곽 0.5mm(1.89px) — 브라우저는 화면(dpr 1)에서 테두리 두께를 정수 px 로 그려서 0.5mm 가 1px 로 깎인다.
// 그래서 화면에서도 .hwpx 와 똑같이 두껍게 보이도록 2px 검정으로 그린다(인쇄는 2px 그대로).
const PLAN_OUTER_LINE = '2px solid #000000';
const PLAN_OUTER_INSET = 1; // 선 두께의 절반 → 선 중심이 표 경계에 온다
const PLAN_INNER_LINE = '0.12mm solid #787878';
const PLAN_FONT_FAMILY = "'Malgun Gothic', '맑은 고딕', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";

// 타임라인 「항목」 칸 글씨를 .hwpx 와 **같은 자리에서** 줄바꿈한다.
//   .hwpx(hwpxGenerator 의 getLineStarts)는 글자 폭을 보수적으로 계산해 줄을 나눈 뒤 그 자리에 줄바꿈을 박아 둔다.
//   (한글·CJK 1000 hu · 공백 350 hu · 그 외 560 hu, fontScale 로 나눈 안쪽 폭 안에서)
//   미리보기는 브라우저 글꼴 폭으로 자연 줄바꿈을 하면 실제 글꼴이 계산값보다 좁아 한 글자씩 더 들어가
//   .hwpx 와 다른 곳에서 끊기므로, 같은 규칙으로 나눈 줄을 그대로 그린다.
const planCharWidth = (ch) => {
    if (ch === ' ') return 350;
    const code = ch.codePointAt(0);
    const wide =
        (code >= 0x1100 && code <= 0x11ff) || // 한글 자모
        (code >= 0x2e80 && code <= 0xd7ff) || // CJK · 한글 음절
        (code >= 0xf900 && code <= 0xfaff) ||
        (code >= 0xff00 && code <= 0xff60);
    return wide ? 1000 : 560;
};
const wrapPlanCellLines = (text, width, marginX, fontScale = 1) => {
    const s = String(text ?? '');
    if (!s) return [''];
    const innerWidth = Math.max(1, (width - marginX * 2) / (fontScale || 1));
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
        const w = planCharWidth(ch);
        if (lineWidth + w > innerWidth && lineWidth > 0) {
            starts.push(offset);
            lineWidth = 0;
        }
        lineWidth += w;
        offset += ch.length;
    }
    return starts.map((from, i) => s.slice(from, i + 1 < starts.length ? starts[i + 1] : s.length).replace(/\n$/, ''));
};

// 계획서 글자 한 벌 — { vertsize, lineHeight(HWPUNIT), align }
const planType = ({ vertsize, lineHeight, align, letterSpacing = 0 }) => ({
    fontSize: huPx(vertsize),
    lineHeight: `${huPx(lineHeight)}px`,
    textAlign: align,
    fontWeight: 400,
    color: '#000000',
    letterSpacing: letterSpacing ? `${letterSpacing / 100}em` : undefined,
});

const PlanLine = ({ text, style, insetLeft = 0, insetRight = 0 }) => (
    <div
        style={{
            ...style,
            display: 'block',
            whiteSpace: 'pre',
            paddingLeft: huPx(insetLeft),
            paddingRight: huPx(insetRight),
        }}
    >
        {text || '\u00a0'}
    </div>
);

// 1안 블록 색 — hwpxGenerator.PLAN_BLOCK_FILLS 와 같은 값(구역 띠 · 머리글 · 라벨 · 타임라인 상시/특별 음영)
const PLAN_PREVIEW_COLORS = {
    band: '#EDF2F6',
    header: '#F2F2F2',
    label: '#F7F3EC',
    common: '#DCE5EE',
    special: '#B4C6D8',
};
const PLAN_BAND_LINE = huPx(1560); // 띠 글자 12pt · 130%
const PLAN_BAND_FONT = huPx(1200);
const PLAN_BAND_PAD_Y = 280; // 띠 위·아래 여백 (PLAN_BAND_MARGIN_Y)

// 블록 상자 하나 — 종이 절대 좌표(left/top, hu)에 놓고 바깥 0.5 mm 검정 테두리를 덮어 그린다
const PlanBlock = ({ left, top, width, height, block, children }) => (
    <div
        data-plan-block={block}
        style={{
            position: 'absolute',
            left: huPx(left),
            top: huPx(top),
            width: huPx(width),
            height: huPx(height),
            boxSizing: 'border-box',
            zIndex: 1,
        }}
    >
        {children}
        <div
            aria-hidden="true"
            data-plan-border={block}
            style={{
                position: 'absolute',
                inset: -PLAN_OUTER_INSET,
                border: PLAN_OUTER_LINE,
                boxSizing: 'border-box',
                pointerEvents: 'none',
                zIndex: 2,
            }}
        />
    </div>
);

const PlanPage = ({ model, signatureSrc, customSize, onEditSignature = null, pageNumber = null }) => {
    const layout = useMemo(
        () =>
            getPlanLayoutModel(model.plan, {
                planYear: model.nextYear,
                reportDate: model.reportDate,
                heritageTitle: model.heritageTitle,
            }),
        [model]
    );
    const { page, body, title, table, info, overview, timeline, special, submit, signature } = layout;

    // 서명 상자 — 기본 서명은 원본 수치 그대로, 설정에서 올린 서명은 같은 상자 안에 비율을 지켜 가운데
    // (hwpxGenerator.computeCustomSignatureGeometry 와 같은 계산)
    let sig = { left: signature.horzOffset, top: signature.vertOffset, width: signature.width, height: signature.height };
    if (customSize && customSize.width && customSize.height) {
        const fit = Math.min(signature.width / customSize.width, signature.height / customSize.height);
        const w = Math.max(1, Math.round(customSize.width * fit));
        const h = Math.max(1, Math.round(customSize.height * fit));
        sig = {
            left: Math.round(signature.horzOffset + signature.width / 2 - w / 2),
            top: Math.round(signature.vertOffset + signature.height / 2 - h / 2),
            width: w,
            height: h,
        };
    }

    const titleStyle = planType(title);
    const head11 = planType(info.header);
    const owner10 = planType(info.owner);
    const sign14 = planType(info.sign);
    const lineBottom = PLAN_INNER_LINE;

    // 표 칸 하나의 공통 모양 — 안쪽 여백(cellMargin)을 .hwpx 와 같은 hu 로 주고, 안쪽 선은 오른쪽·아래에만
    const cellStyle = ({ bg = null, borderRight = true, borderBottom = true, padX = 0, padY = 0, extra = null }) => ({
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        minWidth: 0,
        boxSizing: 'border-box',
        padding: `${huPx(padY)}px ${huPx(padX)}px`,
        borderRight: borderRight ? lineBottom : 'none',
        borderBottom: borderBottom ? lineBottom : 'none',
        background: bg || undefined,
        ...extra,
    });

    const halfPara = (indent) => ({ left: indent / 2, right: indent / 2 });
    const paraHalf = halfPara(layout.insets.para);

    const bandCell = (block, span) => {
        const b = block === 'overview' ? overview : block === 'timeline' ? timeline : special;
        return (
            <div
                data-plan-band={block}
                style={{
                    gridColumn: `1 / span ${span}`,
                    gridRow: 1,
                    ...cellStyle({
                        bg: PLAN_PREVIEW_COLORS.band,
                        borderRight: false,
                        padX: b.marginX + 300,
                        padY: PLAN_BAND_PAD_Y,
                    }),
                }}
            >
                <div
                    style={{
                        fontSize: PLAN_BAND_FONT,
                        lineHeight: `${PLAN_BAND_LINE}px`,
                        fontWeight: 700,
                        color: '#000000',
                        textAlign: 'left',
                        whiteSpace: 'pre',
                    }}
                >
                    {b.bandTitle}
                </div>
            </div>
        );
    };

    const tlBase = {
        fontSize: huPx(timeline.vertsize),
        lineHeight: `${huPx(timeline.lineHeight)}px`,
        whiteSpace: 'pre',
    };
    const tlHeadStyle = (lastCol) =>
        cellStyle({
            bg: PLAN_PREVIEW_COLORS.header,
            borderRight: !lastCol,
            padX: timeline.marginX,
            padY: timeline.headMarginY,
            extra: { ...tlBase, fontWeight: 700, textAlign: 'center', alignItems: 'center' },
        });
    const tlDataStyle = ({ bg = null, borderRight = true, borderBottom = true, align = 'center', bold = false }) =>
        cellStyle({
            bg,
            borderRight,
            borderBottom,
            padX: timeline.marginX,
            padY: timeline.marginY,
            extra: { ...tlBase, textAlign: align, alignItems: align === 'center' ? 'center' : 'flex-start', fontWeight: bold ? 700 : 400 },
        });

    return (
        <A4Page pageKey="plan-1" style={{ padding: 0, fontFamily: PLAN_FONT_FAMILY, color: '#000000' }}>
            {/* 서명 그림 — .hwpx 의 <hp:pic> (종이 절대 좌표 · 글 뒤로 BEHIND_TEXT) */}
            {signatureSrc && (
                <img
                    src={signatureSrc}
                    alt=""
                    aria-hidden="true"
                    draggable="false"
                    data-plan-signature
                    style={{
                        position: 'absolute',
                        left: huPx(sig.left),
                        top: huPx(sig.top),
                        width: huPx(sig.width),
                        height: huPx(sig.height),
                        objectFit: 'fill',
                        zIndex: 0,
                        pointerEvents: 'none',
                        userSelect: 'none',
                    }}
                />
            )}

            {/* 제목 — 16pt 굵게 가운데, 본문 시작(위 여백 + 머리말 영역)에서 */}
            <div
                data-plan-title
                style={{
                    position: 'absolute',
                    left: huPx(body.left),
                    top: huPx(body.top),
                    width: huPx(body.width),
                    ...titleStyle,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    margin: 0,
                }}
            >
                {title.text}
            </div>

            {/* ── 정보 머리글 상자 — 원래 5열·수치 그대로(서명 글자 뒤에 그림) ── */}
            <PlanBlock left={table.left} top={table.top} width={table.width} height={table.height} block="header">
                <div
                    data-plan-table
                    style={{
                        display: 'grid',
                        height: '100%',
                        gridTemplateColumns: table.colWidths.map((w) => `${huPx(w)}px`).join(' '),
                        gridTemplateRows: `${huPx(table.infoHeight)}px`,
                    }}
                >
                    <div style={cellStyle({ padX: 141, padY: 141, extra: { gridColumn: '1 / span 2' } })}>
                        {info.header.lines.map((line, i) => (
                            <PlanLine key={i} text={line} style={head11} insetLeft={paraHalf.left} insetRight={paraHalf.right} />
                        ))}
                    </div>
                    <div style={cellStyle({ padX: 141, padY: 141, extra: { gridColumn: 3 } })}>
                        <PlanLine text={info.heritage.text} style={head11} insetLeft={paraHalf.left} insetRight={paraHalf.right} />
                    </div>
                    <div style={cellStyle({ padX: 141, padY: 141, extra: { gridColumn: 4 } })}>
                        {info.owner.lines.map((line, i) => (
                            <PlanLine key={i} text={line} style={owner10} insetLeft={paraHalf.left} insetRight={paraHalf.right} />
                        ))}
                    </div>
                    <div
                        data-plan-sign-cell
                        style={cellStyle({
                            padX: 141,
                            padY: 141,
                            borderRight: false,
                            extra: { gridColumn: 5, position: 'relative', overflow: 'visible', zIndex: 1 },
                        })}
                    >
                        {info.sign.lines.map((line, i) => (
                            <div
                                key={i}
                                style={{
                                    ...sign14,
                                    whiteSpace: 'pre',
                                    paddingLeft: huPx(paraHalf.left),
                                    paddingRight: huPx(paraHalf.right),
                                }}
                            >
                                <span data-plan-sign-text>{line}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </PlanBlock>

            {/* ── ① 연중 교육 개요 — 항목(라벨) | 내용 2열 표 ── */}
            <PlanBlock left={overview.left} top={overview.top} width={overview.width} height={overview.height} block="overview">
                <div
                    data-plan-overview
                    style={{
                        display: 'grid',
                        height: '100%',
                        gridTemplateColumns: overview.colWidths.map((w) => `${huPx(w)}px`).join(' '),
                        gridTemplateRows: [overview.bandHeight, ...overview.rowHeights]
                            .map((h) => `${huPx(h)}px`)
                            .join(' '),
                    }}
                >
                    {bandCell('overview', 2)}
                    {overview.rows.map((row, i) => {
                        const last = i === overview.rows.length - 1;
                        const base = cellStyle({ padX: overview.marginX, padY: overview.marginY, borderBottom: !last });
                        const textStyle = {
                            fontSize: huPx(overview.vertsize),
                            lineHeight: `${huPx(overview.lineHeight)}px`,
                            whiteSpace: 'pre',
                        };
                        return (
                            <Fragment key={row.id || `ov-${i}`}>
                                <div
                                    data-plan-overview-label
                                    style={{
                                        ...base,
                                        gridColumn: 1,
                                        gridRow: 2 + i,
                                        background: PLAN_PREVIEW_COLORS.label,
                                        textAlign: 'center',
                                    }}
                                >
                                    <div style={{ ...textStyle, fontWeight: 700 }}>{row.label || '\u00a0'}</div>
                                </div>
                                <div
                                    data-plan-overview-value
                                    style={{ ...base, gridColumn: 2, gridRow: 2 + i, borderRight: false }}
                                >
                                    {row.lines.map((line, li) => (
                                        <div
                                            key={li}
                                            style={{ ...textStyle, letterSpacing: '-0.03em', textAlign: 'left' }}
                                        >
                                            {line || '\u00a0'}
                                        </div>
                                    ))}
                                </div>
                            </Fragment>
                        );
                    })}
                </div>
            </PlanBlock>

            {/* ── ② 연간 타임라인 — 구분 | 항목 | 1~12월 (음영 칸 = 그 달에 운영) ── */}
            <PlanBlock left={timeline.left} top={timeline.top} width={timeline.width} height={timeline.height} block="timeline">
                <div
                    data-plan-timeline
                    style={{
                        display: 'grid',
                        height: '100%',
                        gridTemplateColumns: timeline.colWidths.map((w) => `${huPx(w)}px`).join(' '),
                        gridTemplateRows: [timeline.bandHeight, timeline.headHeight, ...timeline.rowHeights]
                            .map((h) => `${huPx(h)}px`)
                            .join(' '),
                    }}
                >
                    {bandCell('timeline', 14)}
                    <div style={{ ...tlHeadStyle(false), gridColumn: 1, gridRow: 2 }}>구분</div>
                    <div style={{ ...tlHeadStyle(false), gridColumn: 2, gridRow: 2 }}>항목</div>
                    {timeline.months.map((month, idx) => (
                        <div
                            key={month}
                            data-plan-month-head={month}
                            style={{ ...tlHeadStyle(idx === 11), gridColumn: 3 + idx, gridRow: 2 }}
                        >
                            {month}
                        </div>
                    ))}
                    {timeline.rows.map((row, i) => {
                        const last = i === timeline.rows.length - 1;
                        const gridRow = 3 + i;
                        return (
                            <Fragment key={row.id || `tl-${i}`}>
                                <div
                                    data-plan-timeline-group
                                    style={{
                                        ...tlDataStyle({ borderBottom: !last, bold: true }),
                                        gridColumn: 1,
                                        gridRow,
                                    }}
                                >
                                    {row.group}
                                </div>
                                <div
                                    data-plan-timeline-label
                                    data-kind={row.kind}
                                    style={{
                                        ...tlDataStyle({ borderBottom: !last, align: 'left' }),
                                        gridColumn: 2,
                                        gridRow,
                                        overflow: 'hidden',
                                    }}
                                >
                                    {(row.label
                                        ? wrapPlanCellLines(
                                              row.label,
                                              timeline.colWidths[1],
                                              timeline.marginX,
                                              timeline.vertsize / 1000
                                          )
                                        : ['']
                                    ).map((line, li) => (
                                        <div
                                            key={li}
                                            data-plan-timeline-label-line
                                            style={{
                                                whiteSpace: 'pre',
                                                maxWidth: '100%',
                                                overflow: 'hidden',
                                            }}
                                        >
                                            {line || '\u00a0'}
                                        </div>
                                    ))}
                                </div>
                                {row.cells.map((cell, ci) => (
                                    <div
                                        key={cell.month}
                                        data-plan-month-cell={cell.month}
                                        data-kind={cell.filled ? cell.kind : 'empty'}
                                        data-filled={cell.filled ? 'true' : 'false'}
                                        style={{
                                            ...tlDataStyle({
                                                bg: cell.filled
                                                    ? cell.kind === 'common'
                                                        ? PLAN_PREVIEW_COLORS.common
                                                        : PLAN_PREVIEW_COLORS.special
                                                    : null,
                                                borderRight: ci !== 11,
                                                borderBottom: !last,
                                            }),
                                            gridColumn: 3 + ci,
                                            gridRow,
                                        }}
                                    />
                                ))}
                            </Fragment>
                        );
                    })}
                </div>
            </PlanBlock>

            {/* ── ③ 주요 행사 및 특별 일정 — 기간 | 세부 내용 2열 표 (정렬된 순서) ── */}
            <PlanBlock left={special.left} top={special.top} width={special.width} height={special.height} block="special">
                <div
                    data-plan-special
                    style={{
                        display: 'grid',
                        height: '100%',
                        gridTemplateColumns: special.colWidths.map((w) => `${huPx(w)}px`).join(' '),
                        gridTemplateRows: [special.bandHeight, special.headHeight, ...special.rowHeights]
                            .map((h) => `${huPx(h)}px`)
                            .join(' '),
                    }}
                >
                    {bandCell('special', 2)}
                    <div
                        data-plan-special-head
                        style={{
                            ...cellStyle({
                                bg: PLAN_PREVIEW_COLORS.header,
                                padX: special.marginX,
                                padY: special.headMarginY,
                                extra: { textAlign: 'center' },
                            }),
                            gridColumn: 1,
                            gridRow: 2,
                        }}
                    >
                        <div
                            style={{
                                fontSize: huPx(special.vertsize),
                                lineHeight: `${huPx(special.lineHeight)}px`,
                                fontWeight: 700,
                                whiteSpace: 'pre',
                            }}
                        >
                            기간
                        </div>
                    </div>
                    <div
                        data-plan-special-head
                        style={{
                            ...cellStyle({
                                bg: PLAN_PREVIEW_COLORS.header,
                                borderRight: false,
                                padX: special.marginX,
                                padY: special.headMarginY,
                                extra: { textAlign: 'center' },
                            }),
                            gridColumn: 2,
                            gridRow: 2,
                        }}
                    >
                        <div
                            style={{
                                fontSize: huPx(special.vertsize),
                                lineHeight: `${huPx(special.lineHeight)}px`,
                                fontWeight: 700,
                                whiteSpace: 'pre',
                            }}
                        >
                            세부 내용
                        </div>
                    </div>
                    {special.rows.map((row, i) => {
                        const last = i === special.rows.length - 1;
                        const base = cellStyle({ padX: special.marginX, padY: special.marginY, borderBottom: !last });
                        const textStyle = {
                            fontSize: huPx(special.vertsize),
                            lineHeight: `${huPx(special.lineHeight)}px`,
                            whiteSpace: 'pre',
                        };
                        return (
                            <Fragment key={row.id || `sp-${i}`}>
                                <div
                                    data-plan-special-period
                                    style={{ ...base, gridColumn: 1, gridRow: 3 + i, textAlign: 'center' }}
                                >
                                    <div style={textStyle}>{row.period || '\u00a0'}</div>
                                </div>
                                <div
                                    data-plan-special-content
                                    style={{ ...base, gridColumn: 2, gridRow: 3 + i, borderRight: false }}
                                >
                                    <div style={{ ...textStyle, letterSpacing: '-0.03em', textAlign: 'left' }}>
                                        {row.content || '\u00a0'}
                                    </div>
                                </div>
                            </Fragment>
                        );
                    })}
                </div>
            </PlanBlock>

            {/* ── 하단 제출 상자 — 조례 문구 · 제출일 · 대전광역시장 귀하 ── */}
            <PlanBlock left={submit.left} top={submit.top} width={submit.width} height={submit.height} block="submit">
                <div
                    data-plan-submit-box
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        height: '100%',
                        boxSizing: 'border-box',
                        padding: `${huPx(submit.marginY)}px ${huPx(submit.marginX)}px`,
                    }}
                >
                    {submit.paras.map((para) => {
                        const style = planType(para);
                        const inset = halfPara(para.indent);
                        return (
                            <Fragment key={para.key}>
                                {para.lines.map((line, li) => (
                                    <div
                                        key={li}
                                        data-plan-submit={para.key}
                                        style={{
                                            ...style,
                                            whiteSpace: 'pre',
                                            paddingLeft: huPx(inset.left),
                                            paddingRight: huPx(inset.right),
                                        }}
                                    >
                                        {line || '\u00a0'}
                                    </div>
                                ))}
                            </Fragment>
                        );
                    })}
                </div>
            </PlanBlock>

            {/* 서명 수정 — 화면 전용(인쇄·.hwpx 출력에는 없다). 서명 그림 바로 위(종이 좌표)에 띄운다 */}
            {onEditSignature && (
                <button
                    type="button"
                    data-plan-sign-edit
                    onClick={onEditSignature}
                    title="서명 바꾸기"
                    aria-label="서명 수정"
                    className="no-print inline-flex items-center gap-0.5 rounded-full border border-[#1E3552]/20 bg-white/95 text-[#1E3552] shadow-sm hover:bg-white transition-colors"
                    style={{
                        position: 'absolute',
                        top: huPx(signature.vertOffset) - 17,
                        left: huPx(signature.horzOffset + signature.width) - 52,
                        zIndex: 3,
                        padding: '1px 6px',
                        fontSize: 10,
                        fontWeight: 700,
                        lineHeight: 1.5,
                        whiteSpace: 'nowrap',
                    }}
                >
                    <Pencil size={9} strokeWidth={2.2} /> 서명 수정
                </button>
            )}

            {/* 쪽 번호 꼬리말 — .hwpx 꼬리말과 같은 자리(아래 여백 + 꼬리말 영역 위) */}
            {pageNumber != null && (
                <div
                    data-plan-page-number
                    style={{
                        position: 'absolute',
                        left: huPx(body.left),
                        top: huPx(page.height - page.footer - page.marginBottom),
                        width: huPx(body.width),
                        textAlign: 'center',
                        fontSize: huPx(1000),
                        lineHeight: `${huPx(1000)}px`,
                        fontWeight: 400,
                        color: '#000000',
                    }}
                >
                    {pageNumber}
                </div>
            )}
        </A4Page>
    );
};

// ───────────────────── 사진 통합 페이지 ─────────────────────

// 공용 슬롯 목록(photoSheetEntries)을 화면용으로 — 사진 주소와 캡션을 붙인다.
// 한글(.hwpx)·인쇄와 같은 슬롯·같은 순서·같은 날짜 머리글을 쓴다.
const toPreviewPhotoEntry = (entry, roleLists) => {
    if (entry.kind === 'lecture') {
        return {
            ...entry,
            url: entry.photo.photo_url,
            caption: lecturePhotoCaption(entry.lecture, entry.photo, roleLists),
        };
    }
    if (entry.kind === 'heritage') {
        return {
            ...entry,
            url: entry.heritage.previewUrl,
            caption: String(entry.heritage.caption || '').trim() || '사진',
        };
    }
    // 사진 없는 강습 빈칸 (건너뛰기 OFF 일 때만)
    return { ...entry, url: '', caption: emptyPhotoCaption(entry.lecture) };
};

// 사진 칸 위 「교체」 버튼 — 사진을 고르면 기존 사진 자리를 바로 새 사진으로 바꾼다
// (강의 사진 → replaceLecturePhoto 새 경로 교체 업로드 / 전승사진 → previewUrl 교체)
const PhotoReplaceButton = ({ dataKey, onPick }) => {
    const inputRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const handleFile = async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        setBusy(true);
        setError('');
        try {
            await onPick(file);
        } catch (err) {
            setError((err && err.message) || '사진을 바꾸지 못했어요.');
        } finally {
            setBusy(false);
        }
    };
    return (
        <div
            data-photo-replace-wrap={dataKey}
            className="no-print absolute right-2 top-2 z-10 flex flex-col items-end gap-1"
        >
            <button
                type="button"
                data-photo-replace={dataKey}
                disabled={busy}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#1E3552]/15 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-[#1E3552] shadow-sm hover:bg-white disabled:opacity-60 transition-colors active:scale-95"
            >
                {busy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                {busy ? '바꾸는 중…' : '사진 교체'}
            </button>
            {error && (
                <span className="rounded-md border border-rose-100 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-500">
                    {error}
                </span>
            )}
            <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
        </div>
    );
};

// 빈 사진 칸 — 사진 없는 일정 자리에서 대상(단체·참석자)을 고르고 바로 촬영·업로드한다
const EmptyPhotoSlot = ({ entry, editor }) => {
    const lecture = entry.lecture;
    const attendees = attendeeListOf(lecture).filter((name) => !isInstructor(name));
    const [target, setTarget] = useState('__group__');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const inputRef = useRef(null);
    if (!editor) return null;
    const handleFile = async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        setBusy(true);
        setError('');
        try {
            await editor.addLecturePhoto(lecture, file, target === '__group__' ? null : target);
        } catch (err) {
            setError((err && err.message) || '사진을 올리지 못했어요.');
        } finally {
            setBusy(false);
        }
    };
    return (
        <div
            data-empty-photo-slot={lecture.id}
            className="flex flex-col items-center gap-2 px-4 text-center"
            style={{ fontFamily: "'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', sans-serif" }}
        >
            <ImagePlus size={26} strokeWidth={1.7} style={{ color: '#5C81A8' }} />
            <p style={{ fontSize: 13, fontWeight: 700, color: '#1E3552' }}>빈 사진 칸 — 바로 올리기</p>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
                <select
                    data-empty-photo-target={lecture.id}
                    aria-label="사진 대상"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    className="rounded-lg border border-[#1E3552]/20 bg-white px-2 py-1.5 text-[11px] font-semibold text-[#1E3552]"
                >
                    <option value="__group__">단체 사진</option>
                    {attendees.map((name) => (
                        <option key={name} value={name}>
                            {name}
                        </option>
                    ))}
                </select>
                <button
                    type="button"
                    data-empty-photo-upload={lecture.id}
                    disabled={busy}
                    onClick={() => inputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1E3552] hover:bg-[#16283E] px-3 py-1.5 text-[11px] font-bold text-white transition-colors active:scale-95 disabled:opacity-60"
                >
                    {busy ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} />}
                    {busy ? '올리는 중…' : '사진 촬영·올리기'}
                </button>
                <input
                    ref={inputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    data-empty-photo-input={lecture.id}
                    onChange={handleFile}
                />
            </div>
            {error && <p className="text-[11px] font-semibold text-rose-500">{error}</p>}
        </div>
    );
};

// ───────────────────── 전승사진 바로 추가 · 날짜/이름 자동 인식 · 캘린더 역추가 ─────────────────────

// 사진 통합 탭 상단 슬림 존 — 전승사진을 여기로 끌어다 놓거나 「사진 선택」으로 한 번에 여러 장 고른다.
// 추가된 사진은 설정의 전승사진과 같은 목록(heritagePhotos)에 들어가 미리보기·PDF·.hwpx 에 바로 실린다.
const HeritageQuickAddBar = ({ count = 0, processing = 0, onAddFiles }) => {
    const inputRef = useRef(null);
    const depthRef = useRef(0);
    const [dragging, setDragging] = useState(false);
    const [notice, setNotice] = useState('');

    const handleFiles = (files) => {
        const images = files.filter(isHeritageImageFile).map(asTypedFile);
        const skipped = files.length - images.length;
        if (images.length > 0 && onAddFiles) onAddFiles(images);
        if (skipped > 0) {
            setNotice(
                images.length > 0
                    ? `사진 ${images.length}장을 추가했어요. 이미지가 아닌 파일 ${skipped}개는 건너뛰었습니다.`
                    : `이미지 파일만 추가할 수 있어요. 이미지가 아닌 파일 ${skipped}개는 건너뛰었습니다.`
            );
        } else {
            setNotice('');
        }
    };

    const handleFileChange = (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length > 0) handleFiles(files);
    };

    const handleDragEnter = (e) => {
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        depthRef.current += 1;
        if (!dragging) setDragging(true);
    };

    const handleDragOver = (e) => {
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        if (!dragging) setDragging(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        e.stopPropagation();
        depthRef.current = Math.max(0, depthRef.current - 1);
        if (depthRef.current === 0) setDragging(false);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        depthRef.current = 0;
        setDragging(false);
        const dropped = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
        if (dropped.length === 0) return;
        handleFiles(dropped);
    };

    return (
        <div
            data-heritage-quick-add-bar
            className="px-3 sm:px-6 py-2 border-b border-white/70 bg-white/40 shrink-0"
        >
            <div
                data-heritage-quick-dropzone
                data-dragging={dragging ? 'true' : 'false'}
                onDragEnter={handleDragEnter}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-1 rounded-xl border border-dashed px-2.5 sm:px-3 py-1.5 transition-colors ${
                    dragging
                        ? 'border-[#1E3552] bg-[#1E3552]/[0.08]'
                        : 'border-[#1E3552]/25 bg-white/70 hover:bg-white/90'
                }`}
            >
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#1C2B3A] shrink-0">
                    <ImagePlus size={14} className="text-[#1E3552]" />
                    전승사진 추가
                </span>
                <span className="hidden sm:inline text-[11px] font-medium text-[#68798A] min-w-0 truncate">
                    {dragging
                        ? '여기에 사진을 놓으세요'
                        : '여기로 끌어다 놓거나 — 촬영일·파일명·이름을 자동으로 읽어 채웁니다'}
                </span>
                <button
                    type="button"
                    data-heritage-quick-pick
                    onClick={() => inputRef.current?.click()}
                    className="shrink-0 rounded-lg bg-[#1E3552] hover:bg-[#16283E] px-2.5 py-1.5 text-[11.5px] font-bold text-white transition-colors active:scale-95"
                >
                    사진 선택
                </button>
                <input
                    ref={inputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    data-heritage-quick-input
                    className="hidden"
                    onChange={handleFileChange}
                />
                <span className="ml-auto shrink-0 inline-flex items-center gap-1.5">
                    {processing > 0 && (
                        <span
                            data-heritage-quick-processing
                            className="text-[10.5px] font-bold text-[#2E6768] whitespace-nowrap"
                        >
                            불러오는 중… ({processing}장)
                        </span>
                    )}
                    <span
                        data-heritage-quick-count
                        className="rounded-full bg-[#1E3552]/[0.06] border border-[#1E3552]/10 px-2 py-0.5 text-[10.5px] font-bold text-[#2E6768] whitespace-nowrap"
                    >
                        전승사진 {count}장
                    </span>
                </span>
            </div>
            {dragging && (
                <p className="mt-1 text-[11px] font-semibold text-[#1E3552] sm:hidden">여기에 사진을 놓으세요</p>
            )}
            {notice && (
                <p
                    role="status"
                    data-heritage-quick-notice
                    className="mt-1.5 text-[11px] font-medium text-amber-700"
                >
                    {notice}
                </p>
            )}
        </div>
    );
};

// 전승사진 카드 목록 — 페이지 위(확대되지 않는 영역)에 두어 모바일에서도 날짜·캡션·캘린더 버튼을 누르기 쉽게 한다.
//   · 날짜: 자동 추출값 + 출처 배지(EXIF / 파일명 / 수정일), 직접 수정 가능
//   · 캡션: 「이름 역할」 자동 채움, 직접 수정 가능
//   · 사진 날짜에 강습 일정이 없을 때만 「📅 캘린더에 추가」 버튼 (등록 후 「캘린더 등록됨」 배지)
const HeritageInlineList = ({
    photos = [],
    lectures = [],
    registeredIds,
    onDateChange,
    onCaptionChange,
    onOpenCalendar,
    onRemove,
}) => {
    // 「얼굴로 이름 추천」 — 설정에 등록해 둔 기준 얼굴 프로필로 사진마다 이름을 찾아 캡션에 채운다
    // (프로필 등록은 아바타 → 설정의 「기준 얼굴 등록」, 계산은 이 브라우저 안에서만 한다)
    const [suggestBusy, setSuggestBusy] = useState(null);
    const [suggestNotice, setSuggestNotice] = useState('');
    const handleFaceSuggest = async () => {
        if (suggestBusy) return;
        const profiles = listFaceProfiles();
        if (profiles.length === 0) {
            setSuggestNotice('설정의 「기준 얼굴 등록」에서 이름을 아는 분의 얼굴을 먼저 등록해 주세요.');
            return;
        }
        setSuggestNotice('');
        setSuggestBusy({ done: 0, total: photos.length });
        try {
            await loadFaceModels();
            let matched = 0;
            for (let i = 0; i < photos.length; i += 1) {
                const photo = photos[i];
                try {
                    const face = await detectLargestFace(photo.originalUrl || photo.previewUrl, {
                        withDescriptors: true,
                    });
                    if (face && face.descriptor) {
                        const hit = matchFaceDescriptor(face.descriptor, profiles);
                        if (hit) {
                            onCaptionChange(photo, hit.profile.name, { suggested: true });
                            matched += 1;
                        }
                    }
                } catch (err) {
                    console.warn('얼굴 추천 중 사진을 건너뜁니다:', photo && photo.caption, err);
                }
                setSuggestBusy({ done: i + 1, total: photos.length });
            }
            setSuggestNotice(
                matched > 0
                    ? `${matched}장의 이름을 추천했어요. 캡션을 한 번 확인해 주세요.`
                    : '등록한 얼굴과 맞는 사진을 찾지 못했어요.'
            );
        } catch (err) {
            setSuggestNotice((err && err.message) || FACE_MODEL_LOAD_ERROR);
        } finally {
            setSuggestBusy(null);
        }
    };

    if (photos.length === 0) return null;
    return (
        <div data-heritage-inline-list className="mx-auto mb-3 w-full max-w-[794px] space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-0.5">
                <p className="text-[11px] font-bold text-[#68798A] break-keep">
                    전승사진 {photos.length}장 · 날짜·캡션 확인 · 캘린더에 없으면 추가
                </p>
                <button
                    type="button"
                    data-heritage-face-suggest
                    onClick={handleFaceSuggest}
                    disabled={!!suggestBusy}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-[#1E3552]/15 bg-white px-2 py-1 text-[11px] font-bold text-[#1E3552] hover:bg-[#EEF2F7] disabled:opacity-60 transition-colors"
                >
                    {suggestBusy ? (
                        <Loader2 size={11} className="animate-spin" />
                    ) : (
                        <Sparkles size={11} strokeWidth={2.2} />
                    )}
                    {suggestBusy ? `추천 중 ${suggestBusy.done}/${suggestBusy.total}` : '얼굴로 이름 추천'}
                </button>
            </div>
            {suggestNotice && (
                <p data-heritage-face-suggest-notice className="px-0.5 text-[11px] font-medium text-[#2E6768]">
                    {suggestNotice}
                </p>
            )}
            {photos.map((photo) => {
                const sourceLabel = dateSourceLabel(photo.dateSource);
                const missingDate = isCalendarDateMissing(photo.date, lectures);
                const registered = registeredIds && registeredIds.has(photo.id);
                return (
                    <div
                        key={photo.id}
                        data-heritage-inline-card={photo.id}
                        data-heritage-date={photo.date || ''}
                        className="rounded-xl border border-[#1E3552]/10 bg-white/90 px-2.5 py-2 shadow-[0_1px_4px_rgba(30,53,82,0.06)]"
                    >
                        <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap sm:gap-2">
                            <img
                                src={photo.previewUrl}
                                alt={photo.caption || '전승사진'}
                                className="h-9 w-9 rounded-lg object-cover bg-[#f6f6f4] border border-[#1E3552]/10 shrink-0"
                            />
                            <div className="flex items-center gap-1 shrink-0">
                                <input
                                    type="date"
                                    aria-label={`${photo.caption || '전승사진'} 촬영날짜`}
                                    data-heritage-date-input={photo.id}
                                    value={photo.date || ''}
                                    onChange={(e) => onDateChange(photo, e.target.value)}
                                    className="rounded-lg border border-[#1E3552]/15 bg-white px-1.5 py-1 text-[11.5px] font-semibold text-[#1C2B3A]"
                                />
                                {sourceLabel && (
                                    <span
                                        data-heritage-date-source={photo.id}
                                        title="날짜를 읽은 곳"
                                        className="inline-flex items-center rounded-md border border-[#1E3552]/10 bg-[#1E3552]/[0.05] px-1.5 py-0.5 text-[9.5px] font-bold text-[#2E6768] whitespace-nowrap"
                                    >
                                        {sourceLabel}
                                    </span>
                                )}
                                {photo.captionSuggested && (
                                    <span
                                        data-heritage-caption-suggested={photo.id}
                                        className="inline-flex items-center rounded-md border border-[#C9A45C]/40 bg-[#C9A45C]/10 px-1.5 py-0.5 text-[9.5px] font-bold text-[#7A5B1E] whitespace-nowrap"
                                    >
                                        얼굴 추천
                                    </span>
                                )}
                                {photo.detectedName && (
                                    <span
                                        data-heritage-name-badge={photo.id}
                                        title={`파일명에서 ${photo.detectedName} 이름을 찾았어요`}
                                        className="inline-flex items-center rounded-md border border-[#C9A45C]/40 bg-[#C9A45C]/10 px-1.5 py-0.5 text-[9.5px] font-bold text-[#7A5B1E] whitespace-nowrap"
                                    >
                                        이름 감지
                                    </span>
                                )}
                            </div>
                            <input
                                type="text"
                                aria-label="사진 캡션"
                                data-heritage-caption-input={photo.id}
                                value={photo.caption || ''}
                                placeholder="사진 캡션"
                                onChange={(e) => onCaptionChange(photo, e.target.value)}
                                className="min-w-0 flex-1 basis-[150px] rounded-lg border border-[#1E3552]/15 bg-white px-2 py-1 text-[11.5px] font-medium text-[#1C2B3A]"
                            />
                            {registered ? (
                                <span
                                    data-heritage-calendar-done={photo.id}
                                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#2E6768]/10 border border-[#2E6768]/25 px-2 py-1 text-[10.5px] font-bold text-[#2E6768] whitespace-nowrap"
                                >
                                    <Check size={11} />
                                    캘린더 등록됨
                                </span>
                            ) : missingDate ? (
                                <button
                                    type="button"
                                    data-heritage-calendar-add={photo.id}
                                    onClick={() => onOpenCalendar(photo)}
                                    className="shrink-0 rounded-lg border border-[#1E3552]/20 bg-white px-2 py-1 text-[10.5px] font-bold text-[#1E3552] hover:bg-[#EEF2F7] transition-colors active:scale-95 whitespace-nowrap"
                                >
                                    📅 캘린더에 추가
                                </button>
                            ) : null}
                            {onRemove && (
                                <button
                                    type="button"
                                    data-heritage-inline-remove={photo.id}
                                    aria-label={`${photo.caption || '전승사진'} 삭제`}
                                    title="사진 삭제"
                                    onClick={() => onRemove(photo.id)}
                                    className="shrink-0 p-1.5 rounded-lg text-[#8393A2] hover:text-[#A8362B] hover:bg-[#A8362B]/[0.08] transition-colors"
                                >
                                    <Trash2 size={13} />
                                </button>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

// 「📅 캘린더에 추가」 확인 창 — 사용자가 확인을 눌러야만 강습 일정을 만든다(자동 등록 금지).
//   날짜 · 시간(10:00~11:00 기본) · 제목/내용 · 참석자를 확인·수정한 뒤 「추가」.
const HeritageCalendarForm = ({ photo, roleLists, busy = false, error = '', onCancel, onConfirm }) => {
    const proposal = useMemo(() => buildCalendarProposal({ photo, roleLists }), [photo, roleLists]);
    const [date, setDate] = useState(proposal.date);
    const [startTime, setStartTime] = useState(proposal.startTime);
    const [endTime, setEndTime] = useState(proposal.endTime);
    const [content, setContent] = useState(proposal.content);
    const [selected, setSelected] = useState(
        () => new Set([...proposal.attendees, ...(proposal.customAttendees || [])])
    );
    const [localError, setLocalError] = useState('');

    const groups = useMemo(() => {
        const lists = getRoleGroupsForDate(date, roleLists);
        return [
            { key: 'instructor', label: '강사', names: INSTRUCTORS.map((i) => i.name) },
            { key: 'scholarship', label: '전수장학생', names: lists.scholarship },
            { key: 'graduate', label: '이수자', names: lists.graduate },
            { key: 'transfer', label: '전수자', names: lists.transfer },
        ];
    }, [date, roleLists]);
    const fixedNames = useMemo(() => groups.flatMap((g) => g.names), [groups]);
    const customNames = useMemo(
        () => (proposal.customAttendees || []).filter((name) => !fixedNames.includes(name)),
        [proposal.customAttendees, fixedNames]
    );

    const toggle = (name) =>
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(name)) next.delete(name);
            else next.add(name);
            return next;
        });

    const handleSubmit = (e) => {
        e.preventDefault();
        if (busy) return;
        if (!date) {
            setLocalError('날짜를 확인해 주세요.');
            return;
        }
        if (!startTime || !endTime) {
            setLocalError('시작·종료 시간을 확인해 주세요.');
            return;
        }
        if (!String(content).trim()) {
            setLocalError('제목/내용을 입력해 주세요.');
            return;
        }
        setLocalError('');
        onConfirm({
            date,
            startTime,
            endTime,
            location: proposal.location,
            category: proposal.category,
            attendees: fixedNames.filter((name) => selected.has(name)),
            customAttendees: customNames.filter((name) => selected.has(name)).join(', '),
            content: String(content).trim(),
        });
    };

    const chip = (name) => {
        const on = selected.has(name);
        return (
            <button
                key={name}
                type="button"
                data-calendar-attendee={name}
                aria-pressed={on}
                onClick={() => toggle(name)}
                className={`inline-flex items-center gap-0.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-all active:scale-95 ${
                    on
                        ? 'bg-[#1E3552] border-[#1E3552] text-white shadow-sm'
                        : 'bg-white border-[#1E3552]/15 text-[#5C6F82] hover:border-[#1E3552]/35 hover:text-[#1E3552]'
                }`}
            >
                {on && <Check size={10} strokeWidth={2.6} />}
                {name}
            </button>
        );
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="캘린더에 추가 확인"
            data-heritage-calendar-modal={photo.id}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[92%] overflow-y-auto custom-scrollbar rounded-t-3xl sm:rounded-3xl border border-white/85 bg-white/95 backdrop-blur-xl p-4 sm:p-5 shadow-2xl animate-fade-in"
            style={{ fontFamily: "'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', sans-serif" }}
        >
            <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E3552] text-white shrink-0">
                        <CalendarPlus size={15} />
                    </span>
                    <div className="min-w-0">
                        <h3 className="text-[15px] font-bold text-[#1C2B3A] leading-tight">
                            📅 캘린더에 추가
                        </h3>
                        <p className="text-[11px] font-medium text-[#68798A] truncate">
                            {formatPhotoSheetDate(photo.date)} · {photo.caption || '전승사진'}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    data-calendar-close
                    aria-label="캘린더에 추가 닫기"
                    onClick={onCancel}
                    disabled={busy}
                    className="p-1.5 rounded-full text-[#68798A] hover:bg-white hover:text-[#1C2B3A] transition-colors shrink-0 disabled:opacity-50"
                >
                    <X size={18} />
                </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-2.5 text-left">
                <div className="flex items-center gap-2">
                    <span className="w-10 shrink-0 text-[11px] font-bold text-[#68798A]">날짜</span>
                    <input
                        type="date"
                        data-calendar-date
                        aria-label="일정 날짜"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[#1E3552]/15 bg-white px-2 py-1.5 text-[12.5px] font-semibold text-[#1C2B3A]"
                    />
                </div>
                <div className="flex items-center gap-2">
                    <span className="w-10 shrink-0 text-[11px] font-bold text-[#68798A]">시간</span>
                    <input
                        type="time"
                        data-calendar-start
                        aria-label="시작 시간"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[#1E3552]/15 bg-white px-2 py-1.5 text-[12.5px] font-semibold text-[#1C2B3A]"
                    />
                    <span className="text-[12px] font-semibold text-[#68798A]">~</span>
                    <input
                        type="time"
                        data-calendar-end
                        aria-label="종료 시간"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[#1E3552]/15 bg-white px-2 py-1.5 text-[12.5px] font-semibold text-[#1C2B3A]"
                    />
                </div>
                <div className="flex items-center gap-2">
                    <span className="w-10 shrink-0 text-[11px] font-bold text-[#68798A]">내용</span>
                    <input
                        type="text"
                        data-calendar-content
                        aria-label="일정 제목·내용"
                        value={content}
                        placeholder="예: 윤혜림 전승 활동"
                        onChange={(e) => setContent(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[#1E3552]/15 bg-white px-2 py-1.5 text-[12.5px] font-semibold text-[#1C2B3A]"
                    />
                </div>
                <div>
                    <span className="text-[11px] font-bold text-[#68798A]">참석자</span>
                    <div className="mt-1 space-y-1">
                        {groups.map((group) => (
                            <div key={group.key} className="flex items-start gap-1.5">
                                <span className="w-[52px] shrink-0 pt-1 text-[10px] font-semibold text-[#68798A]">
                                    {group.label}
                                </span>
                                <div className="flex flex-wrap gap-1 min-w-0">{group.names.map(chip)}</div>
                            </div>
                        ))}
                        {customNames.length > 0 && (
                            <div className="flex items-start gap-1.5">
                                <span className="w-[52px] shrink-0 pt-1 text-[10px] font-semibold text-[#68798A]">
                                    추가
                                </span>
                                <div className="flex flex-wrap gap-1 min-w-0">{customNames.map(chip)}</div>
                            </div>
                        )}
                    </div>
                </div>
                {(localError || error) && (
                    <p role="alert" data-calendar-error className="text-[11px] font-semibold text-rose-600">
                        {localError || error}
                    </p>
                )}
                <div className="flex items-center justify-end gap-1.5 pt-1">
                    <button
                        type="button"
                        data-calendar-cancel
                        onClick={onCancel}
                        disabled={busy}
                        className="rounded-xl px-3.5 py-2 text-[12px] font-semibold text-[#68798A] hover:bg-[#EEF2F7] transition-colors disabled:opacity-50"
                    >
                        취소
                    </button>
                    <button
                        type="submit"
                        data-calendar-confirm
                        disabled={busy}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#A8362B] hover:bg-[#8E2C22] px-4 py-2 text-[12px] font-bold text-white transition-colors active:scale-95 disabled:opacity-60"
                    >
                        {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                        {busy ? '추가 중…' : '추가'}
                    </button>
                </div>
            </form>
        </div>
    );
};

const PhotosPages = ({ entries, editable = false, editor = null }) => {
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
                        <div
                            key={entry.key}
                            style={{ marginBottom: 16 }}
                            data-photo-entry={entry.key}
                            data-photo-kind={entry.kind || 'lecture'}
                            data-photo-date={entry.dateKey || entry.date || ''}
                        >
                            {entry.showDate && (
                                <div
                                    data-photo-date-header={entry.dateKey || entry.date || ''}
                                    style={{
                                        fontSize: 15,
                                        fontWeight: 700,
                                        color: '#1a2425',
                                        marginTop: pi === 0 && ei === 0 ? 4 : 8,
                                        marginBottom: 8,
                                    }}
                                >
                                    {formatPhotoSheetDate(entry.dateKey || entry.date)}
                                </div>
                            )}
                            {entry.kind === 'empty' ? (
                                <div
                                    data-empty-photo-placeholder={entry.lecture.id}
                                    style={{
                                        height: 363,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        background: '#faf8f5',
                                        border: '2px dashed rgba(30,53,82,0.25)',
                                        borderRadius: 6,
                                    }}
                                >
                                    {editable && editor ? (
                                        <EmptyPhotoSlot entry={entry} editor={editor} />
                                    ) : (
                                        <span style={{ fontSize: 13, fontWeight: 700, color: '#5C6F82' }}>
                                            {EMPTY_PHOTO_LABEL}
                                        </span>
                                    )}
                                </div>
                            ) : (
                                <div
                                    style={{
                                        position: 'relative',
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
                                    {editable && editor && entry.kind === 'lecture' && entry.photo && (
                                        <PhotoReplaceButton
                                            dataKey={entry.key}
                                            onPick={(file) => editor.replaceLecturePhoto(entry.photo, file)}
                                        />
                                    )}
                                    {editable && editor && entry.kind === 'heritage' && entry.heritage && (
                                        <PhotoReplaceButton
                                            dataKey={entry.key}
                                            onPick={(file) => editor.replaceHeritagePhoto(entry.heritage, file)}
                                        />
                                    )}
                                </div>
                            )}
                            {entry.kind === 'empty' ? (
                                <div style={{ textAlign: 'center', fontSize: 11.5, marginTop: 8, color: '#5C6F82' }}>
                                    {entry.caption}
                                </div>
                            ) : editable && editor && entry.kind === 'heritage' ? (
                                <div
                                    data-heritage-caption-edit={entry.heritage.id}
                                    style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}
                                >
                                    <input
                                        key={`${entry.key}-${entry.caption}`}
                                        type="text"
                                        aria-label="사진 캡션"
                                        defaultValue={entry.caption}
                                        onBlur={(e) => {
                                            const next = e.target.value.trim() || '사진';
                                            if (next !== entry.caption) editor.updateHeritageCaption(entry.heritage.id, next);
                                        }}
                                        style={{
                                            width: '100%',
                                            maxWidth: 420,
                                            textAlign: 'center',
                                            fontSize: 13.3,
                                            color: '#1C2B3A',
                                            background: '#ffffff',
                                            border: '1px solid rgba(30,53,82,0.18)',
                                            borderRadius: 8,
                                            padding: '3px 8px',
                                            fontFamily: 'inherit',
                                        }}
                                    />
                                </div>
                            ) : (
                                <div style={{ textAlign: 'center', fontSize: 13.3, marginTop: 8 }}>{entry.caption}</div>
                            )}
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

// ───────────────────── 명단·변경 탭 인라인 편집 ─────────────────────
// 아바타 → 내 계정 설정까지 들어가지 않아도 「명단·변경」 탭 안에서 설정의 명단 입력란과
// 같은 모든 항목을 바로 추가·수정한다.
//   · 구성원 — 구분 · 성명 · 주소(주소 검색) · 주민번호 · 기예능 · 직업 · 은행명 · 계좌번호
//   · 변경 및 신규 — 구분 · 성명 · 주소(주소 검색) · 주민번호 · 전화번호 · 은행명 · 계좌번호 · 변경사유
//   · 대상 연도 · 종목명
// PC(넓은 화면)는 상세 항목을 다열 그리드로 바로 보여 주고, 좁은 화면(sm 미만)은 각 행의
// 「상세」 버튼으로 접고 펼친다(기본 접힘 · 새로 추가한 행은 자동 펼침).
// 바꾼 내용은 onChangeRoster → App 상태(금고 자동 암호화 저장 · 이 기기 저장)로 즉시 반영되어
// 미리보기 · 인쇄(PDF) · .hwpx 가 바로 갱신된다.
// 시행일별 역할 이력(PR #15)이 있으면 그 해 1월 1일 기준 역할을 한 번에 적용하는 제안 칩을 보여 준다.
const ROSTER_INLINE_BANK_LIST_ID = 'hanjayee-bank-list-inline';
const ROSTER_INLINE_FIELD_CLS = 'block w-full min-w-0 text-[12px] font-medium text-[#1C2B3A] !py-1.5 !px-2';

const RosterInlineEditor = ({ roster, roleLists, targetYear, onChangeRoster, onOpenSettings }) => {
    const [open, setOpen] = useState(true);
    const [lastAddedId, setLastAddedId] = useState(null);
    // 좁은 화면에서 펼쳐 둔 행(구성원·변경 공용 id) — 기본은 모두 접힘, 새로 추가한 행만 자동 펼침
    const [expandedIds, setExpandedIds] = useState(() => new Set());
    const [postcodeTarget, setPostcodeTarget] = useState(null); // { kind: 'member' | 'change', id }
    // 주소 검색으로 칸을 채운 뒤 그 입력란으로 커서를 옮긴다 — 같은 칸을 다시 골라도 다시 초점이 가도록 { key, seq }
    const [postcodeFocus, setPostcodeFocus] = useState(null);
    const postcodeFocusSeq = useRef(0);

    // 주소를 채운 뒤 그 입력란으로 커서를 옮겨 동·호수를 바로 이어 적게 한다
    useEffect(() => {
        if (!postcodeFocus) return;
        const input = document.querySelector(
            `[data-roster-inline-address-key="${postcodeFocus.key}"]`
        );
        if (input && typeof input.focus === 'function') {
            input.focus();
            try {
                input.setSelectionRange(input.value.length, input.value.length);
            } catch {
                // 일부 브라우저·입력형식은 선택 범위를 못 옮긴다 — 그대로 계속 입력하면 된다
            }
        }
    }, [postcodeFocus]);

    if (!onChangeRoster) return null;
    const members = Array.isArray(roster.members) ? roster.members : [];
    const changes = Array.isArray(roster.changes) ? roster.changes : [];
    const patch = (p) => onChangeRoster({ ...roster, ...p });
    const updateMember = (id, p) => patch({ members: members.map((m) => (m.id === id ? { ...m, ...p } : m)) });
    const removeMember = (id) => patch({ members: members.filter((m) => m.id !== id) });
    const toggleDetail = (id) =>
        setExpandedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    const expandNew = (id) => setExpandedIds((prev) => new Set(prev).add(id));
    const addMember = () => {
        const member = createMember();
        setLastAddedId(member.id);
        expandNew(member.id);
        setOpen(true);
        patch({ members: [...members, member] });
    };
    const updateChange = (id, p) => patch({ changes: changes.map((c) => (c.id === id ? { ...c, ...p } : c)) });
    const removeChange = (id) => patch({ changes: changes.filter((c) => c.id !== id) });
    const addChange = () => {
        const change = createChange();
        setLastAddedId(change.id);
        expandNew(change.id);
        setOpen(true);
        patch({ changes: [...changes, change] });
    };
    const applyPostcodeAddress = (address) => {
        if (!postcodeTarget) return;
        const { kind, id } = postcodeTarget;
        if (kind === 'member') updateMember(id, { address });
        else updateChange(id, { address });
        postcodeFocusSeq.current += 1;
        setPostcodeFocus({ key: `${kind}:${id}`, seq: postcodeFocusSeq.current });
    };
    const suggestedRoleOf = (member) => {
        const name = String(member.name || '').trim();
        if (!name) return '';
        const role = getRoleForDate(name, `${targetYear}-01-01`, roleLists);
        return role && MEMBER_ROLES.includes(role) && role !== member.role ? role : '';
    };

    return (
        <section
            data-roster-inline-editor
            className="rounded-2xl border border-[#1E3552]/10 bg-white/85 backdrop-blur-sm shadow-glass overflow-hidden"
        >
            <div className="flex items-center gap-2 px-3 py-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E3552] text-white shrink-0">
                    <UserPlus size={15} />
                </span>
                <div className="min-w-0 flex-1">
                    <h3 className="text-[13px] font-bold text-[#1C2B3A] leading-tight">명단 편집</h3>
                    <p className="text-[11px] font-medium text-[#68798A] truncate">
                        구성원 {members.length}명 · 변경·신규 {changes.length}건
                    </p>
                </div>
                <button
                    type="button"
                    data-roster-inline-toggle
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11.5px] font-bold text-[#1E3552] bg-[#1E3552]/[0.06] hover:bg-[#1E3552]/[0.1] transition-colors"
                >
                    {open ? '접기' : '편집'}
                    <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
            </div>
            {open && (
                <div className="border-t border-[#1E3552]/10 px-3 py-3 space-y-3">
                    <datalist id={ROSTER_INLINE_BANK_LIST_ID}>
                        {BANK_NAMES.map((bank) => (
                            <option key={bank} value={bank} />
                        ))}
                    </datalist>

                    {/* 대상 연도 · 종목명 — 설정의 명단 입력란과 같은 항목 */}
                    <div className="grid grid-cols-2 gap-2" data-roster-inline-meta>
                        <label className="block min-w-0">
                            <span className="mb-1 block text-[11px] font-bold text-[#3d5b5d]">대상 연도</span>
                            <input
                                type="number"
                                inputMode="numeric"
                                aria-label="대상 연도"
                                data-roster-inline-year
                                value={roster.targetYear ?? ''}
                                placeholder={String(targetYear)}
                                onChange={(e) =>
                                    patch({ targetYear: e.target.value === '' ? '' : Number(e.target.value) })
                                }
                                className="block w-full min-w-0 text-[12px] font-semibold text-[#1C2B3A] !py-1.5 !px-2"
                            />
                        </label>
                        <label className="block min-w-0">
                            <span className="mb-1 block text-[11px] font-bold text-[#3d5b5d]">종목명</span>
                            <input
                                type="text"
                                aria-label="종목명"
                                data-roster-inline-heritage
                                value={roster.heritageTitle ?? ''}
                                placeholder="가 곡"
                                onChange={(e) => patch({ heritageTitle: e.target.value })}
                                className="block w-full min-w-0 text-[12px] font-semibold text-[#1C2B3A] !py-1.5 !px-2"
                            />
                        </label>
                    </div>

                    {/* 구성원 — 구성원은 아래로 쌓이므로 「+ 구성원 추가」는 목록 맨 아래 */}
                    <div data-roster-inline-members-block>
                        <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11.5px] font-bold text-[#3d5b5d]">구성원</span>
                            <span className="text-[10.5px] font-semibold text-[#8393A2]">구분 · 성명 · 상세 항목</span>
                        </div>
                        {members.length === 0 ? (
                            <p data-roster-inline-members-empty className="text-[11px] text-[#8393A2] mb-1.5">
                                아직 구성원이 없어요. 아래 「구성원 추가」를 눌러 이름을 넣어 주세요.
                            </p>
                        ) : (
                            <div
                                className="space-y-1.5 max-h-[320px] sm:max-h-[440px] overflow-y-auto custom-scrollbar pr-0.5"
                                data-roster-inline-members
                            >
                                {members.map((member) => {
                                    const suggested = suggestedRoleOf(member);
                                    const detailOpen = expandedIds.has(member.id);
                                    const detailId = `roster-inline-member-detail-${member.id}`;
                                    return (
                                        <div
                                            key={member.id}
                                            data-roster-inline-member
                                            data-member-id={member.id}
                                            className="rounded-xl border border-[#1E3552]/10 bg-[#F8F4EE] p-1.5 min-w-0"
                                        >
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <select
                                                    aria-label="구분"
                                                    data-roster-inline-role
                                                    value={member.role}
                                                    onChange={(e) =>
                                                        updateMember(member.id, { role: e.target.value })
                                                    }
                                                    className="w-[6.6rem] shrink-0 text-[12px] font-semibold !py-1.5 !px-2"
                                                >
                                                    {MEMBER_ROLES.includes(member.role) ? null : (
                                                        <option value={member.role}>{member.role}</option>
                                                    )}
                                                    {MEMBER_ROLES.map((role) => (
                                                        <option key={role} value={role}>
                                                            {role}
                                                        </option>
                                                    ))}
                                                </select>
                                                <input
                                                    type="text"
                                                    aria-label="성명"
                                                    data-roster-inline-name
                                                    placeholder="성명"
                                                    value={member.name}
                                                    autoFocus={member.id === lastAddedId}
                                                    onChange={(e) =>
                                                        updateMember(member.id, { name: e.target.value })
                                                    }
                                                    className="flex-1 min-w-0 text-[12.5px] font-semibold text-[#1C2B3A] !py-1.5 !px-2"
                                                />
                                                <button
                                                    type="button"
                                                    data-roster-inline-member-detail-toggle
                                                    aria-expanded={detailOpen}
                                                    aria-controls={detailId}
                                                    aria-label={`${member.name || '구성원'} 상세 ${detailOpen ? '접기' : '펼치기'}`}
                                                    onClick={() => toggleDetail(member.id)}
                                                    className="sm:hidden shrink-0 inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] font-bold text-[#1E3552] bg-[#1E3552]/[0.07] hover:bg-[#1E3552]/[0.12] transition-colors"
                                                >
                                                    상세
                                                    <ChevronDown
                                                        size={12}
                                                        className={`transition-transform ${detailOpen ? 'rotate-180' : ''}`}
                                                    />
                                                </button>
                                                <button
                                                    type="button"
                                                    data-roster-inline-remove
                                                    aria-label={`${member.name || '구성원'} 삭제`}
                                                    onClick={() => removeMember(member.id)}
                                                    className="p-1.5 rounded-lg text-[#8393A2] hover:text-[#A8362B] hover:bg-[#A8362B]/[0.08] transition-colors shrink-0"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                            {suggested && (
                                                <button
                                                    type="button"
                                                    data-roster-inline-role-suggest={suggested}
                                                    onClick={() => updateMember(member.id, { role: suggested })}
                                                    className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full border border-[#2E6768]/25 bg-[#2E6768]/[0.07] px-2.5 py-1 text-[11px] font-bold text-[#2E6768] hover:bg-[#2E6768]/[0.13] transition-colors"
                                                >
                                                    {targetYear}년부터 {suggested} → 적용
                                                </button>
                                            )}
                                            <div
                                                id={detailId}
                                                data-roster-inline-member-detail
                                                className={`${detailOpen ? 'block' : 'hidden'} sm:block mt-1.5 space-y-1.5`}
                                            >
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <input
                                                        type="text"
                                                        aria-label="주소"
                                                        data-roster-inline-address
                                                        data-roster-inline-address-key={`member:${member.id}`}
                                                        placeholder="주소 (직접 입력하거나 주소 검색)"
                                                        value={member.address}
                                                        onChange={(e) =>
                                                            updateMember(member.id, { address: e.target.value })
                                                        }
                                                        className="flex-1 min-w-0 text-[12px] font-medium !py-1.5 !px-2"
                                                    />
                                                    <button
                                                        type="button"
                                                        data-roster-inline-address-search
                                                        onClick={() =>
                                                            setPostcodeTarget({ kind: 'member', id: member.id })
                                                        }
                                                        className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-[#2E6768] bg-[#2E6768]/[0.08] hover:bg-[#2E6768]/[0.16] px-2 py-1.5 rounded-lg transition-colors"
                                                    >
                                                        <Search size={12} strokeWidth={2.2} /> 주소 검색
                                                    </button>
                                                </div>
                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                                    <input
                                                        type="text"
                                                        aria-label="주민번호"
                                                        data-roster-inline-rrn
                                                        placeholder="주민번호"
                                                        value={member.rrn}
                                                        onChange={(e) =>
                                                            updateMember(member.id, { rrn: e.target.value })
                                                        }
                                                        className={ROSTER_INLINE_FIELD_CLS}
                                                    />
                                                    <input
                                                        type="text"
                                                        aria-label="기예능"
                                                        data-roster-inline-skill
                                                        placeholder="기예능 (예: 48개월)"
                                                        value={member.skill}
                                                        onChange={(e) =>
                                                            updateMember(member.id, { skill: e.target.value })
                                                        }
                                                        className={ROSTER_INLINE_FIELD_CLS}
                                                    />
                                                    <input
                                                        type="text"
                                                        aria-label="직업"
                                                        data-roster-inline-job
                                                        placeholder="직업"
                                                        value={member.job}
                                                        onChange={(e) =>
                                                            updateMember(member.id, { job: e.target.value })
                                                        }
                                                        className={ROSTER_INLINE_FIELD_CLS}
                                                    />
                                                    <input
                                                        type="text"
                                                        aria-label="은행명"
                                                        data-roster-inline-bank-name
                                                        list={ROSTER_INLINE_BANK_LIST_ID}
                                                        placeholder="은행명 (예: 국민은행)"
                                                        value={member.bankName ?? ''}
                                                        onChange={(e) =>
                                                            updateMember(member.id, { bankName: e.target.value })
                                                        }
                                                        className={ROSTER_INLINE_FIELD_CLS}
                                                    />
                                                    <input
                                                        type="text"
                                                        aria-label="계좌번호"
                                                        data-roster-inline-bank
                                                        placeholder="계좌번호"
                                                        value={member.bankAccount}
                                                        onChange={(e) =>
                                                            updateMember(member.id, {
                                                                bankAccount: e.target.value,
                                                            })
                                                        }
                                                        className={`${ROSTER_INLINE_FIELD_CLS} col-span-2`}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        <button
                            type="button"
                            data-roster-inline-add-member
                            onClick={addMember}
                            className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#2E6768]/40 bg-[#2E6768]/[0.05] hover:bg-[#2E6768]/[0.11] text-[12.5px] font-bold text-[#2E6768] py-2.5 transition-colors active:scale-[0.99]"
                        >
                            <Plus size={14} strokeWidth={2.4} /> 구성원 추가
                        </button>
                    </div>

                    {/* 변경 및 신규 — 추가 버튼은 목록 맨 아래 */}
                    <div data-roster-inline-changes-block>
                        <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11.5px] font-bold text-[#3d5b5d]">변경 및 신규</span>
                            <span className="text-[10.5px] font-semibold text-[#8393A2]">구분 · 성명 · 상세 항목</span>
                        </div>
                        {changes.length === 0 ? (
                            <p data-roster-inline-changes-empty className="text-[11px] text-[#8393A2] mb-1.5">
                                신규·변경된 전수장학생이 있으면 추가하세요. 명단과 다른 쪽(다음 페이지)에 인쇄됩니다.
                            </p>
                        ) : (
                            <div
                                className="space-y-1.5 max-h-[320px] sm:max-h-[440px] overflow-y-auto custom-scrollbar pr-0.5"
                                data-roster-inline-changes
                            >
                                {changes.map((change) => {
                                    const detailOpen = expandedIds.has(change.id);
                                    const detailId = `roster-inline-change-detail-${change.id}`;
                                    return (
                                        <div
                                            key={change.id}
                                            data-roster-inline-change
                                            data-change-id={change.id}
                                            className="rounded-xl border border-[#1E3552]/10 bg-[#F8F4EE] p-1.5 min-w-0"
                                        >
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <select
                                                    aria-label="변경 구분"
                                                    data-roster-inline-change-type
                                                    value={change.changeType}
                                                    onChange={(e) =>
                                                        updateChange(change.id, { changeType: e.target.value })
                                                    }
                                                    className="w-[5.2rem] shrink-0 text-[12px] font-semibold !py-1.5 !px-2"
                                                >
                                                    {CHANGE_TYPES.includes(change.changeType) ? null : (
                                                        <option value={change.changeType}>{change.changeType}</option>
                                                    )}
                                                    {CHANGE_TYPES.map((type) => (
                                                        <option key={type} value={type}>
                                                            {type}
                                                        </option>
                                                    ))}
                                                </select>
                                                <input
                                                    type="text"
                                                    aria-label="성명"
                                                    data-roster-inline-change-name
                                                    placeholder="성명"
                                                    value={change.name}
                                                    autoFocus={change.id === lastAddedId}
                                                    onChange={(e) =>
                                                        updateChange(change.id, { name: e.target.value })
                                                    }
                                                    className="flex-1 min-w-0 text-[12.5px] font-semibold text-[#1C2B3A] !py-1.5 !px-2"
                                                />
                                                <button
                                                    type="button"
                                                    data-roster-inline-change-detail-toggle
                                                    aria-expanded={detailOpen}
                                                    aria-controls={detailId}
                                                    aria-label={`${change.name || '변경 항목'} 상세 ${detailOpen ? '접기' : '펼치기'}`}
                                                    onClick={() => toggleDetail(change.id)}
                                                    className="sm:hidden shrink-0 inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] font-bold text-[#A8362B] bg-[#A8362B]/[0.07] hover:bg-[#A8362B]/[0.12] transition-colors"
                                                >
                                                    상세
                                                    <ChevronDown
                                                        size={12}
                                                        className={`transition-transform ${detailOpen ? 'rotate-180' : ''}`}
                                                    />
                                                </button>
                                                <button
                                                    type="button"
                                                    data-roster-inline-change-remove
                                                    aria-label={`${change.name || '변경 항목'} 삭제`}
                                                    onClick={() => removeChange(change.id)}
                                                    className="p-1.5 rounded-lg text-[#8393A2] hover:text-[#A8362B] hover:bg-[#A8362B]/[0.08] transition-colors shrink-0"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                            <div
                                                id={detailId}
                                                data-roster-inline-change-detail
                                                className={`${detailOpen ? 'block' : 'hidden'} sm:block mt-1.5 space-y-1.5`}
                                            >
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <input
                                                        type="text"
                                                        aria-label="주소"
                                                        data-roster-inline-change-address
                                                        data-roster-inline-address-key={`change:${change.id}`}
                                                        placeholder="주소 (직접 입력하거나 주소 검색)"
                                                        value={change.address}
                                                        onChange={(e) =>
                                                            updateChange(change.id, { address: e.target.value })
                                                        }
                                                        className="flex-1 min-w-0 text-[12px] font-medium !py-1.5 !px-2"
                                                    />
                                                    <button
                                                        type="button"
                                                        data-roster-inline-change-address-search
                                                        onClick={() =>
                                                            setPostcodeTarget({ kind: 'change', id: change.id })
                                                        }
                                                        className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-[#2E6768] bg-[#2E6768]/[0.08] hover:bg-[#2E6768]/[0.16] px-2 py-1.5 rounded-lg transition-colors"
                                                    >
                                                        <Search size={12} strokeWidth={2.2} /> 주소 검색
                                                    </button>
                                                </div>
                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                                    <input
                                                        type="text"
                                                        aria-label="주민번호"
                                                        data-roster-inline-change-rrn
                                                        placeholder="주민번호"
                                                        value={change.rrn}
                                                        onChange={(e) =>
                                                            updateChange(change.id, { rrn: e.target.value })
                                                        }
                                                        className={ROSTER_INLINE_FIELD_CLS}
                                                    />
                                                    <input
                                                        type="text"
                                                        aria-label="전화번호"
                                                        data-roster-inline-change-phone
                                                        placeholder="전화번호"
                                                        value={change.phone}
                                                        onChange={(e) =>
                                                            updateChange(change.id, { phone: e.target.value })
                                                        }
                                                        className={ROSTER_INLINE_FIELD_CLS}
                                                    />
                                                    <input
                                                        type="text"
                                                        aria-label="은행명"
                                                        data-roster-inline-change-bank-name
                                                        list={ROSTER_INLINE_BANK_LIST_ID}
                                                        placeholder="은행명 (예: 국민은행)"
                                                        value={change.bankName ?? ''}
                                                        onChange={(e) =>
                                                            updateChange(change.id, { bankName: e.target.value })
                                                        }
                                                        className={ROSTER_INLINE_FIELD_CLS}
                                                    />
                                                    <input
                                                        type="text"
                                                        aria-label="계좌번호"
                                                        data-roster-inline-change-bank
                                                        placeholder="계좌번호"
                                                        value={change.bankAccount}
                                                        onChange={(e) =>
                                                            updateChange(change.id, {
                                                                bankAccount: e.target.value,
                                                            })
                                                        }
                                                        className={ROSTER_INLINE_FIELD_CLS}
                                                    />
                                                    <input
                                                        type="text"
                                                        aria-label="변경사유"
                                                        data-roster-inline-change-reason
                                                        placeholder="변경사유 (예: 5년 전수장학생 기간 만료)"
                                                        value={change.reason}
                                                        onChange={(e) =>
                                                            updateChange(change.id, { reason: e.target.value })
                                                        }
                                                        className={`${ROSTER_INLINE_FIELD_CLS} col-span-2 sm:col-span-4`}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        <button
                            type="button"
                            data-roster-inline-add-change
                            onClick={addChange}
                            className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#A8362B]/35 bg-[#A8362B]/[0.05] hover:bg-[#A8362B]/[0.11] text-[12.5px] font-bold text-[#A8362B] py-2.5 transition-colors active:scale-[0.99]"
                        >
                            <Plus size={14} strokeWidth={2.4} /> 변경·신규 추가
                        </button>
                    </div>

                    <p className="text-[10.5px] leading-relaxed text-[#8393A2]">
                        모든 항목을 이 탭에서 바로 고칠 수 있어요. 바꾼 내용은 자동으로 저장되고 미리보기·인쇄·한글에
                        바로 반영됩니다. 금고 잠금·백업은{' '}
                        <button
                            type="button"
                            data-roster-inline-open-settings
                            onClick={() => onOpenSettings && onOpenSettings('vault')}
                            className="font-bold text-[#1E3552] underline underline-offset-2 hover:text-[#A8362B]"
                        >
                            설정의 금고
                        </button>
                        에서 관리해요.
                    </p>
                </div>
            )}
            {postcodeTarget && (
                <PostcodeSearchModal
                    onSelect={applyPostcodeAddress}
                    onClose={() => setPostcodeTarget(null)}
                />
            )}
        </section>
    );
};

// ───────────────────── 실적·계획 탭 · 계획서(1안) + 서명 인라인 편집 ─────────────────────
// 「문서 작성 → 실적·계획」 탭에서 내년도 전수교육 계획서를 바로 고친다(설정 모달에 있던 것을 옮겨 왔다):
//   ① 연중 교육 개요 — 「라벨 : 내용」 여러 줄 글. 항목별 2열 표(①)로 자동 정리된다(아래에 정리 결과 미리보기)
//   ② 기간·월별 특별 일정 — 시작월 ~ 끝월 + 내용 한 줄씩, 목록 맨 아래 전폭 「+ 특별 일정 추가」.
//      입력 순서와 상관없이 출력(미리보기·인쇄·.hwpx)은 시작월 → 끝월 순으로 자동 정렬된다.
//   ③ 보유자 서명 — SignatureSettingsSection 재사용(등록·변경·기본값 복원·미리보기)
// 바꾼 내용은 onChangeSettings → App(reportSettings)로 즉시 저장되어 미리보기·인쇄(PDF)·.hwpx 가 함께 바뀐다.
const PLAN_MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1);

const PlanInlineEditor = ({
    settings,
    onChangeSettings,
    customSignature = '',
    onChangeSignature,
    open,
    onToggle,
    blockRef,
}) => {
    // 입력 중에는 저장 순서 그대로 편집한다(월을 바꿀 때 줄이 갑자기 튀지 않게) — 출력은 resolvePlanSettings 가 정렬
    const plan = useMemo(() => normalizeReportSettings(settings), [settings]);
    const { commonPlan, specialEvents } = plan;
    const sections = useMemo(() => parseCommonPlanSections(commonPlan), [commonPlan]);
    const patch = (p) => onChangeSettings(p);
    const updateEvent = (id, p) =>
        patch({ specialEvents: specialEvents.map((ev) => (ev.id === id ? { ...ev, ...p } : ev)) });
    const removeEvent = (id) => patch({ specialEvents: specialEvents.filter((ev) => ev.id !== id) });
    const addEvent = () => patch({ specialEvents: [...specialEvents, createSpecialEvent()] });
    // 시작월을 끝월보다 크게 고르면 끝월을 같이 옮기고, 끝월을 시작월보다 작게 고르면 시작월을 같이 옮긴다
    // (기간은 항상 시작월 ≤ 끝월 — 저장할 때의 정규화가 값을 되돌리지 않도록)
    const changeStartMonth = (ev, value) => {
        const startMonth = Number(value);
        const endMonth = ev.endMonth < startMonth ? startMonth : ev.endMonth;
        updateEvent(ev.id, { startMonth, endMonth });
    };
    const changeEndMonth = (ev, value) => {
        const endMonth = Number(value);
        const startMonth = ev.startMonth > endMonth ? endMonth : ev.startMonth;
        updateEvent(ev.id, { startMonth, endMonth });
    };

    return (
        <section
            data-plan-inline-editor
            ref={blockRef}
            className="rounded-2xl border border-[#1E3552]/10 bg-white/85 backdrop-blur-sm shadow-glass overflow-hidden"
        >
            <div className="flex items-center gap-2 px-3 py-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E3552] text-white shrink-0">
                    <FileText size={15} />
                </span>
                <div className="min-w-0 flex-1">
                    <h3 className="text-[13px] font-bold text-[#1C2B3A] leading-tight">계획서 편집</h3>
                    <p className="text-[11px] font-medium text-[#68798A] truncate">
                        개요 {sections.length}항목 · 특별 일정 {specialEvents.length}개 · 서명{' '}
                        {customSignature ? '내 서명' : '기본 서명'}
                    </p>
                </div>
                <button
                    type="button"
                    data-plan-inline-toggle
                    aria-expanded={open}
                    onClick={onToggle}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11.5px] font-bold text-[#1E3552] bg-[#1E3552]/[0.06] hover:bg-[#1E3552]/[0.1] transition-colors"
                >
                    {open ? '접기' : '편집'}
                    <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
            </div>
            {open && (
                <div className="border-t border-[#1E3552]/10 px-3 py-3 space-y-3">
                    {/* ① 연중 교육 개요 */}
                    <div className="block min-w-0">
                        <label className="block min-w-0">
                            <span className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                                <span className="text-[11.5px] font-bold text-[#3d5b5d]">① 연중 교육 개요</span>
                                <span className="text-[10.5px] font-semibold text-[#8393A2]">
                                    「라벨 : 내용」 줄 → 항목별 2열 표로 자동 정리
                                </span>
                            </span>
                            <textarea
                                data-plan-common
                                aria-label="연중 교육 개요 (라벨 : 내용)"
                                rows={6}
                                value={commonPlan}
                                placeholder={DEFAULT_PLAN_TEXT}
                                onChange={(e) => patch({ commonPlan: e.target.value })}
                                className="block w-full min-w-0 resize-y text-[12.5px] font-medium leading-relaxed text-[#1C2B3A] !py-2 !px-2.5"
                            />
                        </label>
                        <p className="mt-1 text-[10.5px] leading-relaxed text-[#8393A2]">
                            다음 줄에 이어 쓰면(앞에 스페이스를 넣어도) 앞 항목의 두 번째 줄로 들어가고, 두 줄 이상은
                            「• 」로 정리됩니다. 「라벨 :」 없이 문장만 쓰면 「연중 공통 계획」 1항목으로 들어갑니다.
                        </p>
                        {sections.length > 0 && (
                            <div
                                data-plan-common-preview
                                className="mt-1.5 rounded-xl border border-[#1E3552]/10 bg-[#F8F4EE] px-2.5 py-2"
                            >
                                <p className="mb-1 text-[10.5px] font-bold text-[#68798A]">
                                    계획서 ① 연중 교육 개요 표에 이렇게 정리돼요
                                </p>
                                <ul className="space-y-1">
                                    {sections.map((sec) => (
                                        <li
                                            key={sec.id}
                                            data-plan-common-preview-row
                                            className="flex items-start gap-2 text-[11.5px] leading-snug"
                                        >
                                            <span className="w-[5.4rem] shrink-0 rounded-md bg-[#1E3552]/[0.06] px-1.5 py-0.5 text-center font-bold text-[#1E3552]">
                                                {sec.label}
                                            </span>
                                            <span className="min-w-0 flex-1 break-keep font-medium text-[#1C2B3A]">
                                                {sec.lines.some(Boolean)
                                                    ? sec.lines.map((line, li) => (
                                                          <span key={li} className="block">
                                                              {line}
                                                          </span>
                                                      ))
                                                    : '—'}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>

                    {/* ② 기간·월별 특별 일정 */}
                    <div data-plan-special-block>
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                            <span className="text-[11.5px] font-bold text-[#3d5b5d]">② 기간·월별 특별 일정</span>
                            <span className="text-[10.5px] font-semibold text-[#8393A2]">
                                출력은 시작월 순 자동 정렬 · 예: 5월~11월 전수학교 강의
                            </span>
                        </div>
                        {specialEvents.length === 0 ? (
                            <p data-plan-special-empty className="mb-1.5 text-[11px] text-[#8393A2]">
                                아직 특별 일정이 없어요. 아래 「+ 특별 일정 추가」로 넣어 주세요.
                            </p>
                        ) : (
                            <div data-plan-special-list className="space-y-1.5">
                                {specialEvents.map((ev) => (
                                    <div
                                        key={ev.id}
                                        data-plan-special-row
                                        data-event-id={ev.id}
                                        className="rounded-xl border border-[#1E3552]/10 bg-[#F8F4EE] p-1.5 min-w-0"
                                    >
                                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 min-w-0">
                                            <div className="flex items-center gap-1 shrink-0">
                                                <select
                                                    data-plan-start-month
                                                    aria-label="시작월"
                                                    value={ev.startMonth}
                                                    onChange={(e) => changeStartMonth(ev, e.target.value)}
                                                    className="w-[4.7rem] shrink-0 text-[12px] font-semibold !py-1.5 !px-1.5"
                                                >
                                                    {PLAN_MONTH_OPTIONS.map((m) => (
                                                        <option key={m} value={m}>
                                                            {m}월
                                                        </option>
                                                    ))}
                                                </select>
                                                <span className="text-[11px] font-bold text-[#8393A2]">~</span>
                                                <select
                                                    data-plan-end-month
                                                    aria-label="끝월"
                                                    value={ev.endMonth}
                                                    onChange={(e) => changeEndMonth(ev, e.target.value)}
                                                    className="w-[4.7rem] shrink-0 text-[12px] font-semibold !py-1.5 !px-1.5"
                                                >
                                                    {PLAN_MONTH_OPTIONS.map((m) => (
                                                        <option key={m} value={m}>
                                                            {m}월
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                                <input
                                                    type="text"
                                                    data-plan-event-content
                                                    aria-label="특별 일정 내용"
                                                    placeholder="내용 (예: 전수학교 출강)"
                                                    value={ev.content}
                                                    onChange={(e) =>
                                                        updateEvent(ev.id, { content: e.target.value })
                                                    }
                                                    className="flex-1 min-w-0 text-[12.5px] font-semibold text-[#1C2B3A] !py-1.5 !px-2"
                                                />
                                                <button
                                                    type="button"
                                                    data-plan-event-remove
                                                    aria-label={`${formatPlanPeriod(
                                                        ev.startMonth,
                                                        ev.endMonth
                                                    )} ${ev.content || '특별 일정'} 삭제`}
                                                    onClick={() => removeEvent(ev.id)}
                                                    className="p-1.5 rounded-lg text-[#8393A2] hover:text-[#A8362B] hover:bg-[#A8362B]/[0.08] transition-colors shrink-0"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                        {specialEvents.length > 8 && (
                            <p data-plan-special-overflow className="mt-1.5 text-[10.5px] leading-relaxed text-[#A8362B]">
                                특별 일정이 9개를 넘으면 계획서가 두 쪽으로 넘어갈 수 있어요 — 8개 이하로 줄여 주세요.
                            </p>
                        )}
                        <button
                            type="button"
                            data-plan-add-event
                            onClick={addEvent}
                            className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#1E3552]/30 bg-[#1E3552]/[0.04] hover:bg-[#1E3552]/[0.09] text-[12.5px] font-bold text-[#1E3552] py-2.5 transition-colors active:scale-[0.99]"
                        >
                            <Plus size={14} strokeWidth={2.4} /> 특별 일정 추가
                        </button>
                    </div>

                    {/* ③ 보유자 서명 — 설정에 있던 서명 등록·변경·복원을 이 탭으로 통합 */}
                    <div data-plan-signature-block className="border-t border-[#1E3552]/10 pt-3">
                        <SignatureSettingsSection
                            customSignature={customSignature}
                            onChangeSignature={onChangeSignature || (() => {})}
                        />
                    </div>

                    <p className="text-[10.5px] leading-relaxed text-[#8393A2]">
                        바꾼 내용은 자동으로 저장되고 미리보기·인쇄(PDF)·한글(.hwpx)에 바로 반영됩니다. 계획서는
                        ① 연중 교육 개요 → ② 연간 추진 일정(1~12월 타임라인) → ③ 주요 행사 및 특별 일정(시작월 순
                        정렬) 순서로 한 장에 인쇄됩니다.
                    </p>
                </div>
            )}
        </section>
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
    onChangeSettings,
    heritagePhotos = [],
    roster,
    onChangeRoster,
    roleLists,
    vaultStatus = 'none',
    customSignature = '',
    onOpenSettings,
    onEditLecture,
    onChangeSignature,
    onUpdateHeritagePhoto,
    onReplaceHeritagePhoto,
    onRemoveHeritagePhoto,
    onAddHeritagePhotos,
    heritageProcessing = 0,
    initialTab = 'report',
    tabRequest = 0,
    suspended = false,
    onClose,
}) => {
    const {
        lectures,
        getPhotosForLecture,
        addLecture,
        addLecturePhotos,
        replaceLecturePhoto,
        updateLecture,
        photosAvailable = true,
    } = useLecture();
    const [tab, setTab] = useState(initialTab);
    // 사진 통합 — 「사진 없는 강습 건너뛰기」 옵션 (기본 ON)
    const [skipEmptyPhotos, setSkipEmptyPhotos] = useState(DEFAULT_SKIP_EMPTY_PHOTOS);
    // 전승사진 캘린더 역추가 — 확인 창을 연 사진 · 등록을 마친 사진(「캘린더 등록됨」 배지)
    const [calendarPhotoId, setCalendarPhotoId] = useState(null);
    const [calendarBusy, setCalendarBusy] = useState(false);
    const [calendarError, setCalendarError] = useState('');
    const [registeredCalendarIds, setRegisteredCalendarIds] = useState(() => new Set());
    const [moreOpen, setMoreOpen] = useState(false);
    const [exporting, setExporting] = useState(null);
    const [checkPhase, setCheckPhase] = useState('checking'); // 'checking' | 'done'
    const [rosterPrompt, setRosterPrompt] = useState(false);
    const [copied, setCopied] = useState(false);
    const [customSize, setCustomSize] = useState(null);
    // 인라인 편집 상태 — 참석 명단(실적·계획 탭), 계획서(실적·계획 탭), 사진(사진 통합 탭)
    const [attendeeEditId, setAttendeeEditId] = useState(null);
    const [attendeeSaving, setAttendeeSaving] = useState(false);
    const [attendeeError, setAttendeeError] = useState('');
    // 계획서(1안) + 서명 인라인 편집 칸 — 기본 펼침
    const [planEditorOpen, setPlanEditorOpen] = useState(true);
    const planEditorRef = useRef(null);
    const copyTimerRef = useRef(null);
    const pagesWrapRef = useRef(null);
    const bodyScrollRef = useRef(null);
    const previewScale = useFitScale(pagesWrapRef);

    // 설정 모달의 「문서 작성 탭에서 바로 편집」·다른 버튼으로 열린 탭 — 요청이 올 때마다 그 탭으로 전환한다
    useEffect(() => {
        if (!tabRequest) return;
        setTab(initialTab);
        setRosterPrompt(false);
        setMoreOpen(false);
        if (bodyScrollRef.current) bodyScrollRef.current.scrollTop = 0;
    }, [tabRequest, initialTab]);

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
    // 계획서 쪽 번호 — .hwpx 꼬리말처럼 실적보고서 쪽 다음 번호(실적 2쪽이면 3)
    const planPageNumber = useMemo(() => {
        const pages = paginateReport(model.monthGroups);
        const count = pages.length === 0 || pages.every((p) => p.rows.length === 0) ? 1 : pages.length;
        return count + 1;
    }, [model.monthGroups]);

    const normalizedRoster = useMemo(() => normalizeRoster(roster), [roster]);
    // 탭 인라인 편집은 입력 중 공백이 잘리지 않도록 정리 전 원본(roster)을 그대로 쓰고,
    // 미리보기·인쇄·.hwpx 는 종전처럼 normalizedRoster 를 쓴다.
    const editorRoster = useMemo(() => {
        if (roster && Array.isArray(roster.members) && Array.isArray(roster.changes)) {
            return {
                targetYear: roster.targetYear ?? normalizedRoster.targetYear,
                heritageTitle: roster.heritageTitle ?? normalizedRoster.heritageTitle,
                members: roster.members,
                changes: roster.changes,
            };
        }
        return normalizedRoster;
    }, [roster, normalizedRoster]);

    const photoEntries = useMemo(
        () =>
            buildPhotoSheetEntries(lectures, getPhotosForLecture, heritagePhotos, { skipEmptyPhotos }).map(
                (entry) => toPreviewPhotoEntry(entry, roleLists)
            ),
        [lectures, getPhotosForLecture, heritagePhotos, roleLists, skipEmptyPhotos]
    );
    // 인쇄·PDF 포털도 같은 슬롯 목록을 그린다 — 건너뛰기 ON 이면 빈칸 없이, OFF 면 빈칸(「사진 없음」) 그대로
    const printPhotoEntries = photoEntries;

    // 캘린더 확인 창을 연 전승사진 — 사진이 삭제되면 확인 창도 닫는다
    const calendarPhoto = useMemo(
        () => (calendarPhotoId ? heritagePhotos.find((photo) => photo.id === calendarPhotoId) || null : null),
        [calendarPhotoId, heritagePhotos]
    );
    useEffect(() => {
        if (calendarPhotoId && !calendarPhoto) setCalendarPhotoId(null);
    }, [calendarPhotoId, calendarPhoto]);

    // 문서 작성 모달이 열려 있는 동안 사진을 영역 밖에 잘못 놓아도 브라우저가 이미지 파일로 이동하지 않게 막는다
    useEffect(() => {
        const blockFileDrop = (e) => {
            if (dragHasFiles(e)) e.preventDefault();
        };
        window.addEventListener('dragover', blockFileDrop);
        window.addEventListener('drop', blockFileDrop);
        return () => {
            window.removeEventListener('dragover', blockFileDrop);
            window.removeEventListener('drop', blockFileDrop);
        };
    }, []);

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

    // ESC 닫기 — 캘린더 확인 창이 위에 있으면 그것만, 설정 모달이 덮여 있으면(suspended) 문서 작성은 닫지 않는다
    useEffect(() => {
        if (suspended) return undefined;
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            if (calendarPhotoId) {
                if (!calendarBusy) setCalendarPhotoId(null);
                return;
            }
            onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, suspended, calendarPhotoId, calendarBusy]);

    // 계획서의 [서명 수정] — 실적·계획 탭 인라인 편집 칸을 펼치고 서명 영역으로 스크롤한다
    const focusPlanSignature = () => {
        setPlanEditorOpen(true);
        window.setTimeout(() => {
            const target = planEditorRef.current && planEditorRef.current.querySelector('[data-signature-section]');
            if (target && typeof target.scrollIntoView === 'function') {
                target.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }
        }, 60);
    };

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
                downloadPhotosHwpxFile(lectures, getPhotosForLecture, {
                    heritagePhotos,
                    roster,
                    roleLists,
                    skipEmptyPhotos,
                })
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

    // ── 인라인 편집 핸들러 ──────────────────────────────────────────────
    // ① 참석 명단 — 토글·추가·제거한 값을 「저장」하면 강의 데이터(attendees·customAttendees)를
    //    updateLecture 로 고쳐 화면 표·한글·PDF 출력이 모두 같은 데이터를 쓰게 한다.
    const handleStartAttendeeEdit = (lecture) => {
        setAttendeeError('');
        setAttendeeEditId(lecture ? lecture.id : null);
    };

    const handleSaveAttendees = async (lecture, payload) => {
        if (attendeeSaving) return false;
        setAttendeeSaving(true);
        setAttendeeError('');
        try {
            const ok = await updateLecture(lecture.id, {
                attendees: payload.attendees,
                customAttendees: payload.customAttendees || '',
            });
            if (!ok) {
                setAttendeeError('참석 명단을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
                return false;
            }
            setAttendeeEditId(null);
            return true;
        } finally {
            setAttendeeSaving(false);
        }
    };

    // ② 사진 — 빈 사진 칸 바로 올리기 / 기존 사진 교체 (강의 사진 · 전승사진)
    const handleEmptySlotUpload = async (lecture, file, attendeeName) => {
        if (!photosAvailable) throw new Error('사진 저장소가 아직 준비되지 않았어요. 설정에서 확인해 주세요.');
        const blob = await compressImage(file);
        const { failed } = await addLecturePhotos(lecture.id, [
            { blob, attendeeName: attendeeName || null },
        ]);
        if (failed.length > 0) {
            throw new Error((failed[0] && failed[0].error && failed[0].error.message) || '사진을 올리지 못했어요.');
        }
    };

    const handleReplaceLecturePhotoInline = async (photo, file) => {
        if (!photosAvailable) throw new Error('사진 저장소가 아직 준비되지 않았어요. 설정에서 확인해 주세요.');
        const blob = await compressImage(file);
        const row = await replaceLecturePhoto(photo, blob);
        if (!row) throw new Error('사진을 바꾸지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
    };

    const handleReplaceHeritagePhotoInline = async (heritage, file) => {
        if (!onReplaceHeritagePhoto) throw new Error('전승사진을 바꿀 수 없어요.');
        const blob = await compressImage(file, { maxSize: HERITAGE_PHOTO_MAX_SIZE });
        onReplaceHeritagePhoto(heritage.id, blob);
    };

    const handleUpdateHeritageCaption = (id, caption) => {
        if (!onUpdateHeritagePhoto) return;
        onUpdateHeritagePhoto(id, { caption, captionSuggested: false });
    };

    // 전승사진 카드 — 날짜를 고치면, 이름으로 자동 채운 캡션이면 그 날짜에 유효한 역할로 다시 채운다
    const handleHeritageDateChange = (photo, nextDate) => {
        if (!onUpdateHeritagePhoto || !nextDate) return;
        const patch = { date: nextDate };
        if (photo.captionSuggested && photo.detectedName) {
            patch.caption = buildAutoCaptionForName(photo.detectedName, nextDate, roleLists);
        }
        onUpdateHeritagePhoto(photo.id, patch);
    };

    const handleHeritageCaptionChange = (photo, nextCaption, opts = {}) => {
        if (!onUpdateHeritagePhoto) return;
        onUpdateHeritagePhoto(photo.id, { caption: nextCaption, captionSuggested: !!opts.suggested });
    };

    // 「📅 캘린더에 추가」 → 확인 창 → 「추가」를 누르면 기존 강습 일정 생성(addLecture)으로 등록
    const handleOpenHeritageCalendar = (photo) => {
        setCalendarError('');
        setCalendarPhotoId(photo.id);
    };

    const handleConfirmHeritageCalendar = async (photo, payload) => {
        if (calendarBusy) return;
        setCalendarBusy(true);
        setCalendarError('');
        try {
            const created = await addLecture(payload);
            if (!created) {
                setCalendarError('캘린더에 추가하지 못했어요. 잠시 후 다시 시도해 주세요.');
                return;
            }
            setRegisteredCalendarIds((prev) => {
                const next = new Set(prev);
                next.add(photo.id);
                return next;
            });
            setCalendarPhotoId(null);
        } finally {
            setCalendarBusy(false);
        }
    };

    const reportEditor = {
        editingId: attendeeEditId,
        saving: attendeeSaving,
        error: attendeeError,
        roleLists,
        onStart: handleStartAttendeeEdit,
        onClose: () => {
            setAttendeeError('');
            setAttendeeEditId(null);
        },
        onSave: handleSaveAttendees,
    };

    const photoEditor = {
        addLecturePhoto: handleEmptySlotUpload,
        replaceLecturePhoto: handleReplaceLecturePhotoInline,
        replaceHeritagePhoto: handleReplaceHeritagePhotoInline,
        updateHeritageCaption: handleUpdateHeritageCaption,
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
                    <ReportPages model={model} editor={reportEditor} />
                    <PlanPage
                        model={model}
                        signatureSrc={signatureSrc}
                        customSize={customSize}
                        onEditSignature={onChangeSignature ? focusPlanSignature : null}
                        pageNumber={planPageNumber}
                    />
                </>
            );
        }
        if (tab === 'photos') {
            return <PhotosPages entries={photoEntries} editable editor={photoEditor} />;
        }
        if (rosterLocked) {
            return (
                <div className="mx-auto w-full max-w-md rounded-3xl border border-white/80 bg-white/75 backdrop-blur-xl p-6 text-center shadow-glass">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                        <Lock size={22} />
                    </div>
                    <h3 className="text-[15px] font-bold text-[#1C2B3A]">명단 금고가 잠겨 있어요</h3>
                    <p className="mt-2 text-[12.5px] leading-relaxed text-[#5C6F82]">
                        명단·변경 문서는 이 기기의 암호화 금고를 열면 문서 작성과 출력이 가능합니다.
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
                              <PlanPage model={model} signatureSrc={signatureSrc} customSize={customSize} pageNumber={planPageNumber} />
                          </>
                      )}
                      {tab === 'photos' && <PhotosPages entries={printPhotoEntries} />}
                      {tab === 'roster' && !rosterLocked && <RosterPages roster={normalizedRoster} />}
                  </div>,
                  document.body
              )
            : null;

    const realPhotoCount = photoEntries.filter((entry) => entry.kind !== 'empty').length;
    const emptySlotCount = photoEntries.length - realPhotoCount;
    const skippedLectureCount = skipEmptyPhotos ? missingPhotoLectures.length : 0;
    const tabNote =
        tab === 'photos'
            ? photoEntries.length > 0
                ? `사진 ${realPhotoCount}장${
                      emptySlotCount > 0 ? ` · 빈 사진 칸 ${emptySlotCount}개(바로 업로드)` : ''
                  }${skippedLectureCount > 0 ? ` · 사진 없는 강습 ${skippedLectureCount}건 건너뜀` : ''} · ${Math.ceil(
                      photoEntries.length / 2
                  )}쪽`
                : skippedLectureCount > 0
                  ? `사진 없는 강습 ${skippedLectureCount}건은 건너뛰었습니다 — 옵션을 끄면 빈 칸으로 출력됩니다`
                  : ''
            : tab === 'report'
              ? `${model.monthGroups.reduce((sum, g) => sum + g.rows.length, 0)}건의 강습 · ${model.year}년 · 참석자 칸의 ✎로 명단 편집, 위 「계획서 편집」에서 연중 교육 개요·특별 일정·서명 변경`
              : tab === 'roster' && !rosterLocked
                ? `구성원 ${normalizedRoster.members.length}명 · 변경·신규 ${
                      normalizedRoster.changes.filter((c) => CHANGE_ROWS_OF(c).length > 0).length
                  }건 — 위 편집 칸에서 바로 추가·변경하면 미리보기·인쇄·한글이 함께 바뀝니다`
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
                    aria-label="문서 작성"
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
                                    문서 작성
                                </h2>
                                <p
                                    className="text-[11.5px] font-medium text-[#68798A] truncate"
                                    title="문서 안에서 사진·참석 명단·서명을 바로 고칠 수 있어요"
                                >
                                    {organizationName ? `${organizationName} · ` : ''}
                                    {model.year}년 전수교육 보고서
                                    <span className="hidden sm:inline text-[#2E6768]"> · 문서에서 바로 고치기</span>
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="문서 작성 닫기"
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
                            aria-label="문서 작성 탭"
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

                    {/* 전승사진 바로 추가 — 사진 통합 탭 상단 슬림 존 (드래그 앤 드랍 + 사진 선택) */}
                    {tab === 'photos' && (
                        <HeritageQuickAddBar
                            count={heritagePhotos.length}
                            processing={heritageProcessing}
                            onAddFiles={onAddHeritagePhotos}
                        />
                    )}

                    {/* 사진 통합 옵션 — 사진이 0장인 강습을 건너뛸지 (기본 ON) */}
                    {tab === 'photos' && (
                        <div
                            data-skip-empty-photos-bar
                            className="px-3 sm:px-6 py-2 border-b border-white/70 bg-white/40 shrink-0"
                        >
                            <label
                                data-skip-empty-photos-toggle
                                className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-[#1E3552]/10 bg-white/70 px-3 py-2 cursor-pointer select-none hover:bg-white/90 transition-colors"
                            >
                                <input
                                    type="checkbox"
                                    data-skip-empty-photos
                                    checked={skipEmptyPhotos}
                                    onChange={(e) => setSkipEmptyPhotos(e.target.checked)}
                                    className="h-4 w-4 shrink-0 rounded border-[#1E3552]/30 accent-[#1E3552]"
                                />
                                <span className="text-[12.5px] font-bold text-[#1C2B3A] whitespace-nowrap">
                                    사진 없는 강습 건너뛰기
                                </span>
                                <span className="text-[11px] font-medium text-[#68798A]">
                                    빈칸 없이 이어 붙이고 실제 사진 일자 표시
                                </span>
                                {missingPhotoLectures.length > 0 && (
                                    <span
                                        data-skip-empty-photos-count
                                        className="ml-auto shrink-0 rounded-full bg-[#1E3552]/[0.06] border border-[#1E3552]/10 px-2 py-0.5 text-[10.5px] font-bold text-[#2E6768] whitespace-nowrap"
                                    >
                                        사진 없는 강습 {missingPhotoLectures.length}건
                                    </span>
                                )}
                            </label>
                        </div>
                    )}

                    {/* 본문 — A4 페이지 */}
                    <div
                        ref={bodyScrollRef}
                        className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-2.5 sm:px-6 py-4 sm:py-5 bg-[#EEE9E1]/60"
                    >
                        {tabNote && (
                            <p data-tab-note className="mb-3 text-center text-[11.5px] font-medium text-[#7A8B9B]">
                                {tabNote}
                            </p>
                        )}
                        {tab === 'report' && onChangeSettings && (
                            <div data-plan-inline-wrap className="mx-auto mb-4 w-full max-w-[794px]">
                                <PlanInlineEditor
                                    settings={reportSettings}
                                    onChangeSettings={onChangeSettings}
                                    customSignature={customSignature}
                                    onChangeSignature={onChangeSignature}
                                    open={planEditorOpen}
                                    onToggle={() => setPlanEditorOpen((v) => !v)}
                                    blockRef={planEditorRef}
                                />
                            </div>
                        )}
                        {tab === 'photos' && (
                            <HeritageInlineList
                                photos={heritagePhotos}
                                lectures={lectures}
                                registeredIds={registeredCalendarIds}
                                onDateChange={handleHeritageDateChange}
                                onCaptionChange={handleHeritageCaptionChange}
                                onOpenCalendar={handleOpenHeritageCalendar}
                                onRemove={onRemoveHeritagePhoto}
                            />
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
                        {tab === 'roster' && !rosterLocked && onChangeRoster && (
                            <div data-roster-inline-wrap className="mx-auto mb-4 w-full max-w-[794px]">
                                <RosterInlineEditor
                                    roster={editorRoster}
                                    roleLists={roleLists}
                                    targetYear={normalizedRoster.targetYear}
                                    onChangeRoster={onChangeRoster}
                                    onOpenSettings={onOpenSettings}
                                />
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

                    {/* 전승사진 캘린더 역추가 — 확인 창에서 「추가」를 눌러야만 일정이 만들어진다 (자동 등록 금지) */}
                    {calendarPhoto && (
                        <div
                            data-heritage-calendar-backdrop
                            className="absolute inset-0 z-[45] flex items-end sm:items-center justify-center bg-[#101B2A]/45 backdrop-blur-sm p-0 sm:p-5"
                            onClick={() => {
                                if (!calendarBusy) setCalendarPhotoId(null);
                            }}
                        >
                            <HeritageCalendarForm
                                key={calendarPhoto.id}
                                photo={calendarPhoto}
                                roleLists={roleLists}
                                busy={calendarBusy}
                                error={calendarError}
                                onCancel={() => {
                                    if (!calendarBusy) setCalendarPhotoId(null);
                                }}
                                onConfirm={(payload) => handleConfirmHeritageCalendar(calendarPhoto, payload)}
                            />
                        </div>
                    )}
                </div>
            </div>
            {printPortal}
        </>
    );
};

// 인쇄 포털에서만 쓰는 아이콘 참조 유지 방지용으로 Eye 는 더보기 힌트에 사용하지 않는다 — 제거
export default ReportPreviewModal;
