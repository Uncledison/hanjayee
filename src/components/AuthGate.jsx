// 전수노트 · 접근 잠금 화면 (카카오 로그인 + 카카오 회원번호 허용 목록 확인)
//
// · AUTH_REQUIRED(Vercel 환경변수 VITE_REQUIRE_AUTH=true)가 켜져 있을 때만 앱을 감싼다.
//   꺼져 있으면(지금 기본값) children 을 그대로 그린다 — 앱은 예전과 똑같이 동작한다.
// · 어르신이 직접 보는 화면이라 글자를 크게, 버튼은 하나씩 두고, 문장은 짧게 쓴다.
// · 아직 허용되지 않은 계정에는 「내 카카오 회원번호」를 크게 보여 주고 [복사] 버튼을 둔다.
//   그 숫자를 관리자에게 전달하면 관리자가 앱의 설정 → 「접근 잠금 · 허용 계정」에서 추가한다.
//   (허용 계정 표가 아직 없는 table-missing 상태에서도 회원번호와 [복사] 는 그대로 보여 준다)

import { AlertCircle, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { AUTH_REQUIRED } from '../utils/authAccess';
import KakaoIdBox from './KakaoIdBox';

// 카카오톡 말풍선 모양 (카카오 노랑 버튼 안에 검은 아이콘)
const KakaoBubble = () => (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
        <path
            fill="#191919"
            d="M12 3C6.9 3 2.8 6.15 2.8 10.05c0 2.2 1.32 4.15 3.38 5.46l-.84 2.86c-.08.28.23.52.48.38l3.42-2.03c.87.19 1.79.3 2.76.3 5.1 0 9.2-3.15 9.2-7.05S17.1 3 12 3z"
        />
    </svg>
);

const Card = ({ status, children }) => (
    <div
        data-auth-gate={status}
        className="w-full min-h-[100dvh] flex items-center justify-center px-5 py-10"
    >
        <div className="w-full max-w-sm bg-white/75 backdrop-blur-2xl rounded-[28px] border border-white/80 shadow-glass px-6 py-8 text-center animate-fade-in">
            {children}
        </div>
    </div>
);

const CardTitle = ({ children }) => (
    <h1 className="text-xl font-bold text-slate-800 tracking-tight leading-snug">{children}</h1>
);

const LogoutButton = ({ onClick, label = '로그아웃' }) => (
    <button
        type="button"
        data-auth-signout
        onClick={onClick}
        className="mt-3 w-full flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-3 text-sm font-bold text-slate-600 hover:bg-slate-50 transition-colors active:scale-[0.99]"
    >
        <LogOut size={15} strokeWidth={1.9} /> {label}
    </button>
);

const RetryButton = ({ onClick }) => (
    <button
        type="button"
        data-auth-retry
        onClick={onClick}
        className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white py-3 text-sm font-bold shadow-lg shadow-indigo-500/20 transition-colors active:scale-[0.99]"
    >
        <RefreshCw size={15} strokeWidth={2} /> 다시 확인
    </button>
);

const AuthGate = ({ auth, children }) => {
    // 잠금 스위치가 꺼져 있으면 앱을 그대로 연다 (기존 동작 유지)
    if (!AUTH_REQUIRED) return children;

    const status = auth ? auth.status : 'loading';

    if (status === 'allowed') return children;

    // 확인 중
    if (status === 'loading') {
        return (
            <Card status="loading">
                <Loader2 size={26} className="mx-auto animate-spin text-indigo-500" />
                <p className="mt-3 text-sm font-semibold text-slate-500">확인 중…</p>
            </Card>
        );
    }

    // 로그인 전 — 카카오 로그인 화면
    if (status === 'signed-out') {
        const busy = !!(auth && auth.signInBusy);
        const message = (auth && (auth.signInError || auth.urlError)) || '';
        return (
            <Card status="signed-out">
                <img
                    src="/logo-jeonsunote.png"
                    alt=""
                    className="mx-auto mb-3 h-16 w-16 object-contain drop-shadow-sm"
                    draggable="false"
                />
                <CardTitle>전수노트</CardTitle>
                <p className="mt-3 text-sm text-slate-500 leading-relaxed">
                    전수교육 기록장에 오신 것을 환영해요.
                    <br />
                    카카오 계정으로 들어와 주세요.
                </p>

                <button
                    type="button"
                    data-kakao-login
                    onClick={() => auth && auth.signIn()}
                    disabled={busy}
                    className="mt-6 w-full flex items-center justify-center gap-2 rounded-2xl bg-[#FEE500] hover:bg-[#F6DC00] text-[#191919] text-base font-bold py-3.5 px-4 shadow-lg shadow-yellow-200/70 transition-colors active:scale-[0.99] disabled:opacity-60"
                >
                    <KakaoBubble />
                    {busy ? '카카오로 이동하는 중…' : '카카오로 시작하기'}
                </button>

                {message && (
                    <p
                        role="alert"
                        data-auth-error
                        className="mt-3 flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-left text-[11px] font-medium text-red-600"
                    >
                        <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                        <span>{message}</span>
                    </p>
                )}

                <p className="mt-4 text-[11px] leading-relaxed text-slate-400">
                    허용된 계정만 들어올 수 있어요.
                    <br />
                    처음 오셨다면 관리자에게 허용을 요청해 주세요.
                </p>
            </Card>
        );
    }

    // 로그인은 됐지만 허용 목록에 없는 계정 — 카카오 회원번호를 크게 보여 주고 복사하게 한다
    if (status === 'blocked') {
        return (
            <Card status="blocked">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-500">
                    <AlertCircle size={26} strokeWidth={1.9} />
                </div>
                <CardTitle>아직 허용되지 않은 계정이에요</CardTitle>
                <KakaoIdBox
                    size="large"
                    kakaoId={auth && auth.kakaoId}
                    nickname={auth && auth.nickname}
                />
                <p data-auth-guidance className="mt-3 text-sm text-slate-600 leading-relaxed">
                    아직 허용 목록에 등록되지 않은 계정이에요. 위 카카오 회원번호를 관리자에게 전달해 주세요.
                </p>
                <p data-auth-admin-hint className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                    관리자는 허용된 계정으로 로그인 → 내 계정/단체 설정 → 접근 잠금 · 허용 계정 에서 위
                    번호를 추가할 수 있어요.
                </p>
                <div className="mt-5">
                    <LogoutButton onClick={() => auth && auth.signOut()} />
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
                    다른 카카오 계정으로 들어오려면 먼저 로그아웃해 주세요.
                </p>
            </Card>
        );
    }

    // 로그인은 됐지만 카카오 회원번호를 꺼내지 못한 경우 (카카오 계정으로 로그인하지 않은 경우 등)
    if (status === 'no-id') {
        return (
            <Card status="no-id">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-500">
                    <AlertCircle size={26} strokeWidth={1.9} />
                </div>
                <CardTitle>카카오 회원번호를 확인할 수 없어요</CardTitle>
                <p className="mt-2 text-sm text-slate-500 leading-relaxed">
                    카카오 계정으로 다시 로그인해 주세요.
                    <br />
                    로그인 정보에서 카카오 회원번호를 받지 못했어요.
                </p>
                <div className="mt-5">
                    <RetryButton onClick={() => auth && auth.refresh()} />
                    <LogoutButton onClick={() => auth && auth.signOut()} label="로그아웃하고 다시 로그인" />
                </div>
            </Card>
        );
    }

    // 허용 목록 표(1단계 SQL)가 아직 없는 경우 — 아무도 못 들어오는 상태를 분명히 알리고,
    // 회원번호와 [복사] 는 그대로 보여 준다(관리자가 바로 SQL 에 넣을 수 있게).
    if (status === 'table-missing') {
        return (
            <Card status="table-missing">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-500">
                    <AlertCircle size={26} strokeWidth={1.9} />
                </div>
                <CardTitle>잠금 준비가 아직 덜 되었어요</CardTitle>
                <KakaoIdBox
                    size="large"
                    kakaoId={auth && auth.kakaoId}
                    nickname={auth && auth.nickname}
                />
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                    허용 계정 표가 아직 없어요.
                    <br />
                    관리자가{' '}
                    <span className="font-semibold text-slate-700">supabase/kakao_auth_allowlist.sql</span> 을
                    SQL Editor 에서 실행해야 해요.
                </p>
                <p className="mt-2 text-xs text-slate-500 leading-relaxed">
                    위 카카오 회원번호를 복사해 관리자에게 전달해 주세요.
                </p>
                <div className="mt-5">
                    <RetryButton onClick={() => auth && auth.refresh()} />
                    <LogoutButton onClick={() => auth && auth.signOut()} />
                </div>
            </Card>
        );
    }

    // 확인 중 오류(네트워크 등)
    return (
        <Card status="error">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-500">
                <AlertCircle size={26} strokeWidth={1.9} />
            </div>
            <CardTitle>잠금 상태를 확인하지 못했어요</CardTitle>
            <KakaoIdBox
                size="large"
                kakaoId={auth && auth.kakaoId}
                nickname={auth && auth.nickname}
            />
            <p className="mt-3 text-sm text-slate-500 leading-relaxed">{auth && auth.error}</p>
            <div className="mt-5">
                <RetryButton onClick={() => auth && auth.refresh()} />
                <LogoutButton onClick={() => auth && auth.signOut()} />
            </div>
        </Card>
    );
};

export default AuthGate;
