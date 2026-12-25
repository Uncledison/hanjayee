import { useEffect, useMemo, useRef } from 'react';
import { X, ImagePlus, Trash2, SlidersHorizontal } from 'lucide-react';
import {
    DEFAULT_PART2_TITLE,
    DEFAULT_PART3_TITLE,
    resolvePartTitles,
} from '../utils/reportSettings';
import { NO_EXIF_BADGE, monthLabelOf } from '../utils/heritagePhotos';

const SettingsModal = ({
    settings,
    onChangeSettings,
    photos,
    processing,
    onAddFiles,
    onUpdatePhoto,
    onRemovePhoto,
    onClearPhotos,
    onClose,
}) => {
    const fileInputRef = useRef(null);
    const titles = resolvePartTitles(settings);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    // photos 는 이미 날짜순 정렬 상태 — 월별로 묶어서 보여준다
    const monthGroups = useMemo(() => {
        const groups = [];
        const index = new Map();
        photos.forEach((photo) => {
            const month = monthLabelOf(photo.date) || '날짜 없음';
            if (!index.has(month)) {
                index.set(month, groups.length);
                groups.push({ month, items: [] });
            }
            groups[index.get(month)].items.push(photo);
        });
        return groups;
    }, [photos]);

    const handleFileChange = (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length > 0) onAddFiles(files);
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-sm p-0 sm:p-3"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="설정"
                data-settings-modal
                className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[90dvh] flex flex-col animate-fade-in"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-4 pt-4 pb-3 shrink-0 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                        <SlidersHorizontal size={17} className="text-indigo-500" strokeWidth={1.8} />
                        <h3 className="text-base font-bold text-slate-800">설정</h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="설정 닫기"
                        className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 py-4 space-y-6">
                    {/* 보고서 제목 */}
                    <section>
                        <h4 className="text-xs font-bold text-slate-500 tracking-wide mb-2.5">보고서 제목</h4>
                        <div className="space-y-3">
                            <div>
                                <label htmlFor="report-part2-title" className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    2부 제목 <span className="font-normal text-slate-400">· 전수장학생 사진 페이지</span>
                                </label>
                                <input
                                    id="report-part2-title"
                                    data-report-title="part2"
                                    aria-label="2부 제목"
                                    type="text"
                                    value={settings.part2Title}
                                    placeholder={DEFAULT_PART2_TITLE}
                                    onChange={(e) => onChangeSettings({ part2Title: e.target.value })}
                                    className="block w-full text-sm font-medium !py-2.5 !px-3"
                                />
                            </div>
                            <div>
                                <label htmlFor="report-part3-title" className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    3부 제목 <span className="font-normal text-slate-400">· 전승사진 페이지</span>
                                </label>
                                <input
                                    id="report-part3-title"
                                    data-report-title="part3"
                                    aria-label="3부 제목"
                                    type="text"
                                    value={settings.part3Title}
                                    placeholder={DEFAULT_PART3_TITLE}
                                    onChange={(e) => onChangeSettings({ part3Title: e.target.value })}
                                    className="block w-full text-sm font-medium !py-2.5 !px-3"
                                />
                            </div>
                        </div>
                        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                            비워 두면 기본값 ‘{DEFAULT_PART2_TITLE}’ · ‘{DEFAULT_PART3_TITLE}’으로 나옵니다.
                            <br />
                            문서에는 2부 <span className="font-semibold text-slate-500">{titles.part2Title}</span>, 3부{' '}
                            <span className="font-semibold text-slate-500">{titles.part3Title}</span> 로 인쇄됩니다.
                        </p>
                    </section>

                    {/* 전승사진 */}
                    <section>
                        <div className="flex items-center justify-between mb-1">
                            <h4 className="text-xs font-bold text-slate-500 tracking-wide">전승사진</h4>
                            <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full" data-heritage-count>
                                {photos.length}장
                            </span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-slate-400 mb-3">
                            사진을 넣으면 촬영날짜 순으로 월별 정리해 1부 일정표와 2부 ‘{titles.part2Title}’ 뒤에 3부 ‘{titles.part3Title}’ 페이지로
                            붙습니다. 한 쪽에 사진 2장, 글꼴과 위계는 2부와 같습니다.
                        </p>

                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            data-heritage-input
                            className="hidden"
                            onChange={handleFileChange}
                        />
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                data-heritage-add
                                onClick={() => fileInputRef.current?.click()}
                                className="flex-1 flex items-center justify-center gap-1.5 bg-indigo-500 hover:bg-indigo-600 text-white text-sm font-semibold py-2.5 px-3 rounded-xl transition-all active:scale-[0.98] shadow-lg shadow-indigo-500/20"
                            >
                                <ImagePlus size={16} strokeWidth={1.9} />
                                사진 추가
                            </button>
                            {photos.length > 0 && (
                                <button
                                    type="button"
                                    data-heritage-clear
                                    onClick={onClearPhotos}
                                    className="text-xs font-semibold text-slate-500 hover:text-red-500 hover:bg-red-50 px-3 py-2.5 rounded-xl transition-colors"
                                >
                                    전체 비우기
                                </button>
                            )}
                        </div>

                        {processing > 0 && (
                            <p data-heritage-processing className="mt-2.5 text-[11px] font-medium text-indigo-500">
                                사진을 불러오는 중… ({processing}장 남음)
                            </p>
                        )}

                        {photos.length === 0 ? (
                            <div className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center">
                                <p className="text-xs font-medium text-slate-400">아직 전승사진이 없습니다.</p>
                                <p className="text-[11px] text-slate-400 mt-1">사진을 고르면 촬영날짜 순으로 정리됩니다.</p>
                            </div>
                        ) : (
                            <div className="mt-4 space-y-4" data-heritage-list>
                                {monthGroups.map((group) => (
                                    <div key={group.month} data-heritage-month={group.month}>
                                        <div className="flex items-center justify-between px-1 mb-1.5">
                                            <span className="text-xs font-bold text-slate-600">{group.month}</span>
                                            <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                                                {group.items.length}장
                                            </span>
                                        </div>
                                        <div className="space-y-2">
                                            {group.items.map((photo) => (
                                                <div
                                                    key={photo.id}
                                                    data-heritage-item
                                                    data-date={photo.date}
                                                    data-caption={photo.caption}
                                                    className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-2xl p-2"
                                                >
                                                    <img
                                                        src={photo.previewUrl}
                                                        alt={photo.caption}
                                                        className="w-12 h-12 rounded-xl object-cover bg-white border border-slate-200 shrink-0"
                                                    />
                                                    <div className="flex-1 min-w-0 space-y-1">
                                                        <input
                                                            type="date"
                                                            aria-label="사진 촬영날짜"
                                                            data-heritage-date
                                                            value={photo.date}
                                                            onChange={(e) => {
                                                                if (e.target.value) onUpdatePhoto(photo.id, { date: e.target.value });
                                                            }}
                                                            className="block w-full text-[11px] font-semibold text-slate-600 !py-1 !px-2"
                                                        />
                                                        <input
                                                            type="text"
                                                            aria-label="사진 캡션"
                                                            data-heritage-caption
                                                            value={photo.caption}
                                                            placeholder="사진 이름"
                                                            onChange={(e) => onUpdatePhoto(photo.id, { caption: e.target.value })}
                                                            className="block w-full text-xs font-medium text-slate-800 !py-1 !px-2"
                                                        />
                                                        {!photo.dateFromExif && (
                                                            <span
                                                                data-no-exif-badge
                                                                className="inline-flex items-center text-[9px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-600 border border-amber-100"
                                                            >
                                                                {NO_EXIF_BADGE}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        aria-label="사진 삭제"
                                                        onClick={() => onRemovePhoto(photo.id)}
                                                        className="p-2 rounded-xl text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors shrink-0"
                                                    >
                                                        <Trash2 size={15} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                </div>

                <div className="px-4 py-3 border-t border-slate-100 shrink-0">
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors active:scale-[0.99]"
                    >
                        닫기
                    </button>
                </div>
            </div>
        </div>
    );
};

export default SettingsModal;
