// 한자이 명단 암호화 금고 — Supabase 저장/불러오기 + 이 기기의 금고 상태 표시.
//
// · 서버(Supabase)에는 브라우저에서 이미 암호화한 봉투(payload)만 오간다.
//   평문 명단(주민번호·계좌번호·전화번호·주소)과 금고 비밀번호는 여기로 오지 않는다.
// · 이 기기 localStorage 에는 "금고가 있는지 / 마지막 저장 시각"만 둔다 (비밀 없음).
// · 암호화·해독 자체는 rosterVaultCrypto.js 가 한다.

import { supabase } from '../lib/supabase';
import { VaultError } from './rosterVaultCrypto';

export const VAULT_TABLE = 'hanjayee_roster_vault';
export const VAULT_ROW_ID = 'default';
export const VAULT_META_KEY = 'hanjayee_roster_vault_meta_v1';

export const emptyVaultMeta = () => ({ hasVault: false, updatedAt: null });

/** 이 기기에 적어 두는 금고 상태 (비밀 정보 없음: 금고 존재 여부·마지막 저장 시각만) */
export const loadVaultMeta = () => {
    try {
        const raw = window.localStorage.getItem(VAULT_META_KEY);
        if (!raw) return emptyVaultMeta();
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return emptyVaultMeta();
        return {
            hasVault: parsed.hasVault === true,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
        };
    } catch {
        return emptyVaultMeta();
    }
};

export const saveVaultMeta = (meta) => {
    try {
        window.localStorage.setItem(
            VAULT_META_KEY,
            JSON.stringify({
                hasVault: !!(meta && meta.hasVault),
                updatedAt: meta && typeof meta.updatedAt === 'string' ? meta.updatedAt : null,
            })
        );
    } catch {
        // 저장소를 쓸 수 없는 환경에서도 금고는 그대로 동작한다
    }
};

/** Supabase 오류 → 사용자에게 보여 줄 한국어 안내 */
export const describeVaultError = (err, fallback = '금고 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.') => {
    if (err instanceof VaultError) return err.message;
    const raw = [err && err.code, err && err.message, err && err.details, err && err.hint]
        .filter(Boolean)
        .join(' ');
    const text = String(raw || '');
    if (/PGRST205|42P01|does not exist|schema cache|Could not find the table|relation .* does not exist/i.test(text)) {
        return '금고 저장소가 아직 준비되지 않았어요. supabase/roster_vault.sql 을 Supabase SQL Editor 에서 실행해 주세요.';
    }
    if (/Failed to fetch|NetworkError|fetch failed|Load failed|network error/i.test(text)) {
        return '금고 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
    }
    if (err && err.message) console.warn('[roster vault]', err);
    return fallback;
};

const parseStoredEnvelope = (payload) => {
    if (typeof payload === 'string') {
        try {
            return JSON.parse(payload);
        } catch {
            return null;
        }
    }
    return payload && typeof payload === 'object' ? payload : null;
};

const ensureQueryable = () => {
    if (!supabase || typeof supabase.from !== 'function') {
        throw new VaultError('금고 저장소를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.', 'VAULT_UNAVAILABLE');
    }
};

/** 금고 행 하나(id='default')를 읽는다. 아직 없으면 null. */
export const fetchVaultRow = async () => {
    ensureQueryable();
    let request;
    try {
        request = supabase.from(VAULT_TABLE).select('id, payload, updated_at').eq('id', VAULT_ROW_ID);
    } catch (err) {
        throw new VaultError(describeVaultError(err), 'VAULT_UNAVAILABLE');
    }
    if (!request || typeof request.maybeSingle !== 'function') {
        throw new VaultError('금고 저장소를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.', 'VAULT_UNAVAILABLE');
    }
    const { data, error } = await request.maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const envelope = parseStoredEnvelope(data.payload);
    if (!envelope) throw new VaultError('저장된 금고 내용을 읽지 못했어요.', 'INVALID_ENVELOPE');
    return { envelope, updatedAt: data.updated_at || null };
};

/** 암호문 봉투를 금고 행에 저장한다 (있으면 덮어쓰기). */
export const upsertVaultRow = async (envelope) => {
    ensureQueryable();
    const updatedAt = new Date().toISOString();
    const { data, error } = await supabase
        .from(VAULT_TABLE)
        .upsert({ id: VAULT_ROW_ID, payload: envelope, updated_at: updatedAt }, { onConflict: 'id' })
        .select('updated_at')
        .single();
    if (error) throw error;
    return { updatedAt: (data && data.updated_at) || updatedAt };
};
