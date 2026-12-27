// 한자이 강습일지 · 카카오 로그인 상태 + 허용 계정 확인 (화면이 함께 쓰는 훅)
//
//   status
//     'loading'       세션·허용 여부를 확인하는 중
//     'signed-out'    로그인 전
//     'allowed'       로그인됨 + 허용 목록에 있음 → 앱 사용 가능
//     'blocked'       로그인됨 + 허용 목록에 없음
//     'no-id'         로그인됨 + 카카오 회원번호를 꺼내지 못함(카카오 계정이 아닌 로그인 등)
//     'table-missing' 로그인됨 + 허용 목록 표가 아직 없음(1단계 SQL 미실행)
//     'error'         확인 중 오류(네트워크 등)
//
// · 열쇠는 이메일이 아니라 카카오 회원번호(숫자, provider_id)다.
// · AUTH_REQUIRED(VITE_REQUIRE_AUTH) 가 꺼져 있어도 이 훅은 늘 살아 있다.
//   설정 화면에서 [카카오 로그인으로 테스트]로 로그인 상태·허용 여부를 미리 확인할 수 있게.
// · 여기서 하는 확인은 화면 잠금용이다. 실제 데이터 보호는 Supabase RLS(2단계 SQL)가 한다.
// · onAuthStateChange 콜백 안에서는 supabase 쿼리를 부르지 않는다(데드락 방지).
//   세션만 바꾸고, 허용 여부 확인은 아래 effect 가 한다.
// · effect 본문에서 setState 를 바로 부르지 않는다(react-hooks/set-state-in-effect).
//   "확인 중" 상태는 verify.kakaoId 와 지금 회원번호를 비교해서 계산한다.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
    checkAllowedKakaoUser,
    cleanAuthUrl,
    extractKakaoUserId,
    getKakaoNickname,
    readAuthUrlError,
    signInWithKakao,
    signOutKakao,
} from '../utils/authAccess';

const hasAuthClient = () =>
    !!(supabase && supabase.auth && typeof supabase.auth.getSession === 'function');

// 마지막 확인 결과 (어느 회원번호의 결과인지 함께 둔다)
const EMPTY_VERIFY = { kakaoId: '', loading: false, allowed: false, tableReady: true, error: null };

export const useAuthAccess = () => {
    // session: undefined = 아직 읽기 전, null = 로그아웃, 객체 = 로그인됨
    const [session, setSession] = useState(() => (hasAuthClient() ? undefined : null));
    const [verify, setVerify] = useState(EMPTY_VERIFY);
    const [attempt, setAttempt] = useState(0); // [다시 확인]을 누를 때마다 +1
    const [signInBusy, setSignInBusy] = useState(false);
    const [signInError, setSignInError] = useState(null);
    // 카카오 동의 화면에서 취소하는 등 주소에 오류가 붙어 돌아온 경우
    const [urlError, setUrlError] = useState(() => readAuthUrlError());

    // 1) 처음 세션 읽기 + 로그인/로그아웃 변화 구독
    useEffect(() => {
        if (!hasAuthClient()) return undefined;
        const auth = supabase.auth;
        let cancelled = false;

        auth.getSession()
            .then(({ data }) => {
                if (cancelled) return;
                setSession(data && data.session ? data.session : null);
                // 주소(#access_token=…) 정리는 getSession 이 끝난 뒤에 — 그 전에 지우면 토큰을 못 읽는다
                cleanAuthUrl();
            })
            .catch(() => {
                if (!cancelled) setSession(null);
            });

        const sub = typeof auth.onAuthStateChange === 'function'
            ? auth.onAuthStateChange((_event, nextSession) => {
                  setSession(nextSession || null);
              })
            : null;

        return () => {
            cancelled = true;
            if (sub && sub.data && sub.data.subscription && typeof sub.data.subscription.unsubscribe === 'function') {
                sub.data.subscription.unsubscribe();
            }
        };
    }, []);

    // 2) 로그인한 카카오 회원번호가 허용 목록에 있는지 확인 (결과는 비동기로만 반영)
    const sessionUserId = session && session.user ? session.user.id : null;
    const sessionKakaoId = session ? extractKakaoUserId(session.user) : '';

    useEffect(() => {
        if (!sessionKakaoId) return undefined;
        let cancelled = false;

        checkAllowedKakaoUser(sessionKakaoId).then((res) => {
            if (cancelled) return;
            setVerify({
                kakaoId: sessionKakaoId,
                loading: false,
                allowed: !!res.allowed,
                tableReady: res.tableReady !== false,
                error: res.error || null,
            });
        });

        return () => {
            cancelled = true;
        };
    }, [sessionKakaoId, sessionUserId, attempt]);

    const refresh = useCallback(() => {
        setAttempt((n) => n + 1);
    }, []);

    // 카카오 로그인 시작 — 성공하면 브라우저가 카카오로 넘어간다(돌아올 때 페이지가 새로 뜬다)
    const signIn = useCallback(async () => {
        if (signInBusy) return;
        setSignInBusy(true);
        setSignInError(null);
        setUrlError(null);
        const res = await signInWithKakao();
        if (!res || !res.ok) {
            setSignInError((res && res.error) || '카카오 로그인을 시작하지 못했어요.');
            setSignInBusy(false);
        }
    }, [signInBusy]);

    const signOut = useCallback(async () => {
        await signOutKakao();
        setSignInError(null);
        setUrlError(null);
        setSession(null);
        setVerify(EMPTY_VERIFY);
    }, []);

    const sessionLoading = session === undefined;
    const signedIn = !!session;
    const user = (session && session.user) || null;
    const kakaoId = sessionKakaoId;
    const nickname = session ? getKakaoNickname(session.user) : '';

    // 지금 회원번호에 대한 확인 결과 (아직 없으면 null → 확인 중)
    const checked = sessionKakaoId && verify.kakaoId === sessionKakaoId ? verify : null;
    const tableReady = checked ? checked.tableReady !== false : true;
    const error = checked ? checked.error : null;

    let status = 'loading';
    if (sessionLoading) status = 'loading';
    else if (!signedIn) status = 'signed-out';
    else if (!kakaoId) status = 'no-id';
    else if (!checked) status = 'loading';
    else if (checked.error) status = 'error';
    else if (checked.tableReady === false) status = 'table-missing';
    else if (checked.allowed) status = 'allowed';
    else status = 'blocked';

    const loading = status === 'loading';
    const allowed = status === 'allowed';
    const missingKakaoId = status === 'no-id';

    return useMemo(
        () => ({
            status,
            loading,
            signedIn,
            user,
            kakaoId,
            nickname,
            allowed,
            tableReady,
            missingKakaoId,
            error,
            urlError,
            signInBusy,
            signInError,
            signIn,
            signOut,
            refresh,
            dismissUrlError: () => setUrlError(null),
        }),
        [
            status,
            loading,
            signedIn,
            user,
            kakaoId,
            nickname,
            allowed,
            tableReady,
            missingKakaoId,
            error,
            urlError,
            signInBusy,
            signInError,
            signIn,
            signOut,
            refresh,
        ]
    );
};
