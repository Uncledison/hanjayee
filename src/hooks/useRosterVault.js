// 한자이 명단 암호화 금고 — 화면(App)이 들고 있는 상태와 동작.
//
//   status
//     'checking'    금고 서버에 금고가 있는지 확인하는 중
//     'none'        금고 아직 없음 — 예전처럼 이 기기(localStorage)에만 저장
//     'unavailable' 금고 서버에 연결 못 함 — 그동안 이 기기에만 저장 (예전과 똑같이 동작)
//     'locked'      금고 있음, 잠김 — 복호화된 명단은 메모리에 없다
//     'unlocked'    금고 열림 — 복호화된 명단이 React 메모리에만 있고,
//                   고친 내용은 잠시 뒤 자동으로 다시 암호화해서 올린다
//
// · 비밀번호는 키를 만드는 데만 쓰고 어디에도 저장하지 않는다.
// · 파생 키(keyInfo)는 ref(메모리)에만 둔다 → 새로고침하거나 [잠그기]를 누르면 잠긴다.
// · 금고를 쓰는 동안에는 평문을 localStorage 에 쓰지 않는다(localStorage 에 남은 예전 사본은
//   금고를 만들거나 처음 열 때 지운다).

import { useCallback, useEffect, useRef, useState } from 'react';
import { clearRoster, emptyRoster, loadRoster, normalizeRoster, saveRoster } from '../utils/rosterStorage';
import {
    VaultError,
    assertVaultPassphrase,
    createVaultEnvelope,
    createVaultKeyMaterial,
    unlockVaultEnvelope,
} from '../utils/rosterVaultCrypto';
import { describeVaultError, fetchVaultRow, loadVaultMeta, saveVaultMeta, upsertVaultRow } from '../utils/rosterVault';

// 명단을 고친 뒤 이만큼 쉬었다가 암호화해서 금고에 올린다 (글자 하나마다 서버에 쓰지 않도록)
const AUTOSAVE_DELAY_MS = 1200;

/** 이 기기 localStorage 에 남아 있는 예전 평문 명단의 항목 수 (금고와 별개) */
const legacyLocalCount = () => {
    const local = loadRoster();
    return (local.members ? local.members.length : 0) + (local.changes ? local.changes.length : 0);
};

