import { useState, useEffect, useRef, useMemo } from 'react';
import { X, MapPin, Tag, Camera, ImagePlus, RotateCcw, Crop, Loader2, AlertCircle, ChevronDown, Pencil, Clock } from 'lucide-react';
import { useLecture } from '../context/useLecture';
import { compressImage } from '../utils/imageCompress';
import { fetchPhotoBlob } from '../utils/photoStorage';
import PhotoCropModal from './PhotoCropModal';
import {
    INSTRUCTORS,
    DEFAULT_INSTRUCTOR_NAMES,
    isInstructor,
    getInstructorRole,
    getFixedAttendees,
    normalizeRoleLists,
} from '../utils/studentRoles';

const DEFAULT_LOCATION = '가곡전수소';
// 구분 — `교육`이 정기교육(기본값). 저장값은 기존 데이터·한글 서식(isEventCategory)과
// 그대로 호환되도록 `교육`을 유지하고, 화면 표시만 `정기교육`으로 보여 준다.
const CATEGORIES = ['교육', '전체모임', '전수발표회', '경연대회', '심사'];
const CATEGORY_LABELS = { 교육: '정기교육' };
const categoryLabelOf = (category) => CATEGORY_LABELS[category] || category;
// 장소 최근 칩 — 기본 장소 + 최근 일정에 쓴 장소를 최신순으로 몇 개까지
const RECENT_LOCATION_LIMIT = 5;
// 사진 대상: null = 단체 사진
const GROUP_TARGET = '__group__';
const GROUP_LABEL = '단체 사진';

// 상단 참석자 제목 줄의 2칸 세그먼트 토글: 이름만 체크 ↔ 누르면 바로 카메라
const CAPTURE_MODE_KEY = 'hanjayee_photo_capture_mode';
const CAPTURE_MODE_NAME = 'name';
const CAPTURE_MODE_INSTANT = 'instant';

const readCaptureMode = () => {
    try {
        return window.localStorage.getItem(CAPTURE_MODE_KEY) === CAPTURE_MODE_INSTANT
            ? CAPTURE_MODE_INSTANT
            : CAPTURE_MODE_NAME;
    } catch {
        return CAPTURE_MODE_NAME;
    }
};

const parseCustomAttendees = (text) =>
    String(text || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

// 참석자 이름을 한국어 ㄱㄴㄷ 순으로 정렬
const sortAttendeesKo = (names) => [...names].sort((a, b) => a.localeCompare(b, 'ko'));

// 숨김 파일 input을 대상(참석자 이름·단체)별로 한 개씩 보관하는 ref map 등록 함수
const registerInputRef = (mapRef, key) => (el) => {
    if (el) mapRef.current.set(key, el);
    else mapRef.current.delete(key);
};

// 예전 미리보기·원본 objectURL 정리 (화면 전환 직후 바로 끊지 않도록 잠깐 뒤에)
const revokeLater = (url, delay = 1500) => {
    if (!url) return;
    window.setTimeout(() => URL.revokeObjectURL(url), delay);
};

// 사진 타일 아래 작은 [크랍] 버튼 — 얇은 선 아이콘 + 라벨 (390px 모바일에서도 한 손으로 누르기 좋게)
const CropButton = ({ label, kind, targetKey, onClick, busy = false, disabled = false }) => (
    <button
        type="button"
        data-crop-open={kind}
        data-crop-key={String(targetKey)}
        aria-label={`${label} 사진 크랍`}
        onClick={onClick}
        disabled={disabled || busy}
        className="mt-1 w-full h-7 inline-flex items-center justify-center gap-0.5 rounded-lg bg-white border border-slate-200 text-slate-500 text-[10px] font-semibold leading-3 hover:border-indigo-300 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-200 active:scale-95 transition-all disabled:opacity-50"
    >
        {busy ? (
            <Loader2 size={10} className="animate-spin" />
        ) : (
            <Crop size={10} strokeWidth={1.9} />
        )}
        크랍
    </button>
);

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
        // 새 일정은 한자이(보유자)를 기본 선택한다. (김재락은 필요할 때만 체크)
        attendees: [...DEFAULT_INSTRUCTOR_NAMES],
        customAttendees: '',
        content: '',
    };
};

