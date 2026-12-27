// 전수노트 · 설정 화면의 「접근 잠금 · 허용 계정」 영역
//
// · 잠금 상태(켜짐 / 준비 중)와 지금 로그인한 카카오 계정을 보여 준다.
// · 아직 잠금을 켜기 전에도 [카카오 로그인으로 테스트]로 로그인·허용 여부를 미리 확인할 수 있다.
// · 열쇠는 이메일이 아니라 카카오 회원번호(숫자)다 —
//     · 허용되지 않은 계정에도 「내 카카오 회원번호」와 [복사] 를 늘 보여 준다.
//       (허용 계정 표가 아직 없는 table-missing 상태에서도 회원번호는 그대로 보인다)
//     · 허용된 계정으로 로그인했으면, 허용 목록(hanjayee_allowed_users)에 가족·전수자의
//       카카오 회원번호를 여기서 바로 추가·삭제한다.
//     · 지금 로그인한 계정은 실수로 지울 수 없게 보호되고, 마지막 남은 한 명은 SQL 트리거가 막는다.
// · 잠금 스위치 자체는 Vercel 환경변수 VITE_REQUIRE_AUTH=true — 화면에서는 바꾸지 않는다.

import { useCallback, useEffect, useState } from 'react';
import {
    AlertCircle,
    Check,
    ChevronDown,
    Clock,
    Info,
    Loader2,
    Lock,
    LockOpen,
    LogOut,
    Plus,
    Trash2,
    X,
} from 'lucide-react';
import {
    ACCESS_REQUEST_SQL_HINT,
    AUTH_REQUIRED,
    addAllowedUser,
    approveAccessRequest,
    listAccessRequests,
    listAllowedUsers,
    parseKakaoIdInput,
    rejectAccessRequest,
    removeAllowedUser,
} from '../utils/authAccess';
import {
    approvalNotice,
    formatRequestTime,
    isPendingAccessRequest,
    rejectionNotice,
    suggestApprovalLabel,
} from '../utils/accessRequestHelpers';
import KakaoIdBox from './KakaoIdBox';

