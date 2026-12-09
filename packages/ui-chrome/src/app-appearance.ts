export type AppThemeMode = "dark" | "gray" | "light" | "cream" | "system" | "custom";
export type AppThemePresetId = AppThemeMode;

export interface AppAppearanceSettings {
  mode: AppThemeMode;
  /** Back-compat alias kept equal to `mode` */
  preset: AppThemeMode;
  /** Main shell background (top bar, left rail, right rail, watchlist, status bar) */
  chromeBg: string;
  /** Secondary panels, sidebar nav, nested sections */
  panelBg: string;
  /** Modals, popovers, hover surfaces */
  surfaceBg: string;
  /** Hairline borders & dividers */
  borderColor: string;
  /** Primary active highlight / accent */
  accentColor: string;
  /** Default foreground text */
  textColor: string;
  /** Strong foreground text */
  textStrongColor: string;
  /** Muted secondary text */
  mutedColor: string;
}

export interface AppThemePreset {
  id: AppThemeMode;
  name: string;
  description: string;
  colors: Omit<AppAppearanceSettings, "mode" | "preset">;
}

export const APP_THEME_PRESETS: readonly AppThemePreset[] = [
  {
    id: "dark",
    name: "Dark",
    description: "Neutral dark workspace",
    colors: {
      chromeBg: "#0e1014",
      panelBg: "#12141a",
      surfaceBg: "#16181f",
      borderColor: "#252830",
      accentColor: "#ededed",
      textColor: "#d4d4d8",
      textStrongColor: "#f4f4f5",
      mutedColor: "#71717a",
    },
  },
  {
    id: "gray",
    name: "Gray",
    description: "Soft charcoal low-contrast dark",
    colors: {
      chromeBg: "#1a1d24",
      panelBg: "#20242c",
      surfaceBg: "#262b35",
      borderColor: "#333946",
      accentColor: "#e2e8f0",
      textColor: "#d6dbe5",
      textStrongColor: "#f3f5f8",
      mutedColor: "#8b92a3",
    },
  },
  {
    id: "light",
    name: "Light",
    description: "Clean neutral light workspace",
    colors: {
      chromeBg: "#f8f9fb",
      panelBg: "#ffffff",
      surfaceBg: "#f1f3f7",
      borderColor: "#e2e5ec",
      accentColor: "#111318",
      textColor: "#27272a",
      textStrongColor: "#09090b",
      mutedColor: "#71717a",
    },
  },
  {
    id: "cream",
    name: "Cream",
    description: "Warm low-glare paper light",
    colors: {
      chromeBg: "#f3efe6",
      panelBg: "#faf7f0",
      surfaceBg: "#ebe5d8",
      borderColor: "#ddd5c5",
      accentColor: "#1f1d19",
      textColor: "#34302a",
      textStrongColor: "#171511",
      mutedColor: "#787166",
    },
  },
];

export function isSystemLightTheme(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: light)").matches
  );
}

export function getAppAppearanceForMode(mode: AppThemeMode, baseColors?: Partial<Omit<AppAppearanceSettings, "mode" | "preset">>): AppAppearanceSettings {
  if (mode === "custom") {
    const fallback = APP_THEME_PRESETS[0].colors;
    return {
      mode: "custom",
      preset: "custom",
      chromeBg: baseColors?.chromeBg || fallback.chromeBg,
      panelBg: baseColors?.panelBg || fallback.panelBg,
      surfaceBg: baseColors?.surfaceBg || fallback.surfaceBg,
      borderColor: baseColors?.borderColor || fallback.borderColor,
      accentColor: baseColors?.accentColor || fallback.accentColor,
      textColor: baseColors?.textColor || fallback.textColor,
      textStrongColor: baseColors?.textStrongColor || fallback.textStrongColor,
      mutedColor: baseColors?.mutedColor || fallback.mutedColor,
    };
  }
  if (mode === "system") {
    const sysId = isSystemLightTheme() ? "light" : "dark";
    const match = APP_THEME_PRESETS.find((p) => p.id === sysId) ?? APP_THEME_PRESETS[0];
    return {
      mode: "system",
      preset: "system",
      ...match.colors,
    };
  }
  const match = APP_THEME_PRESETS.find((p) => p.id === mode) ?? APP_THEME_PRESETS[0];
  return {
    mode: match.id,
    preset: match.id,
    ...match.colors,
  };
}

export const DEFAULT_APP_APPEARANCE: AppAppearanceSettings = getAppAppearanceForMode("dark");

const STORAGE_KEY = "avalon.app_appearance.v2";

export function cloneAppAppearance(src: AppAppearanceSettings): AppAppearanceSettings {
  return { ...src };
}

export function getSystemAppAppearance(): AppAppearanceSettings {
  return getAppAppearanceForMode("system");
}

