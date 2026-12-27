// 전수노트 · 카카오 회원번호(숫자) 정규화·검증·추출 — 화면과 테스트가 함께 쓰는 순수 함수 모음
//
// · 카카오 회원번호 = 카카오가 발급하는 숫자 ID. Supabase 는 이 값을
//   auth.identities.provider_id (클라이언트 JSON 의 identity.id) 와 identity_data.sub 에 둔다.
// · 휴대폰 키보드·IME·붙여넣기에 따라 숫자가 여러 모양으로 들어온다.
//     ' 2222 3333 44 ', '2222-3333-44', '２２２２３３３３４４'(전각), 'kakao:2222333344',
//     제로폭 문자·줄바꿈이 섞인 복사 붙여넣기 …
//   → normalizeKakaoId 가 이런 모양을 전부 걷어 내 ASCII 숫자만 남긴다.
//     그래야 같은 회원번호가 '１２３４' 로 보이든 '1234' 로 보이든 허용 목록에서 서로 만난다.
// · 입력 칸(onChange)에서 숫자가 아닌 글자를 몰래 지우지 않는다 — 지워 버리면 사용자는
//   "넣었는데 안 들어간다"고 느끼고, 빈 칸이 되어 '입력해 주세요' 라는 엉뚱한 안내만 보게 된다.
//   입력은 그대로 받고, [허용 목록 추가]를 누를 때 여기서 정규화·검증해 이유를 알려 준다.

const KAKAO_ID_PATTERN = /^\d{4,20}$/;
const DIGITS_ONLY_PATTERN = /^\d+$/;

export const KAKAO_ID_REQUIRED_MESSAGE = '카카오 회원번호를 입력해 주세요.';
export const KAKAO_ID_DIGITS_ONLY_MESSAGE = '카카오 회원번호는 숫자만 입력해 주세요. (예: 1234567890)';
export const KAKAO_ID_LENGTH_MESSAGE = '카카오 회원번호는 숫자 4~20자리예요. 화면에 뜬 번호를 그대로 넣어 주세요.';

// 전각 숫자(１２３…) 와 전각 공백을 반각으로 바꾼다 (NFKC 가 못 미치는 붙여넣기·IME 출력 대비)
const toHalfWidthDigits = (text) =>
    String(text)
        .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        .replace(/\u3000/g, ' ');

// 앞뒤 공백 제거, 'kakao:123' 꼴이면 접두어를 뺀다,
// 숫자 사이의 구분 기호(공백·하이픈·점·쉼표·괄호·밑줄)와 보이지 않는 문자(제로폭·BOM·NBSP)를 뺀다.
// (숫자 여부와 자릿수는 isValidKakaoId / parseKakaoIdInput 이 따로 본다)
export const normalizeKakaoId = (value) => {
    if (value === null || value === undefined) return '';
    let text = toHalfWidthDigits(value).normalize('NFKC').trim();
    text = text.replace(/^kakao\s*[:：_-]\s*/i, '');
    text = text.replace(/[\s\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\ufeff.,\-_()/\\]/g, '');
    return text;
};

export const isValidKakaoId = (value) => KAKAO_ID_PATTERN.test(normalizeKakaoId(value));

// 사용자가 입력 칸에 친 그대로의 값을 받아 → { kakaoId(정규화), error(없으면 '') } 로 돌려준다.
//   · 비어 있음            → '카카오 회원번호를 입력해 주세요.'
//   · 숫자가 아닌 글자 섞임 → '카카오 회원번호는 숫자만 입력해 주세요. (예: 1234567890)'
//   · 숫자지만 자릿수 이상  → '카카오 회원번호는 숫자 4~20자리예요. …'
export const parseKakaoIdInput = (value) => {
    const typed = value === null || value === undefined ? '' : String(value).trim();
    if (!typed) return { kakaoId: '', error: KAKAO_ID_REQUIRED_MESSAGE };
    const kakaoId = normalizeKakaoId(typed);
    if (!DIGITS_ONLY_PATTERN.test(kakaoId)) {
        return { kakaoId, error: KAKAO_ID_DIGITS_ONLY_MESSAGE };
    }
    if (!isValidKakaoId(kakaoId)) {
        return { kakaoId, error: KAKAO_ID_LENGTH_MESSAGE };
    }
    return { kakaoId, error: '' };
};

const candidateKakaoId = (value) => {
    const id = normalizeKakaoId(value);
    return isValidKakaoId(id) ? id : '';
};

// Supabase auth.users 의 user 객체에서 카카오 회원번호(숫자 문자열)를 꺼낸다.
//   1) identities 중 provider === 'kakao' 의 identity_data.provider_id / sub
//      — Supabase 가 카카오 /v2/user/me 의 id(숫자)를 그대로 넣어 둔 값(= auth.identities.provider_id).
//   2) identity.provider_id / identity.id — GoTrue JSON 의 id 는 provider_id 문자열이다
//      (UUID 인 identity_id 와 다름). 혹시 UUID 가 오면 숫자가 아니므로 건너뛴다.
//   3) 마지막으로 user_metadata.provider_id / sub — 화면 표시용 폴백.
//      (허용 판별은 SQL 의 is_hanjayee_allowed() 가 auth.identities.provider_id 로 한다 —
//       user_metadata 는 사용자가 스스로 고칠 수 있어 판별 근거로 쓰지 않는다)
export const extractKakaoUserId = (user) => {
    if (!user) return '';
    const identities = Array.isArray(user.identities) ? user.identities : [];
    const kakaoIdentities = identities.filter(
        (identity) => identity && String(identity.provider || '').toLowerCase() === 'kakao'
    );
    for (const identity of kakaoIdentities) {
        const data = identity.identity_data || {};
        const candidates = [data.provider_id, data.sub, identity.provider_id, identity.id];
        for (const candidate of candidates) {
            const id = candidateKakaoId(candidate);
            if (id) return id;
        }
    }

    const appProvider = String((user.app_metadata && user.app_metadata.provider) || '').toLowerCase();
    if (appProvider && appProvider !== 'kakao') return '';

    const meta = user.user_metadata || {};
    const metaCandidates = [meta.provider_id, meta.sub];
    for (const candidate of metaCandidates) {
        const id = candidateKakaoId(candidate);
        if (id) return id;
    }
    return '';
};

// 카카오 프로필 닉네임(표시용)
export const getKakaoNickname = (user) => {
    if (!user) return '';
    const meta = user.user_metadata || {};
    const direct = meta.name || meta.full_name || meta.nickname || meta.preferred_username || meta.user_name || '';
    if (direct) return String(direct).trim();
    const identities = Array.isArray(user.identities) ? user.identities : [];
    const kakao = identities.find((identity) => identity && String(identity.provider || '').toLowerCase() === 'kakao');
    const data = (kakao && kakao.identity_data) || {};
    return String(data.name || data.full_name || data.nickname || data.preferred_username || data.user_name || '').trim();
};

// 허용 목록에 저장된 회원번호들(allowedIds) 중에 이 회원번호(kakaoId)가 있는지 —
// 저장된 값과 로그인한 값 모두 같은 규칙으로 정규화해 견준다.
//   (예: 표에 ' 2222 3333 44 ' 처럼 공백·전각이 섞여 저장돼 있어도 '2222333344' 와 같은 번호로 본다)
export const isKakaoIdAllowed = (allowedIds, kakaoId) => {
    const mine = normalizeKakaoId(kakaoId);
    if (!isValidKakaoId(mine)) return false;
    return (Array.isArray(allowedIds) ? allowedIds : []).some((id) => normalizeKakaoId(id) === mine);
};
