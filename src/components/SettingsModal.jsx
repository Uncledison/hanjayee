import { useEffect, useMemo, useRef, useState } from 'react';
import {
    X,
    ImagePlus,
    Trash2,
    SlidersHorizontal,
    Info,
    Crop,
    ChevronDown,
    ScanFace,
    Sparkles,
    UserPlus,
    Loader2,
    AlertCircle,
    Check,
    Plus,
    Download,
    Upload,
    FileDown,
    Search,
} from 'lucide-react';
import {
    DEFAULT_PART2_TITLE,
    DEFAULT_PART3_TITLE,
    DEFAULT_PLAN_SCHEDULE,
    DEFAULT_PLAN_TEXT,
    DEFAULT_SUBMISSION_DATE,
    DEFAULT_ORGANIZATION_NAME,
    formatSubmissionDate,
    isValidEmail,
    resolvePartTitles,
} from '../utils/reportSettings';
import {
    CHANGE_TYPES,
    MEMBER_ROLES,
    createChange,
    createMember,
    defaultTargetYear,
    exportRosterJson,
    importRosterJson,
} from '../utils/rosterStorage';
import { downloadRosterHwpxFile } from '../utils/hwpxGenerator';
import {
    ROLE_GROUPS,
    addMemberToGroup,
    defaultRoleLists,
    flattenRoleTransitions,
    isInstructor,
    moveMemberToGroup,
    normalizeRoleDate,
    normalizeRoleLists,
    removeRoleTransition,
    roleLabelOfKey,
    setRoleTransition,
    sortKorean,
} from '../utils/studentRoles';
import { asTypedFile, dragHasFiles, isHeritageImageFile, monthLabelOf } from '../utils/heritagePhotos';
import { buildAutoCaptionForName, dateSourceBadgeText } from '../utils/heritagePhotoIntake';
import PhotoCropModal from './PhotoCropModal';
import RosterVaultPanel from './RosterVaultPanel';
import AuthAccessPanel from './AuthAccessPanel';
import SignatureSettingsSection from './SignatureSettingsSection';
import {
    FACE_MODEL_LOAD_ERROR,
    FACE_NOT_FOUND_ERROR,
    addFaceProfile,
    createFaceThumbDataUrl,
    detectLargestFace,
    isFaceModelsReady,
    listFaceProfiles,
    loadDrawableImage,
    loadFaceModels,
    matchFaceDescriptor,
    removeFaceProfile,
} from '../utils/faceTools';

// 주소 검색 — 카카오(다음) 우편번호 서비스. API 키 없이 공식 스크립트를 「주소 검색」을 누를 때만
// 한 번 내려받는다(lazy load). 모바일 PWA·인앱 브라우저에서 팝업이 막히지 않도록 open() 대신
// embed() 로 설정 화면 위의 자체 오버레이 안에 검색창을 끼워 넣는다.
//   · 공식 안내(2026-12): t1.daumcdn.net 주소는 2026년 12월 말 종료 예정 → t1.kakaocdn.net 을 먼저 쓰고,
//     실패하면 예전 주소로 한 번 더 시도한다.
const POSTCODE_SCRIPT_URLS = [
    'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js',
    'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js',
];
let postcodeScriptPromise = null;
const loadPostcodeScriptFrom = (url) =>
    new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.onload = () => {
            if (window.daum && window.daum.Postcode) resolve();
            else reject(new Error('postcode unavailable'));
        };
        script.onerror = () => {
            if (script.parentNode) script.parentNode.removeChild(script);
            reject(new Error('postcode load failed'));
        };
        document.head.appendChild(script);
    });
const loadPostcodeScript = () => {
    if (typeof window !== 'undefined' && window.daum && window.daum.Postcode) return Promise.resolve();
    if (postcodeScriptPromise) return postcodeScriptPromise;
    postcodeScriptPromise = POSTCODE_SCRIPT_URLS.reduce(
        (chain, url) => chain.catch(() => loadPostcodeScriptFrom(url)),
        Promise.reject(new Error('postcode pending'))
    ).catch((err) => {
        postcodeScriptPromise = null;
        throw err;
    });
    return postcodeScriptPromise;
};

// 다음 우편번호 검색 결과 → 주소 입력란에 넣을 문자열
//   도로명(또는 지번) 주소 + 참고항목(동·건물명, 도로명일 때만). 동·호수 등 상세주소는 사용자가 이어 적는다.
const formatPostcodeAddress = (data) => {
    if (!data) return '';
    const isRoad = data.userSelectedType === 'R';
    const base = String((isRoad ? data.roadAddress : data.jibunAddress || data.roadAddress) || '').trim();
    let extra = '';
    if (isRoad) {
        if (data.bname && /[동로가]$/.test(data.bname)) extra += data.bname;
        if (data.buildingName && data.apartment === 'Y') extra += (extra ? ' ' : '') + data.buildingName;
        if (extra) extra = ` (${extra})`;
    }
    return `${base}${extra}`.trim();
};

// 은행명 입력 제안 (직접 입력도 그대로 가능 — <input list>)
const BANK_NAMES = [
    '국민은행',
    '신한은행',
    '우리은행',
    '하나은행',
    'NH농협',
    '기업은행',
    '카카오뱅크',
    '토스뱅크',
    '케이뱅크',
    '우체국',
    '새마을금고',
    '신협',
    '수협',
    '대구은행',
    '부산은행',
    '광주은행',
    '전북은행',
    '경남은행',
    '제주은행',
];
const BANK_LIST_ID = 'hanjayee-bank-list';

// 「미리보기」의 자동 점검 칩에서 설정으로 들어올 때 스크롤할 영역
const FOCUS_SELECTORS = {
    vault: '[data-vault-panel]',
    roster: '[data-roster-section]',
    signature: '[data-signature-section]',
    submission: '[data-submission-date-section]',
    contact: '[data-contact-section]',
    organization: '[data-organization-section]',
};

