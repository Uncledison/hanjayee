// 얼굴 인식 · 자동 크랍 · 이름 매칭 — 모든 계산은 이 브라우저 안에서만 한다.
//   · 사진과 얼굴 특징 벡터(descriptor)는 어떤 외부 서버로도 보내지 않는다.
//   · 얼굴 기능을 처음 쓸 때만, 고정 버전 라이브러리(@vladmandic/face-api, MIT)와
//     AI 모델(tinyFaceDetector 193KB + faceLandmark68TinyNet 77KB + faceRecognitionNet 6.4MB ≈ 6.7MB)을
//     CDN 에서 그때그때 내려받는다 → 앱 첫 로딩·기본 번들 크기는 그대로.
//   · 등록한 기준 얼굴 프로필은 서버가 아니라 이 브라우저의 localStorage 에만 저장한다.

export const FACE_API_VERSION = '1.7.15';

// 고정 버전 CDN — 하나가 막히면 다음 주소로 같은 파일을 내려받는다.
export const FACE_LIB_URLS = [
    `https://cdn.jsdelivr.net/npm/@vladmandic/face-api@${FACE_API_VERSION}/dist/face-api.js`,
    `https://unpkg.com/@vladmandic/face-api@${FACE_API_VERSION}/dist/face-api.js`,
];
export const FACE_MODEL_BASES = [
    `https://cdn.jsdelivr.net/npm/@vladmandic/face-api@${FACE_API_VERSION}/model`,
    `https://unpkg.com/@vladmandic/face-api@${FACE_API_VERSION}/model`,
];

export const FACE_PROFILES_KEY = 'hanjayee_face_profiles';
export const FACE_MATCH_THRESHOLD = 0.52;

export const FACE_MODEL_LOAD_ERROR =
    '얼굴 인식 모델을 내려받지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
export const FACE_NOT_FOUND_ERROR =
    '사진에서 얼굴을 찾지 못했어요. 얼굴이 정면으로 또렷하게 나온 사진을 써 주세요.';
export const FACE_ANALYZE_ERROR = '얼굴 분석에 실패했어요. 잠시 뒤 다시 시도해 주세요.';

// 한 장 분석이 이만큼 걸리면 WebGL 컨텍스트가 날아간 것으로 보고 CPU 백엔드로 갈아탄다
const FACE_INFER_TIMEOUT_MS = 30000;
const FACE_CPU_INFER_TIMEOUT_MS = 60000;

export const MIN_CROP_ZOOM = 1;
export const MAX_CROP_ZOOM = 3.5;
export const CROP_OUTPUT_MAX_WIDTH = 1600;
export const CROP_OUTPUT_QUALITY = 0.85;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// ---------------------------------------------------------------------------
// 모델 로딩 (게으른 싱글턴 — 얼굴 기능을 처음 쓸 때만 라이브러리·모델을 불러온다)
// ---------------------------------------------------------------------------

let faceApiInstance = null;
let faceModelsPromise = null;
// WebGL 이 한 번 망가지면(컨텍스트 손실 등) 이후 계산은 CPU 백엔드로만 한다
let preferCpuBackend = false;

export const isFaceModelsReady = () => Boolean(faceApiInstance);

const loadFaceApiScript = (url) =>
    new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.dataset.faceApiLib = 'true';
        script.onload = () => resolve();
        script.onerror = () => {
            script.remove();
            reject(new Error(`face-api script load failed: ${url}`));
        };
        document.head.appendChild(script);
    });

// 라이브러리(약 1.3MB, tfjs 포함)를 브라우저 전역 window.faceapi 로 한 번만 내려받는다
let faceLibPromise = null;
const loadFaceApiLib = () => {
    if (window.faceapi) return Promise.resolve(window.faceapi);
    if (!faceLibPromise) {
        faceLibPromise = (async () => {
            for (const url of FACE_LIB_URLS) {
                try {
                    await loadFaceApiScript(url);
                    if (window.faceapi) return window.faceapi;
                } catch (err) {
                    console.warn('얼굴 인식 라이브러리 주소 실패:', url, err);
                }
            }
            throw new Error(FACE_MODEL_LOAD_ERROR);
        })();
        faceLibPromise.catch(() => {
            // 실패한 약속을 캐시하지 않는다 — 다음 시도에서 다시 내려받는다.
            faceLibPromise = null;
        });
    }
    return faceLibPromise;
};

