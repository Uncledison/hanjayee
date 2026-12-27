import { useMemo, useState, useEffect } from 'react';
import { format, parseISO } from 'date-fns';
import { ko } from 'date-fns/locale';
import { FileDown, MapPin, Users, Clock, Pen, Trash2, ArrowUp, Camera } from 'lucide-react';
import { useLecture } from '../context/useLecture';
import { downloadWordFile } from '../utils/wordGenerator';
import { downloadHwpxFile, downloadPhotosHwpxFile, downloadRosterHwpxFile } from '../utils/hwpxGenerator';
import { emptyRoster } from '../utils/rosterStorage';

const ListView = ({
    onEdit,
    reportSettings,
    heritagePhotos = [],
    roster,
    roleLists,
    vaultStatus = 'none',
    onOpenSettings,
}) => {
    const { lectures, deleteLecture, getPhotosForLecture } = useLecture();
    const [showScrollTop, setShowScrollTop] = useState(false);
    // null | 'report' | 'photos' | 'roster' — 버튼별 생성 중 표시
    const [exporting, setExporting] = useState(null);
    // 금고가 잠긴 상태에서 「명단·변경」을 누르면 인라인 안내를 보여 준다
    const [rosterPrompt, setRosterPrompt] = useState(null); // null | 'locked' | 'checking'
    const rosterPromptVisible =
        rosterPrompt && (vaultStatus === 'locked' || vaultStatus === 'checking') && rosterPrompt === vaultStatus;

    useEffect(() => {
        const onScroll = () => {
            setShowScrollTop(window.scrollY > 240);
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    const groupedLectures = useMemo(() => {
        const groups = {};
        const sorted = [...lectures].sort((a, b) => new Date(a.date) - new Date(b.date));

        sorted.forEach(lecture => {
            const monthKey = format(parseISO(lecture.date), 'yyyy년 M월');
            if (!groups[monthKey]) groups[monthKey] = [];
            groups[monthKey].push(lecture);
        });

        return groups;
    }, [lectures]);

    const monthKeys = Object.keys(groupedLectures);

    const getCategory = (l) => l.category || '교육';

    // 한글 출력 3종
    //   ① 실적·계획 — 실적보고서 + 내년도 전수교육 계획서
    //   ② 사진 통합 — 모든 강의 사진(과 전승사진)을 날짜순으로 한 보고서로
    //   ③ 명단·변경 — 이 기기에 저장된 보유자·전수장학생 명단 + 변경 및 신규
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

    const handleDelete = (id) => {
        if (window.confirm('정말 이 강의를 삭제하시겠습니까?')) {
            deleteLecture(id);
        }
    };

    if (lectures.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400 glass-panel mx-4 mt-8">
                <p>등록된 강의가 없습니다.</p>
                <p className="text-sm mt-2">캘린더에서 일정을 추가해주세요.</p>
            </div>
        );
    }

    return (
        <div className="pb-24 px-1 animate-fade-in relative min-h-full">
            <div className="px-4 mb-2 mt-2 space-y-2">
                <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-500 font-medium">총 {lectures.length}건</span>
                    <button
                        onClick={() => downloadWordFile(lectures)}
                        className="text-sm bg-green-600 hover:bg-green-700 text-white px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-colors shadow-lg shadow-green-600/20 font-medium"
                    >
                        <FileDown size={14} /> 워드 출력
                    </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="한글 출력 3종">
                    <button
                        type="button"
                        onClick={handleReportHwpxDownload}
                        disabled={!!exporting}
                        title="실적보고서 + 내년도 전수교육 계획서"
                        aria-label="한글 출력: 실적보고서와 내년도 계획서"
                        className="text-[13px] bg-sky-600 hover:bg-sky-700 text-white px-2 py-2 rounded-xl flex items-center justify-center gap-1 whitespace-nowrap transition-colors shadow-md shadow-sky-600/20 font-semibold disabled:opacity-60"
                    >
                        <FileDown size={14} className="shrink-0" /> {exporting === 'report' ? '생성 중...' : '실적·계획'}
                    </button>
                    <button
                        type="button"
                        onClick={handlePhotosHwpxDownload}
                        disabled={!!exporting}
                        title="전수장학생 전수 및 공연사진 (날짜순 통합)"
                        aria-label="한글 출력: 전수 및 공연사진 통합"
                        className="text-[13px] bg-violet-600 hover:bg-violet-700 text-white px-2 py-2 rounded-xl flex items-center justify-center gap-1 whitespace-nowrap transition-colors shadow-md shadow-violet-600/20 font-semibold disabled:opacity-60"
                    >
                        <FileDown size={14} className="shrink-0" /> {exporting === 'photos' ? '생성 중...' : '사진 통합'}
                    </button>
                    <button
                        type="button"
                        onClick={handleRosterHwpxDownload}
                        disabled={!!exporting}
                        title="보유자·전수장학생 명단 + 변경 및 신규 (이 기기 전용)"
                        aria-label="한글 출력: 보유자·전수장학생 명단과 변경사유"
                        className="text-[13px] bg-amber-600 hover:bg-amber-700 text-white px-2 py-2 rounded-xl flex items-center justify-center gap-1 whitespace-nowrap transition-colors shadow-md shadow-amber-600/20 font-semibold disabled:opacity-60"
                    >
                        <FileDown size={14} className="shrink-0" /> {exporting === 'roster' ? '생성 중...' : '명단·변경'}
                    </button>
                </div>

                {rosterPromptVisible && (
                    <div
                        data-roster-lock-prompt
                        role="status"
                        className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 space-y-2"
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
                                    빈 양식으로 출력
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

            <div className="space-y-5">
                {monthKeys.map(month => (
                    <div key={month}>
                        <h3 className="text-lg font-bold text-slate-800 mb-2.5 px-3 py-2.5 sticky top-0 z-10 bg-slate-50/95 backdrop-blur-md flex items-center justify-between border-b border-slate-200">
                            <span className="flex items-center gap-2">
                                <span className="w-1.5 h-5 bg-indigo-500 rounded-full"></span>
                                {month}
                            </span>
                            <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full">
                                {groupedLectures[month].length}건
                            </span>
                        </h3>
                        <div className="space-y-2.5 px-2">
                            {groupedLectures[month].map(lecture => {
                                const photos = getPhotosForLecture(lecture.id);
                                return (
                                <div key={lecture.id} className="glass-panel p-3.5 hover:bg-white transition-all group relative overflow-hidden">
                                    <div className="flex justify-between items-start mb-2 relative z-10">
                                        <div className="flex items-center gap-3">
                                            <div className="flex flex-col items-center bg-slate-100 rounded-xl p-2 min-w-[3.3rem] border border-slate-200">
                                                <span className="text-[11px] text-slate-500 font-medium">
                                                    {format(parseISO(lecture.date), 'M월')}
                                                </span>
                                                <span className="font-bold text-xl leading-tight text-slate-800">
                                                    {format(parseISO(lecture.date), 'd')}
                                                </span>
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-2 mb-0.5">
                                                    <span className="text-sm font-bold text-slate-700">
                                                        {format(parseISO(lecture.date), 'EEE', { locale: ko })}요일
                                                    </span>
                                                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${getCategory(lecture) === '전수발표회' ? 'bg-purple-100 text-purple-600' :
                                                        getCategory(lecture) === '전체모임' ? 'bg-orange-100 text-orange-600' :
                                                            getCategory(lecture) === '경연대회' ? 'bg-rose-100 text-rose-600' :
                                                            getCategory(lecture) === '심사' ? 'bg-teal-100 text-teal-600' :
                                                            'bg-blue-100 text-blue-600'
                                                        }`}>
                                                        {getCategory(lecture)}
                                                    </span>
                                                    {photos.length > 0 && (
                                                        <span
                                                            aria-label={`사진 ${photos.length}장`}
                                                            className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full font-semibold bg-sky-50 text-sky-600 border border-sky-100"
                                                        >
                                                            <Camera size={11} />
                                                            {photos.length}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                                                    <Clock size={12} />
                                                    {lecture.startTime} ~ {lecture.endTime}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex gap-1 ml-2">
                                            <button
                                                onClick={() => onEdit(lecture)}
                                                className="p-1.5 text-slate-400 hover:text-indigo-500 hover:bg-slate-100 rounded-lg transition-colors"
                                            >
                                                <Pen size={15} />
                                            </button>
                                            <button
                                                onClick={() => handleDelete(lecture.id)}
                                                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-slate-100 rounded-lg transition-colors"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="space-y-2 text-sm text-slate-600 pl-0.5 relative z-10">
                                        <div className="flex items-center gap-2.5">
                                            <MapPin size={15} className="text-indigo-400 shrink-0" />
                                            <span className="font-medium text-slate-800 text-xs sm:text-sm">{lecture.location}</span>
                                        </div>
                                        <div className="flex items-start gap-2.5">
                                            <Users size={15} className="text-indigo-400 mt-0.5 shrink-0" />
                                            <div className="flex flex-wrap gap-1">
                                                {lecture.attendees.map(a => (
                                                    <span key={a} className="bg-slate-100 px-2 py-0.5 rounded-md text-xs text-slate-600 font-medium border border-slate-200">{a}</span>
                                                ))}
                                                {lecture.customAttendees && lecture.customAttendees.split(',').map(custom => (
                                                    <span key={custom} className="bg-emerald-50 px-2 py-0.5 rounded-md text-xs text-emerald-600 font-medium border border-emerald-100">
                                                        {custom.trim()}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                        {lecture.content && (
                                            <div className="mt-2 pt-2 border-t border-slate-200 text-slate-500 text-xs leading-relaxed">
                                                {lecture.content}
                                            </div>
                                        )}
                                        {photos.length > 0 && (
                                            <div className="flex gap-1.5 overflow-x-auto pb-1">
                                                {photos.map(photo => {
                                                    const label = photo.attendee_name ? `${photo.attendee_name} 전승사진` : '전승사진';
                                                    return (
                                                        <button
                                                            key={photo.id}
                                                            type="button"
                                                            onClick={() => onEdit(lecture)}
                                                            aria-label={`${label} 크게 보기`}
                                                            title={label}
                                                            className="shrink-0 block active:scale-95 transition-transform"
                                                        >
                                                            <img
                                                                src={photo.photo_url}
                                                                alt={label}
                                                                loading="lazy"
                                                                className="block w-14 h-14 sm:w-16 sm:h-16 object-cover rounded-xl border border-slate-200 bg-slate-100 shrink-0"
                                                            />
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </div>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>

            {showScrollTop && (
                <button
                    type="button"
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    aria-label="맨 위로"
                    className="fixed bottom-5 right-5 z-30 w-10 h-10 rounded-full bg-white/90 backdrop-blur-md border border-slate-200 shadow-lg text-slate-600 hover:text-indigo-600 hover:bg-white flex items-center justify-center transition-all active:scale-95"
                >
                    <ArrowUp size={18} />
                </button>
            )}
        </div>
    );
};

export default ListView;
