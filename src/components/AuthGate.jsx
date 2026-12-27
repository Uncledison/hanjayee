// 전수노트 · 접근 잠금 화면 (카카오 로그인 + 카카오 회원번호 허용 목록 확인)
//
// · AUTH_REQUIRED(Vercel 환경변수 VITE_REQUIRE_AUTH=true)가 켜져 있을 때만 앱을 감싼다.
//   꺼져 있으면(지금 기본값) children 을 그대로 그린다 — 앱은 예전과 똑같이 동작한다.
// · 어르신이 직접 보는 화면이라 글자를 크게, 버튼은 하나씩 두고, 문장은 짧게 쓴다.
// · 허용되지 않은 계정: [사용 승인 요청하기] 버튼 한 번으로 관리자의 「승인 대기」 목록에 올린다.
//     · 요청 뒤에는 「승인 대기 중」 배지가 뜨고, [상태 다시 확인] 으로 바로 들어올 수 있다.
//     · 거절되면 메모를 고쳐 [다시 승인 요청하기] 로 다시 요청할 수 있다.
//     · SQL(supabase/kakao_access_requests.sql)이 아직 없으면 그 사실을 안내하고,
//       비상용 「내 카카오 회원번호」 복사 칸은 접힌 상태로 아래에 남겨 둔다.
//     · 허용 목록 표가 아직 없는 table-missing 상태에서는 회원번호와 [복사] 를 그대로 보여 준다.

