import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { LectureContext } from './useLecture';
import {
  fetchLecturePhotos,
  groupPhotosByLecture,
  uploadLecturePhoto,
  replaceLecturePhoto as replaceLecturePhotoInStorage,
  deleteLecturePhoto,
  photoKey,
} from '../utils/photoStorage';

export const LectureProvider = ({ children }) => {
  const [lectures, setLectures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // 강의별 사진 (lecture_photos 테이블이 없어도 앱은 그대로 동작해야 한다)
  const [photosByLecture, setPhotosByLecture] = useState({});
  const [photosAvailable, setPhotosAvailable] = useState(true);
  const [photosLoading, setPhotosLoading] = useState(true);

  const fetchLectures = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('lectures')
        .select('*')
        .order('date', { ascending: true });

      if (error) throw error;
      setLectures(data || []);
    } catch (err) {
      console.error('Error fetching lectures:', err);
      setError(err && err.message ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchPhotos = useCallback(async () => {
    try {
      setPhotosLoading(true);
      const { available, photos } = await fetchLecturePhotos();
      setPhotosAvailable(available);
      setPhotosByLecture(groupPhotosByLecture(photos));
    } catch (err) {
      console.warn('Error fetching lecture photos:', err);
      setPhotosAvailable(false);
    } finally {
      setPhotosLoading(false);
    }
  }, []);

  // Initial fetch
  useEffect(() => {
    fetchLectures();
    fetchPhotos();
  }, [fetchLectures, fetchPhotos]);

  /** @returns {Promise<object|null>} 저장된 일정(사진 업로드에 id 가 필요) */
  const addLecture = async (lecture) => {
    try {
      // Remove 'id' if passing in a temporary one, let DB handle it
      const { id: _temporaryId, ...lectureData } = lecture;

      const { data, error } = await supabase
        .from('lectures')
        .insert([lectureData])
        .select();

      if (error) throw error;
      if (data && data.length > 0) {
        setLectures(prev => [...prev, ...data]);
        return data[0];
      }
      return null;
    } catch (err) {
      console.error('Error adding lecture:', err);
      alert('일정 저장 중 오류가 발생했습니다.');
      return null;
    }
  };

  /** @returns {Promise<boolean>} 수정 성공 여부 */
  const updateLecture = async (id, updatedFields) => {
    try {
      const { data, error } = await supabase
        .from('lectures')
        .update(updatedFields)
        .eq('id', id)
        .select();

      if (error) throw error;

      if (data && data.length > 0) {
        setLectures(prev => prev.map(l => (l.id === id ? data[0] : l)));
      }
      return true;
    } catch (err) {
      console.error('Error updating lecture:', err);
      alert('일정 수정 중 오류가 발생했습니다.');
      return false;
    }
  };

  const deleteLecture = async (id) => {
    try {
      const { error } = await supabase
        .from('lectures')
        .delete()
        .eq('id', id);

      if (error) throw error;
      setLectures(prev => prev.filter(l => l.id !== id));

      // 연결된 사진 정리 (DB 행은 FK ON DELETE CASCADE, Storage 파일은 여기서 지운다)
      const key = photoKey(id);
      const doomed = photosByLecture[key] || [];
      setPhotosByLecture(prev => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      doomed.forEach((photo) => {
        if (photo.storage_path) {
          supabase.storage.from('lecture-photos').remove([photo.storage_path]).catch(() => {});
        }
      });
    } catch (err) {
      console.error('Error deleting lecture:', err);
      alert('일정 삭제 중 오류가 발생했습니다.');
    }
  };

  /**
   * 압축된 사진들을 한 일정에 업로드한다.
   * @param {string|number} lectureId
   * @param {{blob: Blob, attendeeName?: string|null}[]} items
   * @returns {Promise<{saved: object[], failed: {item: object, error: Error}[]}>}
   */
  const addLecturePhotos = async (lectureId, items) => {
    const saved = [];
    const failed = [];
    for (const item of items || []) {
      try {
        const row = await uploadLecturePhoto({
          lectureId,
          blob: item.blob,
          attendeeName: item.attendeeName ?? null,
        });
        if (row) saved.push(row);
      } catch (err) {
        console.error('사진 업로드 실패:', err);
        failed.push({ item, error: err });
      }
    }
    if (saved.length > 0) {
      const key = photoKey(lectureId);
      setPhotosByLecture(prev => ({ ...prev, [key]: [...(prev[key] || []), ...saved] }));
    }
    return { saved, failed };
  };

  /**
   * 저장된 사진 한 장을 크랍본으로 바꾼다 (새 경로 업로드 → 행 갱신 → 옛 파일 삭제).
   * 성공하면 새 row 를 돌려주고, 실패하면 null 을 돌려준다(기존 사진은 그대로 남는다).
   * @param {object} photo 기존 lecture_photos 행
   * @param {Blob} blob 잘라 낸 JPEG Blob
   * @returns {Promise<object|null>}
   */
  const replaceLecturePhoto = async (photo, blob) => {
    try {
      const row = await replaceLecturePhotoInStorage(photo, blob);
      const key = photoKey(photo.lecture_id);
      setPhotosByLecture(prev => ({
        ...prev,
        [key]: (prev[key] || []).map(p => (p.id === photo.id ? { ...p, ...row } : p)),
      }));
      return row;
    } catch (err) {
      console.error('사진 교체 실패:', err);
      return null;
    }
  };

  /** 사진 한 장 삭제 (Storage 파일 + DB 행) */
  const removeLecturePhoto = async (photo) => {
    try {
      await deleteLecturePhoto(photo);
      const key = photoKey(photo.lecture_id);
      setPhotosByLecture(prev => ({
        ...prev,
        [key]: (prev[key] || []).filter(p => p.id !== photo.id),
      }));
      return true;
    } catch (err) {
      console.error('Error deleting lecture photo:', err);
      alert('사진 삭제 중 오류가 발생했습니다.');
      return false;
    }
  };

  const getPhotosForLecture = useCallback(
    (lectureId) => photosByLecture[photoKey(lectureId)] || [],
    [photosByLecture]
  );

  const getLecturesByDate = (dateStr) => {
    return lectures.filter(l => l.date === dateStr);
  };

  return (
    <LectureContext.Provider value={{
      lectures,
      loading,
      error,
      addLecture,
      updateLecture,
      deleteLecture,
      getLecturesByDate,
      fetchLectures,
      photosByLecture,
      photosAvailable,
      photosLoading,
      fetchPhotos,
      addLecturePhotos,
      replaceLecturePhoto,
      removeLecturePhoto,
      getPhotosForLecture,
    }}>
      {children}
    </LectureContext.Provider>
  );
};
