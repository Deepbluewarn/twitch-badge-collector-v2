import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { PROCESSED_CHAT_CLASS, cloneListId } from './chat-attributes';

/**
 * 외부 확장이 참조하는 이름. 함께 쓰는 사용자의 화면이 깨지지 않게 값을 고정한다.
 *  - #tbc-clone__chzzkui: 이 안의 줄은 복사본으로 보고 모으지 않는다. 바뀌면 같은 채팅이 두 번 모인다.
 *  - .tbcv2-highlight: 이 줄에는 왼쪽 막대를 그리지 않는다. 바뀌면 두 확장의 막대가 겹친다.
 * 실패하면 이름을 되돌린다. 꼭 바꿔야 하면 옛 이름도 함께 남긴다.
 */
const WHY = '다른 확장이 참조하는 이름이다. 바꾸면 함께 쓰는 사용자의 화면이 깨진다 (이 파일 머리 주석 참고)';
const read = (path: string) => readFileSync(path, 'utf8');

describe('외부 확장이 참조하는 이름', () => {
    it('복제 목록 id와 강조 클래스의 값이 그대로다', () => {
        expect(cloneListId('chzzk'), WHY).toBe('tbc-clone__chzzkui');
        expect(PROCESSED_CHAT_CLASS, WHY).toBe('tbcv2-highlight');
    });

    it('수집 창과 채팅 줄에 실제로 붙인다', () => {
        expect(read('src/components/Extension/Local.tsx'), WHY).toContain('id={cloneListId(type)}');
        expect(read('src/hooks/useChatStream.ts'), WHY).toContain('classList.add(PROCESSED_CHAT_CLASS)');
    });

    it('치지직 스타일도 같은 이름을 쓴다', () => {
        const css = read('src/entrypoints/chzzk.content/style.css');
        expect(css, WHY).toContain('#tbc-clone__chzzkui {');
        expect(css, WHY).toContain('.tbcv2-highlight > :first-child::after');
    });
});
