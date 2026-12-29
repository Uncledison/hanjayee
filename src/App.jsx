import { useCallback, useEffect, useRef, useState } from 'react';
import { format, startOfMonth, parseISO } from 'date-fns';
import { Calendar, List, Plus, Play, Settings as SettingsIcon, LogIn, LogOut, User, LayoutGrid } from 'lucide-react';
import { LectureProvider } from './context/LectureContext';
import CalendarView from './components/CalendarView';
import ListView from './components/ListView';
import LectureForm from './components/LectureForm';
import SettingsModal from './components/SettingsModal';
import AuthGate from './components/AuthGate';
import ReportPreviewModal from './components/ReportPreviewModal';
import PolicyModal from './components/PolicyModal';
import { useAuthAccess } from './hooks/useAuthAccess';
import { loadReportSettings, saveReportSettings, resolveOrganizationName } from './utils/reportSettings';
import { useRosterVault } from './hooks/useRosterVault';
import { loadRoleLists, saveRoleLists } from './utils/studentRoles';
import { createHeritagePhoto, sortHeritagePhotos } from './utils/heritagePhotos';
import { loadCustomSignature, saveCustomSignature } from './utils/signatureProcessor';

// 데스크톱(lg: 1024px 이상) — 달력과 월간 목록을 2단으로 함께 띄운다
const useIsDesktop = () => {
  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(min-width: 1024px)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e) => setIsDesktop(e.matches);
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else mq.removeListener(onChange);
    };
  }, []);
  return isDesktop;
};

// 카카오 프로필 사진 주소 — user_metadata / kakao identity_data 순서로 찾는다
const avatarUrlOf = (user) => {
  if (!user) return '';
  const meta = user.user_metadata || {};
  const direct = meta.avatar_url || meta.profile_image || meta.picture || '';
  if (direct) return String(direct);
  const identities = Array.isArray(user.identities) ? user.identities : [];
  const kakao = identities.find((identity) => identity && String(identity.provider || '').toLowerCase() === 'kakao');
  const data = (kakao && kakao.identity_data) || {};
  return String(data.avatar_url || data.profile_image || data.picture || '');
};

