// @vitest-environment happy-dom
import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import type { CompositeFilterElement } from '@/interfaces/filter';
import type { PlatformAdapter } from '@/platform';

vi.stubGlobal('browser', fakeBrowser);
const { EMPTY_TEST, FilterTesterPanel, useFilterTest } = await import('./FilterTester');
const { FilterList } = await import('./FilterList');

const adapter = { chatKinds: ['donation', 'subscriber', 'subscription', 'emote_only'], getBadgeImageUrl: (v: string) => `https://img/${v}`, getBadgeIdentity: (u: string) => u } as unknown as PlatformAdapter;
const noop = () => {};
const actions = { editAtom: noop, addAtom: noop, removeAtom: noop, setChannel: noop, removeChannel: noop, setNote: noop, removeNote: noop, rotateType: noop, setColor: noop, removeColor: noop, deleteMany: noop };

const rules: CompositeFilterElement[] = [
    { id: 'inc', platform: 'chzzk', filterType: 'include', filterNote: '', filters: [{ id: 'a', category: 'name', type: 'include', value: 'abc' }] },
    { id: 'exc', platform: 'chzzk', filterType: 'exclude', filterNote: '', filters: [{ id: 'b', category: 'keyword', type: 'include', value: '광고' }] },
    // 조건 두 개(AND)
    { id: 'and', platform: 'chzzk', filterType: 'include', filterNote: '', filters: [
        { id: 'c1', category: 'name', type: 'include', value: 'zzz' },
        { id: 'c2', category: 'keyword', type: 'include', value: '공지' },
    ] },
];

function Harness() {
    const [input, setInput] = useState(EMPTY_TEST);
    const result = useFilterTest(input, rules, adapter);
    return (
        <>
            <FilterList rows={rules} adapter={adapter} actions={actions} test={result.rows} />
            <FilterTesterPanel input={input} onInput={setInput} result={result} rules={rules} adapter={adapter} onClose={noop} />
        </>
    );
}

const verdict = () => screen.getByRole('status').textContent ?? '';
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(i18n.t(label)), { target: { value } });

describe('필터 시험의 채팅 종류', () => {
    afterEach(cleanup);
    it('종류를 켜고 금액을 적으면 "N 이상" 필터에 반영된다', () => {
        const kindRules: CompositeFilterElement[] = [{ id: 'k', platform: 'chzzk', filterType: 'include', filterNote: '', filters: [{ id: 'k1', category: 'kind', type: 'include', value: 'donation', min: '10000' }] }];
        function H() {
            const [input, setInput] = useState(EMPTY_TEST);
            return <FilterTesterPanel input={input} onInput={setInput} result={useFilterTest(input, kindRules, adapter)} rules={kindRules} adapter={adapter} onClose={noop} />;
        }
        render(<H />);
        const chip = screen.getByRole('button', { name: new RegExp(`${i18n.t('filter.kind.donation')}$`) });
        fireEvent.click(chip);
        expect(verdict()).toContain(i18n.t('filter_test.not_collected'));
        type('filter_test.amount.donation', '10,000');
        expect(verdict()).toContain(i18n.t('filter_test.collected'));
        fireEvent.click(chip);
        expect(verdict()).toContain(i18n.t('filter_test.not_collected'));
    });
});

describe('필터 시험', () => {
    it("'아님' 조건만 맞은 필터는 일부 맞음으로 띄우지 않는다", () => {
        const notRules: CompositeFilterElement[] = [{ id: 'n', platform: 'chzzk', filterType: 'include', filterNote: '', filters: [
            { id: 'n1', category: 'name', type: 'include', value: 'zzz' },
            { id: 'n2', category: 'keyword', type: 'exclude', value: '광고' },
        ] }];
        let rows: Map<string, { state: string }> | undefined;
        function Probe() { rows = useFilterTest(EMPTY_TEST, notRules, adapter).rows; return null; }
        render(<Probe />);
        expect(rows!.get('n')!.state).toBe('miss');
    });

    afterEach(cleanup);

    it('결과 색은 수집 창처럼 탭 색이 필터 색보다 앞선다', () => {
        const colored: CompositeFilterElement[] = [{ ...rules[0], markerColor: '#00ff00' }];
        const input = { ...EMPTY_TEST, nickname: 'abc' };
        let color = '';
        function Probe({ tab }: { tab?: string }) { color = useFilterTest(input, colored, adapter, tab).color; return null; }
        const { rerender } = render(<Probe />);
        expect(color).toBe('#00ff00');
        rerender(<Probe tab="#ff0000" />);
        expect(color).toBe('#ff0000');
    });

    it('아무것도 안 넣으면 수집 안 됨', () => {
        render(<Harness />);
        expect(verdict()).toContain(i18n.t('filter_test.not_collected'));
    });

    it('포함 필터에 맞으면 수집됨', () => {
        render(<Harness />);
        type('filter_test.nickname', 'ABC');
        expect(verdict()).toContain(i18n.t('filter_test.collected'));
        expect(verdict()).toContain('@abc');
    });

    it('제외 필터에 걸리면 포함 필터에 맞아도 제외됨', () => {
        render(<Harness />);
        type('filter_test.nickname', 'abc');
        type('filter_test.message', '광고합니다');
        expect(verdict()).toContain(i18n.t('filter_test.excluded'));
    });

    it('조건 여러 개인 필터는 맞은 조건 ✓, 안 맞은 조건 ✕', () => {
        render(<Harness />);
        type('filter_test.message', '공지 확인');
        expect(screen.getAllByLabelText('✓')).toHaveLength(1);   // “공지” 맞음
        expect(screen.getAllByLabelText('✕')).toHaveLength(1);   // @zzz 안 맞음
        expect(verdict()).toContain(i18n.t('filter_test.not_collected'));
        type('filter_test.nickname', 'zzz');
        expect(verdict()).toContain(i18n.t('filter_test.collected'));
    });
});
