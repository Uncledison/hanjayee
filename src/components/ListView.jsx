import { useMemo, useState, useEffect } from 'react';
import { format, parseISO, isSameMonth } from 'date-fns';
import { ko } from 'date-fns/locale';
import { ChevronDown, Clock, Pen, ArrowUp, Camera, FileDown, FileText, Eye } from 'lucide-react';
import { useLecture } from '../context/useLecture';
import { downloadWordFile } from '../utils/wordGenerator';
import { downloadHwpxFile, downloadPhotosHwpxFile, downloadRosterHwpxFile } from '../utils/hwpxGenerator';
import { emptyRoster } from '../utils/rosterStorage';
import { attendeeSummaryOf, lectureTitleOf } from '../utils/reportHelpers';

// 목록 한 줄 — PC 오른쪽 패널과 모바일 목록이 같은 모양을 쓴다
const LectureRow = ({ lecture, photos, selected, onEdit, onSelectDate }) => {
    const date = parseISO(lecture.date);
    const title = lectureTitleOf(lecture);
    const subtitle = attendeeSummaryOf(lecture);
    return (
        <div
            role="button"
            tabIndex={0}
            data-lecture-row={lecture.id}
            data-lecture-date={lecture.date}
            onClick={() => {
                if (onSelectDate) onSelectDate(lecture.date);
                onEdit(lecture);
            }}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (onSelectDate) onSelectDate(lecture.date);
                    onEdit(lecture);
                }
            }}
            className={`group relative flex items-center gap-3 rounded-2xl border px-3 py-3 lg:px-3.5 cursor-pointer transition-all active:scale-[0.995] ${
                selected
                    ? 'bg-white border-[#1E3552]/45 shadow-[0_8px_22px_-14px_rgba(30,53,82,0.5)] ring-1 ring-[#1E3552]/20'
                    : 'bg-white/70 border-white/80 hover:bg-white shadow-[0_3px_12px_-8px_rgba(30,53,82,0.22)]'
            }`}
        >
            <div className="w-[78px] sm:w-[92px] shrink-0 leading-tight">
                <div className="text-[13px] sm:text-[13.5px] font-bold text-[#1C2B3A] whitespace-nowrap">
                    {format(date, 'M월 d일', { locale: ko })}{' '}
                    <span className="font-semibold text-[#5C6F82]">({format(date, 'E', { locale: ko })})</span>
                </div>
                <div className="mt-1 flex items-center gap-1 text-[10.5px] font-medium text-[#7A8B9B]">
                    <Clock size={10} />
                    <span className="whitespace-nowrap">
                        {lecture.startTime || '--:--'}
                    </span>
                </div>
            </div>

            <div className="min-w-0 flex-1 pl-3 border-l border-[#1E3552]/10">
                <div className="truncate text-[13.5px] sm:text-[14px] font-bold text-[#1C2B3A]">{title}</div>
                <div className="mt-0.5 truncate text-[11.5px] sm:text-[12px] font-medium text-[#68798A]">
                    {subtitle}
                </div>
            </div>

            {photos.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                    {/* 좁은 화면(sm 미만)에서는 썸네일 대신 카메라+장수 배지만 보여 준다 */}
                    <div className="hidden sm:flex items-center gap-1.5">
                        {photos.slice(0, 2).map((photo) => {
                            const label = photo.attendee_name ? `${photo.attendee_name} 전승사진` : '전승사진';
                            return (
                                <img
                                    key={photo.id}
                                    src={photo.photo_url}
                                    alt={label}
                                    loading="lazy"
                                    className="block w-10 h-10 lg:w-11 lg:h-11 object-cover rounded-xl border border-white shadow-[0_2px_6px_rgba(30,53,82,0.18)] bg-slate-100"
                                />
                            );
                        })}
                    </div>
                    <span
                        data-photo-badge={photos.length}
                        aria-label={`사진 ${photos.length}장`}
                        title={`사진 ${photos.length}장`}
                        className="inline-flex shrink-0 items-center gap-0.5 sm:gap-1 rounded-full border border-[#2E6768]/25 bg-[#2E6768]/[0.08] px-1.5 sm:px-2 py-[3px] text-[10px] sm:text-[10.5px] font-bold leading-none tabular-nums text-[#2E6768]"
                    >
                        <Camera size={11} strokeWidth={2.2} className="shrink-0" />
                        {photos.length}
                    </span>
                </div>
            )}

            <button
                type="button"
                aria-label={`${title} 수정`}
                title="수정"
                onClick={(e) => {
                    e.stopPropagation();
                    if (onSelectDate) onSelectDate(lecture.date);
                    onEdit(lecture);
                }}
                className="shrink-0 p-1.5 rounded-lg text-[#7A8B9B] hover:text-[#1E3552] hover:bg-[#1E3552]/[0.06] transition-colors opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
            >
                <Pen size={14} />
            </button>
        </div>
    );
};

