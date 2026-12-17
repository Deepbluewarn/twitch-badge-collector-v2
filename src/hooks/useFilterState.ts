import { useEffect, useState } from "react";
import { DEFAULT_TABS } from "@/filter/tabs";
import { FilterState, watchFilterState } from "@/filter/store";

/** 필터와 수집 창 탭을 읽기만 하는 곳(팝업)용. 저장소가 바뀌면 따라간다 */
export default function useFilterState(): FilterState {
    const [state, setState] = useState<FilterState>({ filters: [], tabs: DEFAULT_TABS });
    useEffect(() => watchFilterState(setState), []);
    return state;
}
