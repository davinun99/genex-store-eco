export type StoreThemeMode = "standard" | "christmas";

// Change this to "standard" after the holiday season to restore the original GENEX blue theme.
export const STORE_THEME = {
  mode: "christmas" as StoreThemeMode,
};

export const isChristmasTheme = STORE_THEME.mode === "christmas";
