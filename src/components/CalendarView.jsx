import { useRef, useState } from 'react';
import {
    format,
    startOfMonth,
    endOfMonth,
    eachDayOfInterval,
    isSameDay,
    isSameMonth,
    addMonths,
    startOfWeek,
    endOfWeek,
    parseISO,
} from 'date-fns';
import { ko } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Plus, X, Clock, MapPin, Camera } from 'lucide-react';
import { useLecture } from '../context/useLecture';
import { lectureShortLabel } from '../utils/reportHelpers';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const CalendarView = ({ onOpenForm, onEdit, currentMonth, onMonthChange, selectedDate, onSelectDate }) => {
    const [selectedMultiDate, setSelectedMultiDate] = useState(null);
    const touchStartRef = useRef({ x: 0, y: 0 });
    const justSwipedRef = useRef(false);

    const { getLecturesByDate, getPhotosForLecture } = useLecture();

    const getDatePhotoCount = (dateStr) =>
        getLecturesByDate(dateStr).reduce((sum, l) => sum + getPhotosForLecture(l.id).length, 0);

    const goMonth = (delta) => {
        if (typeof onMonthChange === 'function') onMonthChange(addMonths(currentMonth, delta));
    };

    const handleTouchStart = (e) => {
        if (e.touches.length !== 1) return;
        touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        justSwipedRef.current = false;
    };

    const handleTouchEnd = (e) => {
        if (e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
        const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
        if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            justSwipedRef.current = true;
            goMonth(dx < 0 ? 1 : -1);
        }
    };

    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(currentMonth);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
    const gridDays = eachDayOfInterval({ start: gridStart, end: gridEnd });

    const handleDateClick = (date) => {
        if (justSwipedRef.current) {
            justSwipedRef.current = false;
            return;
        }
        const dateStr = format(date, 'yyyy-MM-dd');
        if (typeof onSelectDate === 'function') onSelectDate(dateStr);
        const dayLectures = getLecturesByDate(dateStr);
        if (dayLectures.length === 1) {
            onEdit(dayLectures[0]);
        } else if (dayLectures.length > 1) {
            setSelectedMultiDate(date);
        } else {
            onOpenForm(date);
        }
    };

    const modalLectures = selectedMultiDate
        ? [...getLecturesByDate(format(selectedMultiDate, 'yyyy-MM-dd'))].sort((a, b) =>
              (a.startTime || '').localeCompare(b.startTime || '')
          )
        : [];

    const selectedMonthValid = selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate);

    return (
        <div
            className="flex flex-col h-full flex-1 min-h-0 animate-fade-in relative touch-pan-y"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            data-calendar-view
        >
            {/* Header */}
            <div className="flex items-center justify-between mb-3 px-1 shrink-0">
                <h2 className="text-[22px] lg:text-[26px] font-bold text-[#1C2B3A] tracking-tight">
                    {format(currentMonth, 'yyyy')}년{' '}
                    <span className="text-[#1E3552]">{format(currentMonth, 'M')}월</span>
                </h2>
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => goMonth(-1)}
                        aria-label="이전 달"
                        className="p-2 rounded-full text-[#4A6079] hover:bg-white hover:text-[#1E3552] hover:shadow-md transition-all active:scale-95"
                    >
                        <ChevronLeft size={22} />
                    </button>
                    <button
                        type="button"
                        onClick={() => goMonth(1)}
                        aria-label="다음 달"
                        className="p-2 rounded-full text-[#4A6079] hover:bg-white hover:text-[#1E3552] hover:shadow-md transition-all active:scale-95"
                    >
                        <ChevronRight size={22} />
                    </button>
                </div>
            </div>

            {/* Weekdays */}
            <div className="grid grid-cols-7 text-center text-[12px] font-semibold tracking-wide pb-2 shrink-0">
                {WEEKDAYS.map((day, i) => (
                    <div
                        key={day}
                        className={`py-1 ${
                            i === 0 ? 'text-[#B0362B]' : i === 6 ? 'text-[#1E3552]' : 'text-[#6D7C8A]'
                        }`}
                    >
                        {day}
                    </div>
                ))}
            </div>

            {/* Calendar Grid — 은은한 격자선 */}
            <div className="jn-cal-grid flex-1" role="grid" aria-label={`${format(currentMonth, 'yyyy년 M월')} 달력`}>
                {gridDays.map((date, idx) => {
                    const col = idx % 7;
                    const inMonth = isSameMonth(date, currentMonth);
                    const isToday = isSameDay(date, new Date());
                    const dateStr = format(date, 'yyyy-MM-dd');
                    const dayLectures = getLecturesByDate(dateStr);
                    const hasLecture = dayLectures.length > 0;
                    const photoCount = getDatePhotoCount(dateStr);
                    const isSelected = selectedMonthValid && selectedDate === dateStr;
                    const label = hasLecture ? lectureShortLabel(dayLectures[0]) : '';
                    // 일정 점 색 — 교육은 단청 홍(#B0362B), 전체모임은 딥 네이비(#1E3552)
                    const eventTone =
                        String(dayLectures[0]?.category || '').trim() === '전체모임' ? 'is-meet' : 'is-edu';

                    if (!inMonth) {
                        return (
                            <div
                                key={dateStr}
                                aria-hidden="true"
                                className="jn-cal-cell is-other min-h-[56px] lg:min-h-[70px]"
                            >
                                <span className="jn-cal-num text-[14px] lg:text-[15px] font-medium leading-none">
                                    {format(date, 'd')}
                                </span>
                            </div>
                        );
                    }

                    return (
                        <button
                            key={dateStr}
                            type="button"
                            role="gridcell"
                            data-calendar-day={dateStr}
                            aria-pressed={isSelected}
                            aria-label={`${format(date, 'M월 d일')}${hasLecture ? `, 강습 ${dayLectures.length}건` : ''}`}
                            onClick={() => handleDateClick(date)}
                            className={`jn-cal-cell min-h-[56px] lg:min-h-[70px] ${
                                col === 0 ? 'is-sun' : ''
                            } ${col === 6 ? 'is-sat' : ''} ${isToday ? 'is-today' : ''} ${
                                isSelected ? 'is-selected' : ''
                            }`}
                        >
                            <span
                                className={`jn-cal-num text-[14px] lg:text-[15px] leading-none ${
                                    isToday
                                        ? isSelected
                                            ? 'font-extrabold text-[#1E3552]'
                                            : 'flex h-6 w-6 items-center justify-center rounded-full bg-[#1E3552] text-white font-bold'
                                        : 'font-medium'
                                }`}
                            >
                                {format(date, 'd')}
                            </span>
                            {hasLecture && (
                                <span className={`jn-cal-event ${eventTone}`}>
                                    <i aria-hidden="true" />
                                    <span className="truncate">{label}</span>
                                    {dayLectures.length > 1 && (
                                        <span className="text-[#6D7C8A]">+{dayLectures.length - 1}</span>
                                    )}
                                </span>
                            )}
                            {photoCount > 0 && (
                                <span
                                    aria-label={`사진 ${photoCount}장`}
                                    className="absolute top-1.5 right-1.5 flex items-center gap-0.5 text-[9px] font-bold leading-none text-[#2E6768]"
                                >
                                    <Camera size={10} />
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {gridDays.length > 0 && selectedMonthValid && !isSameMonth(parseISO(selectedDate), currentMonth) && (
                <p className="sr-only">선택한 날짜는 다른 달에 있습니다.</p>
            )}
            {/* 같은 날 일정이 2개 이상일 때 선택 모달 */}
            {selectedMultiDate && (
                <div
                    className="fixed inset-0 z-[70] flex items-center justify-center bg-[#101B2A]/40 backdrop-blur-sm p-3"
                    onClick={() => setSelectedMultiDate(null)}
                >
                    <div
                        className="w-full max-w-md bg-white/95 backdrop-blur-2xl rounded-3xl border border-white/80 shadow-2xl p-4 max-h-[80dvh] flex flex-col animate-fade-in"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between mb-3 shrink-0">
                            <div className="flex items-center gap-2">
                                <h3 className="text-lg font-bold text-[#1C2B3A]">
                                    {format(selectedMultiDate, 'M월 d일 (E)', { locale: ko })}
                                </h3>
                                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-50 text-indigo-600">
                                    {modalLectures.length}건
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedMultiDate(null)}
                                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-0.5 custom-scrollbar">
                            {modalLectures.map((lecture) => (
                                <button
                                    key={lecture.id}
                                    type="button"
                                    onClick={() => {
                                        setSelectedMultiDate(null);
                                        onEdit(lecture);
                                    }}
                                    className="w-full text-left p-3.5 rounded-2xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition-all active:scale-[0.99]"
                                >
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-md bg-indigo-100 text-indigo-700">
                                            {lecture.category || '교육'}
                                        </span>
                                        {getPhotosForLecture(lecture.id).length > 0 && (
                                            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-sky-600">
                                                <Camera size={12} />
                                                {getPhotosForLecture(lecture.id).length}
                                            </span>
                                        )}
                                        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                                            <Clock size={12} />
                                            {lecture.startTime} ~ {lecture.endTime}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1 text-sm font-semibold text-slate-800">
                                        <MapPin size={14} className="text-slate-400 shrink-0" />
                                        <span className="truncate">{lecture.location || '-'}</span>
                                    </div>
                                    {lecture.content && (
                                        <p className="mt-1 text-xs text-slate-500 line-clamp-1">
                                            {lecture.content}
                                        </p>
                                    )}
                                </button>
                            ))}
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                const targetDate = selectedMultiDate;
                                setSelectedMultiDate(null);
                                onOpenForm(targetDate);
                            }}
                            className="mt-3 w-full py-2.5 rounded-xl bg-[#1E3552] text-white text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-[#16283E] active:scale-[0.99] transition-all shrink-0"
                        >
                            <Plus size={16} />
                            이 날짜에 새 일정 추가
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CalendarView;