// 헤더 우측 원형 아바타 + 드롭다운 — 내 계정/단체 설정 · 로그인/로그아웃 · (2차) 관리자(/admin)
const AccountMenu = ({ auth, onOpenSettings, organizationName = '' }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const signedIn = !!(auth && auth.signedIn);
  const nickname = (auth && auth.nickname) || '';
  const avatarUrl = avatarUrlOf(auth && auth.user);
  const initial = nickname ? nickname.trim().slice(0, 1) : '';
  const statusLabel = !signedIn
    ? '로그인하지 않음'
    : auth && auth.allowed
      ? '허용된 계정'
      : auth && auth.loading
        ? '확인 중…'
        : '카카오 로그인됨';

  return (
    <div className="relative shrink-0" ref={wrapRef}>
      <button
        type="button"
        data-account-avatar
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="내 계정 메뉴"
        title={nickname || '내 계정'}
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 lg:h-10 lg:w-10 shrink-0 items-center justify-center rounded-full text-[14px] font-bold text-[#1E3552] transition-transform active:scale-95"
      >
        <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-white/95 bg-[#1E3552]/[0.08] shadow-[0_4px_12px_-4px_rgba(30,53,82,0.35)]">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
          ) : initial ? (
            <span>{initial}</span>
          ) : (
            <User size={17} strokeWidth={2} />
          )}
        </span>
      </button>

      {open && (
        <div
          role="menu"
          data-account-menu
          className="absolute right-0 mt-2 z-50 w-60 rounded-2xl border border-white/90 bg-white/95 backdrop-blur-2xl p-2 shadow-glass animate-fade-in"
        >
          <div className="px-2.5 py-2 mb-1">
            <p className="text-[13px] font-bold text-[#1C2B3A] truncate">{nickname || '로그인 전'}</p>
            <p className="mt-0.5 text-[11px] font-medium text-[#7A8B9B]">{statusLabel}</p>
            {organizationName && (
              <span data-account-org className="jn-badge mt-1.5 max-w-full !px-2 !py-0.5 !text-[11px]">
                {organizationName}
              </span>
            )}
          </div>

          <button
            type="button"
            role="menuitem"
            data-account-settings
            onClick={() => {
              setOpen(false);
              onOpenSettings('organization');
            }}
            className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2.5 text-[12.5px] font-semibold text-[#1E3552] hover:bg-[#1E3552]/[0.07] transition-colors"
          >
            <SettingsIcon size={15} strokeWidth={1.9} />
            내 계정/단체 설정
          </button>

          <button
            type="button"
            role="menuitem"
            data-account-auth
            onClick={() => {
              setOpen(false);
              if (signedIn) {
                if (auth && auth.signOut) auth.signOut();
              } else if (auth && auth.signIn) {
                auth.signIn();
              }
            }}
            className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2.5 text-[12.5px] font-semibold text-[#1E3552] hover:bg-[#1E3552]/[0.07] transition-colors"
          >
            {signedIn ? <LogOut size={15} strokeWidth={1.9} /> : <LogIn size={15} strokeWidth={1.9} />}
            {signedIn ? '로그아웃' : '로그인 (카카오)'}
          </button>

          {/* 2차 예정: workspace_id + /admin 관리자 화면 자리 — 지금은 자리만 표시한다 */}
          <div className="my-1 h-px bg-[#1E3552]/[0.08]" />
          <div
            role="menuitem"
            aria-disabled="true"
            data-account-admin
            title="2차 예정 — 관리자(/admin)"
            className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2.5 text-[12.5px] font-semibold text-[#99A7B5] cursor-not-allowed"
          >
            <span className="flex items-center gap-2">
              <LayoutGrid size={15} strokeWidth={1.9} />
              관리자 (/admin)
            </span>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#1E3552]/[0.06] text-[#7A8B9B]">2차 예정</span>
          </div>
        </div>
      )}
    </div>
  );
};

function App() {
  const [view, setView] = useState('calendar'); // 모바일 탭: 'calendar' | 'list'
  const isDesktop = useIsDesktop();

  // 모바일 — 아래로 스크롤해 상단 헤더가 화면 위로 벗어나면 1줄 슬림 고정 바(달력|목록 · 문서)를 띄운다
  const [showSlimBar, setShowSlimBar] = useState(false);
  useEffect(() => {
    if (isDesktop || typeof window === 'undefined') {
      setShowSlimBar(false);
      return undefined;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      setShowSlimBar(window.scrollY > 56);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [isDesktop]);

  // 카카오 로그인 상태 + 허용 계정 확인 — 잠금 스위치(VITE_REQUIRE_AUTH)가 꺼져 있으면
  // AuthGate 는 앱을 그대로 그리고, 아바타 메뉴·설정에서만 로그인 상태를 보여 준다.
  const auth = useAuthAccess();

  // 달력·목록 공유 상태 — 선택한 달과 날짜 (PC 2단 연동 · 모바일 강조)
  const [currentMonth, setCurrentMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDate, setSelectedDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));

  // Form State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingLecture, setEditingLecture] = useState(null);

  // 미리보기 모달 · 안내(약관) 모달
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  // 「문서 작성」에서 열 탭 — 설정의 「문서 작성 탭에서 바로 편집」 버튼으로 특정 탭을 바로 연다
  const [previewTab, setPreviewTab] = useState('report');
  const [previewTabRequest, setPreviewTabRequest] = useState(0);
  const openPreview = useCallback((tab = 'report') => {
    setPreviewTab(tab === 'photos' || tab === 'roster' ? tab : 'report');
    setPreviewTabRequest((n) => n + 1);
    setIsPreviewOpen(true);
  }, []);
  // 설정 모달의 바로가기 → 설정을 닫고 「문서 작성」 모달의 해당 탭을 연다
  const openDocumentTab = useCallback(
    (tab) => {
      setIsSettingsOpen(false);
      setSettingsFocus(null);
      openPreview(tab);
    },
    [openPreview]
  );
  const [policyDoc, setPolicyDoc] = useState(null); // null | 'terms' | 'privacy' | 'security'

  // 설정 모달 · 보고서 설정(2부·3부 제목) · 전승사진(메모리) · 명단(암호화 금고 또는 이 기기 전용)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [reportSettings, setReportSettings] = useState(loadReportSettings);
  // 보유자 서명 이미지(설정에서 올린 커스텀 서명 — 없으면 기본 서명)
  const [customSignature, setCustomSignature] = useState(loadCustomSignature);
  // 명단: localStorage 폴백 + 비밀번호로 암호화한 금고(열었을 때만 메모리에 복호화)
  const vault = useRosterVault();
  const roster = vault.roster;
  const setRoster = vault.setRoster;
  // 설정 모달에서 스크롤해 보여 줄 영역 ('vault' | 'signature' | 'submission' | 'contact' | 'organization')
  const [settingsFocus, setSettingsFocus] = useState(null);
  const openSettingsSection = useCallback((section) => {
    setSettingsFocus(typeof section === 'string' ? section : null);
    setIsSettingsOpen(true);
  }, []);
  const openSettingsForVault = useCallback(() => {
    setSettingsFocus('vault');
    setIsSettingsOpen(true);
  }, []);
  const closeSettings = useCallback(() => {
    setIsSettingsOpen(false);
    setSettingsFocus(null);
  }, []);
  // 회원 역할 구분(전수장학생·이수자·전수자) — 이 기기에서 바꾼 값 (없으면 기본값)
  const [roleLists, setRoleLists] = useState(loadRoleLists);
  const [heritagePhotos, setHeritagePhotos] = useState([]);
  const [heritageProcessing, setHeritageProcessing] = useState(0);
  const heritageOrderRef = useRef(0);
  // 최신 전승사진 목록 — objectURL 정리 전에 «아직 쓰는 주소인지» 다시 확인할 때 쓴다
  const heritagePhotosRef = useRef(heritagePhotos);
  useEffect(() => {
    heritagePhotosRef.current = heritagePhotos;
  }, [heritagePhotos]);

  useEffect(() => {
    saveReportSettings(reportSettings);
  }, [reportSettings]);

  useEffect(() => {
    saveRoleLists(roleLists);
  }, [roleLists]);

  const handleSettingsChange = useCallback((patch) => {
    setReportSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSignatureChange = useCallback((dataUrl) => {
    // 저장은 이미 SettingsModal 안에서 끝났지만, 여기서도 한 번 더 맞춰 둔다
    saveCustomSignature(dataUrl || '');
    setCustomSignature(dataUrl || '');
  }, []);

  const handleAddHeritagePhotos = useCallback(async (files) => {
    const list = Array.from(files || []).filter(
      (file) =>
        /^image\//i.test(file.type || '') ||
        /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(file.name || '')
    );
    if (list.length === 0) return;
    setHeritageProcessing((n) => n + list.length);
    for (const file of list) {
      try {
        const order = heritageOrderRef.current;
        heritageOrderRef.current += 1;
        const photo = await createHeritagePhoto(file, order, { roleLists });
        setHeritagePhotos((prev) => sortHeritagePhotos([...prev, photo]));
      } catch (err) {
        console.error('전승사진 처리 실패:', file && file.name, err);
        window.alert('사진을 처리하지 못했습니다: ' + (file && file.name ? file.name : ''));
      } finally {
        setHeritageProcessing((n) => Math.max(0, n - 1));
      }
    }
  }, [roleLists]);

  const handleUpdateHeritagePhoto = useCallback((id, patch) => {
    setHeritagePhotos((prev) =>
      sortHeritagePhotos(prev.map((photo) => (photo.id === id ? { ...photo, ...patch } : photo)))
    );
  }, []);

  // 전승사진 한 장을 새 사진으로 통째로 교체(문서 작성 화면의 「사진 교체」) —
  // 크랍 이력(originalUrl·crop)은 초기화하고, 더 이상 어떤 사진도 쓰지 않는 옛 objectURL 만 잠시 뒤 정리한다.
  const handleReplaceHeritagePhoto = useCallback((id, blob) => {
    const target = heritagePhotosRef.current.find((photo) => photo.id === id);
    if (!target || !blob) return;
    const nextPreviewUrl = URL.createObjectURL(blob);
    const staleUrls = [target.previewUrl, target.originalUrl].filter((url) => url && url !== nextPreviewUrl);
    setHeritagePhotos((prev) =>
      sortHeritagePhotos(
        prev.map((photo) =>
          photo.id === id
            ? {
                ...photo,
                blob,
                previewUrl: nextPreviewUrl,
                originalUrl: undefined,
                originalWidth: undefined,
                originalHeight: undefined,
                width: undefined,
                height: undefined,
                crop: undefined,
              }
            : photo
        )
      )
    );
    if (staleUrls.length > 0) {
      window.setTimeout(() => {
        const current = heritagePhotosRef.current;
        staleUrls.forEach((url) => {
          if (!current.some((p) => p.previewUrl === url || p.originalUrl === url)) {
            URL.revokeObjectURL(url);
          }
        });
      }, 1500);
    }
  }, []);

  const handleRemoveHeritagePhoto = useCallback((id) => {
    setHeritagePhotos((prev) => {
      const target = prev.find((photo) => photo.id === id);
      if (target && target.previewUrl) URL.revokeObjectURL(target.previewUrl);
      if (target && target.originalUrl && target.originalUrl !== target.previewUrl) {
        URL.revokeObjectURL(target.originalUrl);
      }
      return prev.filter((photo) => photo.id !== id);
    });
  }, []);

  const openForm = (date) => {
    setSelectedDate(format(date, 'yyyy-MM-dd'));
    setEditingLecture(null);
    setIsFormOpen(true);
  };

  const openEditForm = (lecture) => {
    setSelectedDate(lecture.date);
    setEditingLecture(lecture);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingLecture(null);
  };

  // 헤더 「+ 일정 추가」 — 고른 날짜(없으면 오늘)로 새 일정
  const handleAddClick = () => {
    let target = new Date();
    if (selectedDate) {
      try {
        const d = parseISO(selectedDate);
        if (!Number.isNaN(d.getTime())) target = d;
      } catch {
        target = new Date();
      }
    }
    openForm(target);
  };

  // 미리보기 자동 점검 칩 → 해당 일정 수정으로 바로 이동
  const handlePreviewEditLecture = useCallback(
    (lecture) => {
      if (!lecture) return;
      setIsPreviewOpen(false);
      openEditForm(lecture);
    },
    []
  );

  const organizationName = resolveOrganizationName(reportSettings);

  return (
    <AuthGate auth={auth}>
      <LectureProvider>
        <div className="jn-app-bg">
          {/* 모바일 전용 — 스크롤 시 화면 최상단에 고정되는 1줄 슬림 바 (달력 | 목록 · 문서).
              헤더(z-40)와 같은 층, 월별 sticky 제목(z-30)보다 위, 모달(z-[70]+)보다 아래. */}
          {showSlimBar && !isDesktop && (
            <div
              data-mobile-slim-bar
              aria-label="상단 고정 메뉴"
              className="animate-slim-bar-in fixed inset-x-0 top-0 z-40 border-b border-[#1E3552]/10 bg-[#F8F4EE]/95 shadow-[0_8px_20px_-18px_rgba(30,53,82,0.45)] backdrop-blur-xl lg:hidden"
            >
              <div className="mx-auto flex h-12 w-full max-w-[1400px] items-center justify-between gap-2 px-3 sm:px-5">
                <div className="flex items-center gap-1 rounded-2xl border border-white/80 bg-white/60 p-0.5 backdrop-blur-xl">
                  <button
                    type="button"
                    data-slim-tab="calendar"
                    aria-pressed={view === 'calendar'}
                    onClick={() => setView('calendar')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-bold transition-all ${
                      view === 'calendar'
                        ? 'bg-white text-[#1E3552] shadow-[0_2px_8px_rgba(30,53,82,0.14)]'
                        : 'text-[#68798A]'
                    }`}
                  >
                    <Calendar size={14} />
                    달력
                  </button>
                  <button
                    type="button"
                    data-slim-tab="list"
                    aria-pressed={view === 'list'}
                    onClick={() => setView('list')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-bold transition-all ${
                      view === 'list'
                        ? 'bg-white text-[#1E3552] shadow-[0_2px_8px_rgba(30,53,82,0.14)]'
                        : 'text-[#68798A]'
                    }`}
                  >
                    <List size={14} />
                    목록
                  </button>
                </div>
                <button
                  type="button"
                  data-slim-preview
                  aria-label="문서 작성"
                  title="문서 작성"
                  onClick={() => openPreview('report')}
                  className="jn-btn jn-btn-primary !rounded-xl !px-3 !py-2 !text-[12.5px]"
                >
                  <Play size={11} fill="currentColor" strokeWidth={1.5} />
                  <span className="hidden min-[360px]:inline">문서</span>
                </button>
              </div>
            </div>
          )}

          <div className="relative z-10 mx-auto flex min-h-[100dvh] w-full max-w-[1400px] flex-col px-3 sm:px-5 lg:px-7 pt-3 sm:pt-5 pb-20 lg:pb-6">
            {/* 헤더 — (모바일 1줄) 로고 + 전수노트 / 문서 작성 · 아바타 · (PC) + 일정 추가 · 단체 배지 */}
            <header className="jn-header relative z-40 px-3 sm:px-5 py-2 lg:py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 lg:gap-2.5 min-w-0">
                <img
                  src="/logo-jeonsunote.png"
                  alt="전수노트 로고"
                  className="h-8 w-8 lg:h-11 lg:w-11 shrink-0 object-contain drop-shadow-sm"
                  draggable="false"
                />
                <h1 className="text-[19px] lg:text-[23px] font-bold tracking-tight text-[#1C2B3A] leading-none shrink-0">
                  전수노트
                </h1>
                {organizationName && (
                  <span className="hidden lg:inline-flex">
                    <span className="jn-badge" data-org-badge title={organizationName}>
                      {organizationName}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
                <div className="hidden lg:block">
                  <button
                    type="button"
                    data-header-add
                    onClick={handleAddClick}
                    className="jn-btn !py-2.5"
                  >
                    <Plus size={15} strokeWidth={2.2} />
                    일정 추가
                  </button>
                </div>
                <button
                  type="button"
                  data-header-preview
                  onClick={() => openPreview('report')}
                  className="jn-btn jn-btn-primary !py-2 !px-3 !text-[12.5px] lg:!py-2.5 lg:!px-3.5 lg:!text-[13.5px]"
                >
                  <Play size={11} fill="currentColor" strokeWidth={1.5} />
                  문서 작성
                </button>
                <AccountMenu auth={auth} onOpenSettings={openSettingsSection} organizationName={organizationName} />
              </div>
            </header>

            {/* 모바일 탭 — 캘린더 / 목록 */}
            <div className="lg:hidden mt-3.5 flex items-center gap-1 p-1 rounded-2xl bg-white/55 backdrop-blur-xl border border-white/80 shadow-glass-sm w-fit">
              <button
                type="button"
                data-mobile-tab="calendar"
                onClick={() => setView('calendar')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-bold transition-all ${
                  view === 'calendar'
                    ? 'bg-white text-[#1E3552] shadow-[0_2px_8px_rgba(30,53,82,0.14)]'
                    : 'text-[#68798A]'
                }`}
              >
                <Calendar size={14} />
                달력
              </button>
              <button
                type="button"
                data-mobile-tab="list"
                onClick={() => setView('list')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-bold transition-all ${
                  view === 'list'
                    ? 'bg-white text-[#1E3552] shadow-[0_2px_8px_rgba(30,53,82,0.14)]'
                    : 'text-[#68798A]'
                }`}
              >
                <List size={14} />
                목록
              </button>
            </div>

            <main className="mt-3.5 lg:mt-5 flex flex-1 flex-col lg:block">
              {/* PC 2단 — 좌우 카드 높이를 같게 맞추고(items-stretch) 화면 안 높이로 묶어,
                  오른쪽 강의 목록이 길어지면 페이지가 늘어나지 않고 패널 안에서만 스크롤된다. */}
              <div
                data-main-grid
                className={
                  isDesktop
                    ? 'grid grid-cols-[1.08fr_0.92fr] gap-5 items-stretch lg:h-[calc(100dvh-190px)] lg:min-h-[560px] lg:max-h-[840px]'
                    : 'flex flex-1 flex-col'
                }
              >
                <section
                  data-pane="calendar"
                  className={`jn-card p-3 sm:p-4 xl:p-5 ${
                    isDesktop ? 'flex flex-col min-h-0 overflow-hidden' : view === 'calendar' ? 'flex flex-1 flex-col min-h-0' : 'hidden'
                  }`}
                >
                  <CalendarView
                    onOpenForm={openForm}
                    onEdit={openEditForm}
                    currentMonth={currentMonth}
                    onMonthChange={setCurrentMonth}
                    selectedDate={selectedDate}
                    onSelectDate={setSelectedDate}
                  />
                </section>

                <section
                  data-pane="list"
                  className={`jn-card p-3 sm:p-4 xl:p-5 ${
                    isDesktop ? 'flex flex-col min-h-0 overflow-hidden' : view === 'list' ? 'block mt-3' : 'hidden'
                  }`}
                >
                  <ListView
                    onEdit={openEditForm}
                    reportSettings={reportSettings}
                    heritagePhotos={heritagePhotos}
                    roster={roster}
                    roleLists={roleLists}
                    vaultStatus={vault.status}
                    onOpenSettings={openSettingsForVault}
                    focusMonth={isDesktop ? currentMonth : null}
                    selectedDate={selectedDate}
                    onSelectDate={setSelectedDate}
                    onOpenPreview={() => openPreview('report')}
                  />
                </section>
              </div>
            </main>

            {/* 푸터 — 이용약관 · 개인정보처리방침 · 보안 안내 */}
            <footer className="mt-6 flex items-center justify-center gap-2.5 text-[11.5px] font-medium text-[#68798A]">
              <button
                type="button"
                data-footer-doc="terms"
                onClick={() => setPolicyDoc('terms')}
                className="hover:text-[#1E3552] transition-colors"
              >
                이용약관
              </button>
              <span className="text-[#C9A45C]/80">·</span>
              <button
                type="button"
                data-footer-doc="privacy"
                onClick={() => setPolicyDoc('privacy')}
                className="hover:text-[#1E3552] transition-colors"
              >
                개인정보처리방침
              </button>
              <span className="text-[#C9A45C]/80">·</span>
              <button
                type="button"
                data-footer-doc="security"
                onClick={() => setPolicyDoc('security')}
                className="hover:text-[#1E3552] transition-colors"
              >
                보안 안내
              </button>
            </footer>
          </div>

          {isFormOpen && (
            <LectureForm
              key={editingLecture ? `edit-${editingLecture.id}` : `new-${selectedDate}`}
              selectedDate={selectedDate}
              existingLecture={editingLecture}
              roleLists={roleLists}
              onClose={closeForm}
            />
          )}

          {isPreviewOpen && (
            <ReportPreviewModal
              reportSettings={reportSettings}
              onChangeSettings={handleSettingsChange}
              heritagePhotos={heritagePhotos}
              roster={roster}
              onChangeRoster={setRoster}
              roleLists={roleLists}
              vaultStatus={vault.status}
              customSignature={customSignature}
              onChangeSignature={handleSignatureChange}
              onUpdateHeritagePhoto={handleUpdateHeritagePhoto}
              onReplaceHeritagePhoto={handleReplaceHeritagePhoto}
              onRemoveHeritagePhoto={handleRemoveHeritagePhoto}
              onAddHeritagePhotos={handleAddHeritagePhotos}
              heritageProcessing={heritageProcessing}
              onOpenSettings={openSettingsSection}
              onEditLecture={handlePreviewEditLecture}
              initialTab={previewTab}
              tabRequest={previewTabRequest}
              suspended={isSettingsOpen}
              onClose={() => setIsPreviewOpen(false)}
            />
          )}

          {isSettingsOpen && (
            <SettingsModal
              settings={reportSettings}
              onChangeSettings={handleSettingsChange}
              roster={roster}
              onChangeRoster={setRoster}
              vault={vault}
              focusSection={settingsFocus}
              roleLists={roleLists}
              onChangeRoleLists={setRoleLists}
              auth={auth}
              onOpenDocumentTab={openDocumentTab}
              onClose={closeSettings}
            />
          )}

          {policyDoc && (
            <PolicyModal doc={policyDoc} onSelect={setPolicyDoc} onClose={() => setPolicyDoc(null)} />
          )}

          {/* 모바일 — 일정 추가 플로팅 버튼 (엄지손가락 접근성 · PC 헤더 버튼은 lg: 에서만) */}
          <button
            type="button"
            data-fab-add
            onClick={handleAddClick}
            aria-label="일정 추가"
            className="fixed bottom-5 right-5 z-40 inline-flex h-14 items-center gap-1.5 rounded-full bg-[#A8362B] hover:bg-[#8E2C22] pl-4 pr-5 text-[14.5px] font-bold text-white shadow-[0_12px_26px_-8px_rgba(168,54,43,0.65),inset_0_1px_0_rgba(255,255,255,0.22)] transition-transform active:scale-95 lg:hidden"
          >
            <Plus size={22} strokeWidth={2.6} />
            일정 추가
          </button>
        </div>
      </LectureProvider>
    </AuthGate>
  );
}

export default App;
