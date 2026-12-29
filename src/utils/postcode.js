// 주소 검색 — 카카오(다음) 우편번호 서비스. API 키 없이 공식 스크립트를 「주소 검색」을 누를 때만
// 한 번 내려받는다(lazy load). 모바일 PWA·인앱 브라우저에서 팝업이 막히지 않도록 open() 대신
// embed() 로 화면 위의 자체 오버레이 안에 검색창을 끼워 넣는다(PostcodeSearchModal).
//   · 공식 안내(2026-12): t1.daumcdn.net 주소는 2026년 12월 말 종료 예정 → t1.kakaocdn.net 을 먼저 쓰고,
//     실패하면 예전 주소로 한 번 더 시도한다.
const POSTCODE_SCRIPT_URLS = [
    'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js',
    'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js',
];
let postcodeScriptPromise = null;
const loadPostcodeScriptFrom = (url) =>
    new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.onload = () => {
            if (window.daum && window.daum.Postcode) resolve();
            else reject(new Error('postcode unavailable'));
        };
        script.onerror = () => {
            if (script.parentNode) script.parentNode.removeChild(script);
            reject(new Error('postcode load failed'));
        };
        document.head.appendChild(script);
    });

export const loadPostcodeScript = () => {
    if (typeof window !== 'undefined' && window.daum && window.daum.Postcode) return Promise.resolve();
    if (postcodeScriptPromise) return postcodeScriptPromise;
    postcodeScriptPromise = POSTCODE_SCRIPT_URLS.reduce(
        (chain, url) => chain.catch(() => loadPostcodeScriptFrom(url)),
        Promise.reject(new Error('postcode pending'))
    ).catch((err) => {
        postcodeScriptPromise = null;
        throw err;
    });
    return postcodeScriptPromise;
};

// 다음 우편번호 검색 결과 → 주소 입력란에 넣을 문자열
//   도로명(또는 지번) 주소 + 참고항목(동·건물명, 도로명일 때만). 동·호수 등 상세주소는 사용자가 이어 적는다.
export const formatPostcodeAddress = (data) => {
    if (!data) return '';
    const isRoad = data.userSelectedType === 'R';
    const base = String((isRoad ? data.roadAddress : data.jibunAddress || data.roadAddress) || '').trim();
    let extra = '';
    if (isRoad) {
        if (data.bname && /[동로가]$/.test(data.bname)) extra += data.bname;
        if (data.buildingName && data.apartment === 'Y') extra += (extra ? ' ' : '') + data.buildingName;
        if (extra) extra = ` (${extra})`;
    }
    return `${base}${extra}`.trim();
};
