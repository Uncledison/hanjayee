import { useEffect, useMemo, useRef, useState } from 'react';
import {
    X,
    SlidersHorizontal,
    ChevronDown,
    ScanFace,
    UserPlus,
    Loader2,
    AlertCircle,
    Check,
    Plus,
    Download,
    Upload,
    FileDown,
    FileText,
} from 'lucide-react';
import {
    DEFAULT_PART2_TITLE,
    DEFAULT_PART3_TITLE,
    DEFAULT_SUBMISSION_DATE,
    DEFAULT_ORGANIZATION_NAME,
    formatSubmissionDate,
    isValidEmail,
    resolvePartTitles,
} from '../utils/reportSettings';
import { defaultTargetYear, exportRosterJson, importRosterJson } from '../utils/rosterStorage';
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
import RosterVaultPanel from './RosterVaultPanel';
import AuthAccessPanel from './AuthAccessPanel';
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
    removeFaceProfile,
} from '../utils/faceTools';

// 「미리보기」의 자동 점검 칩에서 설정으로 들어올 때 스크롤할 영역
//   · 명단·변경 / 전승사진 / 서명 / 전수교육계획 편집은 「문서 작성」 탭으로 옮겼다(설정에는 금고·계정·권한만)
const FOCUS_SELECTORS = {
    vault: '[data-vault-panel]',
    submission: '[data-submission-date-section]',
    contact: '[data-contact-section]',
    organization: '[data-organization-section]',
};

// 「문서 작성」 모달에서 바로 여는 편집 탭 — 설정의 「문서 작성 탭에서 바로 편집」 카드 버튼
const DOC_TABS = [
    { key: 'report', label: '실적·계획', note: '계획서(연중 교육 개요·특별 일정)·서명' },
    { key: 'photos', label: '사진 통합', note: '전승사진·캡션' },
    { key: 'roster', label: '명단·변경', note: '구성원·변경 명단' },
];

