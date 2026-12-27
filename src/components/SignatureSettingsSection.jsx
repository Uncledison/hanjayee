import { useRef, useState } from 'react';
import { Upload, RotateCcw, Loader2, Check, AlertCircle, PenLine } from 'lucide-react';
import {
    SIGNATURE_ACCEPT,
    clearCustomSignature,
    processSignatureFile,
    resolveSignatureSrc,
    saveCustomSignature,
} from '../utils/signatureProcessor';
import { formatSpacedName } from '../utils/reportHelpers';
import { INSTRUCTORS } from '../utils/studentRoles';

// 보유자 서명 이미지 — 업로드한 PNG/JPG의 밝은 종이 배경을 투명하게 하고 여백을 정리해 저장한다.
// 저장 값이 없으면 지금까지 쓰던 기본 서명(public/signature-hanjayee.png)을 그대로 쓴다.
const SignatureSettingsSection = ({ customSignature = '', onChangeSignature }) => {
    const inputRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const hasCustom = !!customSignature;
    const src = resolveSignatureSrc(customSignature);
    const signName = formatSpacedName(INSTRUCTORS[0]?.name || '한자이');

    const handlePick = () => {
        if (busy) return;
        setError('');
        setNotice('');
        inputRef.current?.click();
    };

    const handleFile = async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        if (file.size > 15 * 1024 * 1024) {
            setError('사진이 너무 커요. 15MB 이하의 PNG·JPG 사진으로 올려 주세요.');
            return;
        }
        setBusy(true);
        setError('');
        setNotice('');
        try {
            const result = await processSignatureFile(file);
            const saved = saveCustomSignature(result.dataUrl);
            if (!saved) {
                setError('브라우저 저장 공간에 서명을 저장하지 못했어요. 저장 공간을 확인해 주세요.');
                return;
            }
            onChangeSignature(result.dataUrl);
            setNotice(
                `밝은 배경을 지우고 여백을 정리했어요. (${result.width}×${result.height}px · 투명 PNG) 계획서의 「${signName} (서명)」 글자 뒤에 들어갑니다.`
            );
        } catch (err) {
            setError((err && err.message) || '서명 사진을 처리하지 못했어요. 다른 사진으로 다시 시도해 주세요.');
        } finally {
            setBusy(false);
        }
    };

    const handleReset = () => {
        clearCustomSignature();
        onChangeSignature('');
        setError('');
        setNotice('기본 서명(한자이 보유자 서명)으로 되돌렸어요.');
    };

    return (
        <section data-signature-section>
            <div className="flex items-center justify-between gap-2 mb-1">
                <h4 className="text-xs font-bold text-slate-500 tracking-wide">보유자 서명 이미지</h4>
                <span
                    data-signature-state={hasCustom ? 'custom' : 'default'}
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        hasCustom ? 'text-[#2A4A4D] bg-[#2A4A4D]/[0.08]' : 'text-slate-500 bg-slate-100'
                    }`}
                >
                    {hasCustom ? '내 서명 사용 중' : '기본 서명'}
                </span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500 mb-3">
                서명 사진(PNG · JPG)을 올리면 <span className="font-semibold text-slate-600">밝은 종이 배경을 자동으로 지우고</span>{' '}
                여백을 정리해, 계획서의 「{signName} (서명)」 글자 <span className="font-semibold text-slate-600">뒤(글 뒤로)</span>에
                같은 자리로 넣습니다. 올리지 않으면 지금까지 쓰던 기본 서명을 그대로 씁니다.
            </p>

            {/* 미리보기 — 투명 여백이 보이도록 옅은 체크무늬 위에 서명을, 그 위에 글자를 겹쳐 보여 준다 */}
            <div
                data-signature-preview
                className="relative overflow-hidden rounded-2xl border border-[#2A4A4D]/10 bg-[#faf8f4] px-3 py-4 flex items-center justify-center"
                style={{
                    minHeight: 104,
                    backgroundImage:
                        'linear-gradient(45deg, rgba(42,74,77,0.05) 25%, transparent 25%, transparent 75%, rgba(42,74,77,0.05) 75%), linear-gradient(45deg, rgba(42,74,77,0.05) 25%, transparent 25%, transparent 75%, rgba(42,74,77,0.05) 75%)',
                    backgroundSize: '14px 14px',
                    backgroundPosition: '0 0, 7px 7px',
                }}
            >
                <div className="relative flex items-end justify-center">
                    <img
                        src={src}
                        alt="보유자 서명 미리보기"
                        className="relative z-0 block max-h-[74px] max-w-[240px] object-contain"
                        draggable="false"
                    />
                    <span className="absolute z-10 right-[-34px] bottom-[10px] text-[15px] font-bold text-[#1f3537] whitespace-nowrap select-none">
                        {signName} (서명)
                    </span>
                </div>
            </div>
            <p className="mt-1.5 text-[10.5px] text-slate-400">
                {hasCustom
                    ? '미리보기 — 위 글자 뒤에 내 서명이 뒤로(글 뒤로) 놓입니다. 투명 여백은 체크무늬로 보입니다.'
                    : '미리보기 — 기본 서명(한자이 보유자)이 글자 뒤에 놓입니다.'}
            </p>

            <input
                ref={inputRef}
                type="file"
                accept={SIGNATURE_ACCEPT}
                data-signature-input
                className="hidden"
                onChange={handleFile}
            />
            <div className="mt-3 flex items-center gap-1.5">
                <button
                    type="button"
                    data-signature-upload
                    onClick={handlePick}
                    disabled={busy}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#2A4A4D] hover:bg-[#223E40] text-white text-xs font-bold py-2.5 px-3 transition-colors active:scale-[0.99] disabled:opacity-60 shadow-md shadow-[#2A4A4D]/20"
                >
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} strokeWidth={2} />}
                    {busy ? '배경을 지우고 다듬는 중…' : hasCustom ? '서명 사진 바꾸기' : '서명 사진 올리기'}
                </button>
                {hasCustom && (
                    <button
                        type="button"
                        data-signature-reset
                        onClick={handleReset}
                        disabled={busy}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 py-2.5 px-3 transition-colors disabled:opacity-60"
                    >
                        <RotateCcw size={13} strokeWidth={2} />
                        기본값 복원
                    </button>
                )}
            </div>

            {error && (
                <p
                    role="alert"
                    data-signature-error
                    className="mt-2 flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                >
                    <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                    <span>{error}</span>
                </p>
            )}
            {notice && (
                <p
                    role="status"
                    data-signature-notice
                    className="mt-2 flex items-start gap-1.5 rounded-xl border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[11px] font-medium text-emerald-700"
                >
                    <Check size={13} strokeWidth={2.2} className="mt-px shrink-0" />
                    <span>{notice}</span>
                </p>
            )}
            <p className="mt-2 flex items-center gap-1 text-[10.5px] text-slate-400">
                <PenLine size={11} />
                서명 사진은 이 기기 브라우저(localStorage)에만 저장되고 서버로 보내지 않습니다.
            </p>
        </section>
    );
};

export default SignatureSettingsSection;
