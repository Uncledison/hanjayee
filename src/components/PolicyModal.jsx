import { useEffect } from 'react';
import { X, ShieldCheck, FileText, Lock } from 'lucide-react';

// 푸터의 「이용약관 · 개인정보처리방침 · 보안 안내」 안내 모달.
// 실제 사업자 정보는 비워 두지 않고 [사업자 정보 등록 예정] 슬롯으로 표시한다.

const POLICY_DOCS = [
    { key: 'terms', label: '이용약관', icon: FileText },
    { key: 'privacy', label: '개인정보처리방침', icon: FileText },
    { key: 'security', label: '보안 안내', icon: ShieldCheck },
];

const BUSINESS_SLOT = (
    <div className="rounded-xl border border-dashed border-[#2A4A4D]/20 bg-white/60 px-3 py-2.5 text-[12px] leading-relaxed text-[#4f6869]">
        <span className="font-semibold text-[#2A4A4D]">[사업자 정보 등록 예정]</span>
        <br />
        상호 · 대표자 · 사업자등록번호 · 주소 · 연락처 슬롯 (실제 정보 확정 전까지 비워 두지 않고 표시)
    </div>
);

const Section = ({ title, children }) => (
    <section className="space-y-1.5">
        <h4 className="text-[13px] font-bold text-[#203436]">{title}</h4>
        <div className="text-[12.5px] leading-relaxed text-[#4b6365]">{children}</div>
    </section>
);