function isHexLight(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const r = Number.parseInt(m[1].slice(0, 2), 16) / 255;
  const g = Number.parseInt(m[1].slice(2, 4), 16) / 255;
  const b = Number.parseInt(m[1].slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
}

export function hasStoredAppAppearance(): boolean {
  try {
    if (typeof window === "undefined") return false;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<AppAppearanceSettings>;
    const m = parsed.mode ?? parsed.preset;
    return m === "light" || m === "dark" || m === "gray" || m === "cream" || m === "system" || m === "custom";
  } catch {
    return false;
  }
}

export function loadStoredAppAppearance(): AppAppearanceSettings {
  if (typeof window === "undefined") return cloneAppAppearance(DEFAULT_APP_APPEARANCE);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getSystemAppAppearance();
    const parsed = JSON.parse(raw) as Partial<AppAppearanceSettings>;
    const rawMode = parsed.mode ?? parsed.preset;
    if (rawMode === "custom") {
      return getAppAppearanceForMode("custom", parsed);
    }
    if (rawMode === "system" || rawMode === "light" || rawMode === "dark" || rawMode === "gray" || rawMode === "cream") {
      return getAppAppearanceForMode(rawMode);
    }
    return getSystemAppAppearance();
  } catch {
    return getSystemAppAppearance();
  }
}

export function saveStoredAppAppearance(next: AppAppearanceSettings): void {
  if (typeof window === "undefined") return;
  try {
    const rawMode = next.mode ?? next.preset;
    const mode: AppThemeMode =
      rawMode === "custom" ||
      rawMode === "system" ||
      rawMode === "light" ||
      rawMode === "gray" ||
      rawMode === "cream"
        ? rawMode
        : "dark";
    if (mode === "custom") {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          mode: "custom",
          chromeBg: next.chromeBg,
          panelBg: next.panelBg,
          surfaceBg: next.surfaceBg,
          borderColor: next.borderColor,
          accentColor: next.accentColor,
          textColor: next.textColor,
          textStrongColor: next.textStrongColor,
          mutedColor: next.mutedColor,
        }),
      );
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ mode }));
    }
  } catch {
    // ignore quota errors
  }
}

export function applyAppAppearanceToDocument(next: AppAppearanceSettings): void {
  if (typeof document === "undefined") return;
  const rawMode = next.mode ?? next.preset;
  const resolved =
    rawMode === "custom"
      ? getAppAppearanceForMode("custom", next)
      : rawMode === "system" || rawMode === "light" || rawMode === "gray" || rawMode === "cream"
        ? getAppAppearanceForMode(rawMode)
        : getAppAppearanceForMode("dark");
  const isLight =
    resolved.mode === "light" ||
    resolved.mode === "cream" ||
    (resolved.mode === "system" && isSystemLightTheme()) ||
    (resolved.mode === "custom" && isHexLight(resolved.chromeBg));
  const colorScheme = isLight ? "light" : "dark";
  const root = document.documentElement;
  root.setAttribute("data-theme", colorScheme);
  root.style.colorScheme = colorScheme;
  root.style.setProperty("--app-chrome-bg", resolved.chromeBg);
  root.style.setProperty("--app-panel-bg", resolved.panelBg);
  root.style.setProperty("--app-surface-bg", resolved.surfaceBg);
  root.style.setProperty("--app-border", resolved.borderColor);
  root.style.setProperty("--app-accent", resolved.accentColor);
  root.style.setProperty("--app-text", resolved.textColor);
  root.style.setProperty("--app-text-strong", resolved.textStrongColor);
  root.style.setProperty("--app-muted", resolved.mutedColor);
  if (isLight) {
    root.style.setProperty("--app-input-bg", resolved.mode === "custom" ? resolved.panelBg : "#ffffff");
    root.style.setProperty("--app-hover-bg", resolved.mode === "custom" ? resolved.surfaceBg : "#e9ecf2");
    root.style.setProperty("--app-active-bg", resolved.mode === "custom" ? resolved.borderColor : "#dfe3ec");
    root.style.setProperty("--app-scrollbar-thumb", "#cbd5e1");
    root.style.setProperty("--app-scrollbar-thumb-hover", "#94a3b8");
    root.style.setProperty("--app-destructive-bg", "#fef2f2");
    root.style.setProperty("--app-destructive-border", "#fecaca");
    root.style.setProperty("--app-destructive-text", "#b91c1c");
  } else {
    root.style.setProperty("--app-input-bg", resolved.mode === "custom" ? resolved.chromeBg : "#0d0f14");
    root.style.setProperty("--app-hover-bg", resolved.mode === "custom" ? resolved.surfaceBg : "#1f222a");
    root.style.setProperty("--app-active-bg", resolved.mode === "custom" ? resolved.borderColor : "#262933");
    root.style.setProperty("--app-scrollbar-thumb", resolved.mode === "custom" ? resolved.borderColor : "#2a2e39");
    root.style.setProperty("--app-scrollbar-thumb-hover", "#363a45");
    root.style.setProperty("--app-destructive-bg", "#2a151a");
    root.style.setProperty("--app-destructive-border", "#47252c");
    root.style.setProperty("--app-destructive-text", "#f27983");
  }
}