const SettingsModal = ({
    settings,
    onChangeSettings,
    roster,
    onChangeRoster,
    vault,
    focusVault = false,
    roleLists,
    onChangeRoleLists,
    photos,
    processing,
    onAddFiles,
    onUpdatePhoto,
    onRemovePhoto,
    onClearPhotos,
    auth,
    customSignature = '',
    onChangeSignature,
    focusSection = null,
    onClose,
}) => {
    const fileInputRef = useRef(null);
    const titles = resolvePartTitles(settings);
    const nextPlanYear = defaultTargetYear();
    // 고정 제출 날짜 — 접속한 날 날짜로 바뀌지 않는다
    const submissionDate = settings.submissionDate ?? DEFAULT_SUBMISSION_DATE;
    const submissionDateLabel = formatSubmissionDate(settings);

    // 명단 암호화 금고 상태 — 잠김이나 확인 중에는 명단 편집 칸을 감춘다
    const vaultStatus = vault ? vault.status : 'none';
    const vaultLocked = vaultStatus === 'locked';
    const rosterLocalMode =
        !vault || vaultStatus === 'none' || vaultStatus === 'unavailable' || vaultStatus === 'checking';
    const rosterEditorVisible = !vault || (vaultStatus !== 'locked' && vaultStatus !== 'checking');

    // 명단(이 기기 전용) — 구성원·변경 항목 편집, JSON 백업, 한글 출력
    const rosterImportRef = useRef(null);
    const [rosterBusy, setRosterBusy] = useState(false);
    const [rosterNotice, setRosterNotice] = useState('');
    const [rosterError, setRosterError] = useState('');
    const patchRoster = (patch) => onChangeRoster({ ...roster, ...patch });
    const updateMember = (id, patch) =>
        patchRoster({ members: roster.members.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
    const addMember = () => patchRoster({ members: [...roster.members, createMember()] });
    const removeMember = (id) => patchRoster({ members: roster.members.filter((m) => m.id !== id) });
    const updateChange = (id, patch) =>
        patchRoster({ changes: roster.changes.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
    const addChange = () => patchRoster({ changes: [...roster.changes, createChange()] });
    const removeChange = (id) => patchRoster({ changes: roster.changes.filter((c) => c.id !== id) });

    // 주소 검색(다음 우편번호) — 어느 입력란을 채울지 { kind: 'member' | 'change', id }
    const [postcodeTarget, setPostcodeTarget] = useState(null);
    const [postcodeReady, setPostcodeReady] = useState(false);
    const [postcodeError, setPostcodeError] = useState('');
    const [postcodeFocusKey, setPostcodeFocusKey] = useState(null);
    const postcodeEmbedRef = useRef(null);
    const postcodeApplyRef = useRef(null);
    postcodeApplyRef.current = (kind, id, address) => {
        if (kind === 'member') updateMember(id, { address });
        else updateChange(id, { address });
        setPostcodeFocusKey(`${kind}:${id}`);
    };

    // 주소를 채운 뒤 그 입력란으로 커서를 옮겨 동·호수를 바로 이어 적게 한다
    // (상태 반영이 끝난 뒤 실행되도록 effect 에서 — 앞서 넣은 값이 화면에 들어간 다음에 선택 범위를 끝으로 한다)
    useEffect(() => {
        if (!postcodeFocusKey) return;
        const input = document.querySelector(`[data-address-key="${postcodeFocusKey}"]`);
        if (input && typeof input.focus === 'function') {
            input.focus();
            try {
                input.setSelectionRange(input.value.length, input.value.length);
            } catch {
                // 일부 브라우저·입력형식은 선택 범위를 못 옮긴다 — 그대로 계속 입력하면 된다
            }
        }
        setPostcodeFocusKey(null);
    }, [postcodeFocusKey]);

    const openPostcode = (kind, id) => {
        setPostcodeError('');
        setPostcodeReady(false);
        setPostcodeTarget({ kind, id });
    };
    const closePostcode = () => setPostcodeTarget(null);

    useEffect(() => {
        if (!postcodeTarget) return undefined;
        let cancelled = false;
        const { kind, id } = postcodeTarget;
        loadPostcodeScript()
            .then(() => {
                if (cancelled || !postcodeEmbedRef.current || !window.daum || !window.daum.Postcode) return;
                const box = postcodeEmbedRef.current;
                const rect = box.getBoundingClientRect();
                box.innerHTML = '';
                new window.daum.Postcode({
                    // embed 는 기본 500×500 고정 크기라 그대로 두면 390px 휴대폰 화면 밖으로 나간다 —
                    // 지금 보이는 칸의 크기에 맞춰 준다
                    width: Math.max(280, Math.round(rect.width || 320)),
                    height: Math.max(280, Math.round(rect.height || 480)),
                    oncomplete: (data) => {
                        const address = formatPostcodeAddress(data);
                        if (address && postcodeApplyRef.current) postcodeApplyRef.current(kind, id, address);
                        setPostcodeTarget(null);
                    },
                }).embed(box);
                setPostcodeReady(true);
            })
            .catch(() => {
                if (!cancelled) {
                    setPostcodeError('주소 검색을 불러오지 못했어요. 인터넷 연결을 확인하시거나 주소를 직접 입력해 주세요.');
                }
            });
        return () => {
            cancelled = true;
        };
    }, [postcodeTarget]);

    const handleRosterExport = () => {
        try {
            exportRosterJson(roster);
            setRosterError('');
            setRosterNotice('명단 JSON 백업 파일을 저장했어요.');
        } catch {
            setRosterNotice('');
            setRosterError('JSON 백업 파일을 만들지 못했어요.');
        }
    };

    const handleRosterImport = async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
            const imported = await importRosterJson(file);
            onChangeRoster(imported);
            setRosterError('');
            setRosterNotice(`명단 백업을 불러왔어요. (구성원 ${imported.members.length}명, 변경·신규 ${imported.changes.length}건)`);
        } catch (err) {
            setRosterNotice('');
            setRosterError((err && err.message) || '명단 백업 파일을 읽지 못했어요.');
        }
    };

    const handleRosterHwpx = async () => {
        if (rosterBusy) return;
        setRosterBusy(true);
        try {
            await downloadRosterHwpxFile(roster);
        } finally {
            setRosterBusy(false);
        }
    };

    // 회원 역할 구분(전수장학생·이수자·전수자) — PC는 끌어다 놓기, 휴대폰은 칩을 눌러 옮기기
    const memberLists = useMemo(() => normalizeRoleLists(roleLists), [roleLists]);
    const [dragOverRole, setDragOverRole] = useState(null);
    const [moveTargetName, setMoveTargetName] = useState(null);
    const [newMemberName, setNewMemberName] = useState('');
    const [roleNotice, setRoleNotice] = useState('');
    const dragMemberRef = useRef(null);

    // 시행일별 역할 변경(예: 2027-01-01부터 김영미 → 전수자) — 시행일이 되면 그날 이후 일정에 적용된다
    const roleTransitions = useMemo(() => flattenRoleTransitions(memberLists), [memberLists]);
    const transitionNames = useMemo(
        () => sortKorean([...new Set([...memberLists.scholarship, ...memberLists.graduate, ...memberLists.transfer])]),
        [memberLists]
    );
    const [transitionDraft, setTransitionDraft] = useState(() => ({
        name: '',
        effectiveFrom: `${new Date().getFullYear() + 1}-01-01`,
        role: 'transfer',
    }));
    const [transitionNotice, setTransitionNotice] = useState('');

    const handleAddTransition = () => {
        const name = transitionDraft.name;
        const effectiveFrom = normalizeRoleDate(transitionDraft.effectiveFrom);
        const role = transitionDraft.role;
        if (!name) {
            setTransitionNotice('역할이 바뀔 회원을 먼저 골라 주세요.');
            return;
        }
        if (!effectiveFrom) {
            setTransitionNotice('시행일을 넣어 주세요.');
            return;
        }
        if (!roleLabelOfKey(role)) {
            setTransitionNotice('바뀔 역할을 골라 주세요.');
            return;
        }
        onChangeRoleLists(setRoleTransition(memberLists, name, effectiveFrom, role));
        setTransitionNotice(`‘${name}’ 님은 ${effectiveFrom}부터 ${roleLabelOfKey(role)}입니다.`);
    };

    const handleRemoveTransition = (name, effectiveFrom) => {
        onChangeRoleLists(removeRoleTransition(memberLists, name, effectiveFrom));
        setTransitionNotice(`‘${name}’ 님의 ${effectiveFrom} 역할 변경을 지웠어요.`);
    };

    const handleMoveMember = (name, groupKey) => {
        onChangeRoleLists(moveMemberToGroup(memberLists, name, groupKey));
        setMoveTargetName(null);
        setRoleNotice('');
    };

    const handleChipDragStart = (e, name) => {
        dragMemberRef.current = name;
        try {
            e.dataTransfer.setData('text/plain', name);
            e.dataTransfer.effectAllowed = 'move';
        } catch {
            // 일부 브라우저는 setData 를 막아 둘 수 있다 — dragMemberRef 로 이어 간다
        }
    };

    const handleChipDragEnd = () => {
        dragMemberRef.current = null;
        setDragOverRole(null);
    };

    const handleRoleDragOver = (e, groupKey) => {
        e.preventDefault();
        try {
            e.dataTransfer.dropEffect = 'move';
        } catch {
            // 무시
        }
        if (dragOverRole !== groupKey) setDragOverRole(groupKey);
    };

    const handleRoleDrop = (e, groupKey) => {
        e.preventDefault();
        let name = dragMemberRef.current || '';
        try {
            name = e.dataTransfer.getData('text/plain') || name;
        } catch {
            // 무시
        }
        dragMemberRef.current = null;
        setDragOverRole(null);
        if (name) handleMoveMember(name, groupKey);
    };

    const handleAddRoleMember = () => {
        const name = newMemberName.trim();
        if (!name) return;
        if (isInstructor(name)) {
            setRoleNotice('강사(한자이·김재락)는 회원 묶음으로 옮길 수 없어요.');
            return;
        }
        if (ROLE_GROUPS.some(({ key }) => memberLists[key].includes(name))) {
            setRoleNotice(`‘${name}’ 님은 이미 회원 묶음에 있어요. 칸을 끌거나 눌러서 옮겨 주세요.`);
            return;
        }
        onChangeRoleLists(addMemberToGroup(memberLists, name, 'graduate'));
        setNewMemberName('');
        setRoleNotice(`‘${name}’ 님을 이수자에 추가했어요. 다른 칸으로 옮기려면 끌어다 놓거나 눌러 주세요.`);
    };

    const handleResetRoles = () => {
        onChangeRoleLists(defaultRoleLists());
        setMoveTargetName(null);
        setTransitionNotice('');
        setRoleNotice('회원 역할 구분과 시행일별 역할 변경을 기본값으로 되돌렸어요.');
    };

    // 전승사진 드래그 앤 드랍(PC) — 자식 요소를 오갈 때 깜빡이지 않도록 깊이를 센다
    const dragDepthRef = useRef(0);
    const [isDragging, setIsDragging] = useState(false);
    const [dropNotice, setDropNotice] = useState('');

    // 사진 크랍 모달 — 지금 열려 있는 사진 id
    const [cropPhotoId, setCropPhotoId] = useState(null);
    const cropPhoto = cropPhotoId ? photos.find((photo) => photo.id === cropPhotoId) || null : null;
    // 최신 전승사진 목록 — objectURL 을 정리(revoke)하기 전에 «아직 쓰고 있는 주소인지»를 다시 확인한다
    const photosRef = useRef(photos);
    useEffect(() => {
        photosRef.current = photos;
    }, [photos]);

    // 기준 얼굴 프로필 (브라우저 localStorage) · 접힌 섹션이 기본
    const [faceOpen, setFaceOpen] = useState(false);
    const [profiles, setProfiles] = useState(() => listFaceProfiles());
    const [newFaceName, setNewFaceName] = useState('');
    const [refBusy, setRefBusy] = useState(null); // null | 'model' | 'detect'
    const [refError, setRefError] = useState('');
    const [refNotice, setRefNotice] = useState('');
    const refPhotoInputRef = useRef(null);

    // 얼굴로 이름 추천 진행 상태
    const [suggestBusy, setSuggestBusy] = useState(null); // { done, total } | null
    const [suggestNotice, setSuggestNotice] = useState('');
    const [suggestError, setSuggestError] = useState('');

    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            // 주소 검색 창이 떠 있으면 그것만, 사진 크랍 모달이 떠 있으면 크랍만 닫는다
            if (postcodeTarget) {
                setPostcodeTarget(null);
                return;
            }
            if (!cropPhotoId) onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, cropPhotoId, postcodeTarget]);

    // 목록의 「설정에서 금고 열기」·미리보기의 점검 칩으로 들어왔을 때 해당 영역이 바로 보이도록 스크롤한다
    useEffect(() => {
        const section = focusSection || (focusVault ? 'vault' : null);
        if (!section) return;
        const selector = FOCUS_SELECTORS[section] || FOCUS_SELECTORS.vault;
        const panel = document.querySelector(selector);
        if (panel && typeof panel.scrollIntoView === 'function') {
            // 명단 입력란은 길어서(구성원+변경) 가운데 정렬하면 머리글이 위로 가린다 → 맨 위부터 보이게
            panel.scrollIntoView({ block: section === 'roster' ? 'start' : 'center' });
        }
    }, [focusSection, focusVault]);

    // 기준 얼굴 프로필
    const handleToggleFace = () => {
        if (!faceOpen) setProfiles(listFaceProfiles());
        setFaceOpen(!faceOpen);
    };

    const handleRefPhotoAddClick = () => {
        if (refBusy) return;
        if (!newFaceName.trim()) {
            setRefError('먼저 이름을 입력해 주세요.');
            setRefNotice('');
            return;
        }
        setRefError('');
        refPhotoInputRef.current?.click();
    };

    const handleRefPhotoChange = async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        const name = newFaceName.trim();
        if (!name) {
            setRefError('먼저 이름을 입력해 주세요.');
            setRefNotice('');
            return;
        }
        setRefError('');
        setRefNotice('');
        setRefBusy(isFaceModelsReady() ? 'detect' : 'model');
        try {
            if (!isFaceModelsReady()) await loadFaceModels();
            setRefBusy('detect');
            const img = await loadDrawableImage(file);
            const face = await detectLargestFace(img, { withDescriptors: true });
            if (!face || !face.descriptor) {
                setRefError(FACE_NOT_FOUND_ERROR);
                return;
            }
            const saved = addFaceProfile({
                name,
                descriptor: face.descriptor,
                thumbDataUrl: createFaceThumbDataUrl(img, face.box),
            });
            if (!saved) {
                setRefError('얼굴 정보를 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.');
                return;
            }
            setProfiles(listFaceProfiles());
            setNewFaceName('');
            setRefNotice(`‘${name}’ 얼굴을 등록했어요. 이제 ‘얼굴로 이름 추천’을 눌러 보세요.`);
        } catch (err) {
            setRefError((err && err.message) || FACE_MODEL_LOAD_ERROR);
        } finally {
            setRefBusy(null);
        }
    };

    const handleRemoveProfile = (id) => {
        setProfiles(removeFaceProfile(id));
        setRefError('');
        setRefNotice('');
        setSuggestNotice('');
        setSuggestError('');
    };

    const handleSuggestNames = async () => {
        if (suggestBusy || profiles.length === 0 || photos.length === 0) return;
        setSuggestError('');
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
                            onUpdatePhoto(photo.id, {
                                caption: hit.profile.name,
                                captionSuggested: true,
                            });
                            matched += 1;
                        }
                    }
                } catch (err) {
                    console.warn('얼굴 추천 중 사진을 건너뜁니다:', photo && photo.caption, err);
                }
                setSuggestBusy({ done: i + 1, total: photos.length });
            }
            if (matched > 0) {
                setSuggestNotice(
                    `${matched}장의 이름을 추천했어요. 사진 옆 ‘추천’ 표시를 보고 한 번 확인해 주세요.`
                );
            } else {
                setSuggestNotice('등록한 얼굴과 맞는 사진을 찾지 못했어요.');
            }
        } catch (err) {
            setSuggestError((err && err.message) || FACE_MODEL_LOAD_ERROR);
        } finally {
            setSuggestBusy(null);
        }
    };

    // 크랍 결과 반영 — 처음 자를 때의 원본(자르기 전) 주소를 남겨 언제든 다시 크랍할 수 있게 한다
    //
    // [버그 수정 · 2차 재크랍] 첫 크랍 때 옛 previewUrl 을 그대로 new originalUrl 로 남기면서
    // 1.5초 뒤 URL.revokeObjectURL 로 지워 버려, 두 번째 크랍이 원본을 불러오지 못하던 문제를 고친다.
    //   → 이번 크랍 뒤에도 «어떤 사진이든» previewUrl 또는 originalUrl 로 쓰고 있는 주소는 절대 지우지 않는다.
    //   → 정리도 바로 하지 않고, 잠시 뒤 최신 photosRef 기준으로 «정말 아무도 안 쓰는» 주소만 지운다.
    const handleCropApply = (photo, result) => {
        const keptOriginalUrl = photo.originalUrl || photo.previewUrl;
        const patch = {
            blob: result.blob,
            previewUrl: result.previewUrl,
            width: result.width,
            height: result.height,
            crop: result.crop,
        };
        if (!photo.originalUrl) {
            patch.originalUrl = photo.previewUrl;
            patch.originalWidth = result.sourceWidth;
            patch.originalHeight = result.sourceHeight;
        }
        const staleUrl = photo.previewUrl;
        const canRevoke =
            !!staleUrl &&
            staleUrl !== result.previewUrl &&
            staleUrl !== keptOriginalUrl &&
            !photosRef.current.some(
                (p) => p.id !== photo.id && (p.previewUrl === staleUrl || p.originalUrl === staleUrl)
            );
        if (canRevoke) {
            window.setTimeout(() => {
                const stillInUse = photosRef.current.some(
                    (p) => p.previewUrl === staleUrl || p.originalUrl === staleUrl
                );
                if (!stillInUse) URL.revokeObjectURL(staleUrl);
            }, 1500);
        }
        onUpdatePhoto(photo.id, patch);
    };

    // 모달이 열려 있는 동안 전승사진 영역 밖에 사진을 잘못 놓아도
    // 브라우저가 이미지 파일로 이동하지 않게 막는다.
    useEffect(() => {
        const blockFileDrop = (e) => {
            if (dragHasFiles(e)) e.preventDefault();
            if (e.type === 'drop') {
                dragDepthRef.current = 0;
                setIsDragging(false);
            }
        };
        window.addEventListener('dragover', blockFileDrop);
        window.addEventListener('drop', blockFileDrop);
        return () => {
            window.removeEventListener('dragover', blockFileDrop);
            window.removeEventListener('drop', blockFileDrop);
        };
    }, []);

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
        if (files.length > 0) {
            setDropNotice('');
            onAddFiles(files);
        }
    };

    const handleDragEnter = (e) => {
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current += 1;
        if (!isDragging) setIsDragging(true);
    };

    const handleDragOver = (e) => {
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        if (!isDragging) setIsDragging(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragging(false);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = 0;
        setIsDragging(false);
        const dropped = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
        if (dropped.length === 0) return;
        const images = dropped.filter(isHeritageImageFile).map(asTypedFile);
        const skipped = dropped.length - images.length;
        if (images.length > 0) onAddFiles(images);
        if (skipped > 0 && images.length > 0) {
            setDropNotice(`사진 ${images.length}장을 추가했어요. 이미지가 아닌 파일 ${skipped}개는 건너뛰었습니다.`);
        } else if (skipped > 0) {
            setDropNotice(`이미지 파일만 추가할 수 있어요. 이미지가 아닌 파일 ${skipped}개는 건너뛰었습니다.`);
        } else {
            setDropNotice('');
        }
    };

    const openPicker = () => fileInputRef.current?.click();

    return (
        <>
        <div
            className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-sm p-0 sm:p-3"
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
                        <h3 className="text-base font-bold text-slate-800">내 계정 · 단체 설정</h3>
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
                    {/* 단체 배지 이름 — 헤더의 전수노트 옆에 보이는 이름 */}
                    <section data-organization-section>
                        <h4 className="text-xs font-bold text-slate-500 tracking-wide mb-2.5">단체 배지 이름</h4>
                        <label htmlFor="report-organization-name" className="block text-xs font-semibold text-slate-600 mb-1.5">
                            헤더 배지에 표시할 이름
                        </label>
                        <input
                            id="report-organization-name"
                            data-report-organization-name
                            aria-label="단체 배지 이름"
                            type="text"
                            value={settings.organizationName ?? DEFAULT_ORGANIZATION_NAME}
                            placeholder={DEFAULT_ORGANIZATION_NAME}
                            maxLength={40}
                            onChange={(e) => onChangeSettings({ organizationName: e.target.value })}
                            className="block w-full text-sm font-medium !py-2.5 !px-3"
                        />
                        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                            헤더의 <span className="font-semibold text-slate-500">전수노트</span> 옆 배지에 보입니다(PC). 비워 두면
                            배지를 숨깁니다.
                        </p>
                    </section>

                    {/* 담당자 이메일 — 1차는 mailto 안내에만 사용 */}
                    <section data-contact-section>
                        <h4 className="text-xs font-bold text-slate-500 tracking-wide mb-2.5">
                            담당자 이메일 <span className="font-normal text-slate-400">(선택)</span>
                        </h4>
                        <label htmlFor="report-contact-email" className="block text-xs font-semibold text-slate-600 mb-1.5">
                            보고서를 보낼 담당자 이메일
                        </label>
                        <input
                            id="report-contact-email"
                            data-report-contact-email
                            aria-label="담당자 이메일"
                            type="email"
                            inputMode="email"
                            value={settings.contactEmail ?? ''}
                            placeholder="예: 담당자@example.com"
                            onChange={(e) => onChangeSettings({ contactEmail: e.target.value })}
                            className="block w-full text-sm font-medium !py-2.5 !px-3"
                        />
                        {String(settings.contactEmail || '').trim() !== '' && !isValidEmail(settings.contactEmail) && (
                            <p className="mt-1.5 text-[11px] font-medium text-red-500">
                                이메일 형식을 확인해 주세요. (예: name@example.com)
                            </p>
                        )}
                        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                            「문서 작성」에서 이 주소로 메일 앱을 열거나 주소를 복사하는 데 씁니다. 메일에 파일을
                            자동으로 붙여 보내는 서버는 <span className="font-semibold text-slate-500">2차 예정</span>입니다.
                        </p>
                    </section>

                    {/* 보유자 서명 이미지 — 배경 투명·여백 정리 → 계획서 글 뒤로 */}
                    <SignatureSettingsSection
                        customSignature={customSignature}
                        onChangeSignature={onChangeSignature || (() => {})}
                    />

                    {/* 제출 날짜 — 접속한 날짜로 바뀌지 않는 고정 제출일 */}
                    <section data-submission-date-section>
                        <h4 className="text-xs font-bold text-slate-500 tracking-wide mb-2.5">제출 날짜</h4>
                        <label htmlFor="report-submission-date" className="block text-xs font-semibold text-slate-600 mb-1.5">
                            문서에 찍는 제출일{' '}
                            <span className="font-normal text-slate-400">· {submissionDateLabel}</span>
                        </label>
                        <input
                            id="report-submission-date"
                            data-report-submission-date
                            aria-label="제출 날짜"
                            type="date"
                            value={submissionDate}
                            onChange={(e) => onChangeSettings({ submissionDate: e.target.value || DEFAULT_SUBMISSION_DATE })}
                            className="block w-full text-sm font-medium !py-2.5 !px-3"
                        />
                        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                            실적보고서·계획서 아래에 이 날짜가 인쇄됩니다. 오늘 날짜로 바뀌지 않습니다.
                            비워 두면 기본값 {DEFAULT_SUBMISSION_DATE}로 나옵니다.
                        </p>
                    </section>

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

                    {/* 내년도 전수교육 계획서 문구 */}
                    <section data-plan-section>
                        <h4 className="text-xs font-bold text-slate-500 tracking-wide mb-2.5">
                            내년도 전수교육 계획서 문구{' '}
                            <span className="font-normal text-slate-400">· {nextPlanYear}년</span>
                        </h4>
                        <div className="space-y-3">
                            <div>
                                <label htmlFor="plan-schedule" className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    공통 일정
                                </label>
                                <input
                                    id="plan-schedule"
                                    data-plan-schedule
                                    aria-label="공통 일정"
                                    type="text"
                                    value={settings.planScheduleText ?? DEFAULT_PLAN_SCHEDULE}
                                    placeholder={DEFAULT_PLAN_SCHEDULE}
                                    onChange={(e) => onChangeSettings({ planScheduleText: e.target.value })}
                                    className="block w-full text-sm font-medium !py-2.5 !px-3"
                                />
                            </div>
                            <div>
                                <label htmlFor="plan-default-text" className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    월별 기본 문구
                                </label>
                                <textarea
                                    id="plan-default-text"
                                    data-plan-text
                                    aria-label="월별 기본 문구"
                                    rows={6}
                                    value={settings.planDefaultText ?? DEFAULT_PLAN_TEXT}
                                    placeholder={DEFAULT_PLAN_TEXT}
                                    onChange={(e) => onChangeSettings({ planDefaultText: e.target.value })}
                                    className="block w-full text-sm font-medium !py-2.5 !px-3 leading-relaxed"
                                />
                            </div>
                        </div>
                        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                            ‘공통 일정’은 기본 문구의 ‘교육일정 :’ 줄에 들어가고, 1월~12월 계획서 표에 그대로 인쇄됩니다.
                            비워 두면 기본 문구로 나옵니다.
                        </p>
                    </section>

                    {/* 보유자·전수장학생 명단 — 암호화 금고(비밀번호) 또는 이 기기 전용 */}
                    <section data-roster-section>
                        <div className="flex items-center justify-between mb-1 gap-2">
                            <h4 className="text-xs font-bold text-slate-500 tracking-wide">
                                보유자·전수장학생 명단{' '}
                                <span className="font-normal text-slate-400">
                                    {rosterLocalMode ? '(이 기기 전용)' : '(암호화 금고)'}
                                </span>
                            </h4>
                            <span
                                data-roster-count
                                className={
                                    vaultLocked
                                        ? 'text-[11px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full'
                                        : 'text-[11px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full'
                                }
                            >
                                {vaultLocked ? '잠김' : `${roster.members.length}명`}
                            </span>
                        </div>
                        <p data-roster-privacy-notice className="text-[11px] leading-relaxed text-slate-500 mb-3">
                            {rosterLocalMode
                                ? '주민번호·계좌는 서버에 전송되지 않고 이 기기에만 저장됩니다. 금고 비밀번호를 정하면 암호화해서 다른 기기와 함께 쓸 수 있어요.'
                                : '명단은 이 브라우저에서 비밀번호로 암호화한 뒤에만 서버에 저장됩니다. 서버에는 읽을 수 없는 암호문만 있습니다.'}
                        </p>
                        <datalist id={BANK_LIST_ID}>
                            {BANK_NAMES.map((bank) => (
                                <option key={bank} value={bank} />
                            ))}
                        </datalist>

                        {/* 암호화 금고 — 상태 표시 · 처음 설정 · 잠금 해제 · 잠그기 · 비밀번호 변경 */}
                        <RosterVaultPanel vault={vault} roster={roster} />

                        {!rosterEditorVisible && (
                            <p data-roster-locked-notice className="text-[11px] leading-relaxed text-slate-400 mb-2">
                                금고를 열면 명단 입력 칸과 ‘명단 한글 출력’ 버튼이 여기에 나타납니다.
                            </p>
                        )}

                        {rosterEditorVisible && (
                        <>
                        <div className="grid grid-cols-2 gap-2 mb-3">
                            <div>
                                <label htmlFor="roster-year" className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    대상 연도
                                </label>
                                <input
                                    id="roster-year"
                                    data-roster-year
                                    aria-label="대상 연도"
                                    type="number"
                                    inputMode="numeric"
                                    value={roster.targetYear ?? ''}
                                    placeholder={String(nextPlanYear)}
                                    onChange={(e) =>
                                        patchRoster({ targetYear: e.target.value === '' ? '' : Number(e.target.value) })
                                    }
                                    className="block w-full text-sm font-medium !py-2 !px-3"
                                />
                            </div>
                            <div>
                                <label htmlFor="roster-heritage" className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    종목명
                                </label>
                                <input
                                    id="roster-heritage"
                                    data-roster-heritage
                                    aria-label="종목명"
                                    type="text"
                                    value={roster.heritageTitle}
                                    placeholder="가 곡"
                                    onChange={(e) => patchRoster({ heritageTitle: e.target.value })}
                                    className="block w-full text-sm font-medium !py-2 !px-3"
                                />
                            </div>
                        </div>

                        {/* 구성원 — 구성원은 아래로 쌓이므로 「구성원 추가」 버튼은 목록 맨 아래에 둔다 */}
                        <div className="flex items-center justify-between mb-1.5">
                            <span className="text-xs font-bold text-slate-600">구성원</span>
                            <span data-roster-members-count className="text-[11px] font-semibold text-slate-400">
                                {roster.members.length}명
                            </span>
                        </div>
                        {roster.members.length === 0 ? (
                            <p data-roster-members-empty className="text-[11px] text-slate-400 mb-2">
                                아직 입력한 구성원이 없어요. 아래 ‘구성원 추가’를 눌러 이름을 넣어 주세요.
                            </p>
                        ) : (
                            <div className="space-y-2 mb-2" data-roster-members>
                                {roster.members.map((member) => (
                                    <div
                                        key={member.id}
                                        data-roster-member
                                        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5"
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <select
                                                aria-label="구분"
                                                data-roster-role
                                                value={member.role}
                                                onChange={(e) => updateMember(member.id, { role: e.target.value })}
                                                className="text-xs font-semibold !py-1.5 !px-2 w-[6.5rem] shrink-0"
                                            >
                                                {MEMBER_ROLES.map((role) => (
                                                    <option key={role} value={role}>
                                                        {role}
                                                    </option>
                                                ))}
                                            </select>
                                            <input
                                                type="text"
                                                aria-label="성명"
                                                data-roster-name
                                                placeholder="성명"
                                                value={member.name}
                                                onChange={(e) => updateMember(member.id, { name: e.target.value })}
                                                className="flex-1 min-w-0 text-xs font-semibold text-slate-800 !py-1.5 !px-2"
                                            />
                                            <button
                                                type="button"
                                                data-roster-remove
                                                aria-label={`${member.name || '구성원'} 삭제`}
                                                onClick={() => removeMember(member.id)}
                                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors shrink-0"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                type="text"
                                                aria-label="주소"
                                                data-roster-address
                                                data-address-key={`member:${member.id}`}
                                                placeholder="주소 (직접 입력하거나 주소 검색)"
                                                value={member.address}
                                                onChange={(e) => updateMember(member.id, { address: e.target.value })}
                                                className="flex-1 min-w-0 text-xs font-medium !py-1.5 !px-2"
                                            />
                                            <button
                                                type="button"
                                                data-roster-address-search
                                                onClick={() => openPostcode('member', member.id)}
                                                className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 px-2 py-1.5 rounded-lg transition-colors"
                                            >
                                                <Search size={12} strokeWidth={2.2} /> 주소 검색
                                            </button>
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <input
                                                type="text"
                                                aria-label="주민번호"
                                                data-roster-rrn
                                                placeholder="주민번호"
                                                value={member.rrn}
                                                onChange={(e) => updateMember(member.id, { rrn: e.target.value })}
                                                className="block w-full text-xs font-medium !py-1.5 !px-2"
                                            />
                                            <input
                                                type="text"
                                                aria-label="은행명"
                                                data-roster-bank-name
                                                list={BANK_LIST_ID}
                                                placeholder="은행명 (예: 국민은행)"
                                                value={member.bankName ?? ''}
                                                onChange={(e) => updateMember(member.id, { bankName: e.target.value })}
                                                className="block w-full text-xs font-medium !py-1.5 !px-2"
                                            />
                                            <input
                                                type="text"
                                                aria-label="계좌번호"
                                                data-roster-bank
                                                placeholder="계좌번호"
                                                value={member.bankAccount}
                                                onChange={(e) => updateMember(member.id, { bankAccount: e.target.value })}
                                                className="block w-full col-span-2 text-xs font-medium !py-1.5 !px-2"
                                            />
                                            <input
                                                type="text"
                                                aria-label="기예능"
                                                data-roster-skill
                                                placeholder="기예능 (예: 48개월)"
                                                value={member.skill}
                                                onChange={(e) => updateMember(member.id, { skill: e.target.value })}
                                                className="block w-full text-xs font-medium !py-1.5 !px-2"
                                            />
                                            <input
                                                type="text"
                                                aria-label="직업"
                                                data-roster-job
                                                placeholder="직업"
                                                value={member.job}
                                                onChange={(e) => updateMember(member.id, { job: e.target.value })}
                                                className="block w-full text-xs font-medium !py-1.5 !px-2"
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                        <button
                            type="button"
                            data-roster-add-member
                            onClick={addMember}
                            className="mb-1 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-700 py-2.5 transition-colors"
                        >
                            <Plus size={14} strokeWidth={2.2} /> 구성원 추가
                        </button>

                        {/* 변경 및 신규 — 추가 버튼은 목록 맨 아래 */}
                        <div className="flex items-center justify-between mb-1.5 mt-3">
                            <span className="text-xs font-bold text-slate-600">변경 및 신규</span>
                            <span data-roster-changes-count className="text-[11px] font-semibold text-slate-400">
                                {roster.changes.length}건
                            </span>
                        </div>
                        {roster.changes.length === 0 ? (
                            <p data-roster-changes-empty className="text-[11px] text-slate-400 mb-2">
                                신규·변경된 전수장학생이 있을 때만 추가하면 명단 아래에 인쇄됩니다.
                            </p>
                        ) : (
                            <div className="space-y-2 mb-2" data-roster-changes>
                                {roster.changes.map((change) => (
                                    <div
                                        key={change.id}
                                        data-roster-change
                                        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5"
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <select
                                                aria-label="변경 구분"
                                                data-change-type
                                                value={change.changeType}
                                                onChange={(e) => updateChange(change.id, { changeType: e.target.value })}
                                                className="text-xs font-semibold !py-1.5 !px-2 w-[5.2rem] shrink-0"
                                            >
                                                {CHANGE_TYPES.map((type) => (
                                                    <option key={type} value={type}>
                                                        {type}
                                                    </option>
                                                ))}
                                            </select>
                                            <input
                                                type="text"
                                                aria-label="성명"
                                                data-change-name
                                                placeholder="성명"
                                                value={change.name}
                                                onChange={(e) => updateChange(change.id, { name: e.target.value })}
                                                className="flex-1 min-w-0 text-xs font-semibold text-slate-800 !py-1.5 !px-2"
                                            />
                                            <button
                                                type="button"
                                                data-change-remove
                                                aria-label={`${change.name || '변경 항목'} 삭제`}
                                                onClick={() => removeChange(change.id)}
                                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors shrink-0"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                type="text"
                                                aria-label="주소"
                                                data-change-address
                                                data-address-key={`change:${change.id}`}
                                                placeholder="주소 (직접 입력하거나 주소 검색)"
                                                value={change.address}
                                                onChange={(e) => updateChange(change.id, { address: e.target.value })}
                                                className="flex-1 min-w-0 text-xs font-medium !py-1.5 !px-2"
                                            />
                                            <button
                                                type="button"
                                                data-change-address-search
                                                onClick={() => openPostcode('change', change.id)}
                                                className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 px-2 py-1.5 rounded-lg transition-colors"
                                            >
                                                <Search size={12} strokeWidth={2.2} /> 주소 검색
                                            </button>
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <input
                                                type="text"
                                                aria-label="주민번호"
                                                data-change-rrn
                                                placeholder="주민번호"
                                                value={change.rrn}
                                                onChange={(e) => updateChange(change.id, { rrn: e.target.value })}
                                                className="block w-full text-xs font-medium !py-1.5 !px-2"
                                            />
                                            <input
                                                type="text"
                                                aria-label="전화번호"
                                                data-change-phone
                                                placeholder="전화번호"
                                                value={change.phone}
                                                onChange={(e) => updateChange(change.id, { phone: e.target.value })}
                                                className="block w-full text-xs font-medium !py-1.5 !px-2"
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <input
                                                type="text"
                                                aria-label="은행명"
                                                data-change-bank-name
                                                list={BANK_LIST_ID}
                                                placeholder="은행명 (예: 국민은행)"
                                                value={change.bankName ?? ''}
                                                onChange={(e) => updateChange(change.id, { bankName: e.target.value })}
                                                className="block w-full text-xs font-medium !py-1.5 !px-2"
                                            />
                                            <input
                                                type="text"
                                                aria-label="계좌번호"
                                                data-change-bank
                                                placeholder="계좌번호"
                                                value={change.bankAccount}
                                                onChange={(e) => updateChange(change.id, { bankAccount: e.target.value })}
                                                className="block w-full text-xs font-medium !py-1.5 !px-2"
                                            />
                                        </div>
                                        <input
                                            type="text"
                                            aria-label="변경사유"
                                            data-change-reason
                                            placeholder="변경사유 (예: 5년 전수장학생 기간 만료)"
                                            value={change.reason}
                                            onChange={(e) => updateChange(change.id, { reason: e.target.value })}
                                            className="block w-full text-xs font-medium !py-1.5 !px-2"
                                        />
                                    </div>
                                ))}
                            </div>
                        )}
                        <button
                            type="button"
                            data-roster-add-change
                            onClick={addChange}
                            className="mb-1 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-700 py-2.5 transition-colors"
                        >
                            <Plus size={14} strokeWidth={2.2} /> 변경·신규 추가
                        </button>

                        {rosterError && (
                            <p
                                role="alert"
                                data-roster-error
                                className="mt-2 flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                            >
                                <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>{rosterError}</span>
                            </p>
                        )}
                        {rosterNotice && (
                            <p
                                role="status"
                                data-roster-notice
                                className="mt-2 flex items-start gap-1.5 rounded-xl border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[11px] font-medium text-emerald-700"
                            >
                                <Check size={13} strokeWidth={2.2} className="mt-px shrink-0" />
                                <span>{rosterNotice}</span>
                            </p>
                        )}

                        <div className="flex items-center gap-1.5 mt-3">
                            <button
                                type="button"
                                data-roster-export
                                onClick={handleRosterExport}
                                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 py-2.5 transition-colors"
                            >
                                <Download size={13} strokeWidth={1.9} /> JSON 백업 저장
                            </button>
                            <button
                                type="button"
                                data-roster-import
                                onClick={() => rosterImportRef.current?.click()}
                                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 py-2.5 transition-colors"
                            >
                                <Upload size={13} strokeWidth={1.9} /> JSON 백업 불러오기
                            </button>
                            <input
                                ref={rosterImportRef}
                                type="file"
                                accept=".json,application/json"
                                data-roster-import-input
                                className="hidden"
                                onChange={handleRosterImport}
                            />
                        </div>
                        <button
                            type="button"
                            data-roster-hwpx
                            onClick={handleRosterHwpx}
                            disabled={rosterBusy}
                            className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold py-2.5 transition-colors active:scale-[0.99] disabled:opacity-60 shadow-lg shadow-amber-600/20"
                        >
                            <FileDown size={15} strokeWidth={1.9} />
                            {rosterBusy ? '생성 중...' : '명단 한글 출력'}
                        </button>
                        <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                            {rosterLocalMode
                                ? '명단은 이 브라우저에만 저장됩니다. 다른 기기로 옮길 때는 ‘JSON 백업 저장’으로 파일을 받아 그 기기에서 ‘JSON 백업 불러오기’로 열어 주세요.'
                                : '고친 내용은 잠시 뒤 자동으로 암호화되어 금고에 저장됩니다. 다른 기기에서는 같은 비밀번호로 「금고 열기」를 하면 됩니다. ‘JSON 백업 저장’은 만일을 대비한 백업으로 그대로 쓸 수 있어요.'}
                        </p>
                        </>
                        )}
                    </section>

                    {/* 회원 역할 구분 — PC: 끌어다 놓기 / 휴대폰: 칩을 눌러 이동 */}
                    <section data-roles-section>
                        <div className="flex items-center justify-between mb-1 gap-2">
                            <h4 className="text-xs font-bold text-slate-500 tracking-wide">
                                회원 역할 구분 <span className="font-normal text-slate-400">(이 기기 전용)</span>
                            </h4>
                            <button
                                type="button"
                                data-roles-reset
                                onClick={handleResetRoles}
                                className="text-[11px] font-bold text-slate-500 bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded-lg transition-colors"
                            >
                                기본값으로
                            </button>
                        </div>
                        <p className="text-[11px] leading-relaxed text-slate-400 mb-3">
                            PC에서는 이름을 다른 칸으로 끌어다 놓고, 휴대폰에서는 이름을 눌러 옮길 칸을 고르세요.
                            바꾼 구분은 일정 참석자와 사진 캡션에 바로 반영됩니다.
                        </p>
                        <div className="space-y-2.5">
                            {ROLE_GROUPS.map((group) => {
                                const names = memberLists[group.key] || [];
                                const isOver = dragOverRole === group.key;
                                return (
                                    <div
                                        key={group.key}
                                        data-role-group={group.key}
                                        onDragOver={(e) => handleRoleDragOver(e, group.key)}
                                        onDragLeave={() =>
                                            setDragOverRole((prev) => (prev === group.key ? null : prev))
                                        }
                                        onDrop={(e) => handleRoleDrop(e, group.key)}
                                        className={`rounded-2xl border p-2.5 transition-colors ${
                                            isOver ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-slate-50/70'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between mb-1.5">
                                            <span className="text-xs font-bold text-slate-600">{group.label}</span>
                                            <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">
                                                {names.length}명
                                            </span>
                                        </div>
                                        {names.length === 0 ? (
                                            <p className="text-[11px] text-slate-400">
                                                아직 없어요. 다른 칸의 이름을 끌어다 놓거나 눌러서 옮겨 주세요.
                                            </p>
                                        ) : (
                                            <div className="flex flex-wrap gap-1.5">
                                                {names.map((name) => {
                                                    const future = (memberLists.history && memberLists.history[name]) || [];
                                                    return (
                                                        <button
                                                            key={name}
                                                            type="button"
                                                            data-role-chip={name}
                                                            data-role-chip-transition={
                                                                future.length > 0
                                                                    ? future
                                                                          .map((item) => `${item.effectiveFrom}:${item.role}`)
                                                                          .join(',')
                                                                    : undefined
                                                            }
                                                            draggable
                                                            onClick={() =>
                                                                setMoveTargetName((prev) => (prev === name ? null : name))
                                                            }
                                                            onDragStart={(e) => handleChipDragStart(e, name)}
                                                            onDragEnd={handleChipDragEnd}
                                                            className={`cursor-grab active:cursor-grabbing select-none rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                                                moveTargetName === name
                                                                    ? 'border-amber-400 bg-amber-100 text-amber-800'
                                                                    : 'border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50'
                                                            }`}
                                                            title={
                                                                future.length > 0
                                                                    ? `눌러서 옮기거나 끌어다 다른 칸에 놓으세요 · ${future
                                                                          .map((item) => `${item.effectiveFrom}부터 ${roleLabelOfKey(item.role)}`)
                                                                          .join(', ')}`
                                                                    : '눌러서 옮기거나 끌어다 다른 칸에 놓으세요'
                                                            }
                                                        >
                                                            {name}
                                                            {future.length > 0 && (
                                                                <span className="ml-1 text-[9px] font-bold text-amber-600">
                                                                    {future
                                                                        .map(
                                                                            (item) =>
                                                                                `${Number(item.effectiveFrom.slice(0, 4))}~ ${roleLabelOfKey(item.role)}`
                                                                        )
                                                                        .join(' / ')}
                                                                </span>
                                                            )}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {moveTargetName && (
                            <div
                                data-role-move-panel
                                className="mt-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 p-2.5"
                            >
                                <p className="text-[11px] font-semibold text-amber-800 mb-1.5">
                                    ‘{moveTargetName}’ 님을 어디로 옮길까요?
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {ROLE_GROUPS.map((group) => {
                                        const isCurrent = (memberLists[group.key] || []).includes(moveTargetName);
                                        return (
                                            <button
                                                key={group.key}
                                                type="button"
                                                data-role-move-to={group.key}
                                                disabled={isCurrent}
                                                onClick={() => handleMoveMember(moveTargetName, group.key)}
                                                className="rounded-xl bg-white border border-amber-200 px-2.5 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100 disabled:opacity-40 disabled:cursor-default transition-colors"
                                            >
                                                {group.label}
                                                {isCurrent ? ' (지금)' : ''}
                                            </button>
                                        );
                                    })}
                                    <button
                                        type="button"
                                        onClick={() => setMoveTargetName(null)}
                                        className="rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:bg-white"
                                    >
                                        취소
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* 시행일별 역할 변경 — 해가 바뀌며 역할이 바뀌는 회원 (예: 2027-01-01부터 김영미 → 전수자) */}
                        <div
                            data-role-history
                            className="mt-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5"
                        >
                            <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-bold text-slate-600">시행일별 역할 변경</span>
                                <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                        roleTransitions.length > 0
                                            ? 'text-amber-600 bg-amber-50'
                                            : 'text-slate-400 bg-slate-100'
                                    }`}
                                >
                                    {roleTransitions.length}건
                                </span>
                            </div>
                            <p className="text-[11px] leading-relaxed text-slate-400 mb-2">
                                시행일이 되면 그날 이후 일정·사진 캡션·한글 보고서에 아래 역할이 적용됩니다.
                                그 전 날짜는 위의 기본 역할(묶음)을 그대로 씁니다.
                            </p>
                            {roleTransitions.length === 0 ? (
                                <p className="text-[11px] text-slate-400">
                                    아직 시행일이 되면 바뀌는 역할이 없어요.
                                </p>
                            ) : (
                                <div className="space-y-1.5">
                                    {roleTransitions.map((row) => (
                                        <div
                                            key={`${row.name}-${row.effectiveFrom}`}
                                            data-role-transition={`${row.name}:${row.effectiveFrom}`}
                                            className="flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 px-2.5 py-1.5"
                                        >
                                            <span className="text-[11px] font-bold text-amber-700 tabular-nums">
                                                {row.effectiveFrom}부터
                                            </span>
                                            <span className="text-[11px] font-semibold text-slate-600">{row.name}</span>
                                            <span className="text-[11px] text-slate-400">→</span>
                                            <span className="text-[11px] font-bold text-slate-700">{row.label}</span>
                                            <button
                                                type="button"
                                                data-role-transition-remove={`${row.name}:${row.effectiveFrom}`}
                                                aria-label={`${row.name} ${row.effectiveFrom} 역할 변경 지우기`}
                                                onClick={() => handleRemoveTransition(row.name, row.effectiveFrom)}
                                                className="ml-auto p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                            >
                                                <X size={12} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <select
                                    data-role-transition-name
                                    aria-label="역할이 바뀔 회원"
                                    value={transitionDraft.name}
                                    onChange={(e) =>
                                        setTransitionDraft((prev) => ({ ...prev, name: e.target.value }))
                                    }
                                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600"
                                >
                                    <option value="">회원</option>
                                    {transitionNames.map((name) => (
                                        <option key={name} value={name}>
                                            {name}
                                        </option>
                                    ))}
                                </select>
                                <input
                                    type="date"
                                    data-role-transition-date
                                    aria-label="시행일"
                                    value={transitionDraft.effectiveFrom}
                                    onChange={(e) =>
                                        setTransitionDraft((prev) => ({ ...prev, effectiveFrom: e.target.value }))
                                    }
                                    className="rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 tabular-nums"
                                />
                                <select
                                    data-role-transition-role
                                    aria-label="바뀔 역할"
                                    value={transitionDraft.role}
                                    onChange={(e) =>
                                        setTransitionDraft((prev) => ({ ...prev, role: e.target.value }))
                                    }
                                    className="rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600"
                                >
                                    {ROLE_GROUPS.map((group) => (
                                        <option key={group.key} value={group.key}>
                                            {group.label}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    data-role-transition-add
                                    onClick={handleAddTransition}
                                    className="inline-flex items-center gap-0.5 rounded-xl bg-slate-900 text-white text-[11px] font-bold px-2.5 py-1.5 hover:bg-slate-800 transition-colors"
                                >
                                    <Plus size={11} strokeWidth={2.2} /> 추가
                                </button>
                            </div>
                            {transitionNotice && (
                                <p data-role-transition-notice className="mt-1.5 text-[11px] font-medium text-slate-500">
                                    {transitionNotice}
                                </p>
                            )}
                        </div>

                        <div className="mt-2.5 flex items-center gap-1.5">
                            <input
                                type="text"
                                data-roles-new-input
                                aria-label="새 회원 이름"
                                placeholder="새 회원 이름 (이수자로 추가)"
                                value={newMemberName}
                                onChange={(e) => setNewMemberName(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key !== 'Enter') return;
                                    e.preventDefault();
                                    if (!e.nativeEvent.isComposing) handleAddRoleMember();
                                }}
                                className="flex-1 min-w-0 text-xs font-medium !py-2 !px-2.5"
                            />
                            <button
                                type="button"
                                data-roles-add
                                onClick={handleAddRoleMember}
                                className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-slate-900 text-white text-xs font-bold px-3 py-2 hover:bg-slate-800 transition-colors"
                            >
                                <Plus size={12} strokeWidth={2.2} /> 추가
                            </button>
                        </div>
                        {roleNotice && (
                            <p data-roles-notice className="mt-2 text-[11px] font-medium text-slate-500">
                                {roleNotice}
                            </p>
                        )}
                    </section>

                    {/* 전승사진 — PC에서는 사진 파일을 이 영역에 끌어다 놓아도 추가된다 */}
                    <section
                        data-heritage-section
                        data-heritage-dropzone
                        data-dragging={isDragging ? 'true' : 'false'}
                        onDragEnter={handleDragEnter}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        className={`relative rounded-2xl transition-all duration-150 ${
                            isDragging ? 'bg-indigo-50/60 ring-2 ring-indigo-300' : ''
                        }`}
                    >
                        <div className="flex items-center justify-between mb-1 gap-2">
                            <h4 className="text-xs font-bold text-slate-500 tracking-wide">전승사진</h4>
                            <div className="flex items-center gap-1.5">
                                {profiles.length > 0 && photos.length > 0 && (
                                    <button
                                        type="button"
                                        data-face-suggest
                                        onClick={handleSuggestNames}
                                        disabled={!!suggestBusy}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-60 px-2 py-1 rounded-lg transition-colors"
                                    >
                                        {suggestBusy ? (
                                            <Loader2 size={11} className="animate-spin" />
                                        ) : (
                                            <Sparkles size={11} strokeWidth={2.2} />
                                        )}
                                        {suggestBusy
                                            ? `추천 중 ${suggestBusy.done}/${suggestBusy.total}`
                                            : '얼굴로 이름 추천'}
                                    </button>
                                )}
                                <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full" data-heritage-count>
                                    {photos.length}장
                                </span>
                            </div>
                        </div>
                        <p className="text-[11px] leading-relaxed text-slate-400 mb-3">
                            사진을 넣으면 촬영날짜 순으로 월별 정리해 목록의 ‘사진 통합’ 한글 출력에 강의 사진과 함께 날짜순으로
                            실립니다. 한 쪽에 사진 2장, 글꼴과 위계는 같습니다.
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
                                onClick={openPicker}
                                className="flex-1 flex items-center justify-center gap-1.5 bg-indigo-500 hover:bg-indigo-600 text-white text-sm font-semibold py-2.5 px-3 rounded-xl transition-all active:scale-[0.98] shadow-lg shadow-indigo-500/20"
                            >
                                <ImagePlus size={16} strokeWidth={1.9} />
                                사진 추가
                            </button>
                            {photos.length > 0 && (
                                <button
                                    type="button"
                                    data-heritage-clear
                                    onClick={() => {
                                        setDropNotice('');
                                        onClearPhotos();
                                    }}
                                    className="text-xs font-semibold text-slate-500 hover:text-red-500 hover:bg-red-50 px-3 py-2.5 rounded-xl transition-colors"
                                >
                                    전체 비우기
                                </button>
                            )}
                        </div>

                        {dropNotice && (
                            <p
                                role="status"
                                data-heritage-drop-notice
                                className="mt-2.5 flex items-start gap-1.5 rounded-xl border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-700"
                            >
                                <Info size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>{dropNotice}</span>
                            </p>
                        )}

                        {processing > 0 && (
                            <p data-heritage-processing className="mt-2.5 text-[11px] font-medium text-indigo-500">
                                사진을 불러오는 중… ({processing}장 남음)
                            </p>
                        )}

                        {(suggestNotice || suggestError) && (
                            <p
                                role="status"
                                data-face-suggest-notice={suggestError ? 'error' : 'ok'}
                                className={`mt-2.5 flex items-start gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium ${
                                    suggestError
                                        ? 'border-red-100 bg-red-50 text-red-600'
                                        : 'border-indigo-100 bg-indigo-50 text-indigo-700'
                                }`}
                            >
                                {suggestError ? (
                                    <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                ) : (
                                    <Sparkles size={13} strokeWidth={2} className="mt-px shrink-0" />
                                )}
                                <span>{suggestError || suggestNotice}</span>
                            </p>
                        )}

                        {photos.length === 0 ? (
                            <button
                                type="button"
                                data-heritage-empty
                                onClick={openPicker}
                                className="mt-3 w-full rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center transition-colors hover:border-indigo-200 hover:bg-indigo-50/40 active:scale-[0.99]"
                            >
                                <span className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-indigo-500">
                                    <ImagePlus size={16} strokeWidth={1.9} />
                                </span>
                                <span className="block text-xs font-semibold text-slate-500">사진을 끌어다 놓거나 클릭해서 선택하세요</span>
                                <span className="mt-1 block text-[11px] text-slate-400">아직 전승사진이 없습니다. 촬영날짜 순으로 정리됩니다.</span>
                            </button>
                        ) : (
                            <>
                            <p data-heritage-drop-hint className="mt-2 text-center text-[11px] text-slate-400">
                                PC에서는 사진을 이 영역에 끌어다 놓아도 더 추가됩니다.
                            </p>
                            <div className="mt-3 space-y-4" data-heritage-list>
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
                                                    data-photo-id={photo.id}
                                                    data-date={photo.date}
                                                    data-caption={photo.caption}
                                                    data-width={photo.width || ''}
                                                    data-height={photo.height || ''}
                                                    data-cropped={photo.originalUrl ? 'true' : 'false'}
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
                                                                if (!e.target.value) return;
                                                                const patch = { date: e.target.value };
                                                                // 이름으로 자동 채운 캡션이면 날짜가 바뀔 때 그 날짜의 역할로 다시 채운다
                                                                if (photo.captionSuggested && photo.detectedName) {
                                                                    patch.caption = buildAutoCaptionForName(
                                                                        photo.detectedName,
                                                                        e.target.value,
                                                                        roleLists
                                                                    );
                                                                }
                                                                onUpdatePhoto(photo.id, patch);
                                                            }}
                                                            className="block w-full text-[11px] font-semibold text-slate-600 !py-1 !px-2"
                                                        />
                                                        <input
                                                            type="text"
                                                            aria-label="사진 캡션"
                                                            data-heritage-caption
                                                            value={photo.caption}
                                                            placeholder="사진 이름"
                                                            onChange={(e) =>
                                                                onUpdatePhoto(photo.id, {
                                                                    caption: e.target.value,
                                                                    captionSuggested: false,
                                                                })
                                                            }
                                                            className="block w-full text-xs font-medium text-slate-800 !py-1 !px-2"
                                                        />
                                                        {(photo.captionSuggested || !photo.dateFromExif) && (
                                                            <div className="flex items-center gap-1 flex-wrap">
                                                                {photo.captionSuggested && (
                                                                    <span
                                                                        data-suggest-badge
                                                                        className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-600 border border-indigo-100"
                                                                    >
                                                                        <Sparkles size={9} strokeWidth={2.4} />
                                                                        추천
                                                                    </span>
                                                                )}
                                                                {!photo.dateFromExif && (
                                                                    <span
                                                                        data-no-exif-badge
                                                                        className="inline-flex items-center text-[9px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-600 border border-amber-100"
                                                                    >
                                                                        {dateSourceBadgeText(photo.dateSource)}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="flex flex-col items-center gap-1 shrink-0">
                                                        <button
                                                            type="button"
                                                            data-photo-crop
                                                            aria-label="사진 크랍"
                                                            title="사진 크랍"
                                                            onClick={() => setCropPhotoId(photo.id)}
                                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-xl border border-slate-200 bg-white text-[10px] font-semibold text-slate-500 hover:text-indigo-600 hover:border-indigo-200 hover:bg-indigo-50 transition-colors shrink-0"
                                                        >
                                                            <Crop size={12} strokeWidth={1.9} />
                                                            크랍
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="사진 삭제"
                                                            onClick={() => onRemovePhoto(photo.id)}
                                                            className="p-1.5 rounded-xl text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors shrink-0"
                                                        >
                                                            <Trash2 size={15} />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            </>
                        )}

                        {isDragging && (
                            <div
                                data-heritage-drag-overlay
                                className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-indigo-400 bg-indigo-50 px-4 text-center"
                            >
                                <ImagePlus size={20} strokeWidth={1.9} className="text-indigo-500" />
                                <span className="text-sm font-bold text-indigo-600">여기에 사진을 놓으세요</span>
                                <span className="text-[11px] font-medium text-indigo-400">촬영날짜 순으로 정리해 추가합니다</span>
                            </div>
                        )}
                    </section>

                    {/* 기준 얼굴 등록 — 접힌 상태가 기본 */}
                    <section data-face-section className="rounded-2xl border border-slate-200 bg-slate-50/70">
                        <button
                            type="button"
                            data-face-toggle
                            aria-expanded={faceOpen}
                            aria-controls="face-profiles-panel"
                            onClick={handleToggleFace}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
                        >
                            <span className="flex items-center gap-2">
                                <ScanFace size={15} className="text-indigo-500" strokeWidth={1.8} />
                                <span className="text-xs font-bold text-slate-600">
                                    얼굴 이름 자동 추천{' '}
                                    <span className="font-normal text-slate-400">(선택)</span>
                                </span>
                            </span>
                            <ChevronDown
                                size={16}
                                className={`text-slate-400 transition-transform ${faceOpen ? 'rotate-180' : ''}`}
                            />
                        </button>

                        {faceOpen && (
                            <div
                                id="face-profiles-panel"
                                className="px-3 pb-3 pt-2.5 space-y-2.5 border-t border-slate-200/70"
                            >
                                <p className="text-[11px] leading-relaxed text-slate-400">
                                    외부 전송 없이 이 브라우저 안에서만 계산·저장돼요.
                                    <br />
                                    이름을 아는 분의 얼굴을 등록해 두면, 전승사진에서 같은 얼굴을 찾아 사진
                                    이름을 추천해요.
                                </p>

                                <div className="space-y-1.5">
                                    <input
                                        type="text"
                                        data-face-name-input
                                        aria-label="등록할 얼굴 이름"
                                        value={newFaceName}
                                        placeholder="이름 (예: 한자이 명인)"
                                        onChange={(e) => setNewFaceName(e.target.value)}
                                        className="block w-full text-xs font-medium !py-1.5 !px-2.5"
                                    />
                                    <input
                                        ref={refPhotoInputRef}
                                        type="file"
                                        accept="image/*"
                                        data-face-photo-input
                                        className="hidden"
                                        onChange={handleRefPhotoChange}
                                    />
                                    <button
                                        type="button"
                                        data-face-photo-add
                                        onClick={handleRefPhotoAddClick}
                                        disabled={!!refBusy}
                                        className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white hover:bg-indigo-50 text-indigo-600 text-xs font-bold py-2 transition-colors disabled:opacity-60"
                                    >
                                        {refBusy ? (
                                            <Loader2 size={13} className="animate-spin" />
                                        ) : (
                                            <UserPlus size={13} strokeWidth={1.9} />
                                        )}
                                        {refBusy === 'model'
                                            ? '얼굴 인식 모델 준비 중…'
                                            : refBusy === 'detect'
                                              ? '얼굴을 찾는 중…'
                                              : '얼굴 사진 선택해 등록'}
                                    </button>
                                    {refBusy === 'model' && (
                                        <p data-face-busy className="text-[10px] text-center text-indigo-400">
                                            처음 한 번만 AI 모델(약 6.7MB)을 내려받아요.
                                        </p>
                                    )}
                                </div>

                                {refError && (
                                    <p
                                        role="alert"
                                        data-face-error
                                        className="flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                                    >
                                        <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                        <span>{refError}</span>
                                    </p>
                                )}
                                {refNotice && (
                                    <p
                                        role="status"
                                        data-face-notice
                                        className="flex items-start gap-1.5 rounded-xl border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[11px] font-medium text-emerald-700"
                                    >
                                        <Check size={13} strokeWidth={2.2} className="mt-px shrink-0" />
                                        <span>{refNotice}</span>
                                    </p>
                                )}

                                {profiles.length === 0 ? (
                                    <p data-face-empty className="text-[11px] text-slate-400">
                                        아직 등록한 얼굴이 없어요.
                                    </p>
                                ) : (
                                    <ul className="flex flex-wrap gap-1.5" data-face-profiles>
                                        {profiles.map((profile) => (
                                            <li
                                                key={profile.id}
                                                data-face-profile={profile.name}
                                                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-1 shadow-sm"
                                            >
                                                {profile.thumbDataUrl ? (
                                                    <img
                                                        src={profile.thumbDataUrl}
                                                        alt=""
                                                        className="h-6 w-6 rounded-full object-cover"
                                                    />
                                                ) : (
                                                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-400">
                                                        {profile.name.slice(0, 1)}
                                                    </span>
                                                )}
                                                <span className="text-[11px] font-semibold text-slate-600">
                                                    {profile.name}
                                                </span>
                                                <button
                                                    type="button"
                                                    data-face-profile-delete
                                                    aria-label={`${profile.name} 얼굴 삭제`}
                                                    onClick={() => handleRemoveProfile(profile.id)}
                                                    className="rounded-full p-1 text-slate-300 hover:bg-red-50 hover:text-red-500 transition-colors"
                                                >
                                                    <X size={12} strokeWidth={2.4} />
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        )}
                    </section>

                    {/* 접근 잠금 · 허용 계정 — 카카오 로그인 + 허용 카카오 회원번호 목록 (잠금 스위치는 Vercel 환경변수) */}
                    <AuthAccessPanel auth={auth} />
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

        {/* 사진 크랍 모달 — 설정 모달 위에 겹쳐 연다 */}
        {cropPhoto && (
            <PhotoCropModal
                photo={cropPhoto}
                onApply={(result) => handleCropApply(cropPhoto, result)}
                onClose={() => setCropPhotoId(null)}
            />
        )}

        {/* 주소 검색 창 — Daum 우편번호 서비스를 모달 안에 끼워 넣는다(embed, 팝업 차단 없음) */}
        {postcodeTarget && (
            <div
                data-postcode-modal
                className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-3"
                onClick={closePostcode}
            >
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="주소 검색"
                    className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 shrink-0">
                        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
                            <Search size={15} className="text-amber-600" strokeWidth={2.2} /> 주소 검색
                        </h3>
                        <button
                            type="button"
                            data-postcode-close
                            onClick={closePostcode}
                            aria-label="주소 검색 닫기"
                            className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
                        >
                            <X size={18} />
                        </button>
                    </div>
                    <div className="relative w-full h-[64dvh] sm:h-[460px] bg-white">
                        <div ref={postcodeEmbedRef} data-postcode-embed className="absolute inset-0" />
                        {!postcodeReady && !postcodeError && (
                            <p className="absolute inset-0 flex items-center justify-center text-xs text-slate-400 pointer-events-none">
                                주소 검색을 불러오는 중...
                            </p>
                        )}
                        {postcodeError && (
                            <p
                                role="alert"
                                data-postcode-error
                                className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs font-medium text-red-500"
                            >
                                {postcodeError}
                            </p>
                        )}
                    </div>
                    <p className="px-4 py-2.5 text-[11px] leading-relaxed text-slate-400 shrink-0 border-t border-slate-100">
                        주소를 고르면 입력란에 채워집니다. 동·호수는 그 뒤에 이어서 적어 주세요.
                    </p>
                </div>
            </div>
        )}
        </>
    );
};

export default SettingsModal;
