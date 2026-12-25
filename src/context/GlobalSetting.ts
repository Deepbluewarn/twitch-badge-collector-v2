import { SettingInterface, SettingReducerAction } from "@/interfaces/setting";
import React, { useContext } from "react";

export const GlobalSettingContext = React.createContext<{globalSetting: SettingInterface, dispatchGlobalSetting: React.Dispatch<SettingReducerAction>, /** 저장값을 읽었나. false인 동안 globalSetting은 기본값이다 */ settingLoaded?: boolean} | undefined>(undefined);

export function useGlobalSettingContext() {
    const context = useContext(GlobalSettingContext);
    
    if (typeof context === 'undefined') {
        throw new Error("GlobalSettingContext must be within GlobalSettingProvider");
    }

    return context;
}