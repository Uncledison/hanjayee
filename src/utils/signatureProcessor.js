// 보유자 서명 이미지 — 밝은 종이 배경을 자동으로 투명하게 만들고, 글자 둘레 여백을 잘라
// 문서 서명 칸과 정확히 같은 비율로 다듬는다. (모두 브라우저 Canvas 안에서만 처리한다)
//
// · 저장: localStorage `hanjayee_signature_v1` 에 data URL(PNG) 문자열 하나.
// · 저장 값이 없으면 지금까지 쓰던 public/signature-hanjayee.png (어머님 서명)를 그대로 쓴다.
// · hwpxGenerator 도 같은 키를 읽어, 커스텀 서명이 있으면 「한 자 이 (서명)」 글자 뒤(BEHIND_TEXT)에 넣는다.

export const SIGNATURE_STORAGE_KEY = 'hanjayee_signature_v1';
export const DEFAULT_SIGNATURE_URL = '/signature-hanjayee.png';
export const SIGNATURE_ACCEPT = 'image/png,image/jpeg,image/webp';
export const SIGNATURE_MAX_OUTPUT_WIDTH = 640;

/** 저장된 커스텀 서명(data URL) — 없거나 잘못됐으면 '' */
export const loadCustomSignature = () => {
    try {
        const raw = window.localStorage.getItem(SIGNATURE_STORAGE_KEY);
        if (!raw || typeof raw !== 'string') return '';
        if (!/^data:image\/(png|jpeg|webp);base64,/i.test(raw)) return '';
        return raw;
    } catch {
        return '';
    }
};

/** 커스텀 서명 저장 — 성공 여부를 돌려준다 */
export const saveCustomSignature = (dataUrl) => {
    try {
        if (!dataUrl) {
            window.localStorage.removeItem(SIGNATURE_STORAGE_KEY);
            return true;
        }
        window.localStorage.setItem(SIGNATURE_STORAGE_KEY, dataUrl);
        return true;
    } catch {
        return false;
    }
};

export const clearCustomSignature = () => saveCustomSignature('');

/** 문서·미리보기에 넣을 서명 주소 — 커스텀(있으면) 아니면 기본 서명 */
export const resolveSignatureSrc = (customDataUrl) =>
    customDataUrl && /^data:image\//i.test(customDataUrl) ? customDataUrl : DEFAULT_SIGNATURE_URL;

/** data URL → 바이트 배열 (hwpx BinData 에 넣을 원본 PNG) */
export const dataUrlToBytes = (dataUrl) => {
    const match = /^data:([^;,]+)?(;base64)?,(.*)$/i.exec(String(dataUrl || ''));
    if (!match) return null;
    const mime = (match[1] || 'image/png').toLowerCase();
    const isBase64 = !!match[2];
    const payload = match[3] || '';
    if (!isBase64) {
        const text = decodeURIComponent(payload);
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i) & 0xff;
        return { bytes, mime };
    }
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return { bytes, mime };
};

const loadImageFromFile = (file) =>
    new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('이미지를 열지 못했어요. PNG 또는 JPG 사진을 올려 주세요.'));
        };
        img.src = url;
    });

const removeSpecks = (alpha, width, height) => {
    // 1~2픽셀짜리 먼지·종이 결은 지운다 (8방향 이웃 중 진한 픽셀이 2개 이하면 제거)
    const out = new Uint8ClampedArray(alpha);
    for (let y = 1; y < height - 1; y += 1) {
        for (let x = 1; x < width - 1; x += 1) {
            const i = y * width + x;
            const a = alpha[i];
            if (a === 0 || a > 150) continue;
            let strong = 0;
            for (let dy = -1; dy <= 1; dy += 1) {
                for (let dx = -1; dx <= 1; dx += 1) {
                    if (dx === 0 && dy === 0) continue;
                    if (alpha[(y + dy) * width + (x + dx)] > 60) strong += 1;
                }
            }
            if (strong <= 1) out[i] = 0;
        }
    }
    return out;
};

/**
 * 서명 사진(PNG/JPG) → 밝은 종이 배경 투명 · 여백 자동 크롭 · 비율 유지 정규화한 PNG data URL.
 * @param {File|Blob} file
 * @returns {Promise<{ dataUrl: string, width: number, height: number, sourceWidth: number, sourceHeight: number }>}
 */
