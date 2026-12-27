// 전수노트 · 카카오 회원번호 정규화·검증·추출 단위 테스트
// 실행: npm test  (node --test src/utils/*.test.js)
//
// 이 파일이 지키는 것:
//   ① 숫자로 보이는 카카오 회원번호는 어떤 모양으로 들어와도(공백·하이픈·전각 숫자·kakao: 접두어·제로폭)
//      같은 ASCII 숫자로 정규화되어 허용 목록에서 서로 만난다.
//   ② 빈 칸 / 글자가 섞인 입력은 '입력해 주세요' 가 아니라 이유가 맞는 안내가 나온다.
//   ③ 관리자가 추가한 회원번호(입력 모양과 무관)로 그 카카오 계정이 로그인하면 허용 판정이 true 가 된다.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    KAKAO_ID_DIGITS_ONLY_MESSAGE,
    KAKAO_ID_LENGTH_MESSAGE,
    KAKAO_ID_REQUIRED_MESSAGE,
    extractKakaoUserId,
    getKakaoNickname,
    isKakaoIdAllowed,
    isValidKakaoId,
    normalizeKakaoId,
    parseKakaoIdInput,
} from './kakaoId.js';

const ID = '2222333344';

const kakaoUser = (identityData, extra = {}) => ({
    id: '00000000-0000-4000-8000-000000000002',
    app_metadata: { provider: 'kakao', providers: ['kakao'] },
    user_metadata: { nickname: '테스트계정' },
    identities: [
        {
            identity_id: '11111111-1111-4111-8111-111111111111',
            id: ID,
            provider: 'kakao',
            identity_data: identityData,
        },
    ],
    ...extra,
});

test('normalizeKakaoId: 숫자로 보이는 모든 모양을 같은 ASCII 숫자로 맞춘다', () => {
    const variants = [
        ID,
        `  ${ID}  `,
        '2222 3333 44',
        '2222-3333-44',
        '2222.3333.44',
        '(2222) 3333-44',
        'kakao:2222333344',
        'Kakao: 2222 3333 44',
        'kakao：2222333344',
        '２２２２３３３３４４',
        '２２２２-３３３３-４４',
        '\u00a02222333344\u200b',
        '\ufeff2222333344\n',
        ' 2222\u30003333\u00a044 ',
    ];
    for (const raw of variants) {
        assert.equal(normalizeKakaoId(raw), ID, `input=${JSON.stringify(raw)}`);
        assert.equal(isValidKakaoId(raw), true, `isValidKakaoId(${JSON.stringify(raw)})`);
    }
});

test('normalizeKakaoId: 글자는 지우지 않고 남겨서 검증이 거절할 수 있게 한다', () => {
    assert.equal(normalizeKakaoId('abc'), 'abc');
    assert.equal(normalizeKakaoId('abc12345'), 'abc12345');
    assert.equal(normalizeKakaoId('일이삼사'), '일이삼사');
    assert.equal(normalizeKakaoId(''), '');
    assert.equal(normalizeKakaoId('   '), '');
    assert.equal(normalizeKakaoId(null), '');
    assert.equal(normalizeKakaoId(undefined), '');
});

test('isValidKakaoId: 숫자 4~20자리만 허용한다', () => {
    assert.equal(isValidKakaoId('1234'), true);
    assert.equal(isValidKakaoId(ID), true);
    assert.equal(isValidKakaoId('12345678901234567890'), true);
    assert.equal(isValidKakaoId('123'), false);
    assert.equal(isValidKakaoId('123456789012345678901'), false);
    assert.equal(isValidKakaoId('abcd'), false);
    assert.equal(isValidKakaoId('1234abcd'), false);
    assert.equal(isValidKakaoId(''), false);
    assert.equal(isValidKakaoId(null), false);
});

test('parseKakaoIdInput: 빈 칸은 입력 안내, 글자는 숫자만 안내, 짧은 숫자는 자릿수 안내', () => {
    assert.deepEqual(parseKakaoIdInput(''), { kakaoId: '', error: KAKAO_ID_REQUIRED_MESSAGE });
    assert.deepEqual(parseKakaoIdInput('   '), { kakaoId: '', error: KAKAO_ID_REQUIRED_MESSAGE });
    assert.deepEqual(parseKakaoIdInput(null), { kakaoId: '', error: KAKAO_ID_REQUIRED_MESSAGE });

    assert.deepEqual(parseKakaoIdInput('abc'), { kakaoId: 'abc', error: KAKAO_ID_DIGITS_ONLY_MESSAGE });
    assert.deepEqual(parseKakaoIdInput('abc12345'), { kakaoId: 'abc12345', error: KAKAO_ID_DIGITS_ONLY_MESSAGE });
    assert.deepEqual(parseKakaoIdInput('일이삼사오육칠팔'), {
        kakaoId: '일이삼사오육칠팔',
        error: KAKAO_ID_DIGITS_ONLY_MESSAGE,
    });

    assert.deepEqual(parseKakaoIdInput('123'), { kakaoId: '123', error: KAKAO_ID_LENGTH_MESSAGE });
    assert.deepEqual(parseKakaoIdInput('1'.repeat(21)), { kakaoId: '1'.repeat(21), error: KAKAO_ID_LENGTH_MESSAGE });

    for (const raw of [ID, ' 2222 3333 44 ', '2222-3333-44', '２２２２３３３３４４', 'kakao:2222333344']) {
        assert.deepEqual(parseKakaoIdInput(raw), { kakaoId: ID, error: '' }, JSON.stringify(raw));
    }
});

