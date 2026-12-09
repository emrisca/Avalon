import { useCallback, useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "@avalon/ipc-client";
import { flushUserPrefsToDisk } from "../persistence/user-prefs-sync";
import {
  AVALON_RELEASES_URL,
  formatPlatformLabel,
  loadAppUpdatePreferences,
  saveAppUpdatePreferences,
  type AppUpdateAvailable,
  type AppUpdateController,
  type AppUpdatePreferences,
  type AppUpdateProgress,
  type AppUpdateStatus,
} from "@avalon/ui-chrome";

declare const __AVALON_APP_VERSION__: string | undefined;

export interface TauriAppUpdateInfo {
  currentVersion: string;
  platform: string;
  arch: string;
  releasesUrl: string;
  updaterSupported: boolean;
}

export interface TauriUpdateCheckResponse {
  status: "available" | "up_to_date" | "unavailable";
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  releasesUrl: string;
  message: string | null;
}

export interface TauriUpdateInstallProgress {
  phase: string;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  message: string | null;
}

export interface TauriUpdateInstallResult {
  installed: boolean;
  version: string;
  restarting: boolean;
}

export type UpdateInvoker = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export const FALLBACK_APP_VERSION =
  typeof __AVALON_APP_VERSION__ === "string" && __AVALON_APP_VERSION__.trim().length > 0
    ? __AVALON_APP_VERSION__.trim()
    : "0.1.0";

const STARTUP_CHECK_DELAY_MS = 2800;
const PROGRESS_POLL_INTERVAL_MS = 150;

function getDefaultInvoker(): UpdateInvoker | null {
  if (isTauriRuntime() && window.__TAURI_INTERNALS__) {
    return window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
  }
  return null;
}

function isVitestEnv(): boolean {
  try {
    return Boolean(
      (import.meta as unknown as { env?: { MODE?: string; VITEST?: unknown } }).env?.VITEST ||
        (import.meta as unknown as { env?: { MODE?: string } }).env?.MODE === "test",
    );
  } catch {
    return false;
  }
}

export interface UseAppUpdaterOptions {
  /** Optional custom invoker for unit testing */
  invoker?: UpdateInvoker | null;
  /** Override startup delay (ms) for deterministic testing */
  startupCheckDelayMs?: number;
  /** Force enabling startup check in unit tests */
  enableStartupCheckInTest?: boolean;
}

export function useAppUpdater(options: UseAppUpdaterOptions = {}): AppUpdateController {
  const customInvoker = options.invoker;
  const resolvedInvoker = customInvoker !== undefined ? customInvoker : getDefaultInvoker();
  const isDesktopApp = resolvedInvoker !== null;

  const [currentVersion, setCurrentVersion] = useState<string>(FALLBACK_APP_VERSION);
  const [platformLabel, setPlatformLabel] = useState<string>(
    isDesktopApp ? "Desktop" : formatPlatformLabel("browser", ""),
  );
  const [releasesUrl, setReleasesUrl] = useState<string>(AVALON_RELEASES_URL);
  const [updaterSupported, setUpdaterSupported] = useState<boolean>(isDesktopApp);

  const [status, setStatus] = useState<AppUpdateStatus>("idle");
  const [available, setAvailable] = useState<AppUpdateAvailable | null>(null);
  const [progress, setProgress] = useState<AppUpdateProgress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [promptOpen, setPromptOpen] = useState<boolean>(false);
  const [preferences, setPreferences] = useState<AppUpdatePreferences>(() =>
    loadAppUpdatePreferences(),
  );

  const prefsRef = useRef<AppUpdatePreferences>(preferences);
  prefsRef.current = preferences;
  const busyRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const persistPreferences = useCallback(
    (updaterFn: (prev: AppUpdatePreferences) => AppUpdatePreferences) => {
      setPreferences((prev) => {
        const next = updaterFn(prev);
        prefsRef.current = next;
        saveAppUpdatePreferences(next);
        return next;
      });
    },
    [],
  );

  // Fetch authoritative app version & platform from Tauri on mount
  useEffect(() => {
    if (!resolvedInvoker) return;
    let active = true;
    void resolvedInvoker<TauriAppUpdateInfo>("get_app_update_info")
      .then((info) => {
        if (!active || !info) return;
        if (info.currentVersion) setCurrentVersion(info.currentVersion);
        setPlatformLabel(formatPlatformLabel(info.platform, info.arch));
        if (info.releasesUrl) setReleasesUrl(info.releasesUrl);
        setUpdaterSupported(Boolean(info.updaterSupported));
      })
      .catch(() => {
        // Keep safe fallback metadata
      });
    return () => {
      active = false;
    };
  }, [resolvedInvoker]);

  const runCheckForUpdates = useCallback(
    async (silent: boolean) => {
      if (busyRef.current) return;
      busyRef.current = true;

      if (!silent) {
        setStatus("checking");
        setError(null);
        setMessage(null);
      }

      if (!resolvedInvoker) {
        const checkedAt = Date.now();
        persistPreferences((prev) => ({ ...prev, lastCheckedAt: checkedAt }));
        if (!silent && mountedRef.current) {
          setStatus("up_to_date");
          setAvailable(null);
          setMessage(
            `Running v${currentVersion} in browser preview. In-app updates run in the macOS & Windows desktop app.`,
          );
        }
        busyRef.current = false;
        return;
      }

      try {
        const res = await resolvedInvoker<TauriUpdateCheckResponse>("check_for_app_update");
        if (!mountedRef.current) return;

        const checkedAt = Date.now();
        persistPreferences((prev) => ({ ...prev, lastCheckedAt: checkedAt }));
        if (res.currentVersion) setCurrentVersion(res.currentVersion);
        if (res.releasesUrl) setReleasesUrl(res.releasesUrl);

        if (res.status === "available" && res.latestVersion) {
          const nextAvailable: AppUpdateAvailable = {
            version: res.latestVersion,
            releaseNotes: res.releaseNotes ?? null,
            publishedAt: res.publishedAt ?? null,
          };
          setAvailable(nextAvailable);
          setStatus("available");
          setError(null);
          setMessage(res.message ?? null);

          const isSkipped = prefsRef.current.skippedVersion === res.latestVersion;
          if (!silent || !isSkipped) {
            setPromptOpen(true);
          }
        } else {
          setAvailable(null);
          setStatus("up_to_date");
          setError(null);
          setMessage(res.message ?? "You are running the latest version of Avalon.");
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (!silent) {
          setStatus("error");
          setError(msg || "Could not check for updates.");
        }
      } finally {
        busyRef.current = false;
      }
    },
    [currentVersion, persistPreferences, resolvedInvoker],
  );

  // Automatic background check shortly after launch (desktop runtime only)
  useEffect(() => {
    if (!resolvedInvoker) return;
    if (isVitestEnv() && !options.enableStartupCheckInTest) return;
    if (!prefsRef.current.autoCheckOnStartup) return;

    const delay = options.startupCheckDelayMs ?? STARTUP_CHECK_DELAY_MS;
    const timer = window.setTimeout(() => {
      if (!mountedRef.current || !prefsRef.current.autoCheckOnStartup) return;
      void runCheckForUpdates(true);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [
    options.enableStartupCheckInTest,
    options.startupCheckDelayMs,
    resolvedInvoker,
    runCheckForUpdates,
  ]);

  const onCheckForUpdates = useCallback(async () => {
    await runCheckForUpdates(false);
  }, [runCheckForUpdates]);

  const onInstallUpdate = useCallback(async () => {
    if (busyRef.current) return;
    if (!resolvedInvoker) {
      setError("In-app updates can only be installed from the macOS or Windows desktop app.");
      return;
    }

    busyRef.current = true;
    setError(null);
    setStatus("downloading");
    // Persist all user settings (chart colors, appearance, templates, indicators, drawings)
    // to durable app_data_dir/user_prefs.json BEFORE launching the Windows/macOS updater.
    await flushUserPrefsToDisk(resolvedInvoker);
    setProgress({
      phase: "downloading",
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      message: available ? `Downloading Avalon v${available.version}…` : "Downloading update…",
    });

    const pollId = window.setInterval(() => {
      void resolvedInvoker<TauriUpdateInstallProgress>("get_app_update_progress")
        .then((nextProg) => {
          if (!mountedRef.current || !nextProg) return;
          setProgress(nextProg);
          if (
            nextProg.phase === "downloading" ||
            nextProg.phase === "installing" ||
            nextProg.phase === "restarting"
          ) {
            setStatus(nextProg.phase);
          }
        })
        .catch(() => {
          // ignore transient poll failures
        });
    }, PROGRESS_POLL_INTERVAL_MS);

    try {
      const result = await resolvedInvoker<TauriUpdateInstallResult>("install_app_update");
      if (!mountedRef.current) return;
      if (result.installed) {
        setStatus("restarting");
        setProgress({
          phase: "restarting",
          downloadedBytes: progress?.downloadedBytes ?? 0,
          totalBytes: progress?.totalBytes ?? null,
          percent: 100,
          message: `Restarting into Avalon v${result.version}…`,
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      setStatus(available ? "available" : "error");
      setError(msg || "Failed to install update.");
      setProgress(null);
    } finally {
      window.clearInterval(pollId);
      busyRef.current = false;
    }
  }, [available, progress?.downloadedBytes, progress?.totalBytes, resolvedInvoker]);

  const onSetAutoCheck = useCallback(
    (enabled: boolean) => {
      persistPreferences((prev) => ({
        ...prev,
        autoCheckOnStartup: enabled,
      }));
    },
    [persistPreferences],
  );

  const onSkipVersion = useCallback(
    (version: string) => {
      persistPreferences((prev) => ({
        ...prev,
        skippedVersion: version,
      }));
      setPromptOpen(false);
    },
    [persistPreferences],
  );

  const onClearSkippedVersion = useCallback(() => {
    persistPreferences((prev) => ({
      ...prev,
      skippedVersion: null,
    }));
  }, [persistPreferences]);

  return {
    currentVersion,
    platformLabel,
    releasesUrl,
    updaterSupported,
    isDesktopApp,
    status,
    available,
    progress,
    message,
    error,
    preferences,
    promptOpen,
    onPromptOpenChange: setPromptOpen,
    onCheckForUpdates,
    onInstallUpdate,
    onSetAutoCheck,
    onSkipVersion,
    onClearSkippedVersion,
  };
}
