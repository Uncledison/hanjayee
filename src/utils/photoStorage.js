import { supabase } from '../lib/supabase';

// 사진은 Supabase Storage 'lecture-photos' 버킷(공개 읽기) + public.lecture_photos 테이블에 보관한다.
// 테이블/버킷이 아직 없어도(마이그레이션 20261225_lecture_photos.sql 미실행) 앱은 그대로 동작해야 한다.
// → 사진 조회가 실패하면 available=false 로 표시하고 기존 일정 기능은 건드리지 않는다.

export const PHOTO_BUCKET = 'lecture-photos';

const MISSING_CODES = new Set(['42P01', 'PGRST205', 'PGRST202', 'PGRST116', '404']);

export const isPhotosMissingError = (err) => {
    if (!err) return false;
    const code = String(err.code || err.statusCode || '');
    if (MISSING_CODES.has(code)) return true;
    const msg = String(err.message || err.error_description || err.error || '').toLowerCase();
    return (
        msg.includes('lecture_photos') &&
        (msg.includes('does not exist') ||
            msg.includes('could not find') ||
            msg.includes('not find the table') ||
            msg.includes('relation') ||
            msg.includes('schema cache'))
    ) || msg.includes('bucket not found');
};

const photoKey = (lectureId) => String(lectureId);

export const groupPhotosByLecture = (rows) => {
    const map = {};
    (rows || []).forEach((row) => {
        const key = photoKey(row.lecture_id);
        if (!map[key]) map[key] = [];
        map[key].push(row);
    });
    return map;
};

/** 모든 사진 행을 읽어온다. 테이블이 없으면 available:false */
export const fetchLecturePhotos = async () => {
    try {
        const { data, error } = await supabase
            .from('lecture_photos')
            .select('*')
            .order('created_at', { ascending: true });

        if (error) throw error;
        return { available: true, photos: data || [], error: null };
    } catch (err) {
        console.warn('lecture_photos 를 읽지 못했습니다 (사진 기능 비활성):', err?.message || err);
        return { available: !isPhotosMissingError(err), photos: [], error: err };
    }
};

const randomToken = () =>
    Math.random().toString(36).slice(2, 8) || Math.random().toString(36).slice(2, 8);

/**
 * 압축된 JPEG Blob 을 Storage 에 올리고 lecture_photos 행을 만든다.
 * @param {{lectureId: string|number, blob: Blob, attendeeName?: string|null}} params
 */
export const uploadLecturePhoto = async ({ lectureId, blob, attendeeName = null }) => {
    if (lectureId === undefined || lectureId === null || lectureId === '') {
        throw new Error('일정이 저장된 뒤에 사진을 올릴 수 있습니다.');
    }
    const safeLectureId = String(lectureId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const path = `${safeLectureId}/${Date.now()}_${randomToken()}.jpg`;

    const { error: uploadError } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, blob, {
            contentType: 'image/jpeg',
            cacheControl: '31536000',
            upsert: false,
        });
    if (uploadError) throw uploadError;

    const { data: publicData } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path);
    const photoUrl = publicData?.publicUrl || '';

    const { data, error } = await supabase
        .from('lecture_photos')
        .insert([
            {
                lecture_id: lectureId,
                photo_url: photoUrl,
                storage_path: path,
                attendee_name: attendeeName ? String(attendeeName) : null,
            },
        ])
        .select();

    if (error) {
        // 행 저장 실패 시 방금 올린 파일을 정리(실패해도 무시)
        try {
            await supabase.storage.from(PHOTO_BUCKET).remove([path]);
        } catch {
            /* ignore */
        }
        throw error;
    }
    return Array.isArray(data) ? data[0] : data;
};

/** 사진 행 + Storage 파일 삭제 */
export const deleteLecturePhoto = async (photo) => {
    if (!photo) return;
    if (photo.storage_path) {
        try {
            await supabase.storage.from(PHOTO_BUCKET).remove([photo.storage_path]);
        } catch (err) {
            console.warn('Storage 사진 파일 삭제 실패:', err?.message || err);
        }
    }
    if (photo.id !== undefined && photo.id !== null) {
        const { error } = await supabase.from('lecture_photos').delete().eq('id', photo.id);
        if (error) throw error;
    }
};

export { photoKey };
