/** Folder colour validation and the user's theme-following choice. No DOM, no `nt` calls. */
import type { Data, FolderColor } from "@nexttodo/plugin";

export type ToneTheme = "auto" | "follow" | "classic";
export type ResolvedTone = "follow" | "classic";

const PRESETS = new Set([
  "red", "orange", "amber", "yellow", "lime", "green", "teal", "cyan",
  "blue", "indigo", "purple", "pink", "brown", "gray",
]);

/**
 * A folder's colour as a safe CSS value: preset names become theme variables, custom hex is
 * normalised, and anything else is ignored. The result is only ever set via style.setProperty.
 */
export function folderColorCss(color: FolderColor | null | undefined): string | null {
  if (!color || typeof color !== "string") return null;
  if (PRESETS.has(color)) return `var(--nt-color-${color})`;
  if (/^#[0-9a-fA-F]{6}$/.test(color)) return color.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(color)) {
    return `#${color
      .slice(1)
      .split("")
      .map((c) => c + c)
      .join("")
      .toLowerCase()}`;
  }
  return null;
}

/** True when the account has a custom accent/theme/plugin theme, or the app's base theme is not default. */
export function userThemed(data: Data | null, baseTheme: string): boolean {
  if (baseTheme && baseTheme !== "default") return true;
  const prefs = data?.prefs;
  if (!prefs) return false;
  if (typeof prefs.accent === "string" && prefs.accent.trim() !== "") return true;
  if (typeof prefs.theme === "string" && prefs.theme !== "default") return true;
  return Boolean(prefs.plugin_theme);
}

/** `auto` follows the theme only when the user actually chose one; the other two are explicit overrides. */
export function resolveTone(pref: ToneTheme, data: Data | null, baseTheme: string): ResolvedTone {
  if (pref === "follow") return "follow";
  if (pref === "classic") return "classic";
  return userThemed(data, baseTheme) ? "follow" : "classic";
}
