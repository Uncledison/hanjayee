import { useState } from 'react';
import {
    AlertCircle,
    ArrowRight,
    Check,
    Download,
    KeyRound,
    Loader2,
    Lock,
    LockOpen,
    RefreshCw,
    ShieldCheck,
} from 'lucide-react';
import { MIN_PASSPHRASE_LENGTH, PASSPHRASE_GUIDE } from '../utils/rosterVaultCrypto';
import { exportRosterJson, loadRoster } from '../utils/rosterStorage';

const formatSyncTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
        return new Intl.DateTimeFormat('ko-KR', {
            month: 'long',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
        }).format(d);
    } catch {
        return d.toLocaleString();
    }
};

const STATUS_LABEL = {
    checking: '확인 중',
    none: '미생성',
    unavailable: '연결 안 됨',
    locked: '잠김',
    unlocked: '열림',
};

const STATUS_TONE = {
    checking: 'text-slate-500 bg-slate-100',
    none: 'text-amber-700 bg-amber-100',
    unavailable: 'text-rose-600 bg-rose-50',
    locked: 'text-slate-600 bg-slate-200',
    unlocked: 'text-emerald-700 bg-emerald-100',
};

const inputClass = 'block w-full text-sm font-medium !py-2.5 !px-3';

/**
 * 명단 암호화 금고 패널 — 설정 화면 '보유자·전수장학생 명단' 안 맨 위.
 *   미생성  : 비밀번호 + 확인 → [암호화해서 저장] (이 기기의 명단을 금고로 올림)
 *   잠김    : 비밀번호 → [금고 열기]
 *   열림    : 상태·마지막 동기화 · [잠그기] · [비밀번호 변경]
 *   연결 안 됨: [다시 확인] (그동안 명단은 이 기기에만 저장)
 */