/** @returns {Promise<object>} face-api 모듈 (한 번 불러오면 재사용) */
export const loadFaceModels = () => {
    if (faceApiInstance) return Promise.resolve(faceApiInstance);
    if (!faceModelsPromise) {
        faceModelsPromise = (async () => {
            const api = await loadFaceApiLib();
            let lastError = null;
            for (const base of FACE_MODEL_BASES) {
                try {
                    await api.nets.tinyFaceDetector.loadFromUri(base);
                    await api.nets.faceLandmark68TinyNet.loadFromUri(base);
                    await api.nets.faceRecognitionNet.loadFromUri(base);
                    lastError = null;
                    break;
                } catch (err) {
                    lastError = err;
                }
            }
            if (lastError) {
                console.warn('얼굴 인식 모델을 불러오지 못했습니다:', lastError);
                throw new Error(FACE_MODEL_LOAD_ERROR);
            }
            try {
                if (preferCpuBackend) await api.tf.setBackend('cpu');
                await api.tf.ready();
            } catch {
                // 기본 백엔드가 준비되지 않아도 아래 추론이 알아서 CPU 로 떨어진다.
            }
            faceApiInstance = api;
            return api;
        })();
        faceModelsPromise.catch(() => {
            // 실패한 약속을 캐시하지 않는다 — 다음 시도에서 다시 내려받는다.
            faceModelsPromise = null;
        });
    }
    return faceModelsPromise;
};

// ---------------------------------------------------------------------------
// 이미지 입력 → face-api 가 읽을 수 있는 요소
// ---------------------------------------------------------------------------

const loadImageElement = (url) =>
    new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('이미지를 읽지 못했어요.'));
        img.src = url;
    });

/** URL 문자열 · Blob/File → 다 그릴 수 있는 HTMLImageElement (그 외 요소는 그대로) */
export const loadDrawableImage = async (input) => {
    if (typeof input === 'string') return loadImageElement(input);
    if (typeof Blob !== 'undefined' && input instanceof Blob) {
        const url = URL.createObjectURL(input);
        try {
            return await loadImageElement(url);
        } finally {
            URL.revokeObjectURL(url);
        }
    }
    return input; // HTMLImageElement · HTMLCanvasElement 등
};

const toDrawable = loadDrawableImage;

// ---------------------------------------------------------------------------
// 얼굴 검출
// ---------------------------------------------------------------------------

const mapDetection = (result, index) => ({
    index,
    box: {
        x: result.detection.box.x,
        y: result.detection.box.y,
        width: result.detection.box.width,
        height: result.detection.box.height,
    },
    score: result.detection.score,
    landmarks: result.landmarks ? result.landmarks.positions.map((p) => ({ x: p.x, y: p.y })) : null,
    descriptor: result.descriptor || null,
});

const withInferTimeout = (task, timeoutMs) =>
    new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error('face inference timeout'));
        }, timeoutMs);
        Promise.resolve()
            .then(task)
            .then(
                (value) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    resolve(value);
                },
                (err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    reject(err);
                }
            );
    });

/**
 * 이미지(HTMLImageElement · HTMLCanvasElement · Blob · URL)에서 모든 얼굴을 찾는다.
 * @returns {Promise<Array<{index:number, box:{x,y,width,height}, score:number, landmarks:Array|null, descriptor:Float32Array|null}>>}
 */
