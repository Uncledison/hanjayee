// 명단·변경 .hwpx — 「변경 및 신규」 섹션이 무조건 다음 쪽에서 시작하는지 검사한다.
//   · 제목 문단(`<연도>년 전수장학생 변경 및 신규`) 에 pageBreak="1"(문단 앞 쪽 나눔) 이 걸려 있어야 한다.
//   · 제목 앞 빈 문단이 없어야 다음 쪽 맨 위가 빈 줄로 시작하지 않는다.
//   · 변경 항목이 없으면 「변경 및 신규」 섹션 자체가 없다.
// createZipBlob 은 STORE(무압축) ZIP 이라 section0.xml 을 바이트에서 그대로 꺼내 검사할 수 있다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRosterHwpxDocument } from './hwpxGenerator.js';

const readZipEntry = async (blob, name) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const nameBytes = new TextEncoder().encode(name);
    for (let i = 0; i + 30 <= bytes.length; i += 1) {
        if (view.getUint32(i, true) !== 0x04034b50) continue;
        const nameLen = view.getUint16(i + 26, true);
        const size = view.getUint32(i + 18, true);
        if (nameLen !== nameBytes.length) continue;
        let same = true;
        for (let k = 0; k < nameBytes.length; k += 1) {
            if (bytes[i + 30 + k] !== nameBytes[k]) {
                same = false;
                break;
            }
        }
        if (!same) continue;
        const start = i + 30 + nameLen;
        return new TextDecoder().decode(bytes.subarray(start, start + size));
    }
    return null;
};

const sampleRoster = () => ({
    targetYear: 2027,
    heritageTitle: '가 곡',
    members: [
        { id: 'm-1', role: '보유자', name: '한자이', rrn: '500101-1000001', address: '대전 중구', skill: '가곡', job: '보유자', bankName: '농협', bankAccount: '808-02-030452' },
        { id: 'm-2', role: '전수자', name: '김영미', rrn: '850808-2000008', address: '대전 유성구', skill: '가곡', job: '강사', bankName: '농협', bankAccount: '808-02-030457' },
        { id: 'm-3', role: '이수자', name: '김소연', rrn: '870101-2000010', address: '대전 서구', skill: '가곡', job: '회사원', bankName: '신한은행', bankAccount: '110-123-456790' },
    ],
    changes: [
        { id: 'c-1', changeType: '신규', name: '박서연', rrn: '901010-2000011', address: '대전 유성구', phone: '010-1111-2222', bankName: '국민은행', bankAccount: '123-45-678903', reason: '신규 선정' },
        { id: 'c-2', changeType: '변경', name: '김영미', rrn: '850808-2000008', address: '대전 유성구', phone: '010-3333-4444', bankName: '농협', bankAccount: '808-02-030457', reason: '2027년부터 전수자' },
    ],
});

test('명단·변경 .hwpx: 「변경 및 신규」 제목 문단에 pageBreak="1" 이 걸려 다음 쪽에서 시작한다', async () => {
    const xml = await readZipEntry(generateRosterHwpxDocument(sampleRoster()), 'Contents/section0.xml');
    assert.ok(xml, 'Contents/section0.xml 이 있어야 한다');

    const titleAt = xml.indexOf('년 전수장학생 변경 및 신규');
    assert.ok(titleAt > 0, '「변경 및 신규」 제목 문단이 있어야 한다');
    const openAt = xml.lastIndexOf('<hp:p ', titleAt);
    assert.ok(openAt >= 0, '제목을 감싸는 문단이 있어야 한다');
    const tag = xml.slice(openAt, xml.indexOf('>', openAt) + 1);
    assert.match(tag, /pageBreak="1"/, '제목 문단에 pageBreak="1" (문단 앞 쪽 나눔)');

    // 제목 바로 앞에는 빈 문단이 아니라 명단표 문단(</hp:p>)이 끝난다 — 다음 쪽 맨 위 빈 줄 방지
    assert.ok(xml.slice(0, openAt).endsWith('</hp:p>'), '제목 앞 빈 문단이 없어야 한다');
    // 명단표(첫 쪽)는 쪽 나눔 없이 시작한다
    const firstParaTag = xml.slice(xml.indexOf('<hp:p '), xml.indexOf('>', xml.indexOf('<hp:p ')) + 1);
    assert.match(firstParaTag, /pageBreak="0"/);
    // 새 구분(전수자·이수자)도 표에 그대로 들어간다
    assert.ok(xml.includes('전수자') && xml.includes('이수자'), '전수자·이수자 구분이 명단표에 출력된다');
});

test('명단·변경 .hwpx: 변경 항목이 없으면 「변경 및 신규」 섹션 자체가 없다', async () => {
    const roster = sampleRoster();
    roster.changes = [];
    const xml = await readZipEntry(generateRosterHwpxDocument(roster), 'Contents/section0.xml');
    assert.ok(xml);
    assert.ok(!xml.includes('전수장학생 변경 및 신규'));
});
