// 미리보기·목록 화면이 함께 쓰는 표시 도우미 — hwpxGenerator 의 문서 규칙을 그대로 따른다.

import { formatRoleCaption } from './studentRoles';

/** 참석자 이름 목록 (고정 참석자 + 직접 입력) */
export const attendeeListOf = (lecture) => {
    const list = [...((lecture && lecture.attendees) || [])];
    if (lecture && lecture.customAttendees) {
        list.push(
            ...lecture.customAttendees
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
        );
    }
    return list;
};

/** '구여필 외 3명' 요약 */
export const attendeeSummaryOf = (lecture) => {
    const list = attendeeListOf(lecture);
    if (list.length === 0) return '참석자 없음';
    if (list.length === 1) return list[0];
    return `${list[0]} 외 ${list.length - 1}명`;
};

/** 목록에 보여 줄 강습 이름 — 내용 첫 줄, 없으면 장소, 없으면 구분 */
export const lectureTitleOf = (lecture) => {
    const firstLine = String((lecture && lecture.content) || '')
        .split('\n')[0]
        .trim();
    if (firstLine) return firstLine;
    const place = String((lecture && lecture.location) || '').trim();
    if (place) return place;
    return (lecture && lecture.category) || '강습';
};

/** 달력 칸에 보여 줄 짧은 이름 — 끝의 괄호 설명은 떼어 짧게 */
export const lectureShortLabel = (lecture) => {
    if (!lecture) return '';
    const contentLine = String(lecture.content || '')
        .split('\n')[0]
        .trim();
    if (contentLine) return contentLine.replace(/\s*\([^)]*\)\s*$/, '').trim() || contentLine;
    return lecture.category || '강습';
};

/** 강의 구분이 교육·전체모임이 아니면 공연·발표회·대회 등 행사 */
export const isEventCategory = (category) => {
    const c = String(category || '').trim();
    return Boolean(c) && c !== '교육' && c !== '전체모임';
};

/** 사진 통합 보고서 캡션 — "{이름} {역할}" (+ 행사면 "(장소)") — 역할은 강의 날짜(lecture.date) 기준 */
export const lecturePhotoCaption = (lecture, photo, roleLists) => {
    const base = formatRoleCaption(photo && photo.attendee_name, roleLists, lecture && lecture.date);
    const place = String((lecture && lecture.location) || '').trim();
    if (place && isEventCategory(lecture && lecture.category)) return `${base} (${place})`;
    return base;
};

export const formatKoreanDate = (date) =>
    `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`;

export const formatDotDate = (dateStr) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
    if (!m) return String(dateStr || '');
    return `${m[1]}. ${Number(m[2])}. ${Number(m[3])}.`;
};

export const formatSpacedName = (name) => String(name || '').trim().split('').join(' ');
