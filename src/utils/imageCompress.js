// 강의/공연 사진을 브라우저 <canvas>로 1200px 이하 JPEG(품질 0.78)로 압축한다.
// 휴대폰 사진(수 MB)을 그대로 올리지 않아 업로드·HWPX 파일 크기를 줄인다.

export const PHOTO_MAX_SIZE = 1200;
export const PHOTO_JPEG_QUALITY = 0.78;

const loadBitmap = async (file) => {
    if (typeof createImageBitmap === 'function') {
        try {
            // 휴대폰 세로 사진의 EXIF 회전을 반영해서 그린다
            return await createImageBitmap(file, { imageOrientation: 'from-image' });
        } catch {
            // 일부 브라우저는 옵션을 지원하지 않거나 HEIC 등 디코딩 실패 → 아래 img 경로로 재시도
        }
    }
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('이미지를 읽을 수 없습니다.'));
        };
        img.src = url;
    });
};

const canvasToBlob = (canvas, type, quality) =>
    new Promise((resolve, reject) => {
        if (canvas.toBlob) {
            canvas.toBlob(
                (blob) => (blob ? resolve(blob) : reject(new Error('이미지 압축에 실패했습니다.'))),
                type,
                quality
            );
        } else {
            try {
                const dataUrl = canvas.toDataURL(type, quality);
                const bin = atob(dataUrl.split(',')[1]);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                resolve(new Blob([bytes], { type }));
            } catch (err) {
                reject(err);
            }
        }
    });

/**
 * @param {File|Blob} file 원본 이미지
 * @param {{maxSize?: number, quality?: number}} options
 * @returns {Promise<Blob>} image/jpeg Blob
 */
export const compressImage = async (file, { maxSize = PHOTO_MAX_SIZE, quality = PHOTO_JPEG_QUALITY } = {}) => {
    if (!file || !/^image\//i.test(file.type || '')) {
        throw new Error('이미지 파일만 사진으로 추가할 수 있습니다.');
    }

    const bitmap = await loadBitmap(file);
    const srcW = bitmap.width || bitmap.naturalWidth || 0;
    const srcH = bitmap.height || bitmap.naturalHeight || 0;
    if (!srcW || !srcH) {
        if (typeof bitmap.close === 'function') bitmap.close();
        throw new Error('이미지 크기를 읽지 못했습니다.');
    }

    const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    // 투명 PNG 영역이 까맣게 나오지 않도록 흰 바탕을 깐다
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    if (typeof bitmap.close === 'function') bitmap.close();

    return canvasToBlob(canvas, 'image/jpeg', quality);
};

export const makePhotoObjectUrl = (blob) => URL.createObjectURL(blob);
