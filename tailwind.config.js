/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                // 전수노트 주 포인트 — 최종 로고의 책등 딥 네이비(#1E3552, 호버 #16283E).
                // 기존 indigo 유틸리티를 그대로 딥 네이비 계열로 바꾼다.
                indigo: {
                    50: '#EEF2F7',
                    100: '#DCE6F1',
                    200: '#BDD0E4',
                    300: '#90AECA',
                    400: '#5C81A8',
                    500: '#1E3552',
                    600: '#16283E',
                    700: '#122236',
                    800: '#0E1B2B',
                    900: '#0A1521',
                    950: '#060D15',
                },
            },
            boxShadow: {
                glass: '0 10px 34px -12px rgba(30, 53, 82, 0.22), 0 2px 8px rgba(30, 53, 82, 0.05)',
                'glass-sm': '0 4px 16px -6px rgba(30, 53, 82, 0.16)',
            },
        },
    },
    plugins: [],
}
