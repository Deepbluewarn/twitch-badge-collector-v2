import { createContext, useContext } from "react";
import type useFilterGroup from "@/hooks/useFilterGroup";

/** 설정 페이지의 필터와 수집 창 탭. 바꾸는 일은 run(명령)으로 한다(src/filter/commands.ts) */
export type FilterGroupHooks = ReturnType<typeof useFilterGroup>;

export const FilterGroupContext = createContext<FilterGroupHooks | undefined>(undefined);

export function useFilterGroupContext() {
  const context = useContext(FilterGroupContext);

  if (typeof context === 'undefined') {
    throw new Error("FilterGroupContext must be within a FilterGroupContext.Provider");
  }

  return context;
}
