import { createContext, useEffect, useLayoutEffect, useState } from "react";
import {
  DEFAULT_CABINET_APPEARANCE, type CabinetAppearanceSettings,
} from "../../../core/src/domains/cabinet/appearance";
import { apiFetch } from "@munar/client/api";
import { usePageRefresh } from "@munar/client/use-page-refresh";

export const CABINET_APPEARANCE_PATH = "/v1/settings/cabinet-appearance";

export const CabinetAppearanceContext = createContext<{
  settings: CabinetAppearanceSettings | null;
  loadFailed: boolean;
  canEdit: boolean;
  reload: () => Promise<void>;
  accept: (settings: CabinetAppearanceSettings) => void;
} | null>(null);

export function useCabinetAppearance(enabled: boolean) {
  const [settings, setSettings] = useState<CabinetAppearanceSettings | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  function accept(result: CabinetAppearanceSettings) {
    setSettings(previous => previous && previous.version > result.version ? previous : result);
    setLoadFailed(false);
  }
  async function reload() {
    try {
      accept(await apiFetch<CabinetAppearanceSettings>("/v1/meta/cabinet-appearance"));
    } catch {
      setLoadFailed(true);
    }
  }
  useEffect(() => {
    if (enabled) void reload();
  }, [enabled]);
  usePageRefresh(reload, enabled);

  const theme = (settings ?? DEFAULT_CABINET_APPEARANCE).theme;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.cabinetTheme = theme;
    return () => { delete root.dataset.cabinetTheme; };
  }, [theme]);

  return { settings, loadFailed, reload, accept };
}