export const detectFacesInImage = async (input, { withDescriptors = true } = {}) => {
    const api = await loadFaceModels();
    const target = await toDrawable(input);
    const run = (inputSize) => {
        let task = api
            .detectAllFaces(
                target,
                new api.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.35 })
            )
            .withFaceLandmarks(true); // tiny landmark net
        if (withDescriptors) task = task.withFaceDescriptors();
        return task;
    };
    // 기본 416 → 얼굴이 작은 단체 사진이면 608 로 한 번 더 살핀다.
    const runAll = async () => {
        let results = await run(416);
        if (!results || results.length === 0) results = await run(608);
        return (results || []).map(mapDetection);
    };

    try {
        return await withInferTimeout(runAll, preferCpuBackend ? FACE_CPU_INFER_TIMEOUT_MS : FACE_INFER_TIMEOUT_MS);
    } catch (firstError) {
        // WebGL 컨텍스트가 날아가면 tfjs 연산이 끝나지 않는다 → CPU 백엔드로 갈아타고 한 번 더
        if (preferCpuBackend) {
            console.warn('얼굴 분석 실패:', firstError);
            throw new Error(FACE_ANALYZE_ERROR);
        }
        preferCpuBackend = true;
        try {
            await api.tf.setBackend('cpu');
            await api.tf.ready();
        } catch (switchError) {
            console.warn('CPU 백엔드 전환 실패:', switchError);
            throw new Error(FACE_ANALYZE_ERROR);
        }
        try {
            return await withInferTimeout(runAll, FACE_CPU_INFER_TIMEOUT_MS);
        } catch (secondError) {
            console.warn('CPU 백엔드로도 얼굴 분석 실패:', secondError);
            throw new Error(FACE_ANALYZE_ERROR);
        }
    }
};

/** 가장 큰 얼굴 하나 (기준 얼굴 등록 · 이름 추천용). 없으면 null */
export const detectLargestFace = async (input, { withDescriptors = true } = {}) => {
    const faces = await detectFacesInImage(input, { withDescriptors });
    if (faces.length === 0) return null;
    return faces.reduce((best, face) =>
        face.box.width * face.box.height > best.box.width * best.box.height ? face : best
    );
};

// ---------------------------------------------------------------------------
// 크랍 기하 계산
// ---------------------------------------------------------------------------

/** targetAspect 를 유지하면서 이미지 안에 들어가는 가장 큰 크랍 상자 (가운데 정렬 = 1.0×) */
export const fitBaseCrop = (imgW, imgH, aspect) => {
    const ratio = aspect > 0 ? aspect : imgW / imgH;
    if (imgW / imgH > ratio) {
        const width = imgH * ratio;
        return { x: (imgW - width) / 2, y: 0, width, height: imgH };
    }
    const height = imgW / ratio;
    return { x: 0, y: (imgH - height) / 2, width: imgW, height };
};

/** 줌(1.0×~3.5×) + 중심(이미지 픽셀 좌표) → 실제 크랍 상자(이미지 밖으로 나가지 않게 고정) */
export const cropBoxFromView = (imgW, imgH, aspect, zoom, centerX, centerY) => {
    const base = fitBaseCrop(imgW, imgH, aspect);
    const z = clamp(Number.isFinite(zoom) ? zoom : 1, MIN_CROP_ZOOM, MAX_CROP_ZOOM);
    const width = base.width / z;
    const height = base.height / z;
    const cx = clamp(centerX, width / 2, imgW - width / 2);
    const cy = clamp(centerY, height / 2, imgH - height / 2);
    return { x: cx - width / 2, y: cy - height / 2, width, height };
};

/** 크랍 상자 → 줌·중심 상태 */
export const viewFromCropBox = (imgW, imgH, aspect, box) => {
    const base = fitBaseCrop(imgW, imgH, aspect);
    const zoom = clamp(base.height / box.height, MIN_CROP_ZOOM, MAX_CROP_ZOOM);
    return { zoom, centerX: box.x + box.width / 2, centerY: box.y + box.height / 2 };
};

