import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../public/_locales/', `file://${__dirname}/`).pathname;

// 이름이 길면 스토어가 올린 파일을 거절한다(Chrome은 75자, Firefox 검사기 addons-linter는 45자까지)
describe('확장 이름', () => {
    it.each(readdirSync(root))('%s: Badge Collector 뒤에 설명이 붙고 45자를 넘지 않는다', lang => {
        const name: string = JSON.parse(readFileSync(`${root}${lang}/messages.json`, 'utf8')).ExtensionName.message;
        expect(name.startsWith('Badge Collector - ')).toBe(true);
        expect(name.length).toBeLessThanOrEqual(45);
    });

    it('팝업 머리글은 긴 스토어 이름을 쓰지 않는다', () => {
        expect(readFileSync(`${__dirname}/../entrypoints/popup/main.tsx`, 'utf8')).not.toContain("getMessage('ExtensionName')");
    });
});
