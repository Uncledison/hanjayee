// 한자이 강습일지 · 설정 화면의 「접근 잠금 · 허용 계정」 영역
//
// · 잠금 상태(켜짐 / 준비 중)와 지금 로그인한 카카오 계정을 보여 준다.
// · 아직 잠금을 켜기 전에도 [카카오 로그인으로 테스트]로 로그인·허용 여부를 미리 확인할 수 있다.
// · 허용된 계정으로 로그인했으면, 허용 목록(hanjayee_allowed_users)에 엄마·강사 이메일을
//   여기서 바로 추가·삭제한다. (관리자 sunrakkim@gmail.com 과 지금 로그인한 계정은 지울 수 없다)
// · 잠금 스위치 자체는 Vercel 환경변수 VITE_REQUIRE_AUTH=true — 화면에서는 바꾸지 않는다.

import { useCallback, useEffect, useState } from 'react';
import {
    AlertCircle,
    Check,
    ChevronDown,
    Info,
    Loader2,
    Lock,
    LockOpen,
    LogOut,
    Plus,
    Trash2,
} from 'lucide-react';
import {
    AUTH_REQUIRED,
    SUPER_ADMIN_EMAIL,
    addAllowedUser,
    listAllowedUsers,
    normalizeEmail,
    removeAllowedUser,
} from '../utils/authAccess';