/**
 * 얼굴을 중심으로 한 스마트 크랍 상자.
 *   · 얼굴이 작으면 자연스럽게 확대(최대 3.5×)하고, 머리 위 여유(headroom)를 남긴다.
 *   · 얼굴이 여러 명이면 얼굴 무리가 모두 들어오도록 합집합을 기준으로 한다.
 *   · 얼굴이 없으면 가운데 크랍(1.0×)으로 떨어지고 focused:false 를 돌려준다.
 */
export const computeSmartCropBox = (imgW, imgH, faces, targetAspect) => {
    const aspect = targetAspect > 0 ? targetAspect : imgW / imgH;
    const base = fitBaseCrop(imgW, imgH, aspect);
    const list = (faces || []).filter(
        (face) => face && face.box && face.box.width > 0 && face.box.height > 0
    );
    if (list.length === 0) {
        return { ...base, zoom: 1, centerX: base.x + base.width / 2, centerY: base.y + base.height / 2, faceCount: 0, focused: false };
    }

    // 아주 작은 배경 얼굴(가장 큰 얼굴 면적의 12% 미만)은 초점에서 뺀다
    const areas = list.map((face) => face.box.width * face.box.height);
    const maxArea = Math.max(...areas);
    const focusFaces = list.filter((face, i) => areas[i] >= maxArea * 0.12);

    const left = Math.min(...focusFaces.map((f) => f.box.x));
    const top = Math.min(...focusFaces.map((f) => f.box.y));
    const right = Math.max(...focusFaces.map((f) => f.box.x + f.box.width));
    const bottom = Math.max(...focusFaces.map((f) => f.box.y + f.box.height));
    const focusW = right - left;
    const focusH = bottom - top;
    const focusCx = (left + right) / 2;
    const focusCy = (top + bottom) / 2;

    // 얼굴 무리가 크랍 높이의 58%(머리 위 여유 포함), 너비의 80% 안에 들어오는 크기
    let height = Math.max(focusH / 0.58, focusW / (0.8 * aspect));
    height = clamp(height, base.height / MAX_CROP_ZOOM, base.height);
    const zoom = base.height / height;

    // 세로: 얼굴 무리 위쪽에 약 26% 여유가 생기도록 중심을 조금 위로(focusCy - 0.05 × height)
    const centerY = focusCy - 0.05 * height;
    const box = cropBoxFromView(imgW, imgH, aspect, zoom, focusCx, centerY);

    return {
        ...box,
        zoom: clamp(base.height / box.height, MIN_CROP_ZOOM, MAX_CROP_ZOOM),
        centerX: box.x + box.width / 2,
        centerY: box.y + box.height / 2,
        faceCount: list.length,
        focused: true,
    };
};

// ---------------------------------------------------------------------------
// 크랍 렌더 (캔버스 → JPEG Blob)
// ---------------------------------------------------------------------------

/**
 * 원본 이미지 요소에서 box 영역을 잘라 JPEG Blob 으로 만든다.
 * 가로 최대 1600px, 품질 0.85 — 원본보다 크게 늘리지는 않는다.
 */
export const cropImageToJpeg = async (
    sourceEl,
    box,
    { maxWidth = CROP_OUTPUT_MAX_WIDTH, quality = CROP_OUTPUT_QUALITY } = {}
) => {
    const srcW = sourceEl.naturalWidth || sourceEl.width || 0;
    const srcH = sourceEl.naturalHeight || sourceEl.height || 0;
    if (!srcW || !srcH) throw new Error('이미지 크기를 읽지 못했어요.');
    const x = clamp(Math.round(box.x), 0, srcW - 1);
    const y = clamp(Math.round(box.y), 0, srcH - 1);
    const w = clamp(Math.round(box.width), 1, srcW - x);
    const h = clamp(Math.round(box.height), 1, srcH - y);
    const outW = Math.max(1, Math.min(maxWidth, w));
    const outH = Math.max(1, Math.round(outW * (h / w)));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceEl, x, y, w, h, 0, 0, outW, outH);

    const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
            (result) => (result ? resolve(result) : reject(new Error('사진을 자르지 못했어요.'))),
            'image/jpeg',
            quality
        );
    });
    return { blob, width: outW, height: outH, sourceWidth: srcW, sourceHeight: srcH };
};

