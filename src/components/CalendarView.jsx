import { useState, useRef } from 'react';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, addMonths, subMonths, getDay } from 'date-fns';
import { ko } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Plus, X, Clock, MapPin, Camera } from 'lucide-react';
import { useLecture } from '../context/useLecture';
import LectureForm from './LectureForm';

const CalendarView = ({ onOpenForm, onEdit }) => {
    const [currentDate, setCurrentDate] = useState(new Date());
    const [selectedMultiDate, setSelectedMultiDate] = useState(null);
    const touchStartRef = useRef({ x: 0, y: 0 });
    const justSwipedRef = useRef(false);

    const { getLecturesByDate, getPhotosForLecture } = useLecture();

    const getDatePhotoCount = (dateStr) =>
        getLecturesByDate(dateStr).reduce((sum, l) => sum + getPhotosForLecture(l.id).length, 0);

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
            if (dx < 0) {
                setCurrentDate(prev => addMonths(prev, 1));
            } else {
                setCurrentDate(prev => subMonths(prev, 1));
            }
        }
    };

    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(currentDate);
    const startDate = monthStart;
    const endDate = monthEnd;

    // Generate days for grid
    const daysInMonth = eachDayOfInterval({ start: startDate, end: endDate });

    // Padding days for start of month (Mon, Tue...)
    const startDayOfWeek = getDay(monthStart); // 0 (Sun) - 6 (Sat)
    const paddingDays = Array(startDayOfWeek).fill(null);

    const handleDateClick = (date) => {
        if (justSwipedRef.current) {
            justSwipedRef.current = false;
            return;
        }
        const dateStr = format(date, 'yyyy-MM-dd');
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

    const getDayContent = (date) => {
        const dateStr = format(date, 'yyyy-MM-dd');
        const dayLectures = getLecturesByDate(dateStr);
        if (dayLectures.length > 0) {
            return (
                <div className="absolute bottom-2 flex gap-1">
                    {dayLectures.slice(0, 1).map((_, i) => (
                        <div key={i} className="w-1.5 h-1.5 rounded-full bg-indigo-500 shadow-sm" />
                    ))}
                    {dayLectures.length > 1 && <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />}
                </div>
            );
        }
        return null;
    };

    return (
        <div
            className="flex flex-col h-full animate-fade-in px-2 relative touch-pan-y"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
        >
            {/* Header */}
            <div className="flex items-center justify-between mb-3 pt-1 px-2">
                <h2 className="text-3xl font-bold text-slate-700 tracking-tight">
                    {format(currentDate, 'yyyy')}년 <span className="text-indigo-600">{format(currentDate, 'M')}월</span>
                </h2>
                <div className="flex gap-2">
                    <button onClick={() => setCurrentDate(subMonths(currentDate, 1))} className="p-2 rounded-full hover:bg-white text-slate-500 hover:text-indigo-600 hover:shadow-md transition-all active:scale-95">
                        <ChevronLeft size={24} />
                    </button>
                    <button onClick={() => setCurrentDate(addMonths(currentDate, 1))} className="p-2 rounded-full hover:bg-white text-slate-500 hover:text-indigo-600 hover:shadow-md transition-all active:scale-95">
                        <ChevronRight size={24} />
                    </button>
                </div>
            </div>

            {/* Weekdays */}
            <div className="grid grid-cols-7 mb-4 text-center text-slate-400 text-xs font-semibold uppercase tracking-wider">
                {['일', '월', '화', '수', '목', '금', '토'].map((day, i) => (
                    <div key={day} className={`py-2 ${i === 0 ? 'text-rose-500' : i === 6 ? 'text-indigo-500' : ''}`}>{day}</div>
                ))}
            </div>

            {/* Calendar Grid */}
            <div className="grid grid-cols-7 gap-2 auto-rows-fr pb-24 flex-1">
                {paddingDays.map((_, i) => (
                    <div key={`padding-${i}`} className="aspect-square" />
                ))}
                {daysInMonth.map(date => {
                    const isToday = isSameDay(date, new Date());
                    const dateStr = format(date, 'yyyy-MM-dd');
                    const hasLecture = getLecturesByDate(dateStr).length > 0;
                    const photoCount = getDatePhotoCount(dateStr);

                    return (
                        <div
                            key={date.toString()}
                            onClick={() => handleDateClick(date)}
                            className={`
                  aspect-square rounded-2xl flex flex-col items-center justify-center cursor-pointer transition-all relative overflow-hidden group border border-transparent
                  ${isToday
                                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                                    : hasLecture
                                        ? 'bg-white border-indigo-100 text-slate-700 shadow-sm'
                                        : 'hover:bg-white hover:shadow-sm text-slate-600'
                                }
                `}
                        >
                            <span className={`text-base font-medium z-10 ${isToday ? 'font-bold' : ''}`}>
                                {format(date, 'd')}
                            </span>
                            {photoCount > 0 && (
                                <span
                                    aria-label={`사진 ${photoCount}장`}
                                    className={`absolute top-1 right-1 z-10 flex items-center gap-0.5 text-[9px] font-bold leading-none ${isToday ? 'text-white/90' : 'text-sky-500'}`}
                                >
                                    <Camera size={10} />
                                </span>
                            )}
                            {getDayContent(date)}
                        </div>
                    );
                })}
            </div>

            {/* FAB to add lecture today/selected */}
            <button
                onClick={() => onOpenForm(new Date())}
                className="absolute bottom-8 right-4 w-14 h-14 rounded-full bg-slate-900 text-white shadow-xl shadow-slate-900/20 flex items-center justify-center hover:scale-105 active:scale-95 transition-all z-30"
            >
                <Plus size={28} />
            </button>

            {/* 같은 날 일정이 2개 이상일 때 선택 모달 */}
            {selectedMultiDate && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-3"
                    onClick={() => setSelectedMultiDate(null)}
                >
                    <div
                        className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-4 max-h-[80dvh] flex flex-col animate-fade-in"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between mb-3 shrink-0">
                            <div className="flex items-center gap-2">
                                <h3 className="text-lg font-bold text-slate-800">
                                    {format(selectedMultiDate, 'M월 d일 (E)', { locale: ko })}
                                </h3>
                                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-50 text-indigo-600">
                                    {modalLectures.length}건
                                </span>
                            </div>
                            <button
                                onClick={() => setSelectedMultiDate(null)}
                                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-0.5">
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
                            className="mt-3 w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-800 active:scale-[0.99] transition-all shrink-0"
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
