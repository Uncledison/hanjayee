import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Crop, ScanFace, Loader2, AlertCircle, Check, RotateCcw } from 'lucide-react';
import {
    MIN_CROP_ZOOM,
    MAX_CROP_ZOOM,
    FACE_MODEL_LOAD_ERROR,
    cropBoxFromView,
    computeSmartCropBox,
    cropImageToJpeg,
    detectFacesInImage,
    isFaceModelsReady,
    loadFaceModels,
} from '../utils/faceTools';

// 사진 자르기 · 크랍 모달
//   · 16:9(기본 — 한글 사진 칸 150×84.4mm 에 꼭 맞음) / 4:3 / 1:1 / 원본
//   · 끌어서 이동(마우스·터치) + 확대 슬라이더(1.0×~3.5×)
//   · ‘얼굴 자동 맞추기’: 이 브라우저 안에서 얼굴을 찾아 확대·중심을 맞춘다 (외부 전송 없음)

const RATIOS = [
    { key: '16:9', label: '16:9', value: 16 / 9 },
    { key: '4:3', label: '4:3', value: 4 / 3 },
    { key: '1:1', label: '1:1', value: 1 },
    { key: 'original', label: '원본', value: null },
];

const PhotoCropModal = ({ photo, subtitle = '', onApply, onClose }) => {
    const sourceUrl = photo.originalUrl || photo.previewUrl;
    const wrapRef = useRef(null);
    const imgRef = useRef(null);

    const [loaded, setLoaded] = useState(null); // { width, height }
    const [loadError, setLoadError] = useState('');
    const [aspectKey, setAspectKey] = useState('16:9');
    const [view, setView] = useState({ zoom: 1, centerX: 0, centerY: 0 });
    const [wrapW, setWrapW] = useState(0);
    const [dragging, setDragging] = useState(false);
    const [busy, setBusy] = useState(null); // null | 'model' | 'detect' | 'apply'
    const [feedback, setFeedback] = useState(null); // { tone: 'ok' | 'info' | 'error', text }
    const dragRef = useRef(null);

    // 원본(자르기 전) 사진 불러오기 — 다시 자를 때도 항상 원본 기준으로 맞춘다
    useEffect(() => {
        let cancelled = false;
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
            if (cancelled) return;
            imgRef.current = img;
            const width = img.naturalWidth || img.width;
            const height = img.naturalHeight || img.height;
            if (!width || !height) {
                setLoadError('사진 크기를 읽지 못했어요.');
                return;
            }
            setLoaded({ width, height });
            setView({ zoom: 1, centerX: width / 2, centerY: height / 2 });
        };
        img.onerror = () => {
            if (!cancelled) setLoadError('사진을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
        };
        // 원격(http/https) 주소를 그대로 받았을 때도 캔버스가 오염되지 않도록 CORS 요청으로 읽는다
        if (/^https?:/i.test(String(sourceUrl || ''))) img.crossOrigin = 'anonymous';
        img.src = sourceUrl;
        return () => {
            cancelled = true;
        };
    }, [sourceUrl]);

    // 미리보기 무대 너비 측정
    useEffect(() => {
        const el = wrapRef.current;
        if (!el) return undefined;
        const update = () => setWrapW(el.clientWidth);
        update();
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', update);
            return () => window.removeEventListener('resize', update);
        }
        const observer = new ResizeObserver(update);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    // Escape → 크랍 모달만 닫는다. 캡처 단계에서 멈춰 아래 모달·폼(일정 수정 등)은 그대로 둔다.
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
            onClose();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    const aspect = useMemo(() => {
        if (!loaded) return 1;
        const ratio = RATIOS.find((r) => r.key === aspectKey);
        return ratio && ratio.value ? ratio.value : loaded.width / loaded.height;
    }, [aspectKey, loaded]);

    const stage = useMemo(() => {
        if (!loaded || wrapW <= 0) return { width: 0, height: 0, box: null, scale: 0 };
        const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
        const maxH = Math.min(Math.max(Math.round(viewportH * 0.42), 170), 400);
        const width = Math.min(wrapW, Math.round(maxH * aspect));
        const height = Math.round(width / aspect);
        const box = cropBoxFromView(loaded.width, loaded.height, aspect, view.zoom, view.centerX, view.centerY);
        return { width, height, box, scale: width / box.width };
    }, [loaded, wrapW, aspect, view]);

    const { box, scale } = stage;

    const handleRatio = (key) => {
        setAspectKey(key);
        setView((prev) => ({ ...prev, zoom: 1 }));
        setFeedback(null);
    };

    const handleZoom = (e) => {
        const next = Number(e.target.value);
        if (!Number.isFinite(next)) return;
        setView((prev) => ({ ...prev, zoom: next }));
    };

    const handleReset = () => {
        if (!loaded) return;
        setView({ zoom: 1, centerX: loaded.width / 2, centerY: loaded.height / 2 });
        setFeedback(null);
    };

    const handlePointerDown = (e) => {
        if (!box || busy === 'apply') return;
        e.preventDefault();
        dragRef.current = {
            id: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            centerX: box.x + box.width / 2,
            centerY: box.y + box.height / 2,
            scale,
        };
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
            // 포인터 캡처를 지원하지 않아도 아래 move/up 로 동작한다
        }
        setDragging(true);
    };

    const handlePointerMove = (e) => {
        const drag = dragRef.current;
        if (!drag || drag.id !== e.pointerId) return;
        const dx = (e.clientX - drag.startX) / drag.scale;
        const dy = (e.clientY - drag.startY) / drag.scale;
        setView((prev) => ({
            ...prev,
            centerX: drag.centerX - dx,
            centerY: drag.centerY - dy,
        }));
    };

    const endDrag = (e) => {
        const drag = dragRef.current;
        if (!drag) return;
        if (e && e.pointerId !== undefined && drag.id !== e.pointerId) return;
        dragRef.current = null;
        setDragging(false);
    };

    const handleFaceAuto = useCallback(async () => {
        if (!loaded || !imgRef.current || busy) return;
        setFeedback(null);
        try {
            if (!isFaceModelsReady()) {
                setBusy('model');
                await loadFaceModels();
            }
            setBusy('detect');
            const faces = await detectFacesInImage(imgRef.current, { withDescriptors: false });
            const crop = computeSmartCropBox(loaded.width, loaded.height, faces, aspect);
            setView({ zoom: crop.zoom, centerX: crop.centerX, centerY: crop.centerY });
            if (faces.length > 0) {
                setFeedback({ tone: 'ok', text: `얼굴 ${faces.length}명 감지 · 자동 맞춤` });
            } else {
                setFeedback({ tone: 'info', text: '얼굴을 못 찾아 가운데로 맞췄어요' });
            }
        } catch (err) {
            setFeedback({ tone: 'error', text: (err && err.message) || FACE_MODEL_LOAD_ERROR });
        } finally {
            setBusy(null);
        }
    }, [loaded, busy, aspect]);

    const handleApply = async () => {
        if (!loaded || !box || !imgRef.current || busy) return;
        setBusy('apply');
        setFeedback(null);
        try {
            const result = await cropImageToJpeg(imgRef.current, box);
            const previewUrl = URL.createObjectURL(result.blob);
            onApply({
                blob: result.blob,
                previewUrl,
                width: result.width,
                height: result.height,
                sourceWidth: result.sourceWidth,
                sourceHeight: result.sourceHeight,
                crop: { aspectKey, zoom: Number(view.zoom.toFixed(2)), box: { ...box } },
            });
            onClose();
        } catch (err) {
            setFeedback({ tone: 'error', text: (err && err.message) || '사진을 자르지 못했어요.' });
            setBusy(null);
        }
    };

    const faceBusy = busy === 'model' || busy === 'detect';
    const faceButtonLabel =
        busy === 'model' ? '얼굴 인식 모델 준비 중…' : busy === 'detect' ? '얼굴을 찾는 중…' : '얼굴 자동 맞추기';

    return (
        <div
            data-crop-backdrop
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-3"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="사진 크랍"
                data-crop-modal
                className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[94dvh] flex flex-col overflow-hidden animate-fade-in"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-4 pt-4 pb-3 shrink-0 border-b border-slate-100">
                    <div className="flex items-center gap-2 min-w-0">
                        <Crop size={17} className="text-indigo-500 shrink-0" strokeWidth={1.8} />
                        <h3 className="text-base font-bold text-slate-800 shrink-0">사진 크랍</h3>
                        {subtitle && (
                            <span
                                data-crop-subtitle
                                className="truncate text-[11px] font-medium text-slate-400"
                            >
                                {subtitle}
                            </span>
                        )}
                    </div>
                    <button
                        type="button"
                        data-crop-close
                        onClick={onClose}
                        aria-label="크랍 닫기"
                        className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 py-3 space-y-3">
                    {/* 비율 버튼 */}
                    <div>
                        <div className="grid grid-cols-4 gap-1.5" data-crop-ratios>
                            {RATIOS.map((ratio) => {
                                const active = ratio.key === aspectKey;
                                return (
                                    <button
                                        key={ratio.key}
                                        type="button"
                                        data-crop-ratio={ratio.key}
                                        aria-pressed={active}
                                        onClick={() => handleRatio(ratio.key)}
                                        className={`py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                            active
                                                ? 'bg-indigo-500 text-white border-indigo-500 shadow-sm shadow-indigo-500/20'
                                                : 'bg-white text-slate-500 border-slate-200 hover:border-indigo-200 hover:text-indigo-600'
                                        }`}
                                    >
                                        {ratio.label}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="mt-1.5 text-[11px] text-slate-400">
                            {aspectKey === '16:9'
                                ? '16:9는 한글 전승사진 칸(150×84.4mm)에 꼭 맞아요.'
                                : '사진을 끌어서 위치를 옮기고, 아래 슬라이더로 확대하세요.'}
                        </p>
                    </div>

                    {/* 미리보기 무대 */}
                    <div ref={wrapRef} className="w-full flex justify-center">
                        {loadError ? (
                            <p className="text-xs font-medium text-red-500 py-8">{loadError}</p>
                        ) : stage.width > 0 && box ? (
                            <div
                                data-crop-stage
                                data-crop-dragging={dragging ? 'true' : 'false'}
                                onPointerDown={handlePointerDown}
                                onPointerMove={handlePointerMove}
                                onPointerUp={endDrag}
                                onPointerCancel={endDrag}
                                className={`relative overflow-hidden rounded-2xl bg-slate-900 touch-none select-none ring-1 ring-slate-900/10 ${
                                    dragging ? 'cursor-grabbing' : 'cursor-grab'
                                }`}
                                style={{ width: stage.width, height: stage.height }}
                            >
                                <img
                                    src={sourceUrl}
                                    alt="자르기 미리보기"
                                    draggable={false}
                                    className="absolute max-w-none pointer-events-none select-none"
                                    style={{
                                        width: loaded.width * scale,
                                        height: loaded.height * scale,
                                        left: -box.x * scale,
                                        top: -box.y * scale,
                                    }}
                                />
                                {/* 삼분할 안내선 */}
                                <div className="pointer-events-none absolute inset-0">
                                    <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/25" />
                                    <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/25" />
                                    <div className="absolute top-1/3 left-0 right-0 h-px bg-white/25" />
                                    <div className="absolute top-2/3 left-0 right-0 h-px bg-white/25" />
                                    <div className="absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/40" />
                                </div>
                            </div>
                        ) : (
                            <div className="w-full h-40 flex items-center justify-center text-[11px] font-medium text-slate-400">
                                사진을 불러오는 중…
                            </div>
                        )}
                    </div>

                    {/* 얼굴 자동 맞추기 결과 */}
                    <div aria-live="polite" className="min-h-[18px]">
                        {feedback && (
                            <p
                                data-crop-feedback
                                data-tone={feedback.tone || 'info'}
                                className={`flex items-center justify-center gap-1.5 text-[11px] font-semibold ${
                                    feedback.tone === 'error'
                                        ? 'text-red-500'
                                        : feedback.tone === 'ok'
                                          ? 'text-emerald-600'
                                          : 'text-slate-500'
                                }`}
                            >
                                {feedback.tone === 'error' ? (
                                    <AlertCircle size={13} strokeWidth={2} className="shrink-0" />
                                ) : (
                                    <Check size={13} strokeWidth={2.2} className="shrink-0" />
                                )}
                                <span>{feedback.text}</span>
                            </p>
                        )}
                    </div>

                    {/* 확대 슬라이더 */}
                    <div className="flex items-center gap-2.5">
                        <input
                            type="range"
                            data-crop-zoom
                            aria-label="확대"
                            min={MIN_CROP_ZOOM}
                            max={MAX_CROP_ZOOM}
                            step={0.05}
                            value={view.zoom}
                            onChange={handleZoom}
                            disabled={!loaded || busy === 'apply'}
                            className="flex-1 !w-auto !p-0 !border-0 !bg-transparent !rounded-none accent-indigo-500 h-1.5"
                        />
                        <span
                            data-crop-zoom-value
                            className="text-[11px] font-bold text-slate-600 tabular-nums w-9 text-right shrink-0"
                        >
                            {view.zoom.toFixed(1)}×
                        </span>
                        <button
                            type="button"
                            data-crop-reset
                            onClick={handleReset}
                            disabled={!loaded || busy === 'apply'}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-indigo-600 px-1.5 py-1 rounded-lg transition-colors disabled:opacity-50 shrink-0"
                        >
                            <RotateCcw size={11} strokeWidth={2.1} />
                            가운데로
                        </button>
                    </div>

                    {/* 얼굴 자동 맞추기 */}
                    <div className="space-y-1.5">
                        <button
                            type="button"
                            data-crop-face-auto
                            onClick={handleFaceAuto}
                            disabled={!loaded || !!busy}
                            className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 text-xs font-bold py-2.5 transition-colors disabled:opacity-60"
                        >
                            {faceBusy ? (
                                <Loader2 size={15} className="animate-spin" />
                            ) : (
                                <ScanFace size={15} strokeWidth={1.9} />
                            )}
                            {faceButtonLabel}
                        </button>
                        <p className="text-[10px] leading-relaxed text-center text-slate-400">
                            얼굴 인식은 이 브라우저 안에서만 계산돼요. 처음 한 번만 AI 모델(약 6.7MB)을
                            내려받아요.
                        </p>
                    </div>
                </div>

                {/* Footer */}
                <div className="px-4 py-3 border-t border-slate-100 shrink-0 flex items-center gap-2">
                    <button
                        type="button"
                        data-crop-cancel
                        onClick={onClose}
                        className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-sm font-semibold hover:bg-slate-200 transition-colors active:scale-[0.99]"
                    >
                        취소
                    </button>
                    <button
                        type="button"
                        data-crop-apply
                        onClick={handleApply}
                        disabled={!loaded || !box || !!busy}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors active:scale-[0.99] disabled:opacity-60"
                    >
                        {busy === 'apply' && <Loader2 size={15} className="animate-spin" />}
                        적용
                    </button>
                </div>
            </div>
        </div>
    );
};

export default PhotoCropModal;
