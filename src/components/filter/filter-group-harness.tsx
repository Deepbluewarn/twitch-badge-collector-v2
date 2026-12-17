/** 테스트용 필터 context. 실제 useFilterGroup이 가짜 저장소(fakeBrowser)를 읽고 쓴다. 알림은 addAlert로 모은다 */
import React from 'react';
import { vi } from 'vitest';
import { AlertContext } from '@/context/Alert';
import { FilterGroupContext } from '@/context/FilterGroup';
import useFilterGroup from '@/hooks/useFilterGroup';
import type { SettingInterface } from '@/interfaces/setting';

function Inner({ platform, children }: { platform: SettingInterface['platform']; children: React.ReactNode }) {
    const hooks = useFilterGroup(platform);
    return <FilterGroupContext.Provider value={hooks}>{children}</FilterGroupContext.Provider>;
}

export function FilterGroupTestProvider({ platform = 'chzzk', addAlert = vi.fn(), children }: { platform?: SettingInterface['platform']; addAlert?: (...args: any[]) => void; children: React.ReactNode }) {
    return (
        <AlertContext.Provider value={{ alerts: [], setAlerts: vi.fn(), addAlert }}>
            <Inner platform={platform}>{children}</Inner>
        </AlertContext.Provider>
    );
}