/** 얼굴 상자 주변을 정사각형으로 잘라 작은 프로필 썸네일(data URL)로 만든다 */
export const createFaceThumbDataUrl = (sourceEl, box, size = 72) => {
    const srcW = sourceEl.naturalWidth || sourceEl.width || 0;
    const srcH = sourceEl.naturalHeight || sourceEl.height || 0;
    if (!srcW || !srcH || !box) return '';
    const side = Math.max(box.width, box.height) * 1.55;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const sx = clamp(cx - side / 2, 0, Math.max(0, srcW - side));
    const sy = clamp(cy - side / 2, 0, Math.max(0, srcH - side));
    const sw = Math.min(side, srcW);
    const sh = Math.min(side, srcH);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(sourceEl, sx, sy, sw, sh, 0, 0, size, size);
    try {
        return canvas.toDataURL('image/jpeg', 0.72);
    } catch {
        return '';
    }
};

// ---------------------------------------------------------------------------
// 얼굴 벡터 매칭
// ---------------------------------------------------------------------------

export const faceDescriptorDistance = (a, b) => {
    if (!a || !b || a.length !== b.length || a.length === 0) return Infinity;
    let sum = 0;
    for (let i = 0; i < a.length; i += 1) {
        const diff = a[i] - b[i];
        sum += diff * diff;
    }
    return Math.sqrt(sum);
};

/** 가장 가까운 등록 프로필이 threshold 이내면 { profile, distance }, 아니면 null */
export const matchFaceDescriptor = (descriptor, profiles, threshold = FACE_MATCH_THRESHOLD) => {
    if (!descriptor || !Array.isArray(profiles) || profiles.length === 0) return null;
    let best = null;
    profiles.forEach((profile) => {
        if (!profile || !Array.isArray(profile.descriptor)) return;
        const distance = faceDescriptorDistance(descriptor, profile.descriptor);
        if (distance <= threshold && (!best || distance < best.distance)) {
            best = { profile, distance };
        }
    });
    return best;
};

// ---------------------------------------------------------------------------
// 브라우저(localStorage) 안의 기준 얼굴 프로필 저장소
// ---------------------------------------------------------------------------

export const listFaceProfiles = () => {
    try {
        const raw = window.localStorage.getItem(FACE_PROFILES_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (profile) =>
                profile &&
                profile.id &&
                profile.name &&
                Array.isArray(profile.descriptor) &&
                profile.descriptor.length === 128
        );
    } catch {
        return [];
    }
};

const saveFaceProfiles = (profiles) => {
    try {
        window.localStorage.setItem(FACE_PROFILES_KEY, JSON.stringify(profiles));
        return true;
    } catch (err) {
        console.warn('얼굴 프로필을 저장하지 못했습니다:', err);
        return false;
    }
};

/** 새 프로필 저장. 저장 실패(용량 초과 등)면 null */
export const addFaceProfile = ({ name, descriptor, thumbDataUrl = '' }) => {
    const trimmed = String(name || '').trim();
    if (!trimmed || !descriptor || descriptor.length !== 128) return null;
    const profiles = listFaceProfiles();
    const profile = {
        id: `face-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: trimmed,
        descriptor: Array.from(descriptor).map((n) => Math.round(Number(n) * 1e6) / 1e6),
        thumbDataUrl: thumbDataUrl || '',
        createdAt: new Date().toISOString(),
    };
    if (!saveFaceProfiles([...profiles, profile])) return null;
    return profile;
};

/** 프로필 삭제 → 남은 목록 반환 */
export const removeFaceProfile = (id) => {
    const next = listFaceProfiles().filter((profile) => profile.id !== id);
    saveFaceProfiles(next);
    return next;
};
