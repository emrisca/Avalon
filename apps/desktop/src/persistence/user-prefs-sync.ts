/**
 * Durable cross-update user preferences synchronization.
 *
 * On Windows, Tauri WebView2 updates (NSIS / MSI) can reset or re-scope
 * `window.localStorage`. To guarantee that chart colors, appearance,
 * templates, indicators, drawings, watchlists, and layouts survive every
 * update and restart, all `avalon.*` localStorage entries are mirrored to
 * `<app_data_dir>/user_prefs.json` via Tauri IPC and hydrated back into
 * `localStorage` before React mounts.
 */

const PERSISTED_KEY_PREFIX = "avalon.";
const SYNC_DEBOUNCE_MS = 250;

type TauriInvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

function getTauriInvoke(): TauriInvokeFn | null {
  if (typeof window === "undefined") return null;
  const inv = window.__TAURI_INTERNALS__?.invoke;
  return typeof inv === "function" ? inv.bind(window.__TAURI_INTERNALS__) : null;
}

export function isPersistedPrefKey(key: string): boolean {
  return key.startsWith(PERSISTED_KEY_PREFIX);
}

/** Collect all `avalon.*` entries currently in `window.localStorage`. */
export function snapshotAvalonLocalStorage(): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof window === "undefined" || !window.localStorage) return out;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !isPersistedPrefKey(k)) continue;
      const v = window.localStorage.getItem(k);
      if (v !== null) out[k] = v;
    }
  } catch {
    // ignore storage access errors
  }
  return out;
}

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let mirrorInstalled = false;
let isHydrating = false;

/** Immediately flush all `avalon.*` localStorage keys to `<app_data_dir>/user_prefs.json`. */
export async function flushUserPrefsToDisk(invoker?: TauriInvokeFn | null): Promise<boolean> {
  if (pendingTimer !== null) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  const invoke = invoker !== undefined ? invoker : getTauriInvoke();
  if (!invoke) return false;
  const entries = snapshotAvalonLocalStorage();
  try {
    await invoke("save_user_prefs", { entries });
    return true;
  } catch {
    return false;
  }
}

function scheduleFlush(): void {
  if (isHydrating) return;
  if (pendingTimer !== null) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    void flushUserPrefsToDisk();
  }, SYNC_DEBOUNCE_MS);
}

/**
 * Hydrate `window.localStorage` from `<app_data_dir>/user_prefs.json` before `<App />` mounts.
 *
 * Merge strategy:
 * - If disk has saved `avalon.*` keys and `localStorage` is missing any of them
 *   (e.g. after a Windows WebView2 updater reset), restore them from disk.
 * - If disk has `avalon.chartSettings.v1` or `avalon.app_appearance.v2` and
 *   `localStorage` has zero `avalon.*` keys, restore the entire disk snapshot.
 * - If `localStorage` already has newer keys that disk doesn't have yet, push
 *   the merged snapshot back to disk so disk stays authoritative.
 */
export async function hydrateUserPrefsFromDisk(invoker?: TauriInvokeFn | null): Promise<number> {
  if (typeof window === "undefined" || !window.localStorage) return 0;
  const invoke = invoker !== undefined ? invoker : getTauriInvoke();
  if (!invoke) return 0;

  let diskPrefs: Record<string, string> = {};
  try {
    const loaded = await invoke<Record<string, string>>("load_user_prefs");
    if (loaded && typeof loaded === "object") {
      diskPrefs = loaded;
    }
  } catch {
    return 0;
  }

  const diskKeys = Object.keys(diskPrefs).filter(isPersistedPrefKey);
  const localBefore = snapshotAvalonLocalStorage();
  const localKeys = Object.keys(localBefore);

  let restoredCount = 0;
  isHydrating = true;
  try {
    // If localStorage was wiped (0 or only boot-flag keys), restore everything from disk.
    const localHasRealSettings = localKeys.some(
      (k) =>
        k === "avalon.chartSettings.v1" ||
        k === "avalon.app_appearance.v2" ||
        k === "avalon.watchlist.v1" ||
        k === "avalon.chartTemplates.v1",
    );
    for (const k of diskKeys) {
      const diskVal = diskPrefs[k];
      if (typeof diskVal !== "string") continue;
      if (!localHasRealSettings || window.localStorage.getItem(k) === null) {
        window.localStorage.setItem(k, diskVal);
        restoredCount++;
      }
    }
  } catch {
    // ignore quota errors
  } finally {
    isHydrating = false;
  }

  // If localStorage had keys not yet on disk, persist the merged state now.
  const merged = snapshotAvalonLocalStorage();
  const needsBackfill = Object.keys(merged).some((k) => diskPrefs[k] !== merged[k]);
  if (needsBackfill) {
    void flushUserPrefsToDisk(invoke);
  }

  return restoredCount;
}

/**
 * Intercept `localStorage.setItem` / `removeItem` so every `avalon.*` preference
 * change is automatically mirrored to disk in `user_prefs.json`.
 */
export function installLocalStorageMirror(): void {
  if (mirrorInstalled || typeof window === "undefined" || !window.localStorage) return;
  if (!getTauriInvoke()) return;
  mirrorInstalled = true;

  const proto = Object.getPrototypeOf(window.localStorage) as Storage;
  const origSetItem = proto.setItem;
  const origRemoveItem = proto.removeItem;

  proto.setItem = function patchedSetItem(this: Storage, key: string, value: string): void {
    origSetItem.call(this, key, value);
    if (this === window.localStorage && isPersistedPrefKey(key)) {
      scheduleFlush();
    }
  };

  proto.removeItem = function patchedRemoveItem(this: Storage, key: string): void {
    origRemoveItem.call(this, key);
    if (this === window.localStorage && isPersistedPrefKey(key)) {
      scheduleFlush();
    }
  };

  window.addEventListener("pagehide", () => {
    void flushUserPrefsToDisk();
  });
  window.addEventListener("beforeunload", () => {
    void flushUserPrefsToDisk();
  });
}