const RosterVaultPanel = ({ vault, roster }) => {
    const {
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
    } = vault;

    const [pass, setPass] = useState('');
    const [confirm, setConfirm] = useState('');
    const [unlockPass, setUnlockPass] = useState('');
    const [newPass, setNewPass] = useState('');
    const [newConfirm, setNewConfirm] = useState('');
    const [changeOpen, setChangeOpen] = useState(false);
    const [busy, setBusy] = useState(''); // '' | 'create' | 'unlock' | 'lock' | 'change' | 'retry'
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    const lastTime = formatSyncTime(status === 'unlocked' ? lastSyncAt || updatedAt : updatedAt);
    const memberCount = roster && Array.isArray(roster.members) ? roster.members.length : 0;
    const changeCount = roster && Array.isArray(roster.changes) ? roster.changes.length : 0;
    const hasLocalData = memberCount + changeCount > 0;

    const failWith = (message) => {
        setNotice('');
        setError(message);
    };

    const handleRetry = async () => {
        if (busy) return;
        setBusy('retry');
        setError('');
        setNotice('');
        await refreshServer();
        setBusy('');
    };

    const handleCreate = async (e) => {
        e.preventDefault();
        if (busy) return;
        if (pass.trim().length < MIN_PASSPHRASE_LENGTH) {
            failWith(`금고 비밀번호는 ${MIN_PASSPHRASE_LENGTH}자 이상으로 정해 주세요.`);
            return;
        }
        if (pass !== confirm) {
            failWith('두 비밀번호 입력이 서로 달라요. 다시 확인해 주세요.');
            return;
        }
        setBusy('create');
        setError('');
        setNotice('');
        try {
            await createVault(pass);
            setPass('');
            setConfirm('');
            setNotice('금고를 만들었어요. 이제 다른 기기에서도 같은 비밀번호로 금고를 열 수 있어요.');
        } catch (err) {
            failWith((err && err.message) || '금고를 만들지 못했어요. 잠시 후 다시 시도해 주세요.');
        } finally {
            setBusy('');
        }
    };

    const handleUnlock = async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!unlockPass) {
            failWith('금고 비밀번호를 입력해 주세요.');
            return;
        }
        setBusy('unlock');
        setError('');
        setNotice('');
        try {
            const opened = await unlock(unlockPass);
            setUnlockPass('');
            setNotice(`금고를 열었어요. (구성원 ${opened.members.length}명 · 변경·신규 ${opened.changes.length}건)`);
        } catch (err) {
            failWith((err && err.message) || '금고를 열지 못했어요. 잠시 후 다시 시도해 주세요.');
        } finally {
            setBusy('');
        }
    };

    const handleLock = async () => {
        if (busy) return;
        setBusy('lock');
        setError('');
        setNotice('');
        try {
            const locked = await lock();
            if (locked) {
                setUnlockPass('');
                setChangeOpen(false);
                setNewPass('');
                setNewConfirm('');
                setNotice('금고를 잠갔어요. 메모리에서 명단을 지웠습니다.');
            } else {
                failWith('저장하지 못해 아직 잠그지 않았어요. 인터넷 연결을 확인해 주세요.');
            }
        } catch {
            failWith('잠그지 못했어요. 잠시 후 다시 시도해 주세요.');
        } finally {
            setBusy('');
        }
    };

    const handleChange = async (e) => {
        e.preventDefault();
        if (busy) return;
        if (newPass.trim().length < MIN_PASSPHRASE_LENGTH) {
            failWith(`새 비밀번호는 ${MIN_PASSPHRASE_LENGTH}자 이상으로 정해 주세요.`);
            return;
        }
        if (newPass !== newConfirm) {
            failWith('새 비밀번호 두 칸이 서로 달라요. 다시 확인해 주세요.');
            return;
        }
        setBusy('change');
        setError('');
        setNotice('');
        try {
            await changePassphrase(newPass);
            setNewPass('');
            setNewConfirm('');
            setChangeOpen(false);
            setNotice('비밀번호를 바꿨어요. 이제 새 비밀번호로만 금고를 열 수 있어요.');
        } catch (err) {
            failWith((err && err.message) || '비밀번호를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.');
        } finally {
            setBusy('');
        }
    };

    const handleRetrySave = async () => {
        if (busy) return;
        setBusy('retry');
        setError('');
        setNotice('');
        const ok = await retrySave();
        setBusy('');
        if (ok) setNotice('금고에 다시 저장했어요.');
    };

    const handleLegacyExport = () => {
        try {
            exportRosterJson(loadRoster());
            setError('');
            setNotice('이 기기에 남아 있던 예전 명단을 JSON 파일로 저장했어요.');
        } catch {
            failWith('예전 명단을 JSON 파일로 저장하지 못했어요.');
        }
    };

    return (
        <div
            data-vault-panel
            data-vault-status={status}
            className="mb-3 rounded-2xl border border-slate-200 bg-white p-3"
        >
            <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    {status === 'unlocked' ? (
                        <LockOpen size={14} strokeWidth={2} className="text-emerald-600" />
                    ) : status === 'locked' ? (
                        <Lock size={14} strokeWidth={2} className="text-slate-500" />
                    ) : (
                        <ShieldCheck size={14} strokeWidth={2} className="text-amber-600" />
                    )}
                    암호화 금고
                </span>
                <span
                    data-vault-status-label
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        STATUS_TONE[status] || STATUS_TONE.checking
                    }`}
                >
                    {STATUS_LABEL[status] || '확인 중'}
                </span>
            </div>

            {(status === 'locked' || status === 'unlocked') && (
                <p data-vault-last-sync className="text-[11px] text-slate-500 mb-2">
                    {status === 'unlocked' ? '마지막 동기화' : '마지막 저장'}
                    {lastTime ? ` : ${lastTime}` : ' : 아직 없음'}
                    {status === 'unlocked' && saving ? ' · 저장 중…' : ''}
                </p>
            )}

            {status === 'checking' && (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Loader2 size={12} className="animate-spin" /> 금고 상태를 확인하는 중이에요…
                </p>
            )}

            {status === 'unavailable' && (
                <div className="space-y-2">
                    <p className="text-[11px] leading-relaxed text-slate-600">
                        금고 서버에 연결하지 못했어요. 그동안 입력하는 명단은 이 기기에만 저장됩니다.
                    </p>
                    {serverError && (
                        <p data-vault-server-error className="text-[11px] leading-relaxed text-rose-500">
                            {serverError}
                        </p>
                    )}
                    <button
                        type="button"
                        data-vault-retry
                        onClick={handleRetry}
                        disabled={busy === 'retry'}
                        className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 py-2.5 transition-colors disabled:opacity-60"
                    >
                        <RefreshCw size={13} strokeWidth={2} className={busy === 'retry' ? 'animate-spin' : ''} />
                        {busy === 'retry' ? '확인 중…' : '다시 확인'}
                    </button>
                </div>
            )}

            {status === 'none' && (
                <form onSubmit={handleCreate} className="space-y-1.5" data-vault-create-form>
                    <p className="text-[11px] leading-relaxed text-slate-600">
                        금고 비밀번호를 정하면 명단 전체를 이 브라우저에서 암호화해서 올려요. 다른 기기에서도 같은
                        비밀번호로 열 수 있고, 서버에는 읽을 수 없는 암호문만 저장됩니다.
                    </p>
                    <p data-vault-local-summary className="text-[11px] font-semibold text-amber-700">
                        이 기기의 명단 : 구성원 {memberCount}명 · 변경·신규 {changeCount}건
                    </p>
                    <input
                        type="password"
                        data-vault-pass
                        aria-label="금고 비밀번호"
                        placeholder={`금고 비밀번호 (${MIN_PASSPHRASE_LENGTH}자 이상)`}
                        value={pass}
                        onChange={(e) => setPass(e.target.value)}
                        autoComplete="new-password"
                        className={inputClass}
                    />
                    <input
                        type="password"
                        data-vault-pass-confirm
                        aria-label="금고 비밀번호 확인"
                        placeholder="금고 비밀번호 확인 (한 번 더)"
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                        autoComplete="new-password"
                        className={inputClass}
                    />
                    <p className="text-[11px] leading-relaxed text-amber-700 flex items-start gap-1">
                        <AlertCircle size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
                        <span>{PASSPHRASE_GUIDE}</span>
                    </p>
                    <button
                        type="submit"
                        data-vault-create
                        disabled={busy === 'create'}
                        className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold py-2.5 transition-colors active:scale-[0.99] disabled:opacity-60"
                    >
                        <Lock size={14} strokeWidth={2} />
                        {busy === 'create'
                            ? '암호화하는 중…'
                            : hasLocalData
                              ? '현재 기기 명단을 암호화해 올리기'
                              : '암호화해서 저장'}
                    </button>
                </form>
            )}

            {status === 'locked' && (
                <div className="space-y-2">
                    {legacyCount > 0 && (
                        <div
                            data-vault-legacy-warning
                            className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2"
                        >
                            <p className="text-[11px] leading-relaxed text-amber-800">
                                이 기기에 예전 명단이 {legacyCount}건 남아 있어요. 금고를 열면 금고에 저장된 명단으로
                                바뀌고, 예전 명단은 지워집니다.
                            </p>
                            <button
                                type="button"
                                data-vault-legacy-export
                                onClick={handleLegacyExport}
                                className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-white border border-amber-200 hover:bg-amber-100 px-2 py-1 rounded-lg transition-colors"
                            >
                                <Download size={12} strokeWidth={2} /> 예전 명단 JSON으로 백업
                            </button>
                        </div>
                    )}
                    {serverError && (
                        <p data-vault-server-error className="text-[11px] leading-relaxed text-rose-500">
                            {serverError}
                        </p>
                    )}
                    <p className="text-[11px] leading-relaxed text-slate-600">
                        금고가 잠겨 있어요. 금고 비밀번호를 넣으면 명단을 불러옵니다.
                    </p>
                    <form onSubmit={handleUnlock} className="space-y-1.5" data-vault-unlock-form>
                        <input
                            type="password"
                            data-vault-unlock-pass
                            aria-label="금고 비밀번호"
                            placeholder="금고 비밀번호"
                            value={unlockPass}
                            onChange={(e) => setUnlockPass(e.target.value)}
                            autoComplete="current-password"
                            className={inputClass}
                        />
                        <button
                            type="submit"
                            data-vault-unlock
                            disabled={busy === 'unlock'}
                            className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold py-2.5 transition-colors active:scale-[0.99] disabled:opacity-60"
                        >
                            <LockOpen size={14} strokeWidth={2} />
                            {busy === 'unlock' ? '여는 중…' : '금고 열기'}
                        </button>
                    </form>
                </div>
            )}

            {status === 'unlocked' && (
                <div className="space-y-2">
                    <p className="text-[11px] leading-relaxed text-slate-600">
                        명단이 열려 있어요. 고친 내용은 잠시 뒤 자동으로 암호화되어 금고에 저장됩니다.
                    </p>
                    {saveError && (
                        <div className="rounded-xl border border-rose-100 bg-rose-50 px-2.5 py-2">
                            <p data-vault-save-error className="text-[11px] leading-relaxed text-rose-600">
                                {saveError}
                            </p>
                            <button
                                type="button"
                                data-vault-retry-save
                                onClick={handleRetrySave}
                                disabled={busy === 'retry'}
                                className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-white border border-rose-200 hover:bg-rose-100 px-2 py-1 rounded-lg transition-colors disabled:opacity-60"
                            >
                                <RefreshCw size={12} strokeWidth={2} /> 다시 저장
                            </button>
                        </div>
                    )}
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            data-vault-lock
                            onClick={handleLock}
                            disabled={!!busy}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 py-2.5 transition-colors disabled:opacity-60"
                        >
                            <Lock size={13} strokeWidth={2} />
                            {busy === 'lock' ? '잠그는 중…' : '잠그기'}
                        </button>
                        <button
                            type="button"
                            data-vault-change-toggle
                            aria-expanded={changeOpen}
                            onClick={() => {
                                setChangeOpen((prev) => !prev);
                                setError('');
                                setNotice('');
                            }}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 py-2.5 transition-colors"
                        >
                            <KeyRound size={13} strokeWidth={2} /> 비밀번호 변경
                        </button>
                    </div>
                    {changeOpen && (
                        <form onSubmit={handleChange} className="space-y-1.5 pt-1" data-vault-change-form>
                            <input
                                type="password"
                                data-vault-new-pass
                                aria-label="새 금고 비밀번호"
                                placeholder={`새 비밀번호 (${MIN_PASSPHRASE_LENGTH}자 이상)`}
                                value={newPass}
                                onChange={(e) => setNewPass(e.target.value)}
                                autoComplete="new-password"
                                className={inputClass}
                            />
                            <input
                                type="password"
                                data-vault-new-pass-confirm
                                aria-label="새 금고 비밀번호 확인"
                                placeholder="새 비밀번호 확인 (한 번 더)"
                                value={newConfirm}
                                onChange={(e) => setNewConfirm(e.target.value)}
                                autoComplete="new-password"
                                className={inputClass}
                            />
                            <p className="text-[11px] leading-relaxed text-amber-700 flex items-start gap-1">
                                <AlertCircle size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
                                <span>{PASSPHRASE_GUIDE}</span>
                            </p>
                            <button
                                type="submit"
                                data-vault-change-submit
                                disabled={busy === 'change'}
                                className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-semibold py-2.5 transition-colors active:scale-[0.99] disabled:opacity-60"
                            >
                                <ArrowRight size={14} strokeWidth={2} />
                                {busy === 'change' ? '바꾸는 중…' : '새 비밀번호로 바꾸기'}
                            </button>
                        </form>
                    )}
                </div>
            )}

            {error && (
                <p
                    role="alert"
                    data-vault-error
                    className="mt-2 flex items-start gap-1.5 rounded-xl border border-rose-100 bg-rose-50 px-2.5 py-2 text-[11px] font-medium text-rose-600"
                >
                    <AlertCircle size={13} strokeWidth={2} className="mt-px shrink-0" />
                    <span>{error}</span>
                </p>
            )}
            {notice && (
                <p
                    role="status"
                    data-vault-notice
                    className="mt-2 flex items-start gap-1.5 rounded-xl border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[11px] font-medium text-emerald-700"
                >
                    <Check size={13} strokeWidth={2.2} className="mt-px shrink-0" />
                    <span>{notice}</span>
                </p>
            )}
        </div>
    );
};

export default RosterVaultPanel;
