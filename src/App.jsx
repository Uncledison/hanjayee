import { useCallback, useEffect, useRef, useState } from 'react';
import { LectureProvider } from './context/LectureContext';
import CalendarView from './components/CalendarView';
import ListView from './components/ListView';
import LectureForm from './components/LectureForm';
import SettingsModal from './components/SettingsModal';
import AuthGate from './components/AuthGate';
import { useAuthAccess } from './hooks/useAuthAccess';
import { Calendar, List, Settings as SettingsIcon } from 'lucide-react';
import { format } from 'date-fns';
import { loadReportSettings, saveReportSettings } from './utils/reportSettings';
import { useRosterVault } from './hooks/useRosterVault';
import { loadRoleLists, saveRoleLists } from './utils/studentRoles';
import { createHeritagePhoto, sortHeritagePhotos } from './utils/heritagePhotos';

function App() {
  const [view, setView] = useState('calendar'); // 'calendar' or 'list'

  // 카카오 로그인 상태 + 허용 계정 확인 — 잠금 스위치(VITE_REQUIRE_AUTH)가 꺼져 있으면
  // AuthGate 는 앱을 그대로 그리고, 설정 화면에서만 로그인 상태를 보여 준다.
  const auth = useAuthAccess();

  // Form State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(null);
  const [editingLecture, setEditingLecture] = useState(null);

  // 설정 모달 · 보고서 설정(2부·3부 제목) · 전승사진(메모리) · 명단(암호화 금고 또는 이 기기 전용)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [reportSettings, setReportSettings] = useState(loadReportSettings);
  // 명단: localStorage 폴백 + 비밀번호로 암호화한 금고(열었을 때만 메모리에 복호화)
  const vault = useRosterVault();
  const roster = vault.roster;
  const setRoster = vault.setRoster;
  // 목록 화면의 「설정에서 금고 열기」로 들어오면 금고 패널로 스크롤
  const [settingsFocus, setSettingsFocus] = useState(null);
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

  useEffect(() => {
    saveReportSettings(reportSettings);
  }, [reportSettings]);

  // 명단 저장: 금고를 쓰지 않을 때는 이 기기(localStorage), 금고를 쓰면 암호화해서 서버
  // (useRosterVault 안에서 처리한다 — 평문을 서버로 보내지 않는다)
  useEffect(() => {
    saveRoleLists(roleLists);
  }, [roleLists]);

  const handleSettingsChange = useCallback((patch) => {
    setReportSettings((prev) => ({ ...prev, ...patch }));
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
        const photo = await createHeritagePhoto(file, order);
        setHeritagePhotos((prev) => sortHeritagePhotos([...prev, photo]));
      } catch (err) {
        console.error('전승사진 처리 실패:', file && file.name, err);
        window.alert('사진을 처리하지 못했습니다: ' + (file && file.name ? file.name : ''));
      } finally {
        setHeritageProcessing((n) => Math.max(0, n - 1));
      }
    }
  }, []);

  const handleUpdateHeritagePhoto = useCallback((id, patch) => {
    setHeritagePhotos((prev) =>
      sortHeritagePhotos(prev.map((photo) => (photo.id === id ? { ...photo, ...patch } : photo)))
    );
  }, []);

  const handleRemoveHeritagePhoto = useCallback((id) => {
    setHeritagePhotos((prev) => {
      const target = prev.find((photo) => photo.id === id);
      if (target && target.previewUrl) URL.revokeObjectURL(target.previewUrl);
      // 크랍 전 원본 주소가 남아 있으면 함께 정리한다
      if (target && target.originalUrl && target.originalUrl !== target.previewUrl) {
        URL.revokeObjectURL(target.originalUrl);
      }
      return prev.filter((photo) => photo.id !== id);
    });
  }, []);

  const handleClearHeritagePhotos = useCallback(() => {
    setHeritagePhotos((prev) => {
      prev.forEach((photo) => {
        if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
        if (photo.originalUrl && photo.originalUrl !== photo.previewUrl) {
          URL.revokeObjectURL(photo.originalUrl);
        }
      });
      return [];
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
    setSelectedDate(null);
    setEditingLecture(null);
  };

  return (
    <AuthGate auth={auth}>
    <LectureProvider>
      <div className="container min-h-screen max-w-xl mx-auto pb-4 transition-colors">
        <header className="flex items-center justify-between mb-1 pt-2.5 px-4">
          <div>
            <h1 className="text-lg font-bold text-slate-800 tracking-tight">
              한자이 강습일지
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            {/* View Toggle */}
            <div className="flex bg-slate-100 rounded-lg p-1">
              <button
                onClick={() => setView('calendar')}
                aria-label="캘린더 보기"
                className={`p-2 rounded-md transition-all ${view === 'calendar' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
              >
                <Calendar size={18} />
              </button>
              <div className="w-[1px] bg-slate-200 mx-1 my-1"></div>
              <button
                onClick={() => setView('list')}
                aria-label="목록 보기"
                className={`p-2 rounded-md transition-all ${view === 'list' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
              >
                <List size={18} />
              </button>
            </div>
            {/* Settings */}
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              aria-label="설정"
              title="설정"
              data-settings-open
              className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 transition-colors active:scale-95"
            >
              <SettingsIcon size={18} strokeWidth={1.75} />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-visible relative min-h-[600px] h-[calc(100vh-100px)]">
          {view === 'calendar' ? (
            <CalendarView onOpenForm={openForm} onEdit={openEditForm} />
          ) : (
            <ListView
              onEdit={openEditForm}
              reportSettings={reportSettings}
              heritagePhotos={heritagePhotos}
              roster={roster}
              roleLists={roleLists}
              vaultStatus={vault.status}
              onOpenSettings={openSettingsForVault}
            />
          )}
        </main>

        {isFormOpen && (
          <LectureForm
            key={editingLecture ? `edit-${editingLecture.id}` : `new-${selectedDate}`}
            selectedDate={selectedDate}
            existingLecture={editingLecture}
            roleLists={roleLists}
            onClose={closeForm}
          />
        )}

        {isSettingsOpen && (
          <SettingsModal
            settings={reportSettings}
            onChangeSettings={handleSettingsChange}
            roster={roster}
            onChangeRoster={setRoster}
            vault={vault}
            focusVault={settingsFocus === 'vault'}
            roleLists={roleLists}
            onChangeRoleLists={setRoleLists}
            photos={heritagePhotos}
            processing={heritageProcessing}
            onAddFiles={handleAddHeritagePhotos}
            onUpdatePhoto={handleUpdateHeritagePhoto}
            onRemovePhoto={handleRemoveHeritagePhoto}
            onClearPhotos={handleClearHeritagePhotos}
            auth={auth}
            onClose={closeSettings}
          />
        )}
      </div>
    </LectureProvider>
    </AuthGate>
  );
}

export default App;