const AuthAccessPanel = ({ auth }) => {
    const [open, setOpen] = useState(false);

    const [users, setUsers] = useState([]);
    const [tableReady, setTableReady] = useState(true);
    const [listLoaded, setListLoaded] = useState(false);
    const [listError, setListError] = useState('');

    const [newEmail, setNewEmail] = useState('');
    const [newLabel, setNewLabel] = useState('');
    const [adding, setAdding] = useState(false);
    const [removingEmail, setRemovingEmail] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [signingOut, setSigningOut] = useState(false);

    const status = (auth && auth.status) || 'loading';
    const signedIn = !!(auth && auth.signedIn);
    const allowed = !!(auth && auth.allowed);
    const currentEmail = (auth && auth.email) || '';
    const authLoading = status === 'loading';
    const signInBusy = !!(auth && auth.signInBusy);
    const signInMessage = (auth && (auth.signInError || auth.urlError)) || '';
    const canManage = signedIn && allowed && tableReady;

    // 목록을 서버에서 다시 읽어 상태에 반영한다 (이벤트 처리에서만 직접 부른다)
    const loadUsers = useCallback(async () => {
        const result = await listAllowedUsers();
        setUsers(result.users || []);
        setTableReady(result.tableReady !== false);
        setListError(result.error || '');
        setListLoaded(true);
    }, []);

    // 펼쳤을 때(또는 로그인·허용 상태가 바뀔 때) 허용 목록을 불러온다
    useEffect(() => {
        if (!open || !signedIn) return undefined;
        let cancelled = false;
        listAllowedUsers().then((result) => {
            if (cancelled) return;
            setUsers(result.users || []);
            setTableReady(result.tableReady !== false);
            setListError(result.error || '');
            setListLoaded(true);
        });
        return () => {
            cancelled = true;
        };
    }, [open, signedIn, status, currentEmail]);

    const handleSignIn = () => {
        if (!auth || signInBusy) return;
        auth.signIn();
    };

    const handleSignOut = async () => {
        if (!auth || signingOut) return;
        setSigningOut(true);
        setNotice('');
        setError('');
        await auth.signOut();
        setUsers([]);
        setListLoaded(false);
        setSigningOut(false);
    };

    const handleAdd = async () => {
        if (adding) return;
        setNotice('');
        setError('');
        const email = normalizeEmail(newEmail);
        if (!email) {
            setError('이메일을 입력해 주세요.');
            return;
        }
        setAdding(true);
        const result = await addAllowedUser(email, newLabel);
        setAdding(false);
        if (!result.ok) {
            if (result.tableReady === false) setTableReady(false);
            setError(result.error || '허용 계정을 추가하지 못했어요.');
            return;
        }
        setNewEmail('');
        setNewLabel('');
        setNotice(`‘${result.user.email}’ 을 허용 목록에 추가했어요.`);
        loadUsers();
    };

    const handleRemove = async (email) => {
        if (removingEmail) return;
        setNotice('');
        setError('');
        setRemovingEmail(email);
        const result = await removeAllowedUser(email);
        setRemovingEmail('');
        if (!result.ok) {
            setError(result.error || '허용 계정을 삭제하지 못했어요.');
            return;
        }
        setNotice(`‘${email}’ 을 허용 목록에서 삭제했어요.`);
        loadUsers();
    };

    return (
        <section data-auth-section className="rounded-2xl border border-slate-200 bg-slate-50/70">
            {/* 머리글 — 접어 두어도 잠금 상태는 보인다 */}
            <button
                type="button"
                data-auth-toggle
                aria-expanded={open}
                aria-controls="auth-access-panel"
                onClick={() => setOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
            >
                <span className="flex items-center gap-2">
                    {AUTH_REQUIRED ? (
                        <Lock size={15} className="text-emerald-600" strokeWidth={1.9} />
                    ) : (
                        <LockOpen size={15} className="text-slate-400" strokeWidth={1.8} />
                    )}
                    <span className="text-xs font-bold text-slate-600">접근 잠금 · 허용 계정</span>
                </span>
                <span className="flex items-center gap-1.5">
                    <span
                        data-auth-status
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            AUTH_REQUIRED ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                    >
                        {AUTH_REQUIRED ? '잠금 켜짐' : '준비 중(꺼짐)'}
                    </span>
                    <ChevronDown
                        size={16}
                        className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
                    />
                </span>
            </button>

            {/* 접어 두어도 보이는 요약 — 잠금 상태 한 줄 + 계정 줄 */}
            <div className="px-3 pb-3 space-y-2">
                <p data-auth-mode-text className="text-[11px] leading-relaxed text-slate-400">
                    {AUTH_REQUIRED
                        ? '잠금 켜짐 — 허용된 카카오 계정만 이 앱을 쓸 수 있어요.'
                        : '로그인 잠금: 꺼짐 — Kakao 연결 및 SQL 실행 후 활성화'}
                </p>

                {authLoading ? (
                    <p data-auth-account className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                        <Loader2 size={12} className="animate-spin" /> 계정 확인 중…
                    </p>
                ) : signedIn ? (
                    <div
                        data-auth-account
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                    >
                        <div className="min-w-0">
                            <p className="text-[10px] font-bold text-slate-400">로그인한 카카오 계정</p>
                            <p
                                data-auth-email
                                className="truncate text-xs font-semibold text-slate-700"
                                title={currentEmail}
                            >
                                {currentEmail || '(이메일 없음)'}
                            </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                            <span
                                data-auth-allowed-badge
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    allowed ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                                }`}
                            >
                                {allowed ? '허용됨' : '허용 안 됨'}
                            </span>
                            <button
                                type="button"
                                data-auth-signout
                                onClick={handleSignOut}
                                disabled={signingOut}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-500 hover:bg-slate-50 transition-colors disabled:opacity-60"
                            >
                                {signingOut ? (
                                    <Loader2 size={11} className="animate-spin" />
                                ) : (
                                    <LogOut size={11} strokeWidth={2} />
                                )}
                                로그아웃
                            </button>
                        </div>
                    </div>
                ) : (
                    <div data-auth-account className="space-y-1.5">
                        <button
                            type="button"
                            data-auth-signin
                            onClick={handleSignIn}
                            disabled={signInBusy}
                            className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#FEE500] hover:bg-[#F6DC00] text-[#191919] text-xs font-bold py-2.5 transition-colors active:scale-[0.99] disabled:opacity-60"
                        >
                            {signInBusy && <Loader2 size={13} className="animate-spin" />}
                            {signInBusy ? '카카오로 이동하는 중…' : '카카오 로그인으로 테스트'}
                        </button>
                        {signInMessage && (
                            <p
                                role="alert"
                                data-auth-error
                                className="flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                            >
                                <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>{signInMessage}</span>
                            </p>
                        )}
                    </div>
                )}

                {/* 펼친 본문 — 허용 계정 관리 */}
                {open && (
                    <div id="auth-access-panel" className="pt-2 border-t border-slate-200/70 space-y-2.5">
                        {!signedIn && (
                            <p className="text-[11px] leading-relaxed text-slate-400">
                                카카오로 로그인하면 허용 여부를 확인하고, 허용된 계정이면 여기서 허용 계정을
                                추가·삭제할 수 있어요. 지금은 잠금이 꺼져 있어 로그인 없이도 앱을 그대로 쓸 수
                                있어요.
                            </p>
                        )}

                        {signedIn && status === 'no-email' && (
                            <p className="flex items-start gap-1.5 rounded-xl border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-700">
                                <Info size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>
                                    카카오에서 이메일이 오지 않아 허용 여부를 확인할 수 없어요. 카카오 로그인
                                    화면에서 ‘카카오계정(이메일)’ 제공에 동의해 주세요.
                                </span>
                            </p>
                        )}

                        {signedIn && status === 'error' && (
                            <p
                                role="alert"
                                className="flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                            >
                                <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>{auth && auth.error ? auth.error : '허용 여부를 확인하지 못했어요.'}</span>
                            </p>
                        )}

                        {signedIn && status !== 'no-email' && status !== 'error' && !allowed && (
                            <p className="flex items-start gap-1.5 rounded-xl border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-700">
                                <Info size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>
                                    이 계정은 아직 허용 목록에 없어요. 허용된 계정으로 로그인해야 계정을 추가·삭제할
                                    수 있어요.
                                </span>
                            </p>
                        )}

                        {allowed && !tableReady && (
                            <p className="flex items-start gap-1.5 rounded-xl border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-700">
                                <Info size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>
                                    허용 계정 표가 아직 없어요. Supabase SQL Editor 에서
                                    supabase/kakao_auth_allowlist.sql 을 실행해 주세요.
                                </span>
                            </p>
                        )}

                        {canManage && (
                            <>
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-600">
                                        허용 계정{' '}
                                        <span className="font-normal text-slate-400">(카카오 이메일)</span>
                                    </span>
                                    <span
                                        data-allowed-count
                                        className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full"
                                    >
                                        {users.length}개
                                    </span>
                                </div>

                                {!listLoaded && users.length === 0 ? (
                                    <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                                        <Loader2 size={12} className="animate-spin" /> 허용 목록을 불러오는 중…
                                    </p>
                                ) : listError ? (
                                    <div
                                        role="alert"
                                        className="flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                                    >
                                        <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                        <span className="flex-1">{listError}</span>
                                        <button
                                            type="button"
                                            onClick={() => loadUsers()}
                                            className="shrink-0 rounded-lg border border-red-100 bg-white px-2 py-0.5 text-[10px] font-bold text-red-500 hover:bg-red-50"
                                        >
                                            다시 불러오기
                                        </button>
                                    </div>
                                ) : users.length === 0 ? (
                                    <p data-allowed-empty className="text-[11px] text-slate-400">
                                        아직 허용 계정이 없어요.
                                    </p>
                                ) : (
                                    <ul data-allowed-list className="space-y-1.5">
                                        {users.map((user) => {
                                            const isAdmin = user.email === SUPER_ADMIN_EMAIL;
                                            const isSelf = user.email === currentEmail;
                                            const locked = isAdmin || isSelf;
                                            return (
                                                <li
                                                    key={user.email}
                                                    data-allowed-item={user.email}
                                                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="break-all text-xs font-semibold text-slate-700">
                                                            {user.email}
                                                        </p>
                                                        <p className="text-[10px] text-slate-400">
                                                            {[
                                                                isAdmin ? '관리자' : '',
                                                                isSelf ? '지금 로그인한 계정' : '',
                                                                user.label || '',
                                                            ]
                                                                .filter(Boolean)
                                                                .join(' · ') || '이름 없음'}
                                                        </p>
                                                    </div>
                                                    {locked ? (
                                                        <span
                                                            data-allowed-locked
                                                            title={
                                                                isAdmin
                                                                    ? '관리자 계정은 지울 수 없어요'
                                                                    : '지금 로그인한 계정은 지울 수 없어요'
                                                            }
                                                            className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-400"
                                                        >
                                                            보호됨
                                                        </span>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            data-allowed-remove={user.email}
                                                            aria-label={`${user.email} 삭제`}
                                                            onClick={() => handleRemove(user.email)}
                                                            disabled={removingEmail === user.email}
                                                            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-500 transition-colors disabled:opacity-50"
                                                        >
                                                            {removingEmail === user.email ? (
                                                                <Loader2 size={14} className="animate-spin" />
                                                            ) : (
                                                                <Trash2 size={14} />
                                                            )}
                                                        </button>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}

                                <div className="space-y-1.5">
                                    <input
                                        type="email"
                                        inputMode="email"
                                        autoCapitalize="off"
                                        autoCorrect="off"
                                        spellCheck={false}
                                        data-allowed-add-email
                                        aria-label="추가할 카카오 이메일"
                                        placeholder="추가할 이메일 (예: mother@kakao.com)"
                                        value={newEmail}
                                        onChange={(e) => setNewEmail(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key !== 'Enter') return;
                                            e.preventDefault();
                                            if (!e.nativeEvent.isComposing) handleAdd();
                                        }}
                                        className="block w-full text-xs font-medium !py-2 !px-2.5"
                                    />
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="text"
                                            data-allowed-add-label
                                            aria-label="이름·메모 (선택)"
                                            placeholder="이름·메모 (선택, 예: 한자이 보유자)"
                                            value={newLabel}
                                            onChange={(e) => setNewLabel(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key !== 'Enter') return;
                                                e.preventDefault();
                                                if (!e.nativeEvent.isComposing) handleAdd();
                                            }}
                                            className="flex-1 min-w-0 text-xs font-medium !py-2 !px-2.5"
                                        />
                                        <button
                                            type="button"
                                            data-allowed-add
                                            onClick={handleAdd}
                                            disabled={adding}
                                            className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-slate-900 text-white text-xs font-bold px-3 py-2 hover:bg-slate-800 transition-colors disabled:opacity-60"
                                        >
                                            {adding ? (
                                                <Loader2 size={12} className="animate-spin" />
                                            ) : (
                                                <Plus size={12} strokeWidth={2.2} />
                                            )}
                                            추가
                                        </button>
                                    </div>
                                </div>

                                <p className="text-[11px] leading-relaxed text-slate-400">
                                    카카오 계정 이메일을 넣어 주세요. 엄마·강사처럼 이 앱을 쓸 분의 이메일을
                                    추가하면 그 계정으로 로그인할 수 있어요. 관리자 계정(sunrakkim@gmail.com)과
                                    지금 로그인한 계정은 실수로 지워지지 않게 보호돼요.
                                </p>
                            </>
                        )}

                        {error && (
                            <p
                                role="alert"
                                data-auth-panel-error
                                className="flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                            >
                                <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>{error}</span>
                            </p>
                        )}
                        {notice && (
                            <p
                                role="status"
                                data-auth-panel-notice
                                className="flex items-start gap-1.5 rounded-xl border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[11px] font-medium text-emerald-700"
                            >
                                <Check size={13} strokeWidth={2.2} className="mt-px shrink-0" />
                                <span>{notice}</span>
                            </p>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
};

export default AuthAccessPanel;