test('extractKakaoUserId: Supabase 카카오 신원의 숫자 회원번호를 꺼낸다', () => {
    assert.equal(extractKakaoUserId(kakaoUser({ sub: ID, provider_id: ID })), ID);
    assert.equal(extractKakaoUserId(kakaoUser({ sub: ID })), ID);
    assert.equal(extractKakaoUserId(kakaoUser({ provider_id: ID })), ID);
    assert.equal(extractKakaoUserId(kakaoUser({}, { identities: [{ id: ID, provider: 'kakao', identity_data: {} }] })), ID);
    // 신원 id 가 UUID 여도 건너뛰고 숫자가 나오는 곳을 찾는다
    assert.equal(
        extractKakaoUserId(
            kakaoUser(
                { sub: '' },
                { identities: [{ id: 'b1f1f5b0-0000-4000-8000-000000000000', provider: 'kakao', identity_data: {} }] }
            )
        ),
        ''
    );
    // 카카오가 아닌 신원은 '' (user_metadata 로 몰래 통과하지 않는다)
    assert.equal(
        extractKakaoUserId({
            app_metadata: { provider: 'google' },
            user_metadata: { provider_id: ID },
            identities: [{ id: ID, provider: 'google', identity_data: { sub: ID } }],
        }),
        ''
    );
    // 신원 배열이 없고 app_metadata 도 없으면 user_metadata.provider_id / sub 로 폴백
    assert.equal(extractKakaoUserId({ user_metadata: { provider_id: ID } }), ID);
    assert.equal(extractKakaoUserId({ user_metadata: { sub: ` ${ID} ` } }), ID);
    assert.equal(extractKakaoUserId(null), '');
});

test('getKakaoNickname: 표시용 닉네임', () => {
    assert.equal(getKakaoNickname(kakaoUser({ nickname: '카카오닉' })), '테스트계정');
    assert.equal(
        getKakaoNickname({
            app_metadata: { provider: 'kakao' },
            user_metadata: {},
            identities: [{ provider: 'kakao', identity_data: { nickname: '프로필닉' } }],
        }),
        '프로필닉'
    );
    assert.equal(getKakaoNickname(null), '');
});

test('isKakaoIdAllowed: 표에 저장된 모양과 로그인한 값이 달라 보여도 같은 회원번호면 허용', () => {
    assert.equal(isKakaoIdAllowed(['1111222233', ID], ID), true);
    assert.equal(isKakaoIdAllowed([' 2222 3333 44 '], ID), true);
    assert.equal(isKakaoIdAllowed(['２２２２３３３３４４'], ID), true);
    assert.equal(isKakaoIdAllowed(['kakao:2222333344'], ` ${ID} `), true);
    assert.equal(isKakaoIdAllowed(['1111222233'], ID), false);
    assert.equal(isKakaoIdAllowed([], ID), false);
    assert.equal(isKakaoIdAllowed(['abc'], 'abc'), false);
    assert.equal(isKakaoIdAllowed(null, ID), false);
});

test('추가 → 로그인 허용 판정: 관리자가 공백·전각으로 붙여넣어도 그 계정이 들어와진다', () => {
    // 1) 관리자가 다른 카톡 계정의 번호를 여러 모양으로 넣는다 → 저장되는 값은 ASCII 숫자 하나
    const added = parseKakaoIdInput(' ２２２２ ３３３３-４４ ');
    assert.equal(added.error, '');
    assert.equal(added.kakaoId, ID);

    // 2) 그 카톡 계정으로 로그인 → Supabase user 에서 회원번호를 꺼낸다
    const loginUser = kakaoUser({ sub: ID, provider_id: ID, nickname: '테스트계정' });
    const sessionKakaoId = extractKakaoUserId(loginUser);
    assert.equal(sessionKakaoId, ID);

    // 3) 허용 목록(RLS 로 보인 행)과 견준다 → 허용
    const allowedRows = ['1111222233', added.kakaoId];
    assert.equal(isKakaoIdAllowed(allowedRows, sessionKakaoId), true);

    // 4) 다른 번호로 로그인하면 여전히 막힌다
    const stranger = kakaoUser({ sub: '9999888877', provider_id: '9999888877' });
    assert.equal(isKakaoIdAllowed(allowedRows, extractKakaoUserId(stranger)), false);
});
