// 한자이 명단 암호화 금고 — 브라우저(Web Crypto API) 안에서만 도는 암호화 도우미.
// 외부 암호 라이브러리 없이 브라우저 표준 crypto.subtle 만 쓴다.
//
//   비밀번호 + 무작위 소금(16바이트) --PBKDF2(SHA-256, 150,000회)--> AES-GCM 256비트 키
//   명단 JSON --AES-GCM(무작위 IV 12바이트)--> 암호문
//
// 서버(Supabase)로 올라가는 암호문 봉투(envelope) 모양:
//   {
//     version: 1,
//     kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 150000 },
//     cipher: 'AES-GCM',
//     salt: base64(16바이트),
//     iv: base64(12바이트),
//     ciphertext: base64,
//   }
//
// 평문 명단·비밀번호는 이 파일 밖(네트워크·localStorage)으로 나가지 않는다.
// 비밀번호는 키를 만드는 데만 쓰고 어디에도 저장하지 않는다(파생 키는 메모리에만 둔다).

import { normalizeRoster } from './rosterStorage.js';

export const VAULT_ENVELOPE_VERSION = 1;
export const VAULT_KDF_NAME = 'PBKDF2';
export const VAULT_KDF_HASH = 'SHA-256';
export const VAULT_CIPHER = 'AES-GCM';
export const VAULT_KDF_ITERATIONS = 150000;
export const VAULT_MIN_KDF_ITERATIONS = 100000;
export const VAULT_MAX_KDF_ITERATIONS = 2000000;
export const VAULT_SALT_BYTES = 16;
export const VAULT_IV_BYTES = 12;
export const VAULT_KEY_BITS = 256;
export const MIN_PASSPHRASE_LENGTH = 8;
export const PASSPHRASE_GUIDE = `비밀번호는 ${MIN_PASSPHRASE_LENGTH}자 이상으로 정해 주세요. 비밀번호를 잊어버리면 운영자도 복구할 수 없어요.`;

export class VaultError extends Error {
    constructor(message, code = 'VAULT_ERROR') {
        super(message);
        this.name = 'VaultError';
        this.code = code;
    }
}

// ---------------------------------------------------------------------------
// base64 (브라우저·Node 어디서나 같은 결과 — btoa/Buffer 없이 직접 계산)
// ---------------------------------------------------------------------------

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export const bytesToBase64 = (bytes) => {
    const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let out = '';
    for (let i = 0; i < input.length; i += 3) {
        const b0 = input[i];
        const hasB1 = i + 1 < input.length;
        const hasB2 = i + 2 < input.length;
        const b1 = hasB1 ? input[i + 1] : 0;
        const b2 = hasB2 ? input[i + 2] : 0;
        out += B64_ALPHABET[b0 >> 2];
        out += B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
        out += hasB1 ? B64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
        out += hasB2 ? B64_ALPHABET[b2 & 0x3f] : '=';
    }
    return out;
};

export const base64ToBytes = (text) => {
    if (typeof text !== 'string') {
        throw new VaultError('금고 데이터가 손상되었어요.', 'INVALID_ENVELOPE');
    }
    const clean = text.replace(/\s+/g, '');
    if (clean.length === 0) return new Uint8Array(0);
    if (clean.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(clean)) {
        throw new VaultError('금고 데이터가 손상되었어요.', 'INVALID_ENVELOPE');
    }
    const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
    const byteLength = (clean.length / 4) * 3 - padding;
    const out = new Uint8Array(byteLength);
    let p = 0;
    for (let i = 0; i < clean.length; i += 4) {
        const c0 = B64_ALPHABET.indexOf(clean[i]);
        const c1 = B64_ALPHABET.indexOf(clean[i + 1]);
        const ch2 = clean[i + 2];
        const ch3 = clean[i + 3];
        if (c0 < 0 || c1 < 0) throw new VaultError('금고 데이터가 손상되었어요.', 'INVALID_ENVELOPE');
        if (ch2 === '=' && ch3 !== '=') throw new VaultError('금고 데이터가 손상되었어요.', 'INVALID_ENVELOPE');
        const c2 = ch2 === '=' ? 0 : B64_ALPHABET.indexOf(ch2);
        const c3 = ch3 === '=' ? 0 : B64_ALPHABET.indexOf(ch3);
        if (c2 < 0 || c3 < 0) throw new VaultError('금고 데이터가 손상되었어요.', 'INVALID_ENVELOPE');
        const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
        if (p < byteLength) out[p++] = (n >> 16) & 0xff;
        if (p < byteLength) out[p++] = (n >> 8) & 0xff;
        if (p < byteLength) out[p++] = n & 0xff;
    }
    return out;
};

// ---------------------------------------------------------------------------
// Web Crypto 준비물
// ---------------------------------------------------------------------------

const getSubtle = () => {
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (!subtle) {
        throw new VaultError(
            '이 브라우저에서는 암호화를 쓸 수 없어요. 최신 크롬·사파리·엣지에서 열어 주세요.',
            'CRYPTO_UNAVAILABLE'
        );
    }
    return subtle;
};