const TermsBody = () => (
    <>
        <Section title="1. 서비스 개요">
            전수노트(https://jeonsunote.vercel.app)는 가곡전수소 · 한자이의 전수교육 일정·사진·참석자를 기록하고,
            실적보고서·전수교육 계획서·사진 통합·명단 문서를 한글(.hwpx)·PDF·Word(.docx)로 만들기 위한 기록 도구입니다.
        </Section>
        <Section title="2. 이용">
            허용된 계정만 사용할 수 있습니다. 접속은 카카오 로그인과 허용 계정 목록으로 제한되며, 계정 관리 책임은
            이용자에게 있습니다.
        </Section>
        <Section title="3. 기록의 정확성">
            출력물은 앱에 입력된 기록을 바탕으로 만들어집니다. 미리보기에서 자동 점검(사진 없는 일정, 참석자 빠진 일정,
            제출일·서명) 결과를 확인한 뒤 제출해 주세요.
        </Section>
        <Section title="4. 데이터와 지식재산">
            이용자가 입력한 일정·사진·명단은 운영자에게 귀속됩니다. 외부로의 무단 복제·배포를 금합니다.
        </Section>
        <Section title="5. 사업자 정보">{BUSINESS_SLOT}</Section>
        <Section title="6. 문의">위 사업자 정보의 연락처로 문의해 주세요.</Section>
    </>
);

const PrivacyBody = () => (
    <>
        <Section title="1. 처리 목적">
            전수교육 일정·사진 관리, 실적·계획 보고서 작성 및 출력, 허용 계정 관리를 위해서만 개인정보를 처리합니다.
        </Section>
        <Section title="2. 처리 항목">
            카카오 로그인 식별자(카카오 회원번호·닉네임·프로필 사진), 일정 정보(날짜·시간·장소·행사명·참석자·구분),
            강의 사진, 보고서 설정(제출일·서명 이미지·담당자 이메일).
        </Section>
        <Section title="3. 처리 위탁 및 국외 이전">
            서비스 제공을 위해 아래에 처리를 위탁하며, 서버가 국외에 있을 수 있습니다.
            <ul className="mt-1 list-disc pl-5 space-y-0.5">
                <li>Supabase — 데이터베이스·사진 저장소</li>
                <li>Vercel — 웹 호스팅·배포</li>
                <li>Kakao — 카카오 로그인 인증</li>
            </ul>
        </Section>
        <Section title="4. 명단(민감 정보) — 기기 전용 · 암호화 금고">
            주민번호·계좌번호·전화번호·주소가 든 명단은 코드나 서버에 들어가지 않습니다. 금고를 쓰지 않으면 이 기기의
            브라우저(localStorage)에만 저장되고, 금고를 쓰면 브라우저 안에서 금고 비밀번호로 암호화한 뒤 암호문만
            Supabase에 저장됩니다. <span className="font-semibold text-[#2A4A4D]">금고 비밀번호는 어디에도 저장되지 않아 운영자도 열람할 수 없습니다.</span>
        </Section>
        <Section title="5. 얼굴 프로필 · 서명 이미지">
            얼굴 이름 자동 추천의 기준 얼굴 프로필과 보유자 서명 이미지는 모두 이 브라우저에만 저장되며 외부로 전송하지
            않습니다.
        </Section>
        <Section title="6. 보유 기간 및 파기">
            서비스 이용 기간 동안 보관하며, 삭제 요청 또는 서비스 종료 시 지체 없이 파기합니다. 브라우저에만 있는
            값은 브라우저 데이터 삭제 또는 앱의 초기화 기능으로 지울 수 있습니다.
        </Section>
        <Section title="7. 이용자의 권리">열람·정정·삭제를 요청할 수 있으며, 앱의 설정에서 직접 수정·백업할 수 있습니다.</Section>
        <Section title="8. 사업자 정보 · 문의처">{BUSINESS_SLOT}</Section>
    </>
);

const SecurityBody = () => (
    <>
        <Section title="1. 접근 잠금">
            카카오 로그인과 허용 계정 목록(카카오 회원번호)으로 접속을 제한하며, 서버 데이터는 Supabase 행 수준
            보안(RLS)으로 보호합니다.
        </Section>
        <Section title="2. 명단 암호화 금고">
            금고 비밀번호는 PBKDF2로 키를 파생하고 AES-GCM으로 브라우저 안에서만 암호화합니다. 비밀번호와 파생 키는
            서버·브라우저 저장소 어디에도 저장되지 않으므로, <span className="font-semibold text-[#2A4A4D]">운영자도 금고 내
            명단을 열람할 수 없습니다.</span> 비밀번호를 잃으면 복구할 수 없으니 JSON 백업을 함께 보관해 주세요.
        </Section>
        <Section title="3. 기기 전용 데이터">
            금고를 쓰지 않을 때의 명단, 얼굴 프로필, 보유자 서명 이미지, 보고서 설정은 이 기기 브라우저(localStorage)에만
            있으며 서버로 보내지 않습니다.
        </Section>
        <Section title="4. 전송 구간">
            모든 통신은 HTTPS로 암호화되어 전송됩니다.
        </Section>
        <Section title="5. 이용 시 주의사항">
            공용 기기에서는 사용 후 반드시 로그아웃하고, 금고 사용 중에는 자리를 비울 때 「잠그기」를 눌러 주세요.
        </Section>
        <Section title="6. 사업자 정보 · 문의처">{BUSINESS_SLOT}</Section>
    </>
);

const PolicyModal = ({ doc = 'terms', onSelect, onClose }) => {
    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div
            className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-[#102325]/45 backdrop-blur-md p-0 sm:p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="이용약관 · 개인정보처리방침 · 보안 안내"
                data-policy-modal={doc}
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-lg max-h-[88dvh] flex flex-col overflow-hidden bg-[#F6F3ED] rounded-t-[28px] sm:rounded-[28px] border border-white/80 shadow-2xl animate-slide-up sm:animate-fade-in"
            >
                <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-white/70 shrink-0">
                    <div className="flex items-center gap-2">
                        <div className="h-8 w-8 rounded-xl bg-[#2A4A4D] text-white flex items-center justify-center">
                            <Lock size={15} />
                        </div>
                        <h3 className="text-[15px] font-bold text-[#203436]">전수노트 안내</h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="안내 닫기"
                        className="p-2 rounded-full text-[#6a8283] hover:bg-white hover:text-[#203436] transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="flex items-center gap-1 px-5 py-2.5 border-b border-white/70 shrink-0 overflow-x-auto custom-scrollbar">
                    {POLICY_DOCS.map((item) => {
                        const DocIcon = item.icon;
                        return (
                            <button
                                key={item.key}
                                type="button"
                                data-policy-tab={item.key}
                                aria-selected={doc === item.key}
                                onClick={() => onSelect && onSelect(item.key)}
                                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-bold whitespace-nowrap transition-colors ${
                                    doc === item.key
                                        ? 'bg-white text-[#2A4A4D] shadow-[0_2px_8px_rgba(42,74,77,0.12)]'
                                        : 'text-[#68807f] hover:text-[#2A4A4D] hover:bg-white/60'
                                }`}
                            >
                                <DocIcon size={13} />
                                {item.label}
                            </button>
                        );
                    })}
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
                    {doc === 'privacy' ? <PrivacyBody /> : doc === 'security' ? <SecurityBody /> : <TermsBody />}
                    <p className="pt-1 text-[10.5px] text-[#83999a]">최종 개정일 : 2026년 12월 27일 · 전수노트</p>
                </div>

                <div className="px-5 py-3 border-t border-white/70 shrink-0">
                    <button type="button" onClick={onClose} className="jn-btn jn-btn-primary w-full !py-2.5">
                        닫기
                    </button>
                </div>
            </div>
        </div>
    );
};

export default PolicyModal;
