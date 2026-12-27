import { nanoid } from 'nanoid';
import type { AtomicFilterElement, CompositeFilterElement, FilterCategory } from '@/interfaces/filter';
import type { SettingInterface } from '@/interfaces/setting';
import type { FilterDraft } from './ai-json';
import { getAdapter } from '@/platform';

/**
 * 필터 추가 창의 초안. 조건 줄을 바꾸는 일과 초안을 필터로 만드는 일을 두 폼(기본, 고급), AI로 채우기가 함께 쓴다.
 * 줄은 늘 새 객체로 돌려준다(줄 객체를 고치면 폼 상태와 대화상자가 함께 바뀐다).
 */

/**
 * 조건 종류를 바꾼다. 채팅 종류는 글자를 쓰지 않아 고르면 그 플랫폼 첫 종류로, 벗어나면 빈 칸으로.
 * 그 밖에는 적던 글자(text, 없으면 지금 값)를 이어 간다. 고른 사람은 닉네임 조건에만, "N 이상"은 채팅 종류에만 붙어 뗀다.
 */
export function changeCategory(row: AtomicFilterElement, category: FilterCategory, platform: SettingInterface['platform'], text?: string): AtomicFilterElement {
    const { userId: _, userImage: __, min: ___, ...rest } = row;
    const value = category === 'kind' ? getAdapter(platform).chatKinds[0]
        : row.category === 'kind' ? '' : text ?? row.value;
    return { ...rest, category, value };
}

/** 칸에 적은 글자. 배지 조건은 이름 칸이고(값은 배지 식별자), 나머지는 값 칸 */
export const setRowText = (row: AtomicFilterElement, text: string): AtomicFilterElement =>
    row.category === 'badge' ? { ...row, badgeName: text } : { ...row, value: text };

export interface DraftChannel { id: string; name: string; image?: string }

/** 초안을 새 필터로. 적용 채널은 모든 초안에 같이 붙는다. 탭이 없는 초안은 추가 명령이 고른 탭에 넣는다 */
export function draftsToFilters(drafts: FilterDraft[], channel: DraftChannel, platform: SettingInterface['platform']): CompositeFilterElement[] {
    return drafts.map(d => ({
        filterType: d.type,
        id: nanoid(),
        filterNote: d.note ?? '',
        filters: d.rows,
        ...(d.tabId ? { tabId: d.tabId } : {}),
        platform,
        filterChannelId: channel.id,
        filterChannelName: channel.name,
        filterChannelImage: channel.image,
    }));
}