import { useState } from 'react';
import { AlertCircle, Clock, Loader2, LogOut, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { AUTH_REQUIRED } from '../utils/authAccess';
import { formatRequestTime } from '../utils/accessRequestHelpers';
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

// 승인 대기 중 / 거절 / 승인 완료 배지
const RequestBadge = ({ status }) => {
    if (status === 'approved') {
        return (
            <span
                data-auth-request-badge="approved"
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 text-xs font-bold text-white"
            >
                <ShieldCheck size={13} strokeWidth={2.3} /> 승인 완료
            </span>
        );
    }
    if (status === 'rejected') {
        return (
            <span
                data-auth-request-badge="rejected"
                className="inline-flex items-center gap-1 rounded-full bg-rose-500 px-3 py-1 text-xs font-bold text-white"
            >
                <AlertCircle size={13} strokeWidth={2.3} /> 승인 거절됨
            </span>
        );
    }
    return (
        <span
            data-auth-request-badge="pending"
            className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-3 py-1 text-xs font-bold text-white"
        >
            <Clock size={13} strokeWidth={2.3} /> 승인 대기 중
        </span>
    );
};

// 허용되지 않은 계정의 「사용 승인 요청」 영역 — 요청 전(입력 폼) / 대기 / 거절 / 승인 완료
const AccessRequestSection = ({ auth }) => {
    const defaultNickname = (auth && auth.nickname) || '';
    const [nickname, setNickname] = useState(defaultNickname);
    const [note, setNote] = useState('');
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const requestReady = !auth || auth.requestReady !== false;
    const request = (auth && auth.accessRequest) || null;
    const reqStatus = request ? request.status : '';
    const canRequest = !!(auth && typeof auth.requestAccess === 'function');

    // SQL 미실행 — 기능 준비 중 안내
    if (!requestReady) {
        return (
            <div
                data-auth-request-unavailable
                className="mt-4 rounded-2xl border border-amber-100 bg-amber-50 px-3 py-3 text-left"
            >
                <p className="text-sm font-bold text-amber-700">승인 요청 기능을 준비하고 있어요</p>
                <p className="mt-1.5 break-words text-[12px] leading-relaxed text-amber-700/90">
                    관리자가{' '}
                    <span className="font-mono font-semibold">supabase/kakao_access_requests.sql</span> 을
                    Supabase SQL Editor 에서 실행하면 이 화면에서 바로 [사용 승인 요청하기]를 누를 수
                    있어요.
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-amber-700/70">
                    그 전까지는 아래 「내 카카오 회원번호 · 수동 등록용」을 열어 번호를 관리자에게 직접
                    전달해 주세요.
                </p>
            </div>
        );
    }

    const handleSubmit = async () => {
        if (busy) return;
        if (!canRequest) {
            setError('잠시 후 다시 시도해 주세요.');
            return;
        }
        setBusy(true);
        setError('');
        const res = await auth.requestAccess({ nickname, note });
        setBusy(false);
        if (res && res.ok) {
            setEditing(false);
            return;
        }
        setError((res && res.error) || '승인 요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
    };

    // ① 요청 후 대기/거절/승인 완료 — 결과 배지 + [상태 다시 확인]
    if (request && !editing && reqStatus !== 'rejected') {
        const when = formatRequestTime(request.requestedAt);
        return (
            <div
                data-auth-request-status={reqStatus}
                className={`mt-4 rounded-2xl border px-3 py-3.5 text-left ${
                    reqStatus === 'approved'
                        ? 'border-emerald-200 bg-emerald-50/90'
                        : 'border-amber-200 bg-amber-50/90'
                }`}
            >
                <div className="flex justify-center">
                    <RequestBadge status={reqStatus} />
                </div>
                <p
                    data-auth-request-message
                    className="mt-2.5 text-center text-sm font-bold leading-relaxed text-slate-700"
                >
                    {reqStatus === 'approved'
                        ? '승인이 완료됐어요. [상태 다시 확인]을 눌러 들어와 주세요.'
                        : '승인 요청을 보냈어요. 관리자가 [승인]을 누르면 바로 들어올 수 있어요.'}
                </p>
                <p className="mt-1.5 text-center text-[11px] leading-relaxed text-slate-500">
                    {request.nickname ? `${request.nickname}${request.note ? ` · ${request.note}` : ''}` : ''}
                    {request.nickname && when ? ' · ' : ''}
                    {when ? `${when} 요청` : ''}
                </p>
                <div className="mt-3 space-y-2">
                    <button
                        type="button"
                        data-auth-request-refresh
                        onClick={() => auth && auth.refresh()}
                        className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#1E3552] hover:bg-[#152840] text-white py-3 text-sm font-bold shadow-lg shadow-[#1E3552]/20 transition-colors active:scale-[0.99]"
                    >
                        <RefreshCw size={15} strokeWidth={2} /> 상태 다시 확인
                    </button>
                    {reqStatus !== 'approved' && (
                        <button
                            type="button"
                            data-auth-request-edit
                            onClick={() => {
                                setError('');
                                setEditing(true);
                            }}
                            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-50 transition-colors active:scale-[0.99]"
                        >
                            메모 고치기 · 다시 요청
                        </button>
                    )}
                </div>
            </div>
        );
    }

    // ② 거절됨 — 다시 요청 버튼(누르면 입력 폼)
    if (request && reqStatus === 'rejected' && !editing) {
        const when = formatRequestTime(request.decidedAt || request.requestedAt);
        return (
            <div
                data-auth-request-status="rejected"
                className="mt-4 rounded-2xl border border-rose-200 bg-rose-50/80 px-3 py-3.5 text-left"
            >
                <div className="flex justify-center">
                    <RequestBadge status="rejected" />
                </div>
                <p
                    data-auth-request-message
                    className="mt-2.5 text-center text-sm font-bold leading-relaxed text-slate-700"
                >
                    승인 요청이 거절됐어요. 내용을 고쳐 다시 요청할 수 있어요.
                </p>
                {when && (
                    <p className="mt-1.5 text-center text-[11px] text-slate-500">{when} 처리</p>
                )}
                <button
                    type="button"
                    data-auth-request-retry
                    onClick={() => {
                        setError('');
                        setEditing(true);
                    }}
                    className="mt-3 w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#1E3552] hover:bg-[#152840] text-white py-3 text-sm font-bold transition-colors active:scale-[0.99]"
                >
                    <Send size={15} strokeWidth={2} /> 다시 승인 요청하기
                </button>
                <button
                    type="button"
                    data-auth-request-refresh
                    onClick={() => auth && auth.refresh()}
                    className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-50 transition-colors active:scale-[0.99]"
                >
                    <RefreshCw size={13} strokeWidth={2} /> 상태 다시 확인
                </button>
            </div>
        );
    }

    // ③ 요청 전(또는 메모 고치기) — 닉네임 미리 채움 + 한 줄 메모(선택) + [사용 승인 요청하기]
    return (
        <div
            data-auth-request-form
            className="mt-4 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-left"
        >
            <p className="text-[12px] font-bold text-slate-600">관리자에게 사용 승인을 요청해요</p>
            <label className="mt-2 block text-[11px] font-bold text-slate-500">
                이름 (닉네임)
                <input
                    type="text"
                    data-auth-request-nickname
                    aria-label="이름 (닉네임)"
                    autoComplete="name"
                    placeholder="예: 홍길동"
                    value={nickname}
                    onChange={(e) => {
                        setNickname(e.target.value);
                        if (error) setError('');
                    }}
                    className="mt-1 block w-full text-sm font-medium"
                />
            </label>
            <label className="mt-2 block text-[11px] font-bold text-slate-500">
                한 줄 메모 <span className="font-normal text-slate-400">(선택)</span>
                <input
                    type="text"
                    data-auth-request-note
                    aria-label="한 줄 메모 (선택)"
                    autoComplete="off"
                    placeholder='예: "홍길동 제자"'
                    value={note}
                    onChange={(e) => {
                        setNote(e.target.value);
                        if (error) setError('');
                    }}
                    onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        e.preventDefault();
                        if (!e.nativeEvent.isComposing) handleSubmit();
                    }}
                    className="mt-1 block w-full text-sm font-medium"
                />
            </label>
            <button
                type="button"
                data-auth-request-submit
                onClick={handleSubmit}
                disabled={busy}
                className="mt-3 w-full flex items-center justify-center gap-2 rounded-2xl bg-[#1E3552] hover:bg-[#152840] text-white text-base font-bold py-3.5 px-4 shadow-lg shadow-[#1E3552]/25 transition-colors active:scale-[0.99] disabled:opacity-60"
            >
                {busy ? <Loader2 size={17} className="animate-spin" /> : <Send size={16} strokeWidth={2.1} />}
                {busy
                    ? '요청을 보내는 중…'
                    : reqStatus === 'rejected' || editing
                      ? '다시 승인 요청하기'
                      : '사용 승인 요청하기'}
            </button>
            {error && (
                <p
                    role="alert"
                    data-auth-request-error
                    className="mt-2.5 flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-left text-[11px] font-medium text-red-600"
                >
                    <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                    <span className="break-words">{error}</span>
                </p>
            )}
            {editing && request && (
                <button
                    type="button"
                    data-auth-request-cancel
                    onClick={() => setEditing(false)}
                    className="mt-2 w-full text-[11px] font-semibold text-slate-400 hover:text-slate-500"
                >
                    닫기
                </button>
            )}
            <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                버튼을 누르면 관리자의 「승인 대기」 목록에 바로 올라가요. 카카오 회원번호는 저절로
                전달돼요.
            </p>
        </div>
    );
};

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
                    처음 오셨다면 카카오로 시작한 뒤 [사용 승인 요청하기]를 눌러 주세요.
                </p>
            </Card>
        );
    }

    // 로그인은 됐지만 허용 목록에 없는 계정 —
    // [사용 승인 요청하기] 한 번으로 승인 대기 목록에 올리고, 비상용 회원번호 복사 칸은 접어 둔다.
    if (status === 'blocked') {
        const requestReady = !auth || auth.requestReady !== false;
        return (
            <Card status="blocked">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-500">
                    <AlertCircle size={26} strokeWidth={1.9} />
                </div>
                <CardTitle>아직 허용되지 않은 계정이에요</CardTitle>
                <p className="mt-1.5 text-sm text-slate-500 leading-relaxed">
                    {auth && auth.nickname ? `${auth.nickname} 님, ` : ''}
                    관리자에게 사용 승인을 요청해 주세요.
                </p>

                <AccessRequestSection auth={auth} />

                <details
                    data-kakao-id-fallback
                    open={requestReady ? undefined : true}
                    className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-left"
                >
                    <summary className="cursor-pointer select-none text-[11px] font-bold text-slate-500">
                        내 카카오 회원번호 · 수동 등록용 (비상시에만)
                    </summary>
                    <div className="mt-2">
                        <KakaoIdBox
                            size="compact"
                            kakaoId={auth && auth.kakaoId}
                            nickname={auth && auth.nickname}
                        />
                    </div>
                    <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-400">
                        자동 승인 요청이 안 될 때만 위 번호를 복사해 관리자에게 직접 전달해 주세요.
                    </p>
                </details>

                <div className="mt-4">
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
