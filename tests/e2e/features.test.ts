import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { SETTING_FLAGS, USAGE_FLAGS } from '@/telemetry/flags';
import { ALONE, allPairs, AXES, COMBOS, covered } from './combos';
import { featureList } from './features';

/**
 * 기능 목록(features.ts)이 코드, 시험과 맞는지 본다.
 *  - 설정, 설정 화면의 줄, 이용 기록 항목, 간소화 카드를 새로 만들고 목록에 안 적으면 실패한다
 *  - 목록에 적고 시험을 안 쓰면 실패한다. 설정 화면 시험(저절로 생김)만으로는 통과하지 않는다
 */
const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
interface Spec { file: string; title: string; tests: { annotations: { type: string; description?: string }[] }[] }
interface Suite { suites?: Suite[]; specs?: Spec[]; title: string }

const own = (get: (f: typeof featureList[number]) => string[] | undefined) => featureList.flatMap(f => get(f) ?? []).sort();
const same = (listed: string[], inCode: string[]) => {
    expect(inCode.length).toBeGreaterThan(5);
    expect({ '목록에 없음': inCode.filter(k => !listed.includes(k)), '코드에 없음': listed.filter(k => !inCode.includes(k)), '두 번 적음': listed.filter((k, i) => listed.indexOf(k) !== i) })
        .toEqual({ '목록에 없음': [], '코드에 없음': [], '두 번 적음': [] });
};

describe('기능 목록과 코드가 같다', () => {
    it('설정 값', () => {
        const body = /export interface SettingInterface \{([\s\S]*?)\n\}/.exec(read('src/interfaces/setting.ts'))![1];
        const extra = ['containerRatio', 'chzzkChatWidth', 'disabledChannels', 'disabledPlatforms']; // SettingInterface 밖에 따로 저장하는 값
        same(own(f => f.settings), [...[...body.matchAll(/^ {4}(\w+)\??:/gm)].map(m => m[1]), ...extra]);
    });
    it('설정 화면의 줄', () => {
        const rows = [...read('src/components/GeneralSetting.tsx').matchAll(/\bkey: '(\w+)', label/g)].map(m => m[1]);
        same(own(f => f.rows ?? [f.toggle?.key, f.choice?.key].filter(k => k !== undefined)), [...new Set(rows)]);
    });
    it('이용 기록 항목', () => { same(own(f => f.flags), [...new Set<string>([...USAGE_FLAGS, ...SETTING_FLAGS])]); });
    it('간소화가 접는 카드', () => {
        const cards = ['chzzk', 'twitch'].flatMap(p => [...read(`src/content-scripts/${p}/slim-chat.ts`).matchAll(/label: '(\w+)'/g)].map(m => m[1]));
        same(own(f => f.cards), [...new Set(cards)]);
    });
});

describe('설정 조합', () => {
    it('모든 설정이 조합에 들어가거나, 빼는 까닭이 적혀 있다', () => {
        const body = /export interface SettingInterface \{([\s\S]*?)\n\}/.exec(read('src/interfaces/setting.ts'))![1];
        same([...Object.keys(AXES).filter(k => k !== 'socket'), ...Object.keys(ALONE)], [...body.matchAll(/^ {4}(\w+)\??:/gm)].map(m => m[1]));
    });
    it('어떤 두 값을 골라도 함께 켜지는 조합이 있고, 조합은 적다', () => {
        const have = covered(COMBOS);
        expect(allPairs().filter(p => !have.has(p))).toEqual([]);
        expect(COMBOS.length).toBeLessThanOrEqual(16);
    });
});

describe('기능마다 시험이 있다', () => {
    const tests: { file: string; title: string; ids: string[] }[] = [];
    beforeAll(() => {
        const out = execFileSync('npx', ['playwright', 'test', '-c', 'tests/e2e/playwright.config.ts', '--list', '--reporter', 'json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, E2E_LIVE: '' } });
        const walk = (s: Suite, path: string) => {
            for (const x of s.suites ?? []) walk(x, `${path} ${x.title}`);
            for (const x of s.specs ?? []) tests.push({ file: x.file, title: `${path} ${x.title}`, ids: x.tests.flatMap(t => t.annotations.filter(a => a.type === 'covers').map(a => a.description!)) });
        };
        for (const s of (JSON.parse(out) as { suites: Suite[] }).suites) walk(s, '');
    }, 60_000);
    // 설정 화면에서 값이 저장되는지만 보는 시험은 세지 않는다. 테마만은 설정 화면이 그 기능이 보이는 곳이다
    const does = (id: string) => tests.filter(t => t.ids.includes(id) && (t.file !== 'settings.spec.ts' || !featureList.some(f => f.id === id && (f.toggle || f.choice)) || id === 'theme'));

    it('하는 일을 보는 시험', () => { expect(featureList.filter(f => !does(f.id).length).map(f => f.id)).toEqual([]); });
    it('live: true면 실제 방송에서 도는 @live 시험', () => {
        expect(featureList.filter(f => f.live === true && !does(f.id).some(t => t.title.includes('@live'))).map(f => f.id)).toEqual([]);
    });
    it('@live 시험이 있으면 live: true', () => {
        expect(featureList.filter(f => f.live !== true && does(f.id).some(t => t.title.includes('@live'))).map(f => f.id)).toEqual([]);
    });
});
