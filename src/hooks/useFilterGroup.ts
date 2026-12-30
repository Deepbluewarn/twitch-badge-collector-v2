import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAlertContext } from "../context/Alert";
import { ChatInfo } from "../interfaces/chat";
import { CompositeFilterElement } from "../interfaces/filter";
import { SettingInterface } from "@/interfaces/setting";
import { DEFAULT_TABS, evaluateTabs } from "@/filter/tabs";
import { FilterState, readFilterState, watchFilterState, writeFilterState } from "@/filter/store";
import { FilterCommand, FilterCommandResult, FilterRejection, runFilterCommand } from "@/filter/commands";
import { markUsage } from "@/telemetry/usage-mark";

/** run()의 결과. undo는 저장소 최신 상태에 이 명령만 되돌린다 */
export type FilterRunResult =
    | (Omit<Extract<FilterCommandResult, { ok: true }>, 'undo' | 'state'> & { undo?: () => void })
    | Extract<FilterCommandResult, { ok: false }>;

const EMPTY: FilterState = { filters: [], tabs: DEFAULT_TABS };

/**
 * 사용자의 Filter Group과 수집 창 탭. 저장소(src/filter/store.ts)를 따라가고, 바꾸는 일은 run(명령)으로만 한다
 * (src/filter/commands.ts). 이 hook은 명령 결과를 저장하고 거절 알림을 띄우는 일만 한다.
 *
 * - `filterGroupRef`는 *현재 platform*으로 거른 부분집합. `checkFilter`가 React 밖 MutationObserver 콜백에서
 *   불려도 최신 값을 보게 한다.
 * - 자기가 쓴 값이 저장소 변경으로 돌아오면 무시한다. 그사이 다른 명령을 돌렸으면 옛 값으로 되돌아가기 때문.
 *
 * @param platform 현재 Host page의 platform. ref에 담길 필터를 이 platform으로 한정.
 */
export default function useFilterGroup(platform: SettingInterface['platform']) {
    const [state, setState] = React.useState<FilterState>(EMPTY);
    const stateRef = useRef<FilterState>(EMPTY);
    const loaded = useRef(false);
    /** 쓴 뒤 아직 돌아오지 않은 값(JSON). 돌아온 변경이 이 중 하나면 내가 쓴 것 */
    const pending = useRef<string[]>([]);
    const filterGroupRef = useRef<CompositeFilterElement[]>([]);
    const { addAlert, setAlerts } = useAlertContext();
    const { t } = useTranslation();

    const platformRef = useRef(platform);
    const apply = useCallback((next: FilterState) => {
        stateRef.current = next;
        filterGroupRef.current = next.filters.filter(af => af.platform === platformRef.current);
        setState(next);
    }, []);

    useEffect(() => watchFilterState(next => {
        const json = JSON.stringify(next);
        const mine = pending.current.indexOf(json);
        if (mine >= 0) {
            pending.current.splice(0, mine + 1);
            return;
        }
        loaded.current = true;
        apply(next);
    }), [apply]);

    useEffect(() => {
        platformRef.current = platform;
        filterGroupRef.current = stateRef.current.filters.filter(af => af.platform === platform);
    }, [platform]);

    /** 저장하지 못했다. 저장된 상태로 화면을 되돌리고 알린다. 먼저 띄운 "추가되었습니다", "되돌리기"는 틀린 말이 되어 지운다 */
    const onWriteFailed = useCallback(async () => {
        setAlerts([{ message: t('alert.filter_save_failed'), serverity: 'error', ttl: 8000 }]);
        try {
            let seen: FilterState, stored: FilterState;
            // 읽는 사이 다른 명령을 돌렸으면 그 결과까지 다시 읽는다
            do { seen = stateRef.current; stored = await readFilterState(); } while (stateRef.current !== seen);
            pending.current = [];
            apply(stored);
        } catch { /* 읽지도 못하면 화면은 그대로 둔다. 알림은 이미 떠 있다 */ }
    }, [apply, setAlerts, t]);

    const commit = useCallback((next: FilterState) => {
        const prev = stateRef.current;
        apply(next);
        const changed = {
            ...(next.filters !== prev.filters ? { filters: next.filters } : {}),
            ...(next.tabs !== prev.tabs ? { tabs: next.tabs } : {}),
        };
        if (!Object.keys(changed).length) return;
        if (changed.filters && JSON.stringify(next.filters) !== JSON.stringify(prev.filters)) markUsage('filterEdit');
        pending.current.push(JSON.stringify(next));
        writeFilterState(changed).catch(onWriteFailed);
    }, [apply, onWriteFailed]);

    const reject = useCallback((cmd: FilterCommand, reason: FilterRejection) => {
        if (reason === 'not_found' || reason === 'last_tab') return;
        const message = reason === 'duplicate' ? t('alert.filter_already_exist')
            : reason === 'empty_sub_filter_value' && cmd.type === 'add' ? t('alert.no_value_filter')
            : t(`alert.filter_validation.${reason}`);
        addAlert({ message, serverity: 'warning' });
    }, [addAlert, t]);

    const run = useCallback((cmd: FilterCommand): FilterRunResult => {
        // 다 읽기 전에 쓰면 저장된 필터를 빈 목록 위의 결과로 덮는다
        if (!loaded.current) return { ok: false, reason: 'not_found' };
        const r = runFilterCommand(stateRef.current, cmd);
        if (!r.ok) {
            reject(cmd, r.reason);
            return r;
        }
        commit(r.state);
        // 몇 개는 넣고 몇 개는 같은 필터라 건너뛰었다. 가져오기는 결과 알림에 건너뛴 수를 함께 적는다(FilterIO)
        if (r.skipped > 0 && cmd.type !== 'import') addAlert({ message: t('alert.filter_already_exist'), serverity: 'warning' });
        const { state: _, undo, ...rest } = r;
        return { ...rest, ...(undo ? { undo: () => commit(undo(stateRef.current)) } : {}) };
    }, [commit, reject, addAlert, t]);

    /** 탭마다 따로 판정한다(src/filter/tabs.ts). 탭이 하나면 예전 판정과 같다 */
    const checkFilter = useCallback((chat: ChatInfo, channelId?: string | null) =>
        evaluateTabs(chat, filterGroupRef.current, stateRef.current.tabs, channelId), []);

    return useMemo(() => ({
        filterGroup: state.filters, tabs: state.tabs, filterGroupRef, run, checkFilter,
        /** 저장된 필터를 읽었나 */
        loaded: state !== EMPTY,
    }), [state, run, checkFilter]);
}
