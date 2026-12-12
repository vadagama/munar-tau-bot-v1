export const CABINET_THEMES = ["green", "neutral"] as const;
export const CABINET_ARTWORKS = ["evening", "winter", "none"] as const;

export interface CabinetAppearance {
  theme: typeof CABINET_THEMES[number];
  artwork: typeof CABINET_ARTWORKS[number];
}

export interface CabinetAppearanceSettings extends CabinetAppearance {
  version: number;
}

export const DEFAULT_CABINET_APPEARANCE: CabinetAppearance = { theme: "green", artwork: "evening" };

export const CABINET_APPEARANCE_EDIT_ROLES = ["chairman", "administrator"] as const;
