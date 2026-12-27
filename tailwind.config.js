/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                // 전수노트 포인트 컬러 — 송묵(#2A4A4D). 기존 indigo 유틸리티를 그대로 송묵 계열로 바꾼다.
                indigo: {
                    50: '#EEF4F3',
                    100: '#DCE9E7',
                    200: '#BFD6D2',
                    300: '#93B7B2',
                    400: '#64928C',
                    500: '#2A4A4D',
                    600: '#223E40',
                    700: '#1B3234',
                    800: '#152829',
                    900: '#0F1E1F',
                    950: '#081112',
                },
            },
            boxShadow: {
                glass: '0 10px 34px -12px rgba(42, 74, 77, 0.18), 0 2px 8px rgba(42, 74, 77, 0.05)',
                'glass-sm': '0 4px 16px -6px rgba(42, 74, 77, 0.14)',
            },
        },
    },
    plugins: [],
}