const randomBytes = (length) => {
    const c = globalThis.crypto;
    if (!c || typeof c.getRandomValues !== 'function') {
        throw new VaultError(
            '이 브라우저에서는 암호화를 쓸 수 없어요. 최신 크롬·사파리·엣지에서 열어 주세요.',
            'CRYPTO_UNAVAILABLE'
        );
    }
    const bytes = new Uint8Array(length);
    c.getRandomValues(bytes);
    return bytes;
};

const encodeText = (text) => new TextEncoder().encode(text);
const decodeText = (bytes) => new TextDecoder().decode(bytes);

// ---------------------------------------------------------------------------
// 비밀번호 규칙
// ---------------------------------------------------------------------------

export const isValidPassphrase = (passphrase) =>
    typeof passphrase === 'string' && passphrase.trim().length >= MIN_PASSPHRASE_LENGTH;

export const assertVaultPassphrase = (passphrase) => {
    if (typeof passphrase !== 'string' || passphrase.length === 0) {
        throw new VaultError('금고 비밀번호를 입력해 주세요.', 'PASSPHRASE_REQUIRED');
    }
    if (passphrase.trim().length < MIN_PASSPHRASE_LENGTH) {
        throw new VaultError(`금고 비밀번호는 ${MIN_PASSPHRASE_LENGTH}자 이상이어야 해요.`, 'PASSPHRASE_TOO_SHORT');
    }
    return passphrase;
};

// ---------------------------------------------------------------------------
// 키 만들기 — PBKDF2(SHA-256) → AES-GCM 256
// ---------------------------------------------------------------------------

export const deriveVaultKey = async (passphrase, saltBytes, iterations = VAULT_KDF_ITERATIONS) => {
    const subtle = getSubtle();
    const rounds = Number(iterations);
    if (!Number.isInteger(rounds) || rounds < VAULT_MIN_KDF_ITERATIONS || rounds > VAULT_MAX_KDF_ITERATIONS) {
        throw new VaultError('금고 데이터의 암호 설정이 올바르지 않아요.', 'INVALID_ENVELOPE');
    }
    if (!(saltBytes instanceof Uint8Array) || saltBytes.length !== VAULT_SALT_BYTES) {
        throw new VaultError('금고 데이터가 손상되었어요.', 'INVALID_ENVELOPE');
    }
    const baseKey = await subtle.importKey('raw', encodeText(String(passphrase)), VAULT_KDF_NAME, false, [
        'deriveKey',
    ]);
    return subtle.deriveKey(
        { name: VAULT_KDF_NAME, salt: saltBytes, iterations: rounds, hash: VAULT_KDF_HASH },
        baseKey,
        { name: VAULT_CIPHER, length: VAULT_KEY_BITS },
        false, // 키는 꺼내 볼 수 없다 (메모리 밖으로 export 불가)
        ['encrypt', 'decrypt']
    );
};

/**
 * 새 비밀번호 + 새 무작위 소금으로 키 재료를 만든다.
 * 돌려주는 keyInfo { key, salt, iterations } 는 React 메모리에만 두고 저장하지 않는다.
 */
export const createVaultKeyMaterial = async (passphrase) => {
    assertVaultPassphrase(passphrase);
    const salt = randomBytes(VAULT_SALT_BYTES);
    const iterations = VAULT_KDF_ITERATIONS;
    const key = await deriveVaultKey(passphrase, salt, iterations);
    return { key, salt, iterations };
};

// ---------------------------------------------------------------------------
// 암호문 봉투 만들기 / 열기
// ---------------------------------------------------------------------------

/** 명단 → 암호화할 평문 JSON (명단 전체 + updatedAt) */
export const buildVaultPayload = (roster, now = new Date()) => {
    const normalized = normalizeRoster(roster);
    return {
        ...normalized,
        updatedAt: (now instanceof Date ? now : new Date(now)).toISOString(),
    };
};

/**
 * 명단을 AES-GCM 으로 암호화해 봉투로 만든다. 부를 때마다 새 무작위 IV 를 쓴다
 * (같은 키로 다시 저장해도 암호문이 달라진다).
 * @param {object} roster 명단
 * @param {{key: CryptoKey, salt: Uint8Array, iterations: number}} keyInfo createVaultKeyMaterial 결과
 */