export const processSignatureFile = async (file) => {
    if (!file) throw new Error('서명 사진을 선택해 주세요.');
    const typeOk = /^image\/(png|jpeg|jpg|webp)$/i.test(file.type || '');
    const nameOk = /\.(png|jpe?g|webp)$/i.test(file.name || '');
    if (!typeOk && !nameOk) {
        throw new Error('PNG 또는 JPG 이미지만 올릴 수 있어요.');
    }
    const img = await loadImageFromFile(file);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) throw new Error('이미지 크기를 읽지 못했어요.');

    // 너무 큰 사진은 먼저 줄여서 계산한다 (가로 1600px 이하)
    const workScale = Math.min(1, 1600 / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * workScale));
    const h = Math.max(1, Math.round(srcH * workScale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;

    // 1) 가장자리에서 종이 배경색 추정 (위·아래·좌·우 가장자리 픽셀의 평균)
    let br = 0;
    let bg = 0;
    let bb = 0;
    let ba = 0;
    let count = 0;
    const sample = (x, y) => {
        const i = (y * w + x) * 4;
        br += data[i];
        bg += data[i + 1];
        bb += data[i + 2];
        ba += data[i + 3];
        count += 1;
    };
    const stepX = Math.max(1, Math.floor(w / 60));
    const stepY = Math.max(1, Math.floor(h / 60));
    for (let x = 0; x < w; x += stepX) {
        sample(x, 0);
        sample(x, h - 1);
    }
    for (let y = 0; y < h; y += stepY) {
        sample(0, y);
        sample(w - 1, y);
    }
    const bgR = br / count;
    const bgG = bg / count;
    const bgB = bb / count;
    const bgA = ba / count;
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
    const alreadyTransparent = bgA < 24;

    const alpha = new Float32Array(w * h);
    const rgb = new Uint8ClampedArray(w * h * 3);

    if (alreadyTransparent) {
        // 이미 투명 배경 PNG — 알파값 그대로, 색 유지
        for (let p = 0; p < w * h; p += 1) {
            const i = p * 4;
            const a = data[i + 3] / 255;
            alpha[p] = a;
            rgb[p * 3] = data[i];
            rgb[p * 3 + 1] = data[i + 1];
            rgb[p * 3 + 2] = data[i + 2];
        }
    } else {
        // 2) 밝은 종이 배경 → 투명. 종이보다 어두운 정도(명도차)로 알파를 만들고,
        //    가장자리 픽셀은 «배경색을 뺀 잉크색»으로 되돌린다(알파 매팅).
        const LOW = 16; // 이보다 어둡지 않으면 종이로 본다
        const HIGH = 92; // 이만큼 어두우면 완전한 잉크
        const lumArr = new Float32Array(w * h);
        for (let p = 0; p < w * h; p += 1) {
            const i = p * 4;
            lumArr[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
        for (let p = 0; p < w * h; p += 1) {
            const i = p * 4;
            const lum = lumArr[p];
            // 색도 함께 본다 — 붉은/푸른 도장·펜 잉크는 명도차가 작아도 잉크로 남긴다
            const colorDiff = Math.max(
                Math.abs(data[i] - bgR),
                Math.abs(data[i + 1] - bgG),
                Math.abs(data[i + 2] - bgB)
            );
            const darkness = Math.max(bgLum - lum, colorDiff * 0.9);
            let a = (darkness - LOW) / (HIGH - LOW);
            if (a <= 0) {
                alpha[p] = 0;
                continue;
            }
            if (a > 1) a = 1;
            alpha[p] = a;
            // 잉크색 복원: 관측색 = a*잉크 + (1-a)*종이  →  잉크 = (관측 − (1-a)*종이) / a
            const inv = (1 - a) * 1;
            let r = (data[i] - inv * bgR) / a;
            let g = (data[i + 1] - inv * bgG) / a;
            let b = (data[i + 2] - inv * bgB) / a;
            r = Math.max(0, Math.min(255, r));
            g = Math.max(0, Math.min(255, g));
            b = Math.max(0, Math.min(255, b));
            rgb[p * 3] = r;
            rgb[p * 3 + 1] = g;
            rgb[p * 3 + 2] = b;
        }
    }

    // 3) 작은 먼지 제거
    const alphaU8 = new Uint8ClampedArray(w * h);
    for (let p = 0; p < w * h; p += 1) alphaU8[p] = Math.round(alpha[p] * 255);
    const cleaned = alreadyTransparent ? alphaU8 : removeSpecks(alphaU8, w, h);

    // 4) 잉크 영역만 크롭 (여백 정리)
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    let inkPixels = 0;
    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            const a = cleaned[y * w + x];
            if (a > 14) {
                inkPixels += 1;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (inkPixels < Math.max(8, w * h * 0.0004) || maxX < 0) {
        throw new Error('서명 글자를 찾지 못했어요. 밝은 종이에 쓴 서명을 밝게 찍은 사진으로 올려 주세요.');
    }
    const pad = Math.max(6, Math.round(Math.min(w, h) * 0.02));
    const x0 = Math.max(0, minX - pad);
    const y0 = Math.max(0, minY - pad);
    const x1 = Math.min(w - 1, maxX + pad);
    const y1 = Math.min(h - 1, maxY + pad);
    const cw = x1 - x0 + 1;
    const ch = y1 - y0 + 1;

    // 5) 정규화 — 가로 최대 640px, 비율 유지, 투명 PNG
    const outScale = Math.min(1, SIGNATURE_MAX_OUTPUT_WIDTH / cw);
    const outW = Math.max(1, Math.round(cw * outScale));
    const outH = Math.max(1, Math.round(ch * outScale));

    const cropData = new ImageData(cw, ch);
    for (let y = 0; y < ch; y += 1) {
        for (let x = 0; x < cw; x += 1) {
            const s = (y + y0) * w + (x + x0);
            const d = (y * cw + x) * 4;
            cropData.data[d] = rgb[s * 3];
            cropData.data[d + 1] = rgb[s * 3 + 1];
            cropData.data[d + 2] = rgb[s * 3 + 2];
            cropData.data[d + 3] = cleaned[s];
        }
    }
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cw;
    cropCanvas.height = ch;
    cropCanvas.getContext('2d').putImageData(cropData, 0, 0);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(cropCanvas, 0, 0, outW, outH);

    const dataUrl = outCanvas.toDataURL('image/png');
    return {
        dataUrl,
        width: outW,
        height: outH,
        sourceWidth: srcW,
        sourceHeight: srcH,
    };
};
