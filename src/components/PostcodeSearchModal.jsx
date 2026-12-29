import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { formatPostcodeAddress, loadPostcodeScript } from '../utils/postcode';

// 주소 검색 창 — Daum 우편번호 서비스를 모달 안에 끼워 넣는다(embed, 팝업 차단 없음).
// 설정 모달과 문서 작성 「명단·변경」 탭 인라인 편집이 함께 쓴다.
//   · onSelect(address): 주소를 고르면 채울 문자열을 넘겨준다
//   · onClose(): 닫기 버튼·바깥 클릭·Esc
const PostcodeSearchModal = ({ onSelect, onClose }) => {
    const embedRef = useRef(null);
    const [ready, setReady] = useState(false);
    const [error, setError] = useState('');
    const selectRef = useRef(onSelect);
    const closeRef = useRef(onClose);
    useEffect(() => {
        selectRef.current = onSelect;
        closeRef.current = onClose;
    });

    useEffect(() => {
        let cancelled = false;
        loadPostcodeScript()
            .then(() => {
                if (cancelled || !embedRef.current || !window.daum || !window.daum.Postcode) return;
                const box = embedRef.current;
                const rect = box.getBoundingClientRect();
                box.innerHTML = '';
                new window.daum.Postcode({
                    // embed 는 기본 500×500 고정 크기라 그대로 두면 390px 휴대폰 화면 밖으로 나간다 —
                    // 지금 보이는 칸의 크기에 맞춰 준다
                    width: Math.max(280, Math.round(rect.width || 320)),
                    height: Math.max(280, Math.round(rect.height || 480)),
                    oncomplete: (data) => {
                        const address = formatPostcodeAddress(data);
                        if (address && selectRef.current) selectRef.current(address);
                        if (closeRef.current) closeRef.current();
                    },
                }).embed(box);
                setReady(true);
            })
            .catch(() => {
                if (!cancelled) {
                    setError('주소 검색을 불러오지 못했어요. 인터넷 연결을 확인하시거나 주소를 직접 입력해 주세요.');
                }
            });
        return () => {
            cancelled = true;
        };
    }, []);

    // Esc 는 이 창만 닫는다 — 뒤의 설정/문서 작성 모달까지 닫히지 않게 캡처 단계에서 멈춘다
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            e.stopImmediatePropagation();
            e.preventDefault();
            if (closeRef.current) closeRef.current();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, []);

    if (typeof document === 'undefined') return null;

    return createPortal(
        <div
            data-postcode-modal
            className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-3"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="주소 검색"
                className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 shrink-0">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
                        <Search size={15} className="text-amber-600" strokeWidth={2.2} /> 주소 검색
                    </h3>
                    <button
                        type="button"
                        data-postcode-close
                        onClick={onClose}
                        aria-label="주소 검색 닫기"
                        className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>
                <div className="relative w-full h-[64dvh] sm:h-[460px] bg-white">
                    <div ref={embedRef} data-postcode-embed className="absolute inset-0" />
                    {!ready && !error && (
                        <p className="absolute inset-0 flex items-center justify-center text-xs text-slate-400 pointer-events-none">
                            주소 검색을 불러오는 중...
                        </p>
                    )}
                    {error && (
                        <p
                            role="alert"
                            data-postcode-error
                            className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs font-medium text-red-500"
                        >
                            {error}
                        </p>
                    )}
                </div>
                <p className="px-4 py-2.5 text-[11px] leading-relaxed text-slate-400 shrink-0 border-t border-slate-100">
                    주소를 고르면 입력란에 채워집니다. 동·호수는 그 뒤에 이어서 적어 주세요.
                </p>
            </div>
        </div>,
        document.body
    );
};

export default PostcodeSearchModal;
