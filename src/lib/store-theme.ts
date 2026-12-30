export type StoreThemeMode = "standard" | "new-year";

// Change this to "standard" after the New Year campaign to restore the original GENEX blue theme.
export const STORE_THEME = {
  mode: "new-year" as StoreThemeMode,
};

export const isNewYearTheme = STORE_THEME.mode === "new-year";
