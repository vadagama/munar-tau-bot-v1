import { createContext, useContext, type ReactNode } from "react";

const Settings = createContext({ componentDisabled: false });
export function useUiSettings() {
  return useContext(Settings);
}
export function UiSettingsProvider({ componentDisabled, children }: { componentDisabled?: boolean; children: ReactNode }) {
  const parent = useUiSettings();
  return <Settings.Provider value={{ componentDisabled: componentDisabled ?? parent.componentDisabled }}>{children}</Settings.Provider>;
}