const ListView = ({
    onEdit,
    reportSettings,
    heritagePhotos = [],
    roster,
    roleLists,
    vaultStatus = 'none',
    onOpenSettings,
    focusMonth = null,
    selectedDate = null,
    onSelectDate,
    onOpenPreview,
}) => {
    const { lectures, getPhotosForLecture } = useLecture();
    const [showScrollTop, setShowScrollTop] = useState(false);
    // null | 'report' | 'photos' | 'roster' | 'word' — 더보기 메뉴에서 내려받는 중 표시
    const [exporting, setExporting] = useState(null);
    const [moreOpen, setMoreOpen] = useState(false);
    // 금고가 잠긴 상태에서 「명단·변경」을 누르면 인라인 안내를 보여 준다
    const [rosterPrompt, setRosterPrompt] = useState(null); // null | 'locked' | 'checking'
    const rosterPromptVisible =
        rosterPrompt && (vaultStatus === 'locked' || vaultStatus === 'checking') && rosterPrompt === vaultStatus;

    useEffect(() => {
        if (focusMonth) return undefined;
        const onScroll = () => setShowScrollTop(window.scrollY > 240);
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, [focusMonth]);

    const visibleLectures = useMemo(() => {
        const sorted = [...lectures].sort(
            (a, b) => new Date(a.date) - new Date(b.date) || (a.startTime || '').localeCompare(b.startTime || '')
        );
        if (!focusMonth) return sorted;
        return sorted.filter((lecture) => {
            try {
                return isSameMonth(parseISO(lecture.date), focusMonth);
            } catch {
                return false;
            }
        });
    }, [lectures, focusMonth]);

    const groupedLectures = useMemo(() => {
        const groups = {};
        visibleLectures.forEach((lecture) => {
            const monthKey = format(parseISO(lecture.date), 'yyyy년 M월');
            if (!groups[monthKey]) groups[monthKey] = [];
            groups[monthKey].push(lecture);
        });
        return groups;
    }, [visibleLectures]);

    const monthKeys = Object.keys(groupedLectures);

    // 한글·워드 출력 — 더보기 (HWPX · Word) 보조 메뉴에서 실행
    const runExport = async (kind, task) => {
        if (exporting) return;
        setExporting(kind);
        try {
            await task();
        } finally {
            setExporting(null);
        }
    };

    const handleReportHwpxDownload = () =>
        runExport('report', () => downloadHwpxFile(lectures, { reportSettings, roster }));

    const handlePhotosHwpxDownload = () =>
        runExport('photos', () =>
            downloadPhotosHwpxFile(lectures, getPhotosForLecture, { heritagePhotos, roster, roleLists })
        );

    const handleRosterHwpxDownload = () => {
        // 금고가 잠겨 있거나 상태를 확인하는 중이면 먼저 잠금을 풀도록 안내한다
        if (vaultStatus === 'locked' || vaultStatus === 'checking') {
            setRosterPrompt(vaultStatus);
            return;
        }
        setRosterPrompt(null);
        runExport('roster', () => downloadRosterHwpxFile(roster));
    };

    // 잠긴 금고 대신 빈 양식으로 출력 — 안내 문구(alert) 없이 바로 내려받는다
    const handleBlankRosterHwpxDownload = () => {
        setRosterPrompt(null);
        runExport('roster', () => downloadRosterHwpxFile(emptyRoster(), { silentEmpty: true }));
    };

    const handleWordDownload = () => runExport('word', () => downloadWordFile(lectures));

    if (lectures.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400 glass-panel mx-2 mt-4">
                <p>등록된 강의가 없습니다.</p>
                <p className="text-sm mt-2">캘린더에서 일정을 추가해주세요.</p>
            </div>
        );
    }

    const panelTitle = focusMonth ? `${format(focusMonth, 'M')}월 강습 목록` : '강습 목록';

    return (
        <div
            className={`animate-fade-in relative ${focusMonth ? 'flex h-full min-h-0 flex-1 flex-col' : 'min-h-full pb-24'} px-0.5`}
            data-list-view
            data-list-mode={focusMonth ? 'month' : 'all'}
        >
            <div className="flex items-center justify-between px-1 mb-3 shrink-0">
                <h2 className="text-[19px] lg:text-[21px] font-bold text-[#1C2B3A] tracking-tight">
                    {panelTitle}{' '}
                    <span className="text-[15px] font-semibold text-[#1E3552]">({visibleLectures.length}건)</span>
                </h2>
                {!focusMonth && (
                    <span className="text-xs font-medium text-[#7A8B9B]">전체 {lectures.length}건</span>
                )}
            </div>

            {visibleLectures.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#1E3552]/15 bg-white/40 px-4 py-12 text-center">
                    <p className="text-sm font-semibold text-[#5C6F82]">이 달에는 등록된 강습이 없어요.</p>
                    <p className="text-xs text-[#8393A2]">달력에서 날짜를 눌러 새 일정을 추가할 수 있어요.</p>
                </div>
            ) : (
                <div className={`space-y-5 ${focusMonth ? 'min-h-0 flex-1 overflow-y-auto custom-scrollbar pr-1' : ''}`}>
                    {monthKeys.map((month) => (
                        <div key={month}>
                            {!focusMonth && (
                                /* 모바일 — 스크롤 시 슬림 고정 바(실제 높이 49px) 바로 아래에 현재 월 제목이 붙어 따라온다.
                                   부모 래퍼(div key={month}) 안에 있어야 다음 달 제목이 와서 밀어 올린다. */
                                <div
                                    data-month-sticky={month}
                                    className="sticky top-[49px] lg:top-0 z-30 -mx-1 mb-2 flex items-center justify-between border-b border-[#1E3552]/10 bg-[#F8F4EE]/95 px-1 pb-2 pt-1.5 text-[15px] font-bold text-[#1C2B3A] backdrop-blur-md shadow-[0_10px_14px_-14px_rgba(30,53,82,0.35)]"
                                >
                                    <span className="flex items-center gap-2">
                                        <span className="w-1.5 h-4 bg-[#B0362B] rounded-full" />
                                        {month}
                                    </span>
                                    <span className="text-[11px] font-bold text-[#1E3552] bg-[#1E3552]/[0.07] px-2.5 py-0.5 rounded-full">
                                        {groupedLectures[month].length}건
                                    </span>
                                </div>
                            )}
                            <div className="space-y-2">
                                {groupedLectures[month].map((lecture) => (
                                    <LectureRow
                                        key={lecture.id}
                                        lecture={lecture}
                                        photos={getPhotosForLecture(lecture.id)}
                                        selected={!!selectedDate && selectedDate === lecture.date}
                                        onEdit={onEdit}
                                        onSelectDate={onSelectDate}
                                    />
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* 더보기 (HWPX · Word) — 기본 화면은 단순하게, 보조 출력은 여기 안으로 */}
            <div className="mt-4 flex flex-col items-end shrink-0">
                <button
                    type="button"
                    data-more-exports
                    aria-expanded={moreOpen}
                    onClick={() => setMoreOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-semibold text-[#47607A] hover:text-[#1E3552] hover:bg-white/60 transition-colors"
                >
                    더보기
                    <ChevronDown size={14} className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
                </button>

                {moreOpen && (
                    <div
                        data-more-menu
                        className="mt-1.5 w-full rounded-2xl border border-white/80 bg-white/75 backdrop-blur-xl p-2.5 shadow-glass-sm animate-fade-in"
                    >
                        <div className="grid grid-cols-2 gap-1.5">
                            <button
                                type="button"
                                data-export-report
                                onClick={handleReportHwpxDownload}
                                disabled={!!exporting}
                                className="flex items-center gap-1.5 rounded-xl border border-[#1E3552]/10 bg-white/80 hover:bg-white px-2.5 py-2 text-[12px] font-semibold text-[#1E3552] transition-colors disabled:opacity-60"
                            >
                                <FileDown size={13} className="shrink-0" />
                                {exporting === 'report' ? '생성 중...' : '실적·계획 한글 다운'}
                            </button>
                            <button
                                type="button"
                                data-export-photos
                                onClick={handlePhotosHwpxDownload}
                                disabled={!!exporting}
                                className="flex items-center gap-1.5 rounded-xl border border-[#1E3552]/10 bg-white/80 hover:bg-white px-2.5 py-2 text-[12px] font-semibold text-[#1E3552] transition-colors disabled:opacity-60"
                            >
                                <FileDown size={13} className="shrink-0" />
                                {exporting === 'photos' ? '생성 중...' : '사진 통합 한글 다운'}
                            </button>
                            <button
                                type="button"
                                data-export-roster
                                onClick={handleRosterHwpxDownload}
                                disabled={!!exporting}
                                className="flex items-center gap-1.5 rounded-xl border border-[#1E3552]/10 bg-white/80 hover:bg-white px-2.5 py-2 text-[12px] font-semibold text-[#1E3552] transition-colors disabled:opacity-60"
                            >
                                <FileDown size={13} className="shrink-0" />
                                {exporting === 'roster' ? '생성 중...' : '명단·변경 한글 다운'}
                            </button>
                            <button
                                type="button"
                                data-export-word
                                onClick={handleWordDownload}
                                disabled={!!exporting}
                                className="flex items-center gap-1.5 rounded-xl border border-[#1E3552]/10 bg-white/80 hover:bg-white px-2.5 py-2 text-[12px] font-semibold text-[#1E3552] transition-colors disabled:opacity-60"
                            >
                                <FileText size={13} className="shrink-0" />
                                {exporting === 'word' ? '생성 중...' : '워드 다운'}
                            </button>
                        </div>
                        {onOpenPreview && (
                            <button
                                type="button"
                                onClick={onOpenPreview}
                                className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#1E3552]/[0.07] hover:bg-[#1E3552]/[0.12] px-2.5 py-2 text-[12px] font-semibold text-[#1E3552] transition-colors"
                            >
                                <Eye size={13} /> 문서 작성에서 한글·PDF 다운
                            </button>
                        )}
                    </div>
                )}

                {rosterPromptVisible && (
                    <div
                        data-roster-lock-prompt
                        role="status"
                        className="mt-2 w-full rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 space-y-2"
                    >
                        {rosterPrompt === 'locked' ? (
                            <p className="font-semibold leading-relaxed">
                                금고가 잠겨 있어요. 명단을 출력하려면 설정에서 금고를 먼저 열어 주세요.
                            </p>
                        ) : (
                            <p className="font-semibold leading-relaxed">
                                금고 상태를 확인하는 중이에요. 잠시 후 다시 눌러 주세요.
                            </p>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                            {rosterPrompt === 'locked' && (
                                <button
                                    type="button"
                                    data-roster-open-vault
                                    onClick={() => {
                                        setRosterPrompt(null);
                                        if (onOpenSettings) onOpenSettings();
                                    }}
                                    className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-3 py-2 transition-colors"
                                >
                                    설정에서 금고 열기
                                </button>
                            )}
                            {rosterPrompt === 'locked' && (
                                <button
                                    type="button"
                                    data-roster-blank-download
                                    onClick={handleBlankRosterHwpxDownload}
                                    disabled={!!exporting}
                                    className="rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-amber-700 text-xs font-semibold px-3 py-2 transition-colors disabled:opacity-60"
                                >
                                    빈 양식 다운
                                </button>
                            )}
                            <button
                                type="button"
                                data-roster-lock-prompt-close
                                onClick={() => setRosterPrompt(null)}
                                className="rounded-xl px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-100 transition-colors"
                            >
                                닫기
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {showScrollTop && !focusMonth && (
                <button
                    type="button"
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    aria-label="맨 위로"
                    className="fixed bottom-[92px] right-5 z-30 w-10 h-10 rounded-full bg-white/90 backdrop-blur-md border border-white shadow-lg text-[#47607A] hover:text-[#1E3552] hover:bg-white flex items-center justify-center transition-all active:scale-95"
                >
                    <ArrowUp size={18} />
                </button>
            )}
        </div>
    );
};

export default ListView;