const SettingsModal = ({
    settings,
    onChangeSettings,
    roster,
    onChangeRoster,
    vault,
    focusVault = false,
    roleLists,
    onChangeRoleLists,
    auth,
    focusSection = null,
    onOpenDocumentTab,
    onClose,
}) => {
    const titles = resolvePartTitles(settings);
    const nextPlanYear = defaultTargetYear();
    // 고정 제출 날짜 — 접속한 날 날짜로 바뀌지 않는다
    const submissionDate = settings.submissionDate ?? DEFAULT_SUBMISSION_DATE;
    const submissionDateLabel = formatSubmissionDate(settings);

    // 명단 암호화 금고 상태 — 잠김이나 확인 중에는 금고 안의 백업·한글 출력 버튼을 감춘다
    const vaultStatus = vault ? vault.status : 'none';
    const vaultLocked = vaultStatus === 'locked';
    const rosterLocalMode =
        !vault || vaultStatus === 'none' || vaultStatus === 'unavailable' || vaultStatus === 'checking';
    const rosterEditorVisible = !vault || (vaultStatus !== 'locked' && vaultStatus !== 'checking');

    // 금고 백업(JSON 저장/불러오기) · 명단 한글 출력 — 편집 입력란은 「문서 작성 → 명단·변경」 탭에 있다
    const rosterImportRef = useRef(null);
    const [rosterBusy, setRosterBusy] = useState(false);
    const [rosterNotice, setRosterNotice] = useState('');
    const [rosterError, setRosterError] = useState('');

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

    // 기준 얼굴 프로필 (브라우저 localStorage) · 접힌 섹션이 기본
    const [faceOpen, setFaceOpen] = useState(false);
    const [profiles, setProfiles] = useState(() => listFaceProfiles());
    const [newFaceName, setNewFaceName] = useState('');
    const [refBusy, setRefBusy] = useState(null); // null | 'model' | 'detect'
    const [refError, setRefError] = useState('');
    const [refNotice, setRefNotice] = useState('');
    const refPhotoInputRef = useRef(null);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    // 목록의 「설정에서 금고 열기」·미리보기의 점검 칩으로 들어왔을 때 해당 영역이 바로 보이도록 스크롤한다
    useEffect(() => {
        const section = focusSection || (focusVault ? 'vault' : null);
        if (!section) return;
        const selector = FOCUS_SELECTORS[section] || FOCUS_SELECTORS.vault;
        const panel = document.querySelector(selector);
        if (panel && typeof panel.scrollIntoView === 'function') {
            panel.scrollIntoView({ block: 'center' });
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
            setRefNotice(`‘${name}’ 얼굴을 등록했어요. 「문서 작성 → 사진 통합」 탭의 ‘얼굴로 이름 추천’을 눌러 보세요.`);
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
    };

    const openDocumentTab = (tab) => {
        if (onOpenDocumentTab) onOpenDocumentTab(tab);
    };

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
                        <SlidersHorizontal size={17} className="text-[#1E3552]" strokeWidth={1.8} />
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
                    {/* 문서 작성 탭 안내 — 명단·변경 / 전승사진 / 서명 / 전수교육계획 편집은 「문서 작성」 모달의 각 탭에서 */}
                    <section
                        data-settings-doc-shortcut
                        className="rounded-2xl border border-[#1E3552]/12 bg-[#F8F4EE] px-3 py-3"
                    >
                        <div className="flex items-start gap-2">
                            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E3552] text-white shrink-0">
                                <FileText size={15} />
                            </span>
                            <div className="min-w-0">
                                <h4 className="text-[12.5px] font-bold text-[#1C2B3A] leading-tight">
                                    문서 작성 탭에서 바로 편집
                                </h4>
                                <p className="mt-1 text-[11px] leading-relaxed text-[#68798A]">
                                    명단·변경, 전승사진, 서명, 전수교육계획은 「문서 작성」 모달의 각 탭에서 바로
                                    고칩니다. 아래 버튼을 누르면 설정을 닫고 그 탭이 열립니다.
                                </p>
                            </div>
                        </div>
                        <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                            {DOC_TABS.map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    data-settings-open-tab={tab.key}
                                    onClick={() => openDocumentTab(tab.key)}
                                    className="rounded-xl border border-[#1E3552]/15 bg-white hover:bg-[#EEF2F7] text-[12px] font-bold text-[#1E3552] py-2 px-1.5 transition-colors active:scale-[0.98]"
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                        <p className="mt-1.5 text-[10.5px] leading-relaxed text-[#8393A2]">
                            실적·계획 — {nextPlanYear}년 계획서(연중 교육 개요·특별 일정)·서명 · 사진 통합 — 전승사진 ·
                            명단·변경 — 구성원·변경 명단
                        </p>
                    </section>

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

                    {/* 금고(암호화) · 백업/복원 · 명단 한글 출력 — 명단 입력란은 「문서 작성 → 명단·변경」 탭에 있다 */}
                    <section data-roster-section>
                        <div className="flex items-center justify-between mb-1 gap-2">
                            <h4 className="text-xs font-bold text-slate-500 tracking-wide">
                                명단 금고 · 백업{' '}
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

                        {/* 암호화 금고 — 상태 표시 · 처음 설정 · 잠금 해제 · 잠그기 · 비밀번호 변경 */}
                        <RosterVaultPanel vault={vault} roster={roster} />

                        {!rosterEditorVisible && (
                            <p data-roster-locked-notice className="text-[11px] leading-relaxed text-slate-400 mb-2">
                                금고를 열면 JSON 백업과 ‘명단 한글 출력’ 버튼이 여기에 나타납니다.
                            </p>
                        )}

                        {rosterEditorVisible && (
                        <>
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
                        <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                            구성원·변경 명단 편집은{' '}
                            <button
                                type="button"
                                data-settings-open-tab-link="roster"
                                onClick={() => openDocumentTab('roster')}
                                className="font-bold text-[#1E3552] underline underline-offset-2 hover:text-[#A8362B]"
                            >
                                문서 작성 → 명단·변경
                            </button>{' '}
                            탭에서 바로 합니다.
                        </p>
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
                                    className="inline-flex items-center gap-0.5 rounded-xl bg-[#1E3552] text-white text-[11px] font-bold px-2.5 py-1.5 hover:bg-[#16283E] transition-colors"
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
                                className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#1E3552] text-white text-xs font-bold px-3 py-2 hover:bg-[#16283E] transition-colors"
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

                    {/* 기준 얼굴 등록 — 접힌 상태가 기본. 사진 통합 탭의 「얼굴로 이름 추천」이 이 프로필을 쓴다 */}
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
                                <ScanFace size={15} className="text-[#1E3552]" strokeWidth={1.8} />
                                <span className="text-xs font-bold text-slate-600">
                                    기준 얼굴 등록{' '}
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
                                    이름을 아는 분의 얼굴을 등록해 두면, 「문서 작성 → 사진 통합」 탭의{' '}
                                    ‘얼굴로 이름 추천’이 같은 얼굴을 찾아 사진 이름을 추천해요.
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
                                        className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-[#1E3552]/20 bg-white hover:bg-[#EEF2F7] text-[#1E3552] text-xs font-bold py-2 transition-colors disabled:opacity-60"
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
                                        <p data-face-busy className="text-[10px] text-center text-slate-400">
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
        </>
    );
};

export default SettingsModal;