const AuthAccessPanel = ({ auth }) => {
    const [open, setOpen] = useState(false);

    const [users, setUsers] = useState([]);
    const [tableReady, setTableReady] = useState(true);
    const [listLoaded, setListLoaded] = useState(false);
    const [listError, setListError] = useState('');

    const [newKakaoId, setNewKakaoId] = useState('');
    const [newLabel, setNewLabel] = useState('');
    const [adding, setAdding] = useState(false);
    const [removingId, setRemovingId] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [signingOut, setSigningOut] = useState(false);

    // 1클릭 가입 승인 요청 — 승인 대기 목록(관리자만 읽음)
    const [requests, setRequests] = useState([]);
    const [requestsReady, setRequestsReady] = useState(true);
    const [requestsLoaded, setRequestsLoaded] = useState(false);
    const [requestsError, setRequestsError] = useState('');
    const [approvingId, setApprovingId] = useState('');
    const [rejectingId, setRejectingId] = useState('');

    const status = (auth && auth.status) || 'loading';
    const signedIn = !!(auth && auth.signedIn);
    const allowed = !!(auth && auth.allowed);
    const currentKakaoId = (auth && auth.kakaoId) || '';
    const currentNickname = (auth && auth.nickname) || '';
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

    // 승인 대기 목록을 서버에서 다시 읽는다
    const loadRequests = useCallback(async () => {
        const result = await listAccessRequests();
        setRequests(result.requests || []);
        setRequestsReady(result.featureReady !== false);
        setRequestsError(result.error || '');
        setRequestsLoaded(true);
    }, []);

    // 펼쳤을 때(또는 로그인·허용 상태가 바뀔 때) 허용 목록·승인 대기 목록을 불러온다
    useEffect(() => {
        if (!open || !signedIn) return undefined;
        let cancelled = false;
        Promise.all([listAllowedUsers(), listAccessRequests()]).then(([usersResult, requestsResult]) => {
            if (cancelled) return;
            setUsers(usersResult.users || []);
            setTableReady(usersResult.tableReady !== false);
            setListError(usersResult.error || '');
            setListLoaded(true);
            setRequests(requestsResult.requests || []);
            setRequestsReady(requestsResult.featureReady !== false);
            setRequestsError(requestsResult.error || '');
            setRequestsLoaded(true);
        });
        return () => {
            cancelled = true;
        };
    }, [open, signedIn, status, currentKakaoId]);

    const pendingRequests = requests.filter(isPendingAccessRequest);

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

    // 입력 칸에는 친 그대로(공백·하이픈·전각 숫자 포함)를 그대로 둔다 — 숫자만 몰래 지우면
    // 사용자는 "넣었는데 안 들어간다"고 느끼고 빈 칸 때문에 '입력해 주세요' 안내만 보게 된다.
    // 정규화·검증은 [허용 목록 추가]를 누를 때 parseKakaoIdInput 이 한 번에 한다.
    const handleNewKakaoIdChange = (e) => {
        setNewKakaoId(e.target.value);
        if (error) setError('');
        if (notice) setNotice('');
    };

    const handleAdd = async () => {
        if (adding) return;
        setNotice('');
        setError('');
        const parsed = parseKakaoIdInput(newKakaoId);
        if (parsed.error) {
            setError(parsed.error);
            return;
        }
        const kakaoId = parsed.kakaoId;
        setAdding(true);
        const result = await addAllowedUser(kakaoId, newLabel);
        setAdding(false);
        if (!result.ok) {
            if (result.tableReady === false) setTableReady(false);
            setError(result.error || '허용 계정을 추가하지 못했어요.');
            return;
        }
        setNewKakaoId('');
        setNewLabel('');
        setNotice(
            result.user.label
                ? `‘${result.user.kakaoId}’ (${result.user.label}) 을 허용 목록에 추가했어요. 이제 그 카카오 계정으로 로그인하면 들어올 수 있어요.`
                : `‘${result.user.kakaoId}’ 을 허용 목록에 추가했어요. 이제 그 카카오 계정으로 로그인하면 들어올 수 있어요.`
        );
        loadUsers();
    };

    const handleRemove = async (kakaoId) => {
        if (removingId) return;
        setNotice('');
        setError('');
        setRemovingId(kakaoId);
        const result = await removeAllowedUser(kakaoId);
        setRemovingId('');
        if (!result.ok) {
            setError(result.error || '허용 계정을 삭제하지 못했어요.');
            return;
        }
        setNotice(`‘${kakaoId}’ 을 허용 목록에서 삭제했어요.`);
        loadUsers();
    };

    // 1클릭 승인 — 허용 목록에 넣고 요청을 approved 로 바꾼다 (이름 기본값: 메모 → 닉네임 → 회원번호)
    const handleApprove = async (request) => {
        if (approvingId || rejectingId) return;
        const kakaoId = request.kakaoId;
        setNotice('');
        setError('');
        setApprovingId(kakaoId);
        const suggested = suggestApprovalLabel(request);
        const result = await approveAccessRequest(kakaoId, suggested);
        setApprovingId('');
        if (!result.ok) {
            if (result.featureReady === false) setRequestsReady(false);
            setError(result.error || '승인하지 못했어요.');
            return;
        }
        const approvedLabel = result.label || suggested;
        // 화면을 바로 바꾸고, 서버 기준으로 다시 불러와 맞춘다
        setRequests((prev) =>
            prev.map((item) =>
                item.kakaoId === result.kakaoId
                    ? { ...item, status: 'approved', decidedAt: new Date().toISOString() }
                    : item
            )
        );
        setNotice(approvalNotice(result.kakaoId, approvedLabel));
        loadUsers();
        loadRequests();
    };

    // 1클릭 거절 — 허용 목록에 넣지 않고 요청을 rejected 로 바꾼다
    const handleReject = async (request) => {
        if (approvingId || rejectingId) return;
        const kakaoId = request.kakaoId;
        setNotice('');
        setError('');
        setRejectingId(kakaoId);
        const result = await rejectAccessRequest(kakaoId);
        setRejectingId('');
        if (!result.ok) {
            if (result.featureReady === false) setRequestsReady(false);
            setError(result.error || '거절하지 못했어요.');
            return;
        }
        setRequests((prev) =>
            prev.map((item) =>
                item.kakaoId === result.kakaoId
                    ? { ...item, status: 'rejected', decidedAt: new Date().toISOString() }
                    : item
            )
        );
        setNotice(rejectionNotice(request));
        loadRequests();
    };

    const handleSignInErrorFromAuth = (auth && auth.error) || '';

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
                    {open && requestsReady && requestsLoaded && pendingRequests.length > 0 && (
                        <span
                            data-auth-pending-badge
                            className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700"
                        >
                            대기 {pendingRequests.length}명
                        </span>
                    )}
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
                    <div data-auth-account className="space-y-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <p className="text-[10px] font-bold text-slate-400">로그인한 카카오 계정</p>
                                <p
                                    data-auth-nickname
                                    className="truncate text-xs font-semibold text-slate-700"
                                    title={currentNickname}
                                >
                                    {currentNickname || '(닉네임 없음)'}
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
                        <KakaoIdBox size="compact" kakaoId={currentKakaoId} />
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

                        {signedIn && status === 'no-id' && (
                            <p className="flex items-start gap-1.5 rounded-xl border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-700">
                                <Info size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>
                                    카카오 회원번호를 확인할 수 없어요. 카카오 계정으로 다시 로그인해 주세요.
                                </span>
                            </p>
                        )}

                        {signedIn && status === 'error' && (
                            <p
                                role="alert"
                                className="flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                            >
                                <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>{handleSignInErrorFromAuth || '허용 여부를 확인하지 못했어요.'}</span>
                            </p>
                        )}

                        {signedIn && status === 'table-missing' && (
                            <p className="flex items-start gap-1.5 rounded-xl border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-700">
                                <Info size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>
                                    허용 계정 표가 아직 없어요. Supabase SQL Editor 에서
                                    supabase/kakao_auth_allowlist.sql 을 실행해 주세요. 위 「내 카카오
                                    회원번호」는 지금 복사해 둘 수 있어요.
                                </span>
                            </p>
                        )}

                        {signedIn && status === 'blocked' && (
                            <p
                                data-auth-guidance
                                className="flex items-start gap-1.5 rounded-xl border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-700"
                            >
                                <Info size={13} strokeWidth={2} className="mt-px shrink-0" />
                                <span>
                                    아직 허용 목록에 등록되지 않은 계정이에요. 로그인 화면에서 [사용 승인
                                    요청하기]를 누르면 관리자 승인 대기 목록에 올라가고, 관리자가 [승인]을
                                    누르면 바로 들어올 수 있어요. 자동 요청이 안 될 때만 아래 「내 카카오
                                    회원번호」를 관리자에게 전달해 주세요.
                                </span>
                            </p>
                        )}

                        {canManage && (
                            <>
                                {/* 1클릭 가입 승인 — 승인 대기 목록 (허용된 계정 바로 위) */}
                                <div data-access-requests className="space-y-1.5 rounded-xl border border-amber-200/70 bg-amber-50/40 p-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                                            <Clock size={13} strokeWidth={2} className="text-amber-600" />
                                            승인 대기
                                        </span>
                                        <span
                                            data-access-pending-count
                                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                                pendingRequests.length > 0
                                                    ? 'bg-amber-500 text-white'
                                                    : 'bg-slate-100 text-slate-500'
                                            }`}
                                        >
                                            대기 {pendingRequests.length}명
                                        </span>
                                    </div>

                                    {!requestsReady ? (
                                        <p
                                            data-access-requests-unavailable
                                            className="flex items-start gap-1.5 rounded-xl border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-700"
                                        >
                                            <Info size={13} strokeWidth={2} className="mt-px shrink-0" />
                                            <span className="break-words">
                                                승인 대기 표가 아직 없어요. Supabase SQL Editor 에서{' '}
                                                <span className="font-mono font-semibold">
                                                    {ACCESS_REQUEST_SQL_HINT}
                                                </span>{' '}
                                                을 실행해 주세요.
                                            </span>
                                        </p>
                                    ) : !requestsLoaded && requests.length === 0 ? (
                                        <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                                            <Loader2 size={12} className="animate-spin" /> 승인 대기
                                            목록을 불러오는 중…
                                        </p>
                                    ) : requestsError ? (
                                        <div
                                            role="alert"
                                            className="flex items-start gap-1.5 rounded-xl border border-red-100 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-600"
                                        >
                                            <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                                            <span className="flex-1">{requestsError}</span>
                                            <button
                                                type="button"
                                                onClick={() => loadRequests()}
                                                className="shrink-0 rounded-lg border border-red-100 bg-white px-2 py-0.5 text-[10px] font-bold text-red-500 hover:bg-red-50"
                                            >
                                                다시 불러오기
                                            </button>
                                        </div>
                                    ) : pendingRequests.length === 0 ? (
                                        <p data-access-requests-empty className="text-[11px] text-slate-400">
                                            대기 중인 승인 요청이 없어요.
                                        </p>
                                    ) : (
                                        <ul data-access-request-list className="space-y-1.5">
                                            {pendingRequests.map((request) => {
                                                const busyRow =
                                                    approvingId === request.kakaoId ||
                                                    rejectingId === request.kakaoId;
                                                return (
                                                    <li
                                                        key={request.kakaoId}
                                                        data-access-request-item={request.kakaoId}
                                                        className="space-y-1.5 rounded-xl border border-amber-200 bg-white px-2.5 py-2"
                                                    >
                                                        <div className="min-w-0">
                                                            <p
                                                                data-access-request-name
                                                                className="truncate text-xs font-bold text-slate-700"
                                                                title={request.nickname}
                                                            >
                                                                {request.nickname || '(닉네임 없음)'}
                                                            </p>
                                                            {request.note && (
                                                                <p
                                                                    data-access-request-note
                                                                    className="mt-0.5 break-words text-[11px] font-medium text-slate-600"
                                                                >
                                                                    {request.note}
                                                                </p>
                                                            )}
                                                            <p
                                                                data-access-request-kakao
                                                                className="mt-0.5 break-all font-mono text-[11px] font-semibold text-slate-500 tabular-nums"
                                                            >
                                                                {request.kakaoId}
                                                            </p>
                                                            <p
                                                                data-access-request-time
                                                                className="mt-0.5 text-[10px] text-slate-400"
                                                            >
                                                                {formatRequestTime(request.requestedAt) ||
                                                                    '방금 전'}
                                                            </p>
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <button
                                                                type="button"
                                                                data-access-approve={request.kakaoId}
                                                                aria-label={`${request.nickname || request.kakaoId} 승인`}
                                                                onClick={() => handleApprove(request)}
                                                                disabled={busyRow}
                                                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold py-1.5 transition-colors active:scale-[0.99] disabled:opacity-60"
                                                            >
                                                                {approvingId === request.kakaoId ? (
                                                                    <Loader2 size={12} className="animate-spin" />
                                                                ) : (
                                                                    <Check size={12} strokeWidth={2.6} />
                                                                )}
                                                                승인
                                                            </button>
                                                            <button
                                                                type="button"
                                                                data-access-reject={request.kakaoId}
                                                                aria-label={`${request.nickname || request.kakaoId} 거절`}
                                                                onClick={() => handleReject(request)}
                                                                disabled={busyRow}
                                                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-red-50 hover:text-red-500 text-[11px] font-bold py-1.5 transition-colors active:scale-[0.99] disabled:opacity-60"
                                                            >
                                                                {rejectingId === request.kakaoId ? (
                                                                    <Loader2 size={12} className="animate-spin" />
                                                                ) : (
                                                                    <X size={12} strokeWidth={2.4} />
                                                                )}
                                                                거절
                                                            </button>
                                                        </div>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </div>

                                <div className="border-t border-slate-200/70" />

                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-600">
                                        허용 계정{' '}
                                        <span className="font-normal text-slate-400">(카카오 회원번호)</span>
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
                                            const isSelf = user.kakaoId === currentKakaoId;
                                            return (
                                                <li
                                                    key={user.kakaoId}
                                                    data-allowed-item={user.kakaoId}
                                                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="break-all font-mono text-xs font-semibold text-slate-700 tabular-nums">
                                                            {user.kakaoId}
                                                        </p>
                                                        <p className="text-[10px] text-slate-400">
                                                            {[
                                                                isSelf ? '지금 로그인한 계정' : '',
                                                                user.label || '',
                                                            ]
                                                                .filter(Boolean)
                                                                .join(' · ') || '메모 없음'}
                                                        </p>
                                                    </div>
                                                    {isSelf ? (
                                                        <span
                                                            data-allowed-locked
                                                            title="지금 로그인한 계정은 지울 수 없어요"
                                                            className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-400"
                                                        >
                                                            보호됨
                                                        </span>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            data-allowed-remove={user.kakaoId}
                                                            aria-label={`${user.kakaoId} 삭제`}
                                                            onClick={() => handleRemove(user.kakaoId)}
                                                            disabled={removingId === user.kakaoId}
                                                            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-500 transition-colors disabled:opacity-50"
                                                        >
                                                            {removingId === user.kakaoId ? (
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

                                <div className="space-y-1.5 border-t border-slate-200/70 pt-2">
                                    <p className="text-[11px] font-bold text-slate-500">
                                        직접 추가{' '}
                                        <span className="font-normal text-slate-400">
                                            (승인 요청 없이 회원번호를 아는 경우 · 비상용)
                                        </span>
                                    </p>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="off"
                                        autoCapitalize="off"
                                        autoCorrect="off"
                                        spellCheck={false}
                                        data-allowed-add-kakao-id
                                        aria-label="추가할 카카오 회원번호 (숫자)"
                                        placeholder="카카오 회원번호 (숫자, 예: 1234567890)"
                                        value={newKakaoId}
                                        onChange={handleNewKakaoIdChange}
                                        onKeyDown={(e) => {
                                            if (e.key !== 'Enter') return;
                                            e.preventDefault();
                                            if (!e.nativeEvent.isComposing) handleAdd();
                                        }}
                                        className="block w-full font-mono text-xs font-medium !py-2 !px-2.5 tabular-nums"
                                    />
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="text"
                                            data-allowed-add-label
                                            aria-label="메모 (예: 한자이 어머님, 김재락 전승교육사)"
                                            placeholder="메모 (예: 한자이 어머님, 김재락 전승교육사)"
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
                                            허용 목록 추가
                                        </button>
                                    </div>
                                </div>

                                <p className="text-[11px] leading-relaxed text-slate-400">
                                    앱을 쓸 분이 카카오로 로그인하면 화면에 뜨는 「내 카카오 회원번호」(숫자)를
                                    그대로 넣어 주세요. 공백·하이픈이 섞여 있어도 숫자만 골라서 추가해요.
                                    추가한 카카오 계정으로 로그인할 수 있게 돼요. 지금 로그인한 계정은 실수로
                                    지워지지 않게 보호돼요.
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
