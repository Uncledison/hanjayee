import { useCallback, useEffect, useRef, useState } from 'react';
import { LectureProvider } from './context/LectureContext';
import CalendarView from './components/CalendarView';
import ListView from './components/ListView';
import LectureForm from './components/LectureForm';
import SettingsModal from './components/SettingsModal';
import { Calendar, List, Settings as SettingsIcon } from 'lucide-react';
import { format } from 'date-fns';
import { loadReportSettings, saveReportSettings } from './utils/reportSettings';
import { loadRoster, saveRoster } from './utils/rosterStorage';
import { loadRoleLists, saveRoleLists } from './utils/studentRoles';
import { createHeritagePhoto, sortHeritagePhotos } from './utils/heritagePhotos';

function App() {
  const [view, setView] = useState('calendar'); // 'calendar' or 'list'

  // Form State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(null);
  const [editingLecture, setEditingLecture] = useState(null);

  // 설정 모달 · 보고서 설정(2부·3부 제목) · 전승사진(메모리) · 명단(이 기기 전용)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [reportSettings, setReportSettings] = useState(loadReportSettings);
  const [roster, setRoster] = useState(loadRoster);
  // 회원 역할 구분(전수장학생·이수자·전수자) — 이 기기에서 바꾼 값 (없으면 기본값)
  const [roleLists, setRoleLists] = useState(loadRoleLists);
  const [heritagePhotos, setHeritagePhotos] = useState([]);
  const [heritageProcessing, setHeritageProcessing] = useState(0);
  const heritageOrderRef = useRef(0);

  useEffect(() => {
    saveReportSettings(reportSettings);
  }, [reportSettings]);

  // 명단은 브라우저 localStorage 에만 저장한다 (서버 전송 없음)
  useEffect(() => {
    saveRoster(roster);
  }, [roster]);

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
            roleLists={roleLists}
            onChangeRoleLists={setRoleLists}
            photos={heritagePhotos}
            processing={heritageProcessing}
            onAddFiles={handleAddHeritagePhotos}
            onUpdatePhoto={handleUpdateHeritagePhoto}
            onRemovePhoto={handleRemoveHeritagePhoto}
            onClearPhotos={handleClearHeritagePhotos}
            onClose={() => setIsSettingsOpen(false)}
          />
        )}
      </div>
    </LectureProvider>
  );
}

export default App;