const LectureForm = ({ selectedDate, onClose, existingLecture = null, roleLists }) => {
    // 설정에서 바꾼 회원 역할 구분(전수장학생·이수자·전수자) — 이 기기 저장 값, 없으면 기본값
    const memberLists = normalizeRoleLists(roleLists);
    const fixedAttendees = getFixedAttendees(memberLists);

    const {
        lectures,
        addLecture,
        updateLecture,
        deleteLecture,
        getPhotosForLecture,
        addLecturePhotos,
        replaceLecturePhoto,
        removeLecturePhoto,
        photosAvailable,
        photosLoading,
    } = useLecture();

    const [formData, setFormData] = useState(() => buildInitialForm(existingLecture, selectedDate));
    // 메모(선택) — 접이식. 기존 일정에 메모가 있으면 펼쳐 둔 채로 연다
    const [memoOpen, setMemoOpen] = useState(
        () => !!existingLecture && !!String(existingLecture.content || '').trim()
    );
    // 장소 최근 칩 — 최근 일정에 쓴 장소(최신순) + 기본 장소
    const recentLocations = useMemo(() => {
        const seen = new Set();
        const ordered = [...(lectures || [])].sort((a, b) =>
            String(b.date || '').localeCompare(String(a.date || ''))
        );
        for (const lecture of ordered) {
            const loc = String(lecture.location || '').trim();
            if (loc && loc !== DEFAULT_LOCATION) seen.add(loc);
            if (seen.size >= RECENT_LOCATION_LIMIT) break;
        }
        return [DEFAULT_LOCATION, ...Array.from(seen)];
    }, [lectures]);
    // 추가 참석자 입력창에 쳐 놓은 글자([+ 추가]로 목록에 넣기 전 초안)
    const [addInput, setAddInput] = useState('');
    const [isLocationCustom, setIsLocationCustom] = useState(
        () => !!existingLecture && (existingLecture.location || '') !== DEFAULT_LOCATION
    );
    const [isCategoryCustom, setIsCategoryCustom] = useState(
        () => !!existingLecture && !CATEGORIES.includes(existingLecture.category || '')
    );

    // --- 사진 상태 -----------------------------------------------------------
    // 마지막 촬영 모드 선택은 기기에 기억한다. (기본값: 이름만)
    const [captureMode, setCaptureMode] = useState(readCaptureMode);
    const existingPhotos = existingLecture ? getPhotosForLecture(existingLecture.id) : [];
    const [removedIds, setRemovedIds] = useState(() => new Set());
    const [pendingPhotos, setPendingPhotos] = useState([]); // { key, blob, previewUrl, originalUrl?, attendeeName }
    const [compressingCount, setCompressingCount] = useState(0);
    const [saving, setSaving] = useState(false);

    // --- 사진 크랍 상태 ---------------------------------------------------------
    // cropTarget: { kind: 'pending', key, sourceUrl, subtitle } | { kind: 'existing', id, sourceUrl, subtitle } | null
    const [cropTarget, setCropTarget] = useState(null);
    const [cropPreparingId, setCropPreparingId] = useState(null); // 저장된 사진을 크랍용으로 내려받는 중인 photo.id
    const [cropError, setCropError] = useState('');
    // 저장된 사진에 적용한 크랍(저장할 때 교체 업로드할 수정본) — { [photoId]: { blob, previewUrl, width, height, crop } }
    const [stagedReplacements, setStagedReplacements] = useState({});
    const stagedRef = useRef({});
    useEffect(() => {
        stagedRef.current = stagedReplacements;
    }, [stagedReplacements]);
    // 저장된 사진의 원본(자르기 전) Blob URL 캐시 — 같은 폼 세션에서 다시 크랍해도 원본에서 시작한다
    const existingSourceRef = useRef(new Map());

    // 사람(또는 단체)마다 전용 숨김 input 1쌍 — 어느 줄을 누르든 100% 그 사람에게만 저장된다.
    const cameraInputRefs = useRef(new Map());
    const albumInputRefs = useRef(new Map());
    // 추가 참석자 [+ 추가]와 동시에 여는 카메라 input (새 사람은 아직 카드가 없으므로 공용 1개)
    const newAttendeeCameraRef = useRef(null);
    const pendingNewTargetRef = useRef(null);

    const pendingRef = useRef([]);
    useEffect(() => {
        pendingRef.current = pendingPhotos;
    }, [pendingPhotos]);
    // 화면을 닫을 때 남아 있는 미리보기 URL 정리
    useEffect(() => () => {
        pendingRef.current.forEach((p) => {
            if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
            if (p.originalUrl && p.originalUrl !== p.previewUrl) URL.revokeObjectURL(p.originalUrl);
        });
        Object.values(stagedRef.current).forEach((s) => {
            if (s.previewUrl) URL.revokeObjectURL(s.previewUrl);
        });
        existingSourceRef.current.forEach((url) => URL.revokeObjectURL(url));
        existingSourceRef.current.clear();
    }, []);

    const people = [
        ...new Set([...formData.attendees, ...parseCustomAttendees(formData.customAttendees)]),
    ];
    const sortedPeople = sortAttendeesKo(people);

    const activeExistingPhotos = existingPhotos.filter((p) => !removedIds.has(p.id));
    const removedPhotos = existingPhotos.filter((p) => removedIds.has(p.id));
    const totalPhotoCount = activeExistingPhotos.length + pendingPhotos.length;

    const matchesTarget = (target, attendeeName) =>
        target === GROUP_TARGET ? !attendeeName : attendeeName === target;

    const existingPhotosFor = (target) =>
        existingPhotos.filter((p) => matchesTarget(target, p.attendee_name || ''));
    const pendingPhotosFor = (target) =>
        pendingPhotos.filter((p) => matchesTarget(target, p.attendeeName || ''));
    // 사진 장수: 기존(삭제 예정 제외) + 저장 대기
    const countForTarget = (target) =>
        activeExistingPhotos.filter((p) => matchesTarget(target, p.attendee_name || '')).length +
        pendingPhotosFor(target).length;

    const changeCaptureMode = (mode) => {
        setCaptureMode(mode);
        try {
            window.localStorage.setItem(CAPTURE_MODE_KEY, mode);
        } catch {
            // localStorage를 못 쓰는 환경이면 이번 화면에서만 유지
        }
    };

    // 장소 최근 칩 — 기본 장소면 기본값, 다른 장소면 직접입력으로 채운다
    const pickLocation = (loc) => {
        if (loc === DEFAULT_LOCATION) {
            setIsLocationCustom(false);
            setFormData((prev) => ({ ...prev, location: DEFAULT_LOCATION, locationCustom: '' }));
        } else {
            setIsLocationCustom(true);
            setFormData((prev) => ({ ...prev, locationCustom: loc }));
        }
    };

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
        // 체크를 해제하면 아직 저장하지 않은 '저장 대기' 사진도 함께 뺀다
        // (선택 해제된 이름에 보이지 않는 사진이 남아 저장되는 일을 막는다)
        if (formData.attendees.includes(name)) {
            const drop = pendingPhotos.filter((p) => p.attendeeName === name);
            if (drop.length > 0) {
                drop.forEach((p) => {
                    URL.revokeObjectURL(p.previewUrl);
                    if (p.originalUrl && p.originalUrl !== p.previewUrl) URL.revokeObjectURL(p.originalUrl);
                });
                if (cropTarget?.kind === 'pending' && drop.some((p) => p.key === cropTarget.key)) {
                    setCropTarget(null);
                }
                setPendingPhotos((prev) => prev.filter((p) => p.attendeeName !== name));
            }
        }
    };

    // 이름 그리드 버튼 클릭:
    //  · '바로 촬영' 모드에서 아직 선택되지 않은 이름 → 체크 + 그 사람 전용 camera input을 즉시 연다
    //    (모바일 브라우저 제스처 제약을 피하려고 onClick 안에서 동기적으로 .click() 호출)
    //  · 이미 체크된 이름을 다시 누르면 → 체크 해제만 (카메라 안 열림)
    //  · '이름만' 모드 → 체크/해제만
    const handleAttendeeClick = (name) => {
        const alreadySelected = formData.attendees.includes(name);
        handleAttendeeToggle(name);
        // 강사(한자이·김재락)는 사람별 촬영 카드가 없으므로 '바로 촬영' 모드에서도 카메라를 열지 않는다.
        if (captureMode === CAPTURE_MODE_INSTANT && !alreadySelected && !isInstructor(name)) {
            cameraInputRefs.current.get(name)?.click();
        }
    };

    const openCamera = (target) => {
        cameraInputRefs.current.get(target)?.click();
    };

    const openAlbum = (target) => {
        albumInputRefs.current.get(target)?.click();
    };

    // 사진 파일 → 압축 → 그 대상(사람 또는 단체)의 '저장 대기'로 붙인다.
    const handlePhotoFiles = async (e, target) => {
        const files = Array.from(e.target.files || []);
        e.target.value = ''; // 같은 파일을 다시 골라도 동작하도록 초기화
        if (files.length === 0 || !target) return;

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
            } catch (err) {
                alert(err?.message || '사진을 추가하지 못했습니다.');
            } finally {
                setCompressingCount((c) => Math.max(0, c - 1));
            }
        }
    };

    // 새 참석자 카메라 input: [+ 추가] 때 기억해 둔 이름에게 저장
    const handleNewAttendeeCameraFiles = (e) => {
        const target = pendingNewTargetRef.current;
        pendingNewTargetRef.current = null;
        if (target) handlePhotoFiles(e, target);
    };

    // 입력한 이름들을 참석자 목록에 반영: 고정 참석자는 그리드 체크, 나머지는 추가 참석자 목록에 더한다.
    const mergeAddedNames = (base, names) => {
        const fixedNames = names.filter((n) => fixedAttendees.includes(n));
        const customNames = names.filter((n) => !fixedAttendees.includes(n));
        return {
            attendees: [...new Set([...base.attendees, ...fixedNames])],
            customAttendees: [...new Set([...parseCustomAttendees(base.customAttendees), ...customNames])].join(', '),
        };
    };

    // 추가 참석자 [+ 추가] / Enter:
    //  · 입력한 이름(쉼표 구분)을 참석자 목록에 넣고 입력창을 비운다.
    //    고정 참석자 이름을 직접 쳤으면 그리드에서 체크하고, 나머지는 추가 참석자 목록에 더한다.
    //  · '바로 촬영' 모드에서 단일 이름(쉼표 없음)이면 그 사람 전용 카메라를 바로 연다.
    //    (쉼표로 여러 명을 넣으면 각자 체크 목록에만 추가하고 카메라는 열지 않는다.)
    const handleAddCustomAttendees = () => {
        const raw = addInput || '';
        const names = [...new Set(parseCustomAttendees(raw))];
        if (names.length === 0) return;

        setFormData((prev) => ({ ...prev, ...mergeAddedNames(prev, names) }));
        setAddInput('');

        const isSingleName = names.length === 1 && !raw.includes(',');
        if (captureMode === CAPTURE_MODE_INSTANT && isSingleName && !isInstructor(names[0])) {
            pendingNewTargetRef.current = names[0];
            newAttendeeCameraRef.current?.click(); // 같은 클릭 제스처 안에서 동기 호출
        }
    };

    const removePendingPhoto = (key) => {
        const target = pendingPhotos.find((p) => p.key === key);
        if (target) {
            URL.revokeObjectURL(target.previewUrl);
            if (target.originalUrl && target.originalUrl !== target.previewUrl) URL.revokeObjectURL(target.originalUrl);
        }
        if (cropTarget?.kind === 'pending' && cropTarget.key === key) setCropTarget(null);
        setPendingPhotos((prev) => prev.filter((p) => p.key !== key));
    };

    const toggleExistingRemoval = (id) => {
        const markingRemoved = !removedIds.has(id);
        setRemovedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
        // 삭제 예정으로 바꾸면 그 사진에 해 둔 크랍(수정본)은 버린다 → 취소해도 원래 사진이 그대로 보인다
        if (markingRemoved) {
            const staged = stagedReplacements[id];
            if (staged) {
                setStagedReplacements((prev) => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                });
                revokeLater(staged.previewUrl);
            }
        }
    };

    // ---- 사진 크랍 (저장 대기 사진·이미 저장된 사진 모두) ---------------------------
    const openPendingCrop = (photo) => {
        setCropError('');
        setCropTarget({
            kind: 'pending',
            key: photo.key,
            // 처음 자를 때의 원본(originalUrl)에서 시작 — 다시 크랍해도 자른 본을 또 자르지 않는다
            sourceUrl: photo.originalUrl || photo.previewUrl,
            subtitle: photo.attendeeName || GROUP_LABEL,
        });
    };

    const openExistingCrop = async (photo) => {
        if (cropPreparingId) return;
        setCropError('');
        const cached = existingSourceRef.current.get(photo.id);
        if (cached) {
            setCropTarget({
                kind: 'existing',
                id: photo.id,
                sourceUrl: cached,
                subtitle: photo.attendee_name || GROUP_LABEL,
            });
            return;
        }
        setCropPreparingId(photo.id);
        try {
            // 공개 URL → Blob → objectURL: 캔버스 크랍·얼굴 자동 맞추기가 CORS 제한 없이 동작하게 한다
            const blob = await fetchPhotoBlob(photo.photo_url);
            const objectUrl = URL.createObjectURL(blob);
            existingSourceRef.current.set(photo.id, objectUrl);
            setCropTarget({
                kind: 'existing',
                id: photo.id,
                sourceUrl: objectUrl,
                subtitle: photo.attendee_name || GROUP_LABEL,
            });
        } catch (err) {
            console.warn('저장된 사진을 크랍용으로 불러오지 못했습니다:', err);
            setCropError('저장된 사진을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
        } finally {
            setCropPreparingId(null);
        }
    };

    // 크랍 [적용] — 저장 대기 사진은 blob·미리보기를 바로 바꾸고,
    // 저장된 사진은 '수정됨' 교체본으로 올려 두었다가 [수정 완료] 때 새 경로로 업로드한다.
    const handleCropApply = (result) => {
        const target = cropTarget;
        if (!target) return;
        if (target.kind === 'pending') {
            const prevPhoto = pendingPhotos.find((p) => p.key === target.key);
            if (!prevPhoto) return;
            // 처음 자를 때의 원본(자르기 전) 주소를 남긴다 → 다시 크랍해도 항상 원본에서 시작
            const originalUrl = prevPhoto.originalUrl || prevPhoto.previewUrl;
            const staleUrl = prevPhoto.previewUrl !== originalUrl ? prevPhoto.previewUrl : null;
            setPendingPhotos((prev) =>
                prev.map((p) =>
                    p.key === target.key
                        ? {
                            ...p,
                            blob: result.blob,
                            previewUrl: result.previewUrl,
                            originalUrl,
                            width: result.width,
                            height: result.height,
                            crop: result.crop,
                        }
                        : p
                )
            );
            revokeLater(staleUrl);
        } else if (target.kind === 'existing') {
            const prevStaged = stagedReplacements[target.id];
            setStagedReplacements((prev) => ({
                ...prev,
                [target.id]: {
                    blob: result.blob,
                    previewUrl: result.previewUrl,
                    width: result.width,
                    height: result.height,
                    crop: result.crop,
                },
            }));
            revokeLater(prevStaged?.previewUrl);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        // Create a clean object with only database fields
        // ([+ 추가]를 누르지 않은 입력창 글자가 있으면 저장할 때 함께 반영한다)
        const pendingAdd = [...new Set(parseCustomAttendees(addInput))];
        const merged = pendingAdd.length > 0 ? mergeAddedNames(formData, pendingAdd) : formData;
        const dataToSave = {
            date: formData.date,
            startTime: formData.startTime,
            endTime: formData.endTime,
            location: isLocationCustom ? formData.locationCustom : DEFAULT_LOCATION,
            category: isCategoryCustom ? formData.categoryCustom : formData.category,
            attendees: merged.attendees,
            customAttendees: merged.customAttendees || '',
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
            // 2) 저장된 사진에 적용한 크랍(수정본) 교체 업로드 — 새 경로 + 행 갱신 + 옛 파일 삭제
            const replaceTargets = activeExistingPhotos.filter((p) => stagedReplacements[p.id]);
            let replaceFailed = 0;
            for (const photo of replaceTargets) {
                const row = await replaceLecturePhoto(photo, stagedReplacements[photo.id].blob);
                if (!row) replaceFailed += 1;
            }
            if (replaceFailed > 0) {
                alert(`자른 사진 ${replaceFailed}장은 저장하지 못했습니다. 기존 사진은 그대로 남아 있습니다.`);
            }
            // 3) 새 사진 업로드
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

    // 사진 대상: 학생(전수장학생·이수자·전수자·게스트)만. 강사(한자이·김재락)는 사람별 촬영 카드를 만들지 않는다.
    const selectedStudents = sortedPeople.filter((name) => !isInstructor(name));

    // 숨김 파일 input은 이름 그리드의 학생 참석자 + 추가 참석자 + 단체를 하나씩 덮는다. (강사 제외)
    const photoTargetOptions = [
        ...Array.from(new Set([...fixedAttendees, ...sortedPeople]))
            .filter((name) => !isInstructor(name))
            .map((name) => ({
                value: name,
                label: name,
            })),
        { value: GROUP_TARGET, label: GROUP_LABEL },
    ];
    // 사진 카드: 선택된 학생 참석자(ㄱㄴㄷ) + 단체 사진
    // · 강사(한자이·김재락)는 선택돼 있어도 사람별 사진 카드를 만들지 않는다. (참석자·1부 일정에는 그대로 남는다)
    // · 선택된 학생이 딱 1명이고 저장된·저장 대기 중인 단체 사진이 0장이면 '단체 사진' 카드는 숨긴다.
    //   (학생 0명=강사만/공연, 학생 2명 이상, 단체 사진이 이미 1장 이상 있으면 기존처럼 보여 준다)
    // · 삭제 예정(removedIds)인 기존 단체 사진도 세어서 카드를 유지한다 → 삭제 예정↔취소 토글을 계속 쓸 수 있다.
    const groupPhotoCount =
        existingPhotos.filter((p) => matchesTarget(GROUP_TARGET, p.attendee_name || '')).length +
        pendingPhotos.filter((p) => matchesTarget(GROUP_TARGET, p.attendeeName || '')).length;
    const showGroupPhotoCard = selectedStudents.length !== 1 || groupPhotoCount > 0;
    // 예전 데이터에 강사 이름으로 저장된 사진이 있으면(선택된 강사에 한해) 확인·삭제만 할 수 있는 카드로 남긴다.
    const legacyInstructorPhotoCards = sortedPeople
        .filter((name) => isInstructor(name) && countForTarget(name) > 0)
        .map((name) => ({ value: name, label: name, role: getInstructorRole(name), legacyOnly: true }));
    const photoCards = [
        ...selectedStudents.map((name) => ({ value: name, label: name })),
        ...(showGroupPhotoCard ? [{ value: GROUP_TARGET, label: GROUP_LABEL }] : []),
        ...legacyInstructorPhotoCards,
    ];

    // 참석자 칩 옆 카메라 배지 — 누르면 그 사람 사진을 곧바로 촬영한다(capture="environment").
    // 아직 선택되지 않은 사람이면 먼저 참석자로 체크한 뒤 그 사람 전용 카메라 input 을 연다.
    const openAttendeeCamera = (name) => {
        if (!formData.attendees.includes(name)) handleAttendeeToggle(name);
        cameraInputRefs.current.get(name)?.click();
    };

    // 참석자 명단 버튼 하나 — 강사·전수장학생·이수자·전수자 묶음이 같은 모양을 쓴다.
    // (강사 버튼은 사람별 사진 카드가 없으므로 카메라 배지를 붙이지 않는다.)
    const renderAttendeeButton = (name, role = '') => {
        const selected = formData.attendees.includes(name);
        const canShoot = !isInstructor(name);
        // 사진(기존+대기, 삭제 예정 제외)이 1장 이상 붙은 사람은 배지에 장수를 보여 준다
        const photoCount = canShoot ? countForTarget(name) : 0;
        const hasPhoto = photoCount > 0;
        return (
            <div key={name} className="flex items-stretch gap-1 min-w-0">
                <button
                    type="button"
                    data-attendee={name}
                    data-attendee-role={role || undefined}
                    data-has-photo={hasPhoto && selected ? 'true' : 'false'}
                    aria-pressed={selected}
                    onClick={() => handleAttendeeClick(name)}
                    className={`flex-1 min-w-0 py-1.5 px-1 text-xs rounded-lg transition-all border font-medium flex items-center justify-center gap-1 ${selected
                        ? 'bg-slate-800 border-slate-800 text-white shadow-sm'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                >
                    <span className="truncate">{name}</span>
                    {role && (
                        <span
                            data-attendee-role-hint
                            className={`shrink-0 text-[9px] font-semibold leading-none px-1 py-0.5 rounded ${selected ? 'bg-white/20 text-indigo-100' : 'bg-slate-100 text-slate-500'}`}
                        >
                            {role}
                        </span>
                    )}
                </button>
                {canShoot && (
                    <button
                        type="button"
                        data-attendee-camera={name}
                        aria-label={`${name} 사진 바로 촬영`}
                        title={
                            hasPhoto
                                ? `${name} 사진 ${photoCount}장 · 눌러서 바로 촬영`
                                : `${name} 사진 바로 촬영`
                        }
                        onClick={() => openAttendeeCamera(name)}
                        className={`shrink-0 w-7 inline-flex items-center justify-center gap-0.5 rounded-lg border transition-all active:scale-95 ${
                            hasPhoto
                                ? 'bg-[#2E6768] border-[#2E6768] text-white shadow-sm'
                                : selected
                                  ? 'bg-[#EEF2F7] border-[#1E3552]/20 text-[#1E3552] hover:bg-[#DCE6F1]'
                                  : 'bg-white border-slate-200 text-slate-400 hover:border-[#1E3552]/30 hover:text-[#1E3552]'
                        }`}
                    >
                        <Camera size={12} strokeWidth={2} />
                        {hasPhoto && (
                            <span data-photo-badge className="text-[9px] font-bold leading-none">
                                {photoCount}
                            </span>
                        )}
                    </button>
                )}
            </div>
        );
    };

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/20 backdrop-blur-sm animate-fade-in">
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
                        {/* ① 구분 — 정기교육(저장값 교육)이 기본값 */}
                        <div>
                            <label htmlFor="lecture-category" className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block flex items-center gap-1">
                                <Tag size={13} /> 구분
                            </label>
                            {!isCategoryCustom ? (
                                <div className="relative">
                                    <select
                                        id="lecture-category"
                                        data-category-select
                                        value={formData.category}
                                        onChange={e => {
                                            if (e.target.value === '직접입력') setIsCategoryCustom(true);
                                            else setFormData({ ...formData, category: e.target.value });
                                        }}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 font-medium focus:ring-2 focus:ring-slate-900 outline-none appearance-none"
                                    >
                                        {CATEGORIES.map(c => <option key={c} value={c}>{categoryLabelOf(c)}</option>)}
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
                                        className="flex-1 min-w-0 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none"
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

                        {/* ② 날짜 · 시간 — 한 줄 배치 (좁은 화면에서도 칸을 줄여 깔끔하게) */}
                        <div className="grid grid-cols-[1.25fr_1fr_1fr] gap-1.5 items-end">
                            <div className="min-w-0">
                                <label htmlFor="lecture-date" className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block">날짜</label>
                                <input
                                    id="lecture-date"
                                    data-field="date"
                                    type="date"
                                    value={formData.date}
                                    onChange={e => setFormData({ ...formData, date: e.target.value })}
                                    required
                                    className="w-full min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 text-[13px] text-slate-800 font-medium focus:ring-2 focus:ring-slate-900 focus:border-transparent outline-none transition-all"
                                />
                            </div>
                            <div className="min-w-0">
                                <label htmlFor="lecture-start" className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 flex items-center gap-0.5">
                                    <Clock size={11} /> 시작
                                </label>
                                <input
                                    id="lecture-start"
                                    data-field="startTime"
                                    type="time"
                                    value={formData.startTime}
                                    onChange={e => setFormData({ ...formData, startTime: e.target.value })}
                                    required
                                    className="w-full min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-1.5 py-2 text-[13px] text-slate-800 font-medium focus:ring-2 focus:ring-slate-900 focus:border-transparent outline-none transition-all"
                                />
                            </div>
                            <div className="min-w-0">
                                <label htmlFor="lecture-end" className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block">종료</label>
                                <input
                                    id="lecture-end"
                                    data-field="endTime"
                                    type="time"
                                    value={formData.endTime}
                                    onChange={e => setFormData({ ...formData, endTime: e.target.value })}
                                    required
                                    className="w-full min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-1.5 py-2 text-[13px] text-slate-800 font-medium focus:ring-2 focus:ring-slate-900 focus:border-transparent outline-none transition-all"
                                />
                            </div>
                        </div>

                        {/* ③ 장소 — 최근 장소 칩으로 한 번에 고른다 */}
                        <div>
                            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block flex items-center gap-1">
                                <MapPin size={13} /> 장소 / 행사명
                            </label>
                            {!isLocationCustom ? (
                                <div className="flex items-center gap-2">
                                    <div className="flex-1 min-w-0 bg-slate-50 text-slate-700 text-sm font-medium border border-slate-200 rounded-xl px-3 py-2 truncate">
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
                                        data-field="locationCustom"
                                        placeholder="장소 또는 행사명 입력"
                                        value={formData.locationCustom}
                                        onChange={e => setFormData({ ...formData, locationCustom: e.target.value })}
                                        autoFocus
                                        className="flex-1 min-w-0 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none"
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
                            {recentLocations.length > 0 && (
                                <div
                                    data-recent-locations
                                    className="mt-1.5 flex flex-wrap items-center gap-1.5"
                                >
                                    <span className="shrink-0 text-[10px] font-semibold text-slate-400">최근 장소</span>
                                    {recentLocations.map((loc) => {
                                        const active =
                                            loc === DEFAULT_LOCATION
                                                ? !isLocationCustom
                                                : isLocationCustom && formData.locationCustom === loc;
                                        return (
                                            <button
                                                key={loc}
                                                type="button"
                                                data-recent-location={loc}
                                                aria-pressed={active}
                                                onClick={() => pickLocation(loc)}
                                                className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all active:scale-95 ${
                                                    active
                                                        ? 'bg-[#1E3552] border-[#1E3552] text-white shadow-sm'
                                                        : 'bg-white border-slate-200 text-slate-600 hover:border-[#1E3552]/30 hover:text-[#1E3552]'
                                                }`}
                                            >
                                                {loc}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Attendees Section */}
                        <div>
                            <div className="flex justify-between items-center mb-1.5 gap-2">
                                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">참석자</label>
                                <div className="flex items-center gap-1.5">
                                    {/* [ 이름만 | 바로 촬영 ] 2칸 세그먼트 토글 */}
                                    <div
                                        role="group"
                                        aria-label="사진 촬영 모드"
                                        data-capture-toggle
                                        className="inline-flex items-center rounded-lg bg-slate-100 border border-slate-200 p-0.5"
                                    >
                                        <button
                                            type="button"
                                            data-capture-mode={CAPTURE_MODE_NAME}
                                            aria-pressed={captureMode === CAPTURE_MODE_NAME}
                                            onClick={() => changeCaptureMode(CAPTURE_MODE_NAME)}
                                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold leading-4 transition-all ${
                                                captureMode === CAPTURE_MODE_NAME
                                                    ? 'bg-white text-slate-900 shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-700'
                                            }`}
                                        >
                                            이름만
                                        </button>
                                        <button
                                            type="button"
                                            data-capture-mode={CAPTURE_MODE_INSTANT}
                                            aria-pressed={captureMode === CAPTURE_MODE_INSTANT}
                                            onClick={() => changeCaptureMode(CAPTURE_MODE_INSTANT)}
                                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold leading-4 transition-all ${
                                                captureMode === CAPTURE_MODE_INSTANT
                                                    ? 'bg-white text-indigo-600 shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-700'
                                            }`}
                                        >
                                            바로 촬영
                                        </button>
                                    </div>
                                    <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                                        {sortedPeople.length}명
                                    </span>
                                </div>
                            </div>
                            {/* 참석자 명단 — 위: 강사 2명(보유자·전승교육사) / 전수장학생 5명(ㄱㄴㄷ) / 이수자(ㄱㄴㄷ) / 전수자 3명(ㄱㄴㄷ)
                                학생 참석자 칩 옆에는 카메라 배지가 붙어 있어 누르면 그 사람 사진을 바로 촬영한다. */}
                            <div className="space-y-2">
                                <div data-attendee-group="instructor">
                                    <div className="flex items-center justify-between mb-1 px-0.5">
                                        <span className="text-[10px] font-semibold text-slate-400 tracking-wide">강사</span>
                                        <span className="text-[10px] font-medium text-slate-300 tabular-nums">{INSTRUCTORS.length}명</span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {INSTRUCTORS.map(({ name, role }) => renderAttendeeButton(name, role))}
                                    </div>
                                </div>
                                <div data-attendee-group="scholarship" className="pt-2 border-t border-slate-100">
                                    <div className="flex items-center justify-between mb-1 px-0.5">
                                        <span className="text-[10px] font-semibold text-slate-400 tracking-wide">전수장학생</span>
                                        <span className="text-[10px] font-medium text-slate-300 tabular-nums">{memberLists.scholarship.length}명</span>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                        {memberLists.scholarship.map(name => renderAttendeeButton(name))}
                                    </div>
                                </div>
                                <div data-attendee-group="graduate" className="pt-2 border-t border-slate-100">
                                    <div className="flex items-center justify-between mb-1 px-0.5">
                                        <span className="text-[10px] font-semibold text-slate-400 tracking-wide">이수자</span>
                                        <span className="text-[10px] font-medium text-slate-300 tabular-nums">{memberLists.graduate.length}명</span>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                        {memberLists.graduate.map(name => renderAttendeeButton(name))}
                                    </div>
                                </div>
                                <div data-attendee-group="transfer" className="pt-2 border-t border-slate-100">
                                    <div className="flex items-center justify-between mb-1 px-0.5">
                                        <span className="text-[10px] font-semibold text-slate-400 tracking-wide">전수자</span>
                                        <span className="text-[10px] font-medium text-slate-300 tabular-nums">{memberLists.transfer.length}명</span>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                        {memberLists.transfer.map(name => renderAttendeeButton(name))}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* 추가 참석자 */}
                        <div>
                            <label htmlFor="custom-attendees-input" className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1 block">추가 참석자</label>
                            <div className="flex gap-1.5">
                                <input
                                    id="custom-attendees-input"
                                    type="text"
                                    placeholder="이름 입력 (쉼표로 구분)"
                                    value={addInput}
                                    onChange={e => setAddInput(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key !== 'Enter') return;
                                        e.preventDefault(); // 폼 제출 대신 추가
                                        if (!e.nativeEvent.isComposing) handleAddCustomAttendees();
                                    }}
                                    className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none placeholder:text-slate-400"
                                />
                                <button
                                    type="button"
                                    aria-label="추가 참석자 추가"
                                    onClick={handleAddCustomAttendees}
                                    className="shrink-0 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 active:scale-95 transition-all whitespace-nowrap"
                                >
                                    + 추가
                                </button>
                            </div>
                        </div>

                        {/* Photos Section — 선택된 참석자(및 단체)마다 전용 촬영/앨범 카드 */}
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                                    <Camera size={13} /> 사진 · 선택된 참석자 ({selectedStudents.length})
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
                                    {selectedStudents.length === 0 && legacyInstructorPhotoCards.length === 0 && (
                                        <p className="text-[11px] text-slate-400">
                                            참석자를 선택하면 사람별 촬영 카드가 생겨요.
                                        </p>
                                    )}
                                    {selectedStudents.length === 0 && legacyInstructorPhotoCards.length > 0 && (
                                        <p className="text-[11px] text-slate-400">
                                            강사는 사진 카드를 만들지 않아요. 예전에 저장된 사진만 보여 드려요.
                                        </p>
                                    )}

                                    {/* 사람별 전용 카드: 왼쪽 이름·썸네일, 오른쪽 [촬영] [앨범] */}
                                    <div className="space-y-1.5">
                                        {photoCards.map((card) => {
                                            const cardExisting = existingPhotosFor(card.value);
                                            const cardActive = cardExisting.filter((p) => !removedIds.has(p.id));
                                            const cardRemoved = cardExisting.filter((p) => removedIds.has(p.id));
                                            const cardPending = pendingPhotosFor(card.value);
                                            const cardCount = cardActive.length + cardPending.length;
                                            const hasAnyPhoto = cardExisting.length + cardPending.length > 0;
                                            return (
                                                <div
                                                    key={card.value}
                                                    data-photo-card={card.label}
                                                    data-photo-card-legacy={card.legacyOnly ? 'true' : undefined}
                                                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="min-w-0 flex items-center gap-1.5">
                                                            <span className="text-[13px] font-semibold text-slate-800 truncate">{card.label}</span>
                                                            {card.role && (
                                                                <span className="shrink-0 text-[9px] font-semibold text-slate-500 bg-slate-100 rounded px-1 py-0.5 leading-none">{card.role}</span>
                                                            )}
                                                            {cardCount > 0 && (
                                                                <span
                                                                    data-photo-count={cardCount}
                                                                    className="shrink-0 text-[10px] font-bold text-indigo-600 bg-indigo-50 rounded-full px-1.5 py-0.5 leading-none"
                                                                >
                                                                    {cardCount}장
                                                                </span>
                                                            )}
                                                        </div>
                                                        {card.legacyOnly ? (
                                                            <span className="shrink-0 text-[10px] font-medium text-slate-400">예전 사진</span>
                                                        ) : (
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button
                                                                type="button"
                                                                aria-label={`${card.label} 촬영`}
                                                                onClick={() => openCamera(card.value)}
                                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 active:scale-95 transition-all"
                                                            >
                                                                <Camera size={12} /> 촬영
                                                            </button>
                                                            <button
                                                                type="button"
                                                                aria-label={`${card.label} 앨범`}
                                                                onClick={() => openAlbum(card.value)}
                                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px] font-semibold hover:border-indigo-300 hover:text-indigo-600 active:scale-95 transition-all"
                                                            >
                                                                <ImagePlus size={12} /> 앨범
                                                            </button>
                                                        </div>
                                                        )}
                                                    </div>

                                                    {hasAnyPhoto && (
                                                        <div className="flex flex-wrap gap-x-1.5 gap-y-1.5 mt-2">
                                                            {cardActive.map((photo) => {
                                                                const staged = stagedReplacements[photo.id];
                                                                const preparing = cropPreparingId === photo.id;
                                                                const photoLabel = photo.attendee_name || GROUP_LABEL;
                                                                return (
                                                                    <div
                                                                        key={photo.id}
                                                                        data-existing-photo={photo.id}
                                                                        data-cropped-staged={staged ? 'true' : undefined}
                                                                        className="w-12"
                                                                    >
                                                                        <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-slate-200">
                                                                            <img
                                                                                src={staged ? staged.previewUrl : photo.photo_url}
                                                                                alt={photoLabel}
                                                                                className="w-full h-full object-cover"
                                                                                loading="lazy"
                                                                            />
                                                                            <button
                                                                                type="button"
                                                                                aria-label="사진 삭제"
                                                                                onClick={() => toggleExistingRemoval(photo.id)}
                                                                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-rose-600 transition-colors"
                                                                            >
                                                                                <X size={10} />
                                                                            </button>
                                                                            {staged && (
                                                                                <span
                                                                                    data-cropped-badge
                                                                                    className="absolute inset-x-0 bottom-0 bg-indigo-500/90 text-white text-[8px] leading-3 text-center py-0.5"
                                                                                >
                                                                                    수정됨
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <CropButton
                                                                            label={photoLabel}
                                                                            kind="existing"
                                                                            targetKey={photo.id}
                                                                            busy={preparing}
                                                                            disabled={!!cropPreparingId && !preparing}
                                                                            onClick={() => openExistingCrop(photo)}
                                                                        />
                                                                    </div>
                                                                );
                                                            })}

                                                            {cardRemoved.map((photo) => (
                                                                <div
                                                                    key={photo.id}
                                                                    data-existing-photo={photo.id}
                                                                    data-removed="true"
                                                                    className="relative w-12 h-12 rounded-lg overflow-hidden bg-slate-200 opacity-40"
                                                                >
                                                                    <img src={photo.photo_url} alt="" className="w-full h-full object-cover" />
                                                                    <span className="absolute inset-x-0 bottom-0 bg-black/55 text-white text-[8px] text-center leading-3 py-0.5">
                                                                        삭제 예정
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        aria-label="사진 삭제 취소"
                                                                        onClick={() => toggleExistingRemoval(photo.id)}
                                                                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-indigo-600 transition-colors"
                                                                    >
                                                                        <RotateCcw size={9} />
                                                                    </button>
                                                                </div>
                                                            ))}

                                                            {cardPending.map((photo) => {
                                                                const pendingLabel = photo.attendeeName || GROUP_LABEL;
                                                                return (
                                                                    <div
                                                                        key={photo.key}
                                                                        data-pending-attendee={pendingLabel}
                                                                        data-cropped={photo.originalUrl ? 'true' : undefined}
                                                                        className="w-12"
                                                                    >
                                                                        <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-slate-200 ring-2 ring-indigo-300">
                                                                            <img
                                                                                src={photo.previewUrl}
                                                                                alt={pendingLabel}
                                                                                className="w-full h-full object-cover"
                                                                            />
                                                                            <span className="absolute inset-x-0 bottom-0 bg-indigo-600/85 text-white text-[8px] text-center leading-3 py-0.5">
                                                                                저장 대기
                                                                            </span>
                                                                            <button
                                                                                type="button"
                                                                                aria-label="추가한 사진 빼기"
                                                                                onClick={() => removePendingPhoto(photo.key)}
                                                                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-rose-600 transition-colors"
                                                                            >
                                                                                <X size={10} />
                                                                            </button>
                                                                        </div>
                                                                        <CropButton
                                                                            label={pendingLabel}
                                                                            kind="pending"
                                                                            targetKey={photo.key}
                                                                            onClick={() => openPendingCrop(photo)}
                                                                        />
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {cropError && (
                                        <p
                                            role="alert"
                                            data-crop-error
                                            className="flex items-start gap-1.5 text-[11px] font-medium text-rose-500 bg-rose-50 border border-rose-100 rounded-xl px-2.5 py-2"
                                        >
                                            <AlertCircle size={13} className="shrink-0 mt-px" />
                                            <span>{cropError}</span>
                                        </p>
                                    )}

                                    {compressingCount > 0 && (
                                        <p className="text-[11px] font-medium text-indigo-500">
                                            사진 압축 중... ({compressingCount})
                                        </p>
                                    )}

                                    <p className="text-[10px] leading-relaxed text-slate-400">
                                        참석자 이름 옆 카메라 배지를 누르면 그 사람 사진을 바로 촬영해 붙일 수 있어요. 아래 [촬영]·[앨범] 버튼으로도 사진이 그 사람에게만 붙습니다.
                                        사진은 1200px·JPEG로 자동 압축되고, 저장을 누르면 업로드됩니다.
                                        사진 아래 <span className="font-semibold text-slate-500">크랍</span>으로 비율·확대·얼굴 자동 맞추기를 할 수 있어요.
                                    </p>

                                    {/* 대상별 전용 숨김 input — 어느 버튼을 눌러도 이 사람에게만 저장된다 */}
                                    <div className="hidden" aria-hidden="true">
                                        {photoTargetOptions.map((t) => (
                                            <input
                                                key={`cam-${t.value}`}
                                                ref={registerInputRef(cameraInputRefs, t.value)}
                                                type="file"
                                                accept="image/*"
                                                capture="environment"
                                                data-photo-input="camera"
                                                data-target={t.value}
                                                aria-label={`${t.label} 촬영 입력`}
                                                onChange={(e) => handlePhotoFiles(e, t.value)}
                                            />
                                        ))}
                                        {photoTargetOptions.map((t) => (
                                            <input
                                                key={`alb-${t.value}`}
                                                ref={registerInputRef(albumInputRefs, t.value)}
                                                type="file"
                                                accept="image/*"
                                                multiple
                                                data-photo-input="album"
                                                data-target={t.value}
                                                aria-label={`${t.label} 앨범 입력`}
                                                onChange={(e) => handlePhotoFiles(e, t.value)}
                                            />
                                        ))}
                                        <input
                                            ref={newAttendeeCameraRef}
                                            type="file"
                                            accept="image/*"
                                            capture="environment"
                                            data-photo-input="camera-new"
                                            aria-label="새 참석자 촬영 입력"
                                            onChange={handleNewAttendeeCameraFiles}
                                        />
                                    </div>
                                </>
                            )}
                        </div>

                        {/* ⑤ 메모 — 접이식(기본 닫힘 · 기존 메모가 있으면 펼쳐서 연다) */}
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70">
                            <button
                                type="button"
                                data-memo-toggle
                                aria-expanded={memoOpen}
                                aria-controls="lecture-memo-panel"
                                onClick={() => setMemoOpen((v) => !v)}
                                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left"
                            >
                                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                                    <Pencil size={12} /> 메모
                                    <span className="font-normal normal-case tracking-normal text-slate-400">(선택)</span>
                                </span>
                                <span className="flex items-center gap-1.5 min-w-0">
                                    {!memoOpen && String(formData.content || '').trim() && (
                                        <span className="max-w-[150px] truncate text-[11px] font-medium text-slate-500">
                                            {String(formData.content).trim()}
                                        </span>
                                    )}
                                    <ChevronDown
                                        size={16}
                                        className={`shrink-0 text-slate-400 transition-transform ${memoOpen ? 'rotate-180' : ''}`}
                                    />
                                </span>
                            </button>
                            {memoOpen && (
                                <div id="lecture-memo-panel" className="px-3 pb-3">
                                    <textarea
                                        data-memo-input
                                        rows={2}
                                        autoFocus
                                        placeholder="강습 내용 (선택사항)"
                                        value={formData.content}
                                        onChange={e => setFormData({ ...formData, content: e.target.value })}
                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none resize-none placeholder:text-slate-400"
                                    />
                                </div>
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

            {/* 사진 크랍 모달 — 저장 대기 사진·이미 저장된 사진 모두 여기서 자른다 */}
            {cropTarget && (
                <PhotoCropModal
                    photo={{ originalUrl: cropTarget.sourceUrl, id: cropTarget.key ?? cropTarget.id }}
                    subtitle={cropTarget.subtitle}
                    onApply={handleCropApply}
                    onClose={() => setCropTarget(null)}
                />
            )}
        </div>
    );
};

export default LectureForm;
