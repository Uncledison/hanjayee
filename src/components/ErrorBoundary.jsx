import { Component } from 'react';

// 렌더링 오류가 나면 React가 화면 전체를 비우므로, 빈 화면 대신 안내를 보여준다.
class ErrorBoundary extends Component {
    state = { hasError: false };

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error, info) {
        console.error('화면 표시 오류:', error, info);
    }

    render() {
        if (!this.state.hasError) return this.props.children;
        return (
            <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-4 text-center">
                <p className="text-slate-600">화면을 표시하는 중 오류가 발생했습니다.</p>
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold"
                >
                    다시 불러오기
                </button>
            </div>
        );
    }
}

export default ErrorBoundary;
