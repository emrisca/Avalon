import { describe, expect, it, beforeEach } from "vitest";
import {
  APP_UPDATE_PREFS_STORAGE_KEY,
  DEFAULT_APP_UPDATE_PREFERENCES,
  formatLastChecked,
  formatPlatformLabel,
  formatReleaseDate,
  formatUpdateBytes,
  isUpdateBusy,
  loadAppUpdatePreferences,
  saveAppUpdatePreferences,
} from "./app-updates";

describe("app-updates helpers", () => {
  beforeEach(() => {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(APP_UPDATE_PREFS_STORAGE_KEY);
    }
  });

  it("formats byte sizes cleanly", () => {
    expect(formatUpdateBytes(0)).toBe("0 B");
    expect(formatUpdateBytes(512)).toBe("512 B");
    expect(formatUpdateBytes(2048)).toBe("2 KB");
    expect(formatUpdateBytes(15 * 1024 * 1024 + 512 * 1024)).toBe("15.5 MB");
  });

  it("formats platform and architecture labels", () => {
    expect(formatPlatformLabel("macos", "aarch64")).toBe("macOS · Apple Silicon");
    expect(formatPlatformLabel("macos", "x86_64")).toBe("macOS · Intel");
    expect(formatPlatformLabel("windows", "x86_64")).toBe("Windows · x64");
    expect(formatPlatformLabel("browser", "")).toBe("Browser Preview");
  });

  it("formats relative last-checked timestamps", () => {
    const now = 1_760_000_000_000;
    expect(formatLastChecked(null, now)).toBe("Never checked");
    expect(formatLastChecked(now - 10_000, now)).toBe("Just now");
    expect(formatLastChecked(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(formatLastChecked(now - 3 * 3600_000, now)).toBe("3 hr ago");
  });

  it("formats release dates and busy states", () => {
    expect(formatReleaseDate(null)).toBeNull();
    expect(formatReleaseDate("   ")).toBeNull();
    expect(formatReleaseDate("2026-12-03T08:00:00Z")).toContain("2026");
    expect(isUpdateBusy("idle")).toBe(false);
    expect(isUpdateBusy("available")).toBe(false);
    expect(isUpdateBusy("checking")).toBe(true);
    expect(isUpdateBusy("downloading")).toBe(true);
    expect(isUpdateBusy("installing")).toBe(true);
    expect(isUpdateBusy("restarting")).toBe(true);
  });

  it("loads defaults when storage is absent or corrupted", () => {
    expect(loadAppUpdatePreferences()).toEqual(DEFAULT_APP_UPDATE_PREFERENCES);
    saveAppUpdatePreferences({
      autoCheckOnStartup: false,
      skippedVersion: "0.2.0",
      lastCheckedAt: 123456,
    });
    expect(loadAppUpdatePreferences()).toEqual(
      typeof window !== "undefined" && window.localStorage
        ? {
            autoCheckOnStartup: false,
            skippedVersion: "0.2.0",
            lastCheckedAt: 123456,
          }
        : DEFAULT_APP_UPDATE_PREFERENCES,
    );
  });
});