export const createVaultEnvelope = async (roster, keyInfo) => {
    const subtle = getSubtle();
    if (!keyInfo || !keyInfo.key || !(keyInfo.salt instanceof Uint8Array)) {
        throw new VaultError('금고 키가 없어요. 금고를 다시 열어 주세요.', 'INVALID_STATE');
    }
    const iterations = Number(keyInfo.iterations) || VAULT_KDF_ITERATIONS;
    const payload = buildVaultPayload(roster);
    const iv = randomBytes(VAULT_IV_BYTES);
    let cipherBuffer;
    try {
        cipherBuffer = await subtle.encrypt(
            { name: VAULT_CIPHER, iv, tagLength: 128 },
            keyInfo.key,
            encodeText(JSON.stringify(payload))
        );
    } catch {
        throw new VaultError('명단을 암호화하지 못했어요.', 'ENCRYPT_FAILED');
    }
    return {
        version: VAULT_ENVELOPE_VERSION,
        kdf: { name: VAULT_KDF_NAME, hash: VAULT_KDF_HASH, iterations },
        cipher: VAULT_CIPHER,
        salt: bytesToBase64(keyInfo.salt),
        iv: bytesToBase64(iv),
        ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    };
};

/** 봉투 모양 검사 — 해독 전에 형식·반복 횟수 하한을 확인한다. */
export const assertVaultEnvelope = (envelope) => {
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
        throw new VaultError('금고 데이터 형식이 아니에요.', 'INVALID_ENVELOPE');
    }
    if (Number(envelope.version) !== VAULT_ENVELOPE_VERSION) {
        throw new VaultError('지원하지 않는 금고 형식이에요.', 'INVALID_ENVELOPE');
    }
    const kdf = envelope.kdf;
    if (!kdf || typeof kdf !== 'object' || kdf.name !== VAULT_KDF_NAME || kdf.hash !== VAULT_KDF_HASH) {
        throw new VaultError('금고 데이터의 암호 설정이 올바르지 않아요.', 'INVALID_ENVELOPE');
    }
    const iterations = Number(kdf.iterations);
    if (
        !Number.isInteger(iterations) ||
        iterations < VAULT_MIN_KDF_ITERATIONS ||
        iterations > VAULT_MAX_KDF_ITERATIONS
    ) {
        throw new VaultError('금고 데이터의 암호 설정이 올바르지 않아요.', 'INVALID_ENVELOPE');
    }
    if (envelope.cipher != null && envelope.cipher !== VAULT_CIPHER) {
        throw new VaultError('지원하지 않는 금고 형식이에요.', 'INVALID_ENVELOPE');
    }
    const saltBytes = base64ToBytes(envelope.salt);
    const ivBytes = base64ToBytes(envelope.iv);
    const ciphertext = base64ToBytes(envelope.ciphertext);
    if (saltBytes.length !== VAULT_SALT_BYTES || ivBytes.length !== VAULT_IV_BYTES || ciphertext.length < 17) {
        throw new VaultError('금고 데이터가 손상되었어요.', 'INVALID_ENVELOPE');
    }
    return { saltBytes, ivBytes, ciphertext, iterations };
};

/**
 * 봉투를 비밀번호로 해독한다.
 * @returns {{roster: object, updatedAt: string|null, keyInfo: {key: CryptoKey, salt: Uint8Array, iterations: number}}}
 */
export const unlockVaultEnvelope = async (envelope, passphrase) => {
    const subtle = getSubtle();
    if (typeof passphrase !== 'string' || passphrase.length === 0) {
        throw new VaultError('금고 비밀번호를 입력해 주세요.', 'PASSPHRASE_REQUIRED');
    }
    const { saltBytes, ivBytes, ciphertext, iterations } = assertVaultEnvelope(envelope);
    const key = await deriveVaultKey(passphrase, saltBytes, iterations);
    let plainBuffer;
    try {
        plainBuffer = await subtle.decrypt({ name: VAULT_CIPHER, iv: ivBytes, tagLength: 128 }, key, ciphertext);
    } catch {
        // AES-GCM 인증 실패 = 비밀번호가 틀렸거나 암호문이 변조됨
        throw new VaultError('금고 비밀번호가 맞지 않아요. 다시 확인해 주세요.', 'WRONG_PASSPHRASE');
    }
    let parsed;
    try {
        parsed = JSON.parse(decodeText(new Uint8Array(plainBuffer)));
    } catch {
        throw new VaultError('금고 안의 명단을 읽지 못했어요.', 'INVALID_PAYLOAD');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new VaultError('금고 안의 명단을 읽지 못했어요.', 'INVALID_PAYLOAD');
    }
    return {
        roster: normalizeRoster(parsed),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
        keyInfo: { key, salt: saltBytes, iterations },
    };
};

// ---------------------------------------------------------------------------
// 한 번에 쓰는 도우미 (시험용·간단한 호출용)
// ---------------------------------------------------------------------------

/** 비밀번호 하나로 명단을 암호화해 { envelope, keyInfo } 를 돌려준다. */
export const encryptRosterWithPassphrase = async (roster, passphrase) => {
    const keyInfo = await createVaultKeyMaterial(passphrase);
    const envelope = await createVaultEnvelope(roster, keyInfo);
    return { envelope, keyInfo };
};

/** 비밀번호로 봉투를 열어 { roster, updatedAt, keyInfo } 를 돌려준다. */
export const decryptRosterWithPassphrase = async (envelope, passphrase) => unlockVaultEnvelope(envelope, passphrase);
