import { Component, type ReactNode } from 'react';
import { Logger } from '@/utils/logger';

/**
 * 수집 창의 버튼 하나를 채팅과 떼어 놓는다. 안에서 예외가 나면 그 버튼만 사라지고 채팅은 남는다.
 * 감싼 컴포넌트가 그리는 동안 난 예외만 막는다. JSX 안에서 바로 계산하는 값은 바깥에서 난 예외라 막지 못하므로,
 * 버튼은 컴포넌트로 만들어 넣는다.
 */
export class PartBoundary extends Component<{ name: string; onFail?: () => void; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch(e: unknown) {
        Logger('PartBoundary', `${this.props.name}: ${e}`);
        this.props.onFail?.();
    }
    render() { return this.state.failed ? null : this.props.children; }
}
