import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter, Routes, Route, Navigate } from "react-router-dom";
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { hashFromLegacy } from "./legacy-path";
import "./setting.css";
import useExtensionGlobalSetting from "@/hooks/useGlobalSettingExtension";
import useFilterGroup from "@/hooks/useFilterGroup";
import useAlert from "@/hooks/useAlert";
import { GlobalSettingContext, useGlobalSettingContext } from "@/context/GlobalSetting";
import { AlertContext } from "@/context/Alert";
import { useResolvedDarkMode } from "@/hooks/useResolvedDarkMode";
import AlertContainer from "@/components/AlertContainer";
import { FilterGroupContext } from "@/context/FilterGroup";
import Filter from "@/components/Filter";
import TemplateSetting from "@/components/TemplateSetting";
import Archive from "@/components/Archive";
import GeneralSetting from "@/components/GeneralSetting";
import SettingLayout from "@/components/SettingLayout";
import "@/render/chzzk-chat.css";
import i18n from '@/translate/i18n';
import { useTranslation } from 'react-i18next';
import TranslationNotice from '@/components/TranslationNotice';
import { useDocumentTheme } from "@/ui/useDocumentTheme";
import { markUsage } from "@/telemetry/usage-mark";

function App() {
  const { globalSetting, dispatchGlobalSetting } = useExtensionGlobalSetting();
  const { alerts, setAlerts, addAlert } = useAlert();
  // 사용자 설정(system/light/dark)을 boolean으로 해석. 'system'이면 prefers-color-scheme 따라감.
  const isDark = useResolvedDarkMode(globalSetting.darkTheme);
  useDocumentTheme(isDark);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        refetchOnMount: false,
      },
    },
    queryCache: new QueryCache({
      onError: () =>
        addAlert({ serverity: "error", message: i18n.t('alert.network_error') }),
    }),
  });

  return (
      <GlobalSettingContext.Provider
        value={{ globalSetting, dispatchGlobalSetting }}
      >
        <AlertContext.Provider value={{ alerts, setAlerts, addAlert }}>
          <QueryClientProvider client={queryClient}>
            <AlertContainer />
            <SettingTranslationNotice />
            <Router />
          </QueryClientProvider>
        </AlertContext.Provider>
      </GlobalSettingContext.Provider>
  );
}

function SettingTranslationNotice() {
  const { t, i18n } = useTranslation();
  return (
    <TranslationNotice
      language={i18n.resolvedLanguage ?? i18n.language}
      message={t('translation_notice')}
      dismissLabel={t('common.dismiss')}
      flat
    />
  );
}

function Router() {
  const { globalSetting } = useGlobalSettingContext();
  const _filterGroupHooks = useFilterGroup(globalSetting.platform, false);

  return (
    <FilterGroupContext.Provider value={_filterGroupHooks}>
      <HashRouter>
        <Routes>
          <Route element={<SettingLayout />}>
            <Route path="/filter" element={<Filter />} />
            <Route path="/general" element={<GeneralSetting />} />
            <Route path="/template" element={<TemplateSetting />} />
            <Route path="/archive/:channel?" element={<Archive />} />
            <Route path="/my-chats/:channel?" element={<Archive key="mine" mine />} />
            <Route path="*" element={<Navigate to="/filter" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </FilterGroupContext.Provider>
  );
}

// 화면 이동이 브라우저 기록에 남도록 해시 주소를 쓴다. 옛 주소로 열리면 먼저 바꿔 둔다
const legacy = hashFromLegacy(window.location.href);
if (legacy) history.replaceState(null, '', legacy);

markUsage('settingOpen');

ReactDOM.createRoot(document.getElementById("root") as Element).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
