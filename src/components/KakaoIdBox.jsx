// 한자이 강습일지 · 「내 카카오 회원번호」 표시 + [복사] 버튼
//
// · 잠금 화면(AuthGate)과 설정 패널(AuthAccessPanel)이 함께 쓴다.
// · 어르신이 직접 보고 전달할 수 있게, 잠금 화면에서는 숫자를 크게(monospace) 보여 주고
//   [복사] 한 번으로 카카오 회원번호만 클립보드에 담는다.

import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyTextToClipboard } from '../utils/authAccess';

const KakaoIdBox = ({ kakaoId, nickname = '', size = 'large' }) => {
    const [copied, setCopied] = useState(false);
    const [failed, setFailed] = useState(false);
    const timer = useRef(null);

    useEffect(() => () => {
        if (timer.current) clearTimeout(timer.current);
    }, []);

    const value = String(kakaoId || '').trim();
    if (!value) return null;
    const large = size === 'large';

    const handleCopy = async () => {
        const ok = await copyTextToClipboard(value);
        setCopied(ok);
        setFailed(!ok);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            setCopied(false);
            setFailed(false);
        }, 2200);
    };

    if (large) {
        return (
            <div data-kakao-id-box className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3">
                <p className="text-[11px] font-bold text-slate-500">내 카카오 회원번호</p>
                {nickname ? (
                    <p data-kakao-nickname className="mt-0.5 text-[11px] font-medium text-slate-400">
                        {nickname}
                    </p>
                ) : null}
                <p
                    data-kakao-id
                    className="mt-1.5 break-all font-mono text-2xl font-bold tracking-wider text-slate-800 tabular-nums select-all"
                >
                    {value}
                </p>
                <button
                    type="button"
                    data-kakao-id-copy
                    onClick={handleCopy}
                    className={`mt-2.5 w-full flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold transition-colors active:scale-[0.99] ${
                        copied
                            ? 'bg-emerald-500 text-white'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                >
                    {copied ? <Check size={15} strokeWidth={2.4} /> : <Copy size={15} strokeWidth={2} />}
                    {copied ? '복사됨' : '복사'}
                </button>
                {failed && (
                    <p className="mt-1.5 text-[11px] text-rose-500">
                        복사가 막혀 있어요. 위 숫자를 길게 눌러 직접 복사해 주세요.
                    </p>
                )}
            </div>
        );
    }

    return (
        <div data-kakao-id-box className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
            <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400">내 카카오 회원번호</p>
                <p
                    data-kakao-id
                    className="break-all font-mono text-sm font-bold tracking-wide text-slate-800 tabular-nums select-all"
                >
                    {value}
                </p>
            </div>
            <button
                type="button"
                data-kakao-id-copy
                onClick={handleCopy}
                className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition-colors active:scale-[0.99] ${
                    copied ? 'bg-emerald-500 text-white' : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
            >
                {copied ? <Check size={11} strokeWidth={2.4} /> : <Copy size={11} strokeWidth={2} />}
                {copied ? '복사됨' : '복사'}
            </button>
            {failed && (
                <span className="sr-only" role="status">
                    복사가 막혀 있어요. 숫자를 길게 눌러 직접 복사해 주세요.
                </span>
            )}
        </div>
    );
};

export default KakaoIdBox;
