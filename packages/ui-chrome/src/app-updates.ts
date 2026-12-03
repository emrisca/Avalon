export const ALLEGEDLY_RELEASES_URL = "https://github.com/emrisca/allegedly/releases";
export const APP_UPDATE_PREFS_STORAGE_KEY = "allegedly.app_update_prefs.v1";

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "up_to_date"
  | "downloading"
  | "installing"
  | "restarting"
  | "error";

export interface AppUpdateAvailable {
  version: string;
  releaseNotes: string | null;
  publishedAt: string | null;
}

export interface AppUpdateProgress {
  phase: string;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  message: string | null;
}

export interface AppUpdatePreferences {
  autoCheckOnStartup: boolean;
  skippedVersion: string | null;
  lastCheckedAt: number | null;
}

export interface AppUpdateController {
  currentVersion: string;
  platformLabel: string;
  releasesUrl: string;
  updaterSupported: boolean;
  isDesktopApp: boolean;
  status: AppUpdateStatus;
  available: AppUpdateAvailable | null;
  progress: AppUpdateProgress | null;
  message: string | null;
  error: string | null;
  preferences: AppUpdatePreferences;
  promptOpen: boolean;
  onPromptOpenChange: (open: boolean) => void;
  onCheckForUpdates: () => void | Promise<void>;
  onInstallUpdate: () => void | Promise<void>;
  onSetAutoCheck: (enabled: boolean) => void;
  onSkipVersion: (version: string) => void;
  onClearSkippedVersion: () => void;
}

export const DEFAULT_APP_UPDATE_PREFERENCES: AppUpdatePreferences = {
  autoCheckOnStartup: true,
  skippedVersion: null,
  lastCheckedAt: null,
};

export function loadAppUpdatePreferences(): AppUpdatePreferences {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { ...DEFAULT_APP_UPDATE_PREFERENCES };
    }
    const raw = window.localStorage.getItem(APP_UPDATE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_UPDATE_PREFERENCES };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_APP_UPDATE_PREFERENCES };
    }
    const obj = parsed as Partial<AppUpdatePreferences>;
    return {
      autoCheckOnStartup:
        typeof obj.autoCheckOnStartup === "boolean"
          ? obj.autoCheckOnStartup
          : DEFAULT_APP_UPDATE_PREFERENCES.autoCheckOnStartup,
      skippedVersion:
        typeof obj.skippedVersion === "string" && obj.skippedVersion.trim().length > 0
          ? obj.skippedVersion.trim()
          : null,
      lastCheckedAt:
        typeof obj.lastCheckedAt === "number" && Number.isFinite(obj.lastCheckedAt) && obj.lastCheckedAt > 0
          ? obj.lastCheckedAt
          : null,
    };
  } catch {
    return { ...DEFAULT_APP_UPDATE_PREFERENCES };
  }
}

export function saveAppUpdatePreferences(next: AppUpdatePreferences): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(APP_UPDATE_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export function formatUpdateBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : idx === 1 ? 0 : 1;
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

export function formatLastChecked(timestampMs: number | null, nowMs: number = Date.now()): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return "Never checked";
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr ago`;
  try {
    return new Date(timestampMs).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "Recently";
  }
}

export function formatPlatformLabel(platform: string, arch: string): string {
  const osNorm = platform.toLowerCase();
  const archNorm = arch.toLowerCase();
  const osLabel =
    osNorm === "macos" || osNorm === "darwin"
      ? "macOS"
      : osNorm === "windows" || osNorm === "win32"
        ? "Windows"
        : osNorm === "browser"
          ? "Browser Preview"
          : platform;

  if (osNorm === "browser") return osLabel;

  const archLabel =
    archNorm === "aarch64" || archNorm === "arm64"
      ? osLabel === "macOS"
        ? "Apple Silicon"
        : "ARM64"
      : archNorm === "x86_64" || archNorm === "x64"
        ? osLabel === "macOS"
          ? "Intel"
          : "x64"
        : arch;

  return archLabel ? `${osLabel} · ${archLabel}` : osLabel;
}

export function formatReleaseDate(raw: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return raw.trim();
  try {
    return new Date(parsed).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return raw.trim();
  }
}

export function isUpdateBusy(status: AppUpdateStatus): boolean {
  return (
    status === "checking" ||
    status === "downloading" ||
    status === "installing" ||
    status === "restarting"
  );
}
