import { useEffect, useState } from "react";
import { DEFAULT_TABS } from "@/filter/tabs";
import { FilterState, watchFilterState } from "@/filter/store";

/** 필터와 수집 창 탭을 읽기만 하는 곳(팝업)용. 저장소가 바뀌면 따라간다. loaded 전의 값은 기본값이다 */
export default function useFilterState(): FilterState & { loaded: boolean } {
    const [state, setState] = useState({ filters: [], tabs: DEFAULT_TABS, loaded: false } as FilterState & { loaded: boolean });
    useEffect(() => watchFilterState(s => setState({ ...s, loaded: true })), []);
    return state;
}
