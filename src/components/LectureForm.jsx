import { useState, useEffect, useRef } from 'react';
import { X, MapPin, Tag, Camera, ImagePlus, RotateCcw } from 'lucide-react';
import { useLecture } from '../context/useLecture';
import { compressImage } from '../utils/imageCompress';

const FIXED_ATTENDEES = [
    '한자이', '김재락', '김춘교', '원성원', '황기영',
    '김영미', '윤혜림', '김형곤', '구여필', '노연정',
    '김나혜', '이주영', '이승재', '장동재', '박준영',
    '김소연', '송영숙', '조재석', '송철규', '정유정',
    '이아름', '김민정'
];

const DEFAULT_LOCATION = '가곡전수소';
const CATEGORIES = ['교육', '전체모임', '전수발표회'];
// 사진 대상 칩: null = 단체 사진
const GROUP_TARGET = '__group__';

const parseCustomAttendees = (text) =>
    String(text || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

// 참석자 이름을 한국어 ㄱㄴㄷ 순으로 정렬
const sortAttendeesKo = (names) => [...names].sort((a, b) => a.localeCompare(b, 'ko'));

// 사진 대상 기본값: 아직 사진(기존+대기, 삭제 예정 제외)이 0장인 첫 참석자,
// 모두 1장 이상이면 첫 참석자, 참석자가 없으면 단체 사진.
const pickDefaultPhotoTarget = (sortedPeople, countForName) => {
    if (sortedPeople.length === 0) return GROUP_TARGET;
    return sortedPeople.find((name) => countForName(name) === 0) ?? sortedPeople[0];
};

const buildInitialForm = (existingLecture, selectedDate) => {
    if (existingLecture) {
        const location = existingLecture.location || '';
        const category = existingLecture.category || '';
        const customLoc = location !== DEFAULT_LOCATION;
        const customCat = !CATEGORIES.includes(category);
        return {
            date: existingLecture.date || selectedDate,
            startTime: existingLecture.startTime || '09:00',
            endTime: existingLecture.endTime || '11:00',
            location: customLoc ? location : DEFAULT_LOCATION,
            locationCustom: customLoc ? location : '',
            category: customCat ? CATEGORIES[0] : category,
            categoryCustom: customCat ? category : '',
            attendees: existingLecture.attendees || [],
            customAttendees: existingLecture.customAttendees || '',
            content: existingLecture.content || '',
        };
    }
    return {
        date: selectedDate,
        startTime: '09:00',
        endTime: '11:00',
        location: DEFAULT_LOCATION,
        locationCustom: '',
        category: '교육',
        categoryCustom: '',
        attendees: [],
        customAttendees: '',
        content: '',
    };
};

const LectureForm = ({ selectedDate, onClose, existingLecture = null }) => {
    const {
        addLecture,
        updateLecture,
        deleteLecture,
        getPhotosForLecture,
        addLecturePhotos,
        removeLecturePhoto,
        photosAvailable,
        photosLoading,
    } = useLecture();

    const [formData, setFormData] = useState(() => buildInitialForm(existingLecture, selectedDate));
    const [isLocationCustom, setIsLocationCustom] = useState(
        () => !!existingLecture && (existingLecture.location || '') !== DEFAULT_LOCATION
    );
    const [isCategoryCustom, setIsCategoryCustom] = useState(
        () => !!existingLecture && !CATEGORIES.includes(existingLecture.category || '')
    );

    // --- 사진 상태 -----------------------------------------------------------
    const existingPhotos = existingLecture ? getPhotosForLecture(existingLecture.id) : [];
    const [removedIds, setRemovedIds] = useState(() => new Set());
    const [pendingPhotos, setPendingPhotos] = useState([]); // { key, blob, previewUrl, attendeeName }
    // null = 아직 직접 고르지 않음(기본값 자동 계산). GROUP_TARGET = 단체 사진을 직접 고름.
    const [photoTarget, setPhotoTarget] = useState(null);
    const [manualGroup, setManualGroup] = useState(false);
    const [compressingCount, setCompressingCount] = useState(0);
    const [saving, setSaving] = useState(false);

    const pendingRef = useRef([]);
    useEffect(() => {
        pendingRef.current = pendingPhotos;
    }, [pendingPhotos]);
    // 화면을 닫을 때 남아 있는 미리보기 URL 정리
    useEffect(() => () => {
        pendingRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    }, []);

    const people = [
        ...new Set([...formData.attendees, ...parseCustomAttendees(formData.customAttendees)]),
    ];
    const sortedPeople = sortAttendeesKo(people);

    const activeExistingPhotos = existingPhotos.filter((p) => !removedIds.has(p.id));
    const removedPhotos = existingPhotos.filter((p) => removedIds.has(p.id));

    const countForTarget = (target) => {
        const match = (name) => (target === GROUP_TARGET ? !name : name === target);
        return (
            activeExistingPhotos.filter((p) => match(p.attendee_name || '')).length +
            pendingPhotos.filter((p) => match(p.attendeeName || '')).length
        );
    };

    // 참석자 ㄱㄴㄷ 순 기준의 기본 선택: 사진이 아직 없는 첫 참석자
    const defaultPhotoTarget = pickDefaultPhotoTarget(sortedPeople, countForTarget);
    // 수동으로 '단체 사진'을 골랐으면 유지, 고른 이름이 사라졌으면 기본값으로 자동 갱신
    const effectiveTarget =
        manualGroup && photoTarget === GROUP_TARGET
            ? GROUP_TARGET
            : photoTarget && sortedPeople.includes(photoTarget)
              ? photoTarget
              : defaultPhotoTarget;

    const totalPhotoCount = activeExistingPhotos.length + pendingPhotos.length;

    const handleAttendeeToggle = (name) => {
        setFormData((prev) => {
            const exists = prev.attendees.includes(name);
            return {
                ...prev,
                attendees: exists
                    ? prev.attendees.filter((a) => a !== name)
                    : [...prev.attendees, name],
            };
        });
    };

    const handlePhotoTargetSelect = (value) => {
        setPhotoTarget(value);
        setManualGroup(value === GROUP_TARGET);
    };

    const handlePhotoFiles = async (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = ''; // 같은 파일을 다시 골라도 동작하도록 초기화
        if (files.length === 0) return;

        const target = effectiveTarget;
        const addedNames = [];
        setCompressingCount((c) => c + files.length);
        for (const file of files) {
            try {
                const blob = await compressImage(file);
                const previewUrl = URL.createObjectURL(blob);
                const key = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                setPendingPhotos((prev) => [
                    ...prev,
                    {
                        key,
                        blob,
                        previewUrl,
                        attendeeName: target === GROUP_TARGET ? null : target,
                    },
                ]);
                addedNames.push(target === GROUP_TARGET ? null : target);
            } catch (err) {
                alert(err?.message || '사진을 추가하지 못했습니다.');
            } finally {
                setCompressingCount((c) => Math.max(0, c - 1));
            }
        }

        // 참석자에게 사진을 올렸으면, 아직 사진(기존+대기)이 0장인 다음 참석자(ㄱㄴㄷ 순)로 자동 이동.
        // '단체 사진'에 올릴 때는 여러 장을 연달아 올릴 수 있게 그대로 둔다.
        if (addedNames.length > 0 && target !== GROUP_TARGET) {
            const pendingAfter = [...pendingPhotos, ...addedNames.map((name) => ({ attendeeName: name }))];
            const countAfter = (name) =>
                activeExistingPhotos.filter((p) => (p.attendee_name || '') === name).length +
                pendingAfter.filter((p) => (p.attendeeName || '') === name).length;
            const idx = sortedPeople.indexOf(target);
            const ordered = idx >= 0 ? [...sortedPeople.slice(idx + 1), ...sortedPeople.slice(0, idx)] : sortedPeople;
            const next = ordered.find((name) => name !== target && countAfter(name) === 0);
            setPhotoTarget(next ?? target);
            setManualGroup(false);
        }
    };

    const removePendingPhoto = (key) => {
        setPendingPhotos((prev) => {
            const target = prev.find((p) => p.key === key);
            if (target) URL.revokeObjectURL(target.previewUrl);
            return prev.filter((p) => p.key !== key);
        });
    };

    const toggleExistingRemoval = (id) => {
        setRemovedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        // Create a clean object with only database fields
        const dataToSave = {
            date: formData.date,
            startTime: formData.startTime,
            endTime: formData.endTime,
            location: isLocationCustom ? formData.locationCustom : DEFAULT_LOCATION,
            category: isCategoryCustom ? formData.categoryCustom : formData.category,
            attendees: formData.attendees,
            customAttendees: formData.customAttendees || '',
            content: formData.content || '',
        };

        setSaving(true);
        try {
            let lectureId = existingLecture?.id;
            if (existingLecture) {
                const ok = await updateLecture(existingLecture.id, dataToSave);
                if (!ok) return;
            } else {
                const created = await addLecture(dataToSave);
                if (!created) return;
                lectureId = created.id;
            }

            // 1) 삭제 예정 사진 반영
            for (const photo of removedPhotos) {
                await removeLecturePhoto(photo);
            }
            // 2) 새 사진 업로드
            const failedCount = await uploadPendingPhotos(lectureId);
            if (failedCount > 0) {
                alert(`사진 ${pendingPhotos.length - failedCount}장은 저장했고, ${failedCount}장은 업로드하지 못했습니다.`);
            }
            onClose();
        } finally {
            setSaving(false);
        }
    };

    const uploadPendingPhotos = async (lectureId) => {
        if (pendingPhotos.length === 0) return 0;
        if (lectureId === undefined || lectureId === null) {
            alert('일정을 먼저 저장해야 사진을 올릴 수 있습니다.');
            return pendingPhotos.length;
        }
        const { failed } = await addLecturePhotos(
            lectureId,
            pendingPhotos.map((p) => ({ blob: p.blob, attendeeName: p.attendeeName }))
        );
        return failed.length;
    };

    const photoChips = [
        { value: GROUP_TARGET, label: '단체 사진' },
        ...sortedPeople.map((name) => ({ value: name, label: name })),
    ];

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/20 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-sm sm:max-w-md bg-white rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
                {/* Header */}
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-white sticky top-0 z-10 shrink-0">
                    <h2 className="text-lg font-bold text-slate-800">
                        {existingLecture ? '일정 수정' : '새 일정'}
                    </h2>
                    <button
                        onClick={onClose}
                        className="p-1.5 -mr-1.5 rounded-full hover:bg-slate-50 text-slate-400 hover:text-slate-600 transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="overflow-y-auto p-4 space-y-3.5 custom-scrollbar">
                    <form id="lecture-form" onSubmit={handleSubmit} className="space-y-3.5">
                        {/* Date & Time Section */}
                        <div className="space-y-2.5">
                            <div>
                                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block">날짜</label>
                                <input
                                    type="date"
                                    value={formData.date}
                                    onChange={e => setFormData({ ...formData, date: e.target.value })}
                                    required
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 font-medium focus:ring-2 focus:ring-slate-900 focus:border-transparent outline-none transition-all"
                                />
                            </div>
                            <div className="flex gap-2.5">
                                <div className="flex-1">
                                    <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block">시작</label>
                                    <input
                                        type="time"
                                        value={formData.startTime}
                                        onChange={e => setFormData({ ...formData, startTime: e.target.value })}
                                        required
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 font-medium focus:ring-2 focus:ring-slate-900 focus:border-transparent outline-none transition-all"
                                    />
                                </div>
                                <div className="flex-1">
                                    <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block">종료</label>
                                    <input
                                        type="time"
                                        value={formData.endTime}
                                        onChange={e => setFormData({ ...formData, endTime: e.target.value })}
                                        required
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 font-medium focus:ring-2 focus:ring-slate-900 focus:border-transparent outline-none transition-all"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Location & Category Section */}
                        <div className="grid grid-cols-1 gap-2.5">
                            <div>
                                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block flex items-center gap-1">
                                    <MapPin size={13} /> 장소 / 행사명
                                </label>
                                {!isLocationCustom ? (
                                    <div className="flex items-center gap-2">
                                        <div className="flex-1 bg-slate-50 text-slate-700 text-sm font-medium border border-slate-200 rounded-xl px-3 py-2">
                                            {DEFAULT_LOCATION}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setIsLocationCustom(true)}
                                            className="px-3 py-2 text-xs text-indigo-600 font-medium bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors"
                                        >
                                            변경
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            placeholder="장소 또는 행사명 입력"
                                            value={formData.locationCustom}
                                            onChange={e => setFormData({ ...formData, locationCustom: e.target.value })}
                                            autoFocus
                                            className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setIsLocationCustom(false)}
                                            className="px-3 py-2 text-xs text-slate-500 hover:text-slate-700 font-medium bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                                        >
                                            기본값
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block flex items-center gap-1">
                                    <Tag size={13} /> 구분
                                </label>
                                {!isCategoryCustom ? (
                                    <div className="relative">
                                        <select
                                            value={formData.category}
                                            onChange={e => {
                                                if (e.target.value === '직접입력') setIsCategoryCustom(true);
                                                else setFormData({ ...formData, category: e.target.value });
                                            }}
                                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 font-medium focus:ring-2 focus:ring-slate-900 outline-none appearance-none"
                                        >
                                            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                                            <option value="직접입력">직접입력...</option>
                                        </select>
                                        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                                                <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                            </svg>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            placeholder="구분 입력"
                                            value={formData.categoryCustom}
                                            onChange={e => setFormData({ ...formData, categoryCustom: e.target.value })}
                                            autoFocus
                                            className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setIsCategoryCustom(false)}
                                            className="px-3 py-2 text-xs text-slate-500 hover:text-slate-700 font-medium bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                                        >
                                            취소
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Attendees Section */}
                        <div>
                            <div className="flex justify-between items-center mb-1.5">
                                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">참석자</label>
                                <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                                    {formData.attendees.length}명
                                </span>
                            </div>
                            <div className="grid grid-cols-4 gap-1.5">
                                {FIXED_ATTENDEES.map(name => (
                                    <button
                                        key={name}
                                        type="button"
                                        onClick={() => handleAttendeeToggle(name)}
                                        className={`py-1.5 px-1 text-xs rounded-lg transition-all border font-medium truncate ${formData.attendees.includes(name)
                                            ? 'bg-slate-800 border-slate-800 text-white shadow-sm'
                                            : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                                            }`}
                                    >
                                        {name}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block">추가 참석자</label>
                            <input
                                type="text"
                                placeholder="이름 입력 (쉼표로 구분)"
                                value={formData.customAttendees}
                                onChange={e => setFormData({ ...formData, customAttendees: e.target.value })}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none placeholder:text-slate-400"
                            />
                        </div>

                        {/* Content Section */}
                        <div>
                            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block">메모</label>
                            <textarea
                                rows={2}
                                placeholder="강습 내용 (선택사항)"
                                value={formData.content}
                                onChange={e => setFormData({ ...formData, content: e.target.value })}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none resize-none placeholder:text-slate-400"
                            />
                        </div>

                        {/* Photos Section */}
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                                    <Camera size={13} /> 사진
                                </label>
                                <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                                    {totalPhotoCount}장
                                </span>
                            </div>

                            {photosLoading ? (
                                <p className="text-xs text-slate-400">사진 불러오는 중...</p>
                            ) : !photosAvailable ? (
                                <p className="text-[11px] leading-relaxed text-slate-500 bg-white border border-dashed border-slate-200 rounded-xl p-2.5">
                                    사진 저장소가 아직 준비되지 않았습니다. Supabase에서
                                    <code className="mx-1 text-slate-600">20261225_lecture_photos.sql</code>
                                    을 1회 실행하면 사진을 추가할 수 있습니다.
                                </p>
                            ) : (
                                <>
                                    {/* 사진 대상 칩: 단체 사진 + 참석자별 */}
                                    <div className="flex flex-wrap gap-1.5">
                                        {photoChips.map((chip) => {
                                            const count = countForTarget(chip.value);
                                            const selected = effectiveTarget === chip.value;
                                            return (
                                                <button
                                                    key={chip.value}
                                                    type="button"
                                                    aria-pressed={selected}
                                                    onClick={() => handlePhotoTargetSelect(chip.value)}
                                                    className={`px-2.5 py-1 text-[11px] rounded-full border font-medium transition-all ${selected
                                                        ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                                                        : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-300'
                                                        }`}
                                                >
                                                    {chip.label}
                                                    {count > 0 && (
                                                        <span className={`ml-1 ${selected ? 'text-indigo-100' : 'text-indigo-500'}`}>
                                                            {count}
                                                        </span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* 썸네일 + 사진 추가 타일 */}
                                    <div className="grid grid-cols-3 gap-1.5">
                                        {activeExistingPhotos.map((photo) => (
                                            <div key={photo.id} className="relative aspect-square rounded-xl overflow-hidden bg-slate-200">
                                                <img
                                                    src={photo.photo_url}
                                                    alt={photo.attendee_name || '단체 사진'}
                                                    className="w-full h-full object-cover"
                                                    loading="lazy"
                                                />
                                                <span className="absolute left-1 bottom-1 px-1.5 py-0.5 rounded-md bg-black/55 text-white text-[10px] font-medium leading-none">
                                                    {photo.attendee_name || '단체'}
                                                </span>
                                                <button
                                                    type="button"
                                                    aria-label="사진 삭제"
                                                    onClick={() => toggleExistingRemoval(photo.id)}
                                                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-rose-600 transition-colors"
                                                >
                                                    <X size={12} />
                                                </button>
                                            </div>
                                        ))}

                                        {removedPhotos.map((photo) => (
                                            <div key={photo.id} className="relative aspect-square rounded-xl overflow-hidden bg-slate-200 opacity-40">
                                                <img src={photo.photo_url} alt="" className="w-full h-full object-cover" />
                                                <span className="absolute left-1 bottom-1 px-1.5 py-0.5 rounded-md bg-black/55 text-white text-[10px] font-medium leading-none">
                                                    삭제 예정
                                                </span>
                                                <button
                                                    type="button"
                                                    aria-label="사진 삭제 취소"
                                                    onClick={() => toggleExistingRemoval(photo.id)}
                                                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-indigo-600 transition-colors"
                                                >
                                                    <RotateCcw size={11} />
                                                </button>
                                            </div>
                                        ))}

                                        {pendingPhotos.map((photo) => (
                                            <div key={photo.key} className="relative aspect-square rounded-xl overflow-hidden bg-slate-200 ring-2 ring-indigo-300">
                                                <img
                                                    src={photo.previewUrl}
                                                    alt={photo.attendeeName || '단체 사진'}
                                                    className="w-full h-full object-cover"
                                                />
                                                <span className="absolute left-1 bottom-1 px-1.5 py-0.5 rounded-md bg-indigo-600/85 text-white text-[10px] font-medium leading-none">
                                                    {photo.attendeeName || '단체'} · 저장 대기
                                                </span>
                                                <button
                                                    type="button"
                                                    aria-label="추가한 사진 빼기"
                                                    onClick={() => removePendingPhoto(photo.key)}
                                                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-rose-600 transition-colors"
                                                >
                                                    <X size={12} />
                                                </button>
                                            </div>
                                        ))}

                                        <label className="aspect-square rounded-xl border-2 border-dashed border-indigo-200 bg-white flex flex-col items-center justify-center text-indigo-600 cursor-pointer hover:border-indigo-400 hover:bg-indigo-50 active:scale-95 transition-all">
                                            <Camera size={20} />
                                            <span className="text-[11px] font-semibold mt-1">사진 촬영</span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                capture="environment"
                                                aria-label="사진 촬영"
                                                className="hidden"
                                                onChange={handlePhotoFiles}
                                            />
                                        </label>

                                        <label className="aspect-square rounded-xl border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-500 cursor-pointer hover:border-indigo-400 hover:text-indigo-600 active:scale-95 transition-all">
                                            <ImagePlus size={20} />
                                            <span className="text-[11px] font-semibold mt-1">앨범 선택</span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                multiple
                                                aria-label="앨범 선택"
                                                className="hidden"
                                                onChange={handlePhotoFiles}
                                            />
                                        </label>
                                    </div>

                                    {compressingCount > 0 && (
                                        <p className="text-[11px] font-medium text-indigo-500">
                                            사진 압축 중... ({compressingCount})
                                        </p>
                                    )}

                                    <p className="text-[10px] leading-relaxed text-slate-400">
                                        고른 참석자(또는 단체)에게 사진이 붙습니다. 사진은 1200px·JPEG로 자동 압축되고, 저장을 누르면 업로드됩니다.
                                    </p>
                                </>
                            )}
                        </div>
                    </form>
                </div>

                {/* Footer Actions */}
                <div className="p-3 border-t border-slate-100 bg-slate-50 sticky bottom-0 z-10 shrink-0">
                    <div className="flex gap-2.5">
                        {existingLecture && (
                            <button
                                type="button"
                                onClick={() => { deleteLecture(existingLecture.id); onClose(); }}
                                className="flex-1 py-2.5 rounded-xl bg-white text-rose-600 border border-rose-100 text-sm font-bold hover:bg-rose-50 transition-colors shadow-sm"
                            >
                                삭제
                            </button>
                        )}
                        <button
                            type="submit"
                            form="lecture-form"
                            disabled={saving}
                            className="flex-[2] py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 transition-all shadow-lg shadow-slate-900/20 active:scale-[0.98] disabled:opacity-60"
                        >
                            {saving ? '저장 중...' : existingLecture ? '수정 완료' : '등록하기'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default LectureForm;