export const useRosterVault = () => {
    const [status, setStatus] = useState('checking');
    // 금고를 이미 쓰던 기기라면 평문 사본을 메모리에도 올리지 않는다
    const [roster, setRoster] = useState(() => (loadVaultMeta().hasVault ? emptyRoster() : loadRoster()));
    const [updatedAt, setUpdatedAt] = useState(null);
    const [lastSyncAt, setLastSyncAt] = useState(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [serverError, setServerError] = useState('');
    const [legacyCount, setLegacyCount] = useState(0);

    const rosterRef = useRef(roster);
    rosterRef.current = roster;
    const keyRef = useRef(null); // { key, salt, iterations } — 메모리에만
    const lastSavedRef = useRef(''); // 마지막으로 금고에 올린 명단 JSON
    const timerRef = useRef(null);
    const inflightRef = useRef(null);
    const seqRef = useRef(0);

    // --- 서버에 금고가 있는지 확인 -------------------------------------------
    const refreshServer = useCallback(async () => {
        if (keyRef.current) return; // 이미 열려 있으면 그대로 둔다
        setStatus('checking');
        setServerError('');
        try {
            const row = await fetchVaultRow();
            if (row) {
                saveVaultMeta({ hasVault: true, updatedAt: row.updatedAt });
                setUpdatedAt(row.updatedAt);
                setRoster(emptyRoster());
                setLegacyCount(legacyLocalCount());
                setStatus('locked');
            } else {
                saveVaultMeta({ hasVault: false, updatedAt: null });
                setRoster(loadRoster());
                setLegacyCount(0);
                setStatus('none');
            }
        } catch (err) {
            console.warn('[roster vault] 금고 상태 확인 실패:', err);
            setServerError(describeVaultError(err, '금고 서버에 연결하지 못했어요. 잠시 후 다시 확인해 주세요.'));
            if (loadVaultMeta().hasVault) {
                setRoster(emptyRoster());
                setLegacyCount(legacyLocalCount());
                setStatus('locked');
            } else {
                setRoster(loadRoster());
                setStatus('unavailable');
            }
        }
    }, []);

    useEffect(() => {
        refreshServer();
    }, [refreshServer]);

    // --- 금고를 안 쓰는 동안에는 예전처럼 이 기기(localStorage)에 저장 ------------
    useEffect(() => {
        if (status !== 'none' && status !== 'unavailable') return;
        saveRoster(roster);
    }, [roster, status]);

    // --- 암호화해서 금고에 올리기 ------------------------------------------------
    const persistEncrypted = useCallback(async (rosterValue, serialized) => {
        const keyInfo = keyRef.current;
        if (!keyInfo) return false;
        const seq = (seqRef.current += 1);
        setSaving(true);
        setSaveError('');
        // 앞선 저장이 아직 끝나지 않았으면 그것이 끝난 뒤에 올린다 (늦게 온 옛 저장이 새 저장을 덮지 않도록)
        const previous = inflightRef.current;
        const task = (async () => {
            if (previous) {
                try {
                    await previous;
                } catch {
                    // 앞선 저장의 실패는 그 호출이 처리한다
                }
            }
            if (seqRef.current !== seq || keyRef.current !== keyInfo) {
                if (seqRef.current === seq) setSaving(false);
                return false;
            }
            try {
                const envelope = await createVaultEnvelope(rosterValue, keyInfo);
                if (seqRef.current !== seq || keyRef.current !== keyInfo) return false;
                const row = await upsertVaultRow(envelope);
                if (seqRef.current !== seq || keyRef.current !== keyInfo) return false;
                lastSavedRef.current = serialized;
                setUpdatedAt(row.updatedAt);
                setLastSyncAt(new Date().toISOString());
                saveVaultMeta({ hasVault: true, updatedAt: row.updatedAt });
                return true;
            } catch (err) {
                console.warn('[roster vault] 금고 저장 실패:', err);
                if (seqRef.current === seq) {
                    setSaveError(describeVaultError(err, '금고에 저장하지 못했어요. 인터넷 연결을 확인해 주세요.'));
                }
                return false;
            } finally {
                if (seqRef.current === seq) setSaving(false);
            }
        })();
        inflightRef.current = task;
        try {
            return await task;
        } finally {
            if (inflightRef.current === task) inflightRef.current = null;
        }
    }, []);

    // --- 열린 상태: 명단을 고치면 잠시 뒤 자동으로 암호화해서 저장 ---------------
    useEffect(() => {
        if (status !== 'unlocked' || !keyRef.current) return undefined;
        const normalized = normalizeRoster(roster);
        const serialized = JSON.stringify(normalized);
        if (serialized === lastSavedRef.current) return undefined;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            void persistEncrypted(normalized, serialized);
        }, AUTOSAVE_DELAY_MS);
        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
            }
        };
    }, [roster, status, persistEncrypted]);

    /** 저장 실패 뒤 [다시 저장] */
    const retrySave = useCallback(() => {
        const normalized = normalizeRoster(rosterRef.current);
        return persistEncrypted(normalized, JSON.stringify(normalized));
    }, [persistEncrypted]);

    // 앱을 다른 화면으로 보내거나 숨길 때, 아직 안 올라간 변경이 있으면 미루지 않고 바로 올린다
    useEffect(() => {
        if (status !== 'unlocked') return undefined;
        const flush = () => {
            if (document.visibilityState !== 'hidden' || !keyRef.current) return;
            const normalized = normalizeRoster(rosterRef.current);
            const serialized = JSON.stringify(normalized);
            if (serialized === lastSavedRef.current) return;
            if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
            }
            void persistEncrypted(normalized, serialized);
        };
        document.addEventListener('visibilitychange', flush);
        return () => document.removeEventListener('visibilitychange', flush);
    }, [status, persistEncrypted]);

    // --- 처음 설정: 지금 명단을 암호화해서 금고로 올리기 --------------------------
    const createVault = useCallback(
        async (passphrase) => {
            if (status === 'unavailable') {
                throw new VaultError('금고 서버에 연결하지 못했어요. 잠시 후 다시 확인해 주세요.', 'VAULT_UNAVAILABLE');
            }
            if (status !== 'none') {
                throw new VaultError('금고는 처음에 한 번만 만들 수 있어요.', 'INVALID_STATE');
            }
            assertVaultPassphrase(passphrase);
            const normalized = normalizeRoster(rosterRef.current);
            const serialized = JSON.stringify(normalized);
            const keyInfo = await createVaultKeyMaterial(passphrase);
            const envelope = await createVaultEnvelope(normalized, keyInfo);
            const row = await upsertVaultRow(envelope);
            keyRef.current = keyInfo;
            lastSavedRef.current = serialized;
            clearRoster(); // 평문 사본은 이제 금고 안에만 있다 — 이 기기 localStorage 에서는 지운다
            saveVaultMeta({ hasVault: true, updatedAt: row.updatedAt });
            setUpdatedAt(row.updatedAt);
            setLastSyncAt(new Date().toISOString());
            setLegacyCount(0);
            setSaveError('');
            setServerError('');
            setStatus('unlocked');
        },
        [status]
    );

    // --- 잠김 해제: 비밀번호로 금고 열기 -----------------------------------------
    const unlock = useCallback(async (passphrase) => {
        if (typeof passphrase !== 'string' || passphrase.length === 0) {
            throw new VaultError('금고 비밀번호를 입력해 주세요.', 'PASSPHRASE_REQUIRED');
        }
        let row;
        try {
            row = await fetchVaultRow();
        } catch (err) {
            throw new VaultError(
                describeVaultError(err, '금고 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'),
                'VAULT_UNAVAILABLE'
            );
        }
        if (!row) {
            saveVaultMeta({ hasVault: false, updatedAt: null });
            setStatus('none');
            throw new VaultError(
                '아직 금고가 없어요. 먼저 「암호화해서 저장」으로 금고를 만들어 주세요.',
                'NO_VAULT'
            );
        }
        const opened = await unlockVaultEnvelope(row.envelope, passphrase);
        keyRef.current = opened.keyInfo;
        lastSavedRef.current = JSON.stringify(normalizeRoster(opened.roster));
        clearRoster(); // 이 기기에 남아 있던 예전 평문 사본은 금고 내용으로 대체한다
        saveVaultMeta({ hasVault: true, updatedAt: row.updatedAt });
        setRoster(opened.roster);
        setUpdatedAt(row.updatedAt);
        setLastSyncAt(new Date().toISOString());
        setLegacyCount(0);
        setSaveError('');
        setServerError('');
        setStatus('unlocked');
        return opened.roster;
    }, []);

    // --- 잠그기: 저장 안 된 변경이 있으면 먼저 올리고, 메모리에서 명단·키를 지운다 ---
    const lock = useCallback(async () => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        if (inflightRef.current) {
            try {
                await inflightRef.current;
            } catch {
                // 아래에서 결과(saveError)로 판단한다
            }
        }
        if (keyRef.current) {
            const normalized = normalizeRoster(rosterRef.current);
            const serialized = JSON.stringify(normalized);
            if (serialized !== lastSavedRef.current) {
                const ok = await persistEncrypted(normalized, serialized);
                if (!ok) return false;
            }
        }
        seqRef.current += 1;
        keyRef.current = null;
        lastSavedRef.current = '';
        setRoster(emptyRoster());
        setStatus('locked');
        setSaving(false);
        setSaveError('');
        setLegacyCount(legacyLocalCount());
        return true;
    }, [persistEncrypted]);

    // --- 비밀번호 변경: 새 비밀번호·새 소금으로 다시 암호화해 올린다 ----------------
    const changePassphrase = useCallback(
        async (newPassphrase) => {
            if (status !== 'unlocked' || !keyRef.current) {
                throw new VaultError('금고를 연 상태에서만 비밀번호를 바꿀 수 있어요.', 'INVALID_STATE');
            }
            assertVaultPassphrase(newPassphrase);
            if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
            }
            if (inflightRef.current) {
                try {
                    await inflightRef.current;
                } catch {
                    // 무시 — 아래에서 최신 명단으로 다시 올린다
                }
            }
            if (!keyRef.current) {
                throw new VaultError('금고가 잠겼어요. 다시 열고 시도해 주세요.', 'INVALID_STATE');
            }
            const normalized = normalizeRoster(rosterRef.current);
            const serialized = JSON.stringify(normalized);
            const nextKey = await createVaultKeyMaterial(newPassphrase);
            const envelope = await createVaultEnvelope(normalized, nextKey);
            const row = await upsertVaultRow(envelope);
            keyRef.current = nextKey;
            lastSavedRef.current = serialized;
            setUpdatedAt(row.updatedAt);
            setLastSyncAt(new Date().toISOString());
            setSaveError('');
            saveVaultMeta({ hasVault: true, updatedAt: row.updatedAt });
        },
        [status]
    );

    return {
        roster,
        setRoster,
        status,
        updatedAt,
        lastSyncAt,
        saving,
        saveError,
        serverError,
        legacyCount,
        refreshServer,
        createVault,
        unlock,
        lock,
        changePassphrase,
        retrySave,
    };
};
