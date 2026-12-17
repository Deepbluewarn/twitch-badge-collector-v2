// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import i18n from '@/translate/i18n';
import { ChannelRail, VIEW_ALL } from './ChannelRail';

const channels = [{ id: 'c1', name: '나나양', count: 1 }];
const renderRail = () => render(<ChannelRail total={6} common={5} channels={channels} view={VIEW_ALL} onView={() => {}} />);

describe('필터 목록 왼쪽 채널 목록', () => {
    afterEach(cleanup);

    it('공통과 채널 줄 위에 「채널」 제목이 보인다(닉네임 칩과 헷갈리지 않게)', () => {
        renderRail();
        const nav = screen.getByRole('navigation');
        const heading = screen.getByText(i18n.t('common.channel'), { selector: 'div' });
        const common = screen.getByRole('button', { name: new RegExp(i18n.t('filter_list.channel_none')) });
        const all = screen.getByRole('button', { name: new RegExp(i18n.t('filter_list.channel_all')) });
        const channel = screen.getByRole('button', { name: /나나양/ });
        // 순서: 모든 필터, 채널 제목, 공통, 채널들
        const order = [...nav.querySelectorAll('button, div > div')].filter(e => [all, heading, common, channel].includes(e as HTMLElement));
        expect(order).toEqual([all, heading, common, channel]);
    });

    it('공통 줄은 채널 말로 부른다', () => {
        expect(i18n.t('filter_list.channel_none', { lng: 'ko' })).toBe('모든 채널 공통');
    });
});
