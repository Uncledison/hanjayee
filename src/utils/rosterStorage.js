// 보유자·전수장학생 명단 — 이 기기 브라우저(localStorage)에만 저장한다.
// 주민번호·계좌번호·전화번호·주소는 서버(Supabase·GitHub)로 절대 보내지 않는다.
// 백업·복원은 JSON 파일 내보내기/불러오기로만 한다.
//
// 저장 구조:
// {
//   targetYear: number,            // 예: 내년 (기본 currentYear + 1)
//   heritageTitle: string,         // 예: '가 곡'
//   members: [{ id, role, name, rrn, address, skill, job, bankName, bankAccount }],
//   changes: [{ id, changeType, name, rrn, address, phone, bankName, bankAccount, reason }],
// }

export const ROSTER_STORAGE_KEY = 'hanjayee_roster_v1';
export const DEFAULT_HERITAGE_TITLE = '가 곡';
// 구성원 구분 — 보유자·전승교육사·전수장학생에 더해 이수자·전수자까지 (해가 바뀌며 전수장학생 → 전수자로 바뀌는 경우 등)
export const MEMBER_ROLES = ['보유자', '전승교육사', '전수장학생', '이수자', '전수자'];
export const CHANGE_TYPES = ['신규', '변경', '해지'];
// 은행명 입력 제안 (직접 입력도 그대로 가능 — <input list>)
export const BANK_NAMES = [
    '국민은행',
    '신한은행',
    '우리은행',
    '하나은행',
    'NH농협',
    '기업은행',
    '카카오뱅크',
    '토스뱅크',
    '케이뱅크',
    '우체국',
    '새마을금고',
    '신협',
    '수협',
    '대구은행',
    '부산은행',
    '광주은행',
    '전북은행',
    '경남은행',
    '제주은행',
];

export const defaultTargetYear = () => new Date().getFullYear() + 1;

let uidSeq = 0;
const newId = (prefix) => {
    uidSeq += 1;
    return `${prefix}-${Date.now().toString(36)}-${uidSeq}-${Math.random().toString(36).slice(2, 7)}`;
};

const asText = (value) => (typeof value === 'string' ? value : value == null ? '' : String(value));

export const createMember = (patch = {}) => ({
    id: patch.id || newId('m'),
    role: asText(patch.role) || '전수장학생',
    name: '',
    rrn: '',
    address: '',
    skill: '',
    job: '',
    bankName: '',
    bankAccount: '',
    ...patch,
});

export const createChange = (patch = {}) => ({
    id: patch.id || newId('c'),
    changeType: asText(patch.changeType) || '신규',
    name: '',
    rrn: '',
    address: '',
    phone: '',
    bankName: '',
    bankAccount: '',
    reason: '',
    ...patch,
});

export const emptyRoster = () => ({
    targetYear: defaultTargetYear(),
    heritageTitle: DEFAULT_HERITAGE_TITLE,
    members: [],
    changes: [],
});

const normalizeMember = (raw, index) => ({
    id: asText(raw && raw.id) || `m-${index + 1}`,
    role: asText(raw && raw.role).trim() || '전수장학생',
    name: asText(raw && raw.name).trim(),
    rrn: asText(raw && raw.rrn).trim(),
    address: asText(raw && raw.address).trim(),
    skill: asText(raw && raw.skill).trim(),
    job: asText(raw && raw.job).trim(),
    bankName: asText(raw && raw.bankName).trim(),
    bankAccount: asText(raw && raw.bankAccount).trim(),
});

const normalizeChange = (raw, index) => ({
    id: asText(raw && raw.id) || `c-${index + 1}`,
    changeType: asText(raw && raw.changeType).trim() || '신규',
    name: asText(raw && raw.name).trim(),
    rrn: asText(raw && raw.rrn).trim(),
    address: asText(raw && raw.address).trim(),
    phone: asText(raw && raw.phone).trim(),
    bankName: asText(raw && raw.bankName).trim(),
    bankAccount: asText(raw && raw.bankAccount).trim(),
    reason: asText(raw && raw.reason).trim(),
});

/** 불러온 값(저장소·JSON) → 저장 구조로 정리. 배열이 아니면 빈 목록으로 둔다. */
export const normalizeRoster = (raw) => {
    const base = emptyRoster();
    if (!raw || typeof raw !== 'object') return base;
    const yearNum = Number(raw.targetYear);
    const targetYear =
        Number.isFinite(yearNum) && yearNum >= 1900 && yearNum <= 2200 ? Math.trunc(yearNum) : base.targetYear;
    const heritageTitle = asText(raw.heritageTitle).trim() || base.heritageTitle;
    const members = Array.isArray(raw.members) ? raw.members.map(normalizeMember) : [];
    const changes = Array.isArray(raw.changes) ? raw.changes.map(normalizeChange) : [];
    return { targetYear, heritageTitle, members, changes };
};

/** JSON 백업 파일로 받을 수 있는 모양인지 검사한다. */
const assertRosterFileShape = (parsed) => {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('명단 백업 파일 형식이 아닙니다.');
    }
    if (!Array.isArray(parsed.members) && !Array.isArray(parsed.changes)) {
        throw new Error('명단 백업 파일에 members·changes 목록이 없습니다.');
    }
    return parsed;
};

export const loadRoster = () => {
    try {
        const raw = window.localStorage.getItem(ROSTER_STORAGE_KEY);
        if (!raw) return emptyRoster();
        return normalizeRoster(JSON.parse(raw));
    } catch {
        return emptyRoster();
    }
};

export const saveRoster = (roster) => {
    try {
        window.localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(normalizeRoster(roster)));
    } catch {
        // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서도 앱은 그대로 동작한다
    }
};

export const clearRoster = () => {
    try {
        window.localStorage.removeItem(ROSTER_STORAGE_KEY);
    } catch {
        // 무시
    }
};

/** 명단을 JSON 파일로 내려받는다 (기기 밖으로 나가지 않고 사용자 폴더에만 저장). */
export const exportRosterJson = (roster) => {
    const normalized = normalizeRoster(roster);
    const blob = new Blob([JSON.stringify(normalized, null, 2)], {
        type: 'application/json;charset=utf-8',
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    a.href = url;
    a.download = `hanjayee_명단백업_${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
};

/** JSON 백업 파일을 읽어 정리된 명단을 돌려준다. 형식이 아니면 Error 를 던진다. */
export const importRosterJson = (file) =>
    new Promise((resolve, reject) => {
        if (!file || typeof file.text !== 'function') {
            reject(new Error('파일을 읽을 수 없습니다.'));
            return;
        }
        file.text()
            .then((text) => {
                let parsed;
                try {
                    parsed = JSON.parse(text);
                } catch {
                    throw new Error('JSON 파일이 아니거나 내용이 깨져 있습니다.');
                }
                resolve(normalizeRoster(assertRosterFileShape(parsed)));
            })
            .catch((err) => reject(err instanceof Error ? err : new Error('명단 백업 파일을 읽지 못했습니다.')));
    });
