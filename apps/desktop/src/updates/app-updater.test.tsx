// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import {
  APP_UPDATE_PREFS_STORAGE_KEY,
  ChartSettingsDialog,
  DEFAULT_CHART_SETTINGS,
  UpdatePromptDialog,
} from "@allegedly/ui-chrome";
import type { BootConfig } from "@allegedly/ipc-client";
import { useAppUpdater, type UpdateInvoker } from "./app-updater";

const MOCK_BOOT_CONFIG: BootConfig = {
  offline_mode: true,
  updates_check_on_startup: false,
  live_armed: false,
};

function TestUpdaterHarness({
  invoker,
  settingsOpen = false,
  enableStartup = false,
}: {
  invoker: UpdateInvoker | null;
  settingsOpen?: boolean;
  enableStartup?: boolean;
}) {
  const updates = useAppUpdater({
    invoker,
    startupCheckDelayMs: 10,
    enableStartupCheckInTest: enableStartup,
  });

  return (
    <div>
      <ChartSettingsDialog
        open={settingsOpen}
        onOpenChange={() => {}}
        settings={DEFAULT_CHART_SETTINGS}
        onSettingsChange={() => {}}
        bootConfig={MOCK_BOOT_CONFIG}
        compactDensity={false}
        onCompactDensityChange={() => {}}
        showProvenanceOverlay={false}
        onShowProvenanceOverlayChange={() => {}}
        initialTab="updates"
        appUpdates={updates}
      />
      <UpdatePromptDialog updates={updates} />
    </div>
  );
}

describe("in-app updater & Settings -> Updates", () => {
  beforeEach(() => {
    window.localStorage.removeItem(APP_UPDATE_PREFS_STORAGE_KEY);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("prompts automatically on startup when a newer version is available and installs on click", async () => {
    const installMock = vi.fn(async () => ({
      installed: true,
      version: "0.2.0",
      restarting: true,
    }));

    const invoker: UpdateInvoker = async (cmd) => {
      if (cmd === "get_app_update_info") {
        return {
          currentVersion: "0.1.0",
          platform: "macos",
          arch: "aarch64",
          releasesUrl: "https://github.com/emrisca/allegedly/releases",
          updaterSupported: true,
        } as never;
      }
      if (cmd === "check_for_app_update") {
        return {
          status: "available",
          currentVersion: "0.1.0",
          latestVersion: "0.2.0",
          releaseNotes: "- Faster WebGL2 canvas\n- Improved alerts",
          publishedAt: "2026-12-03T08:00:00Z",
          releasesUrl: "https://github.com/emrisca/allegedly/releases",
          message: null,
        } as never;
      }
      if (cmd === "get_app_update_progress") {
        return {
          phase: "downloading",
          downloadedBytes: 5_242_880,
          totalBytes: 10_485_760,
          percent: 50,
          message: "Downloading Allegedly v0.2.0…",
        } as never;
      }
      if (cmd === "install_app_update") {
        return installMock() as never;
      }
      throw new Error(`Unexpected cmd: ${cmd}`);
    };

    const { container } = render(<TestUpdaterHarness invoker={invoker} enableStartup />);

    // Startup check detects 0.2.0 and opens the Update Available prompt
    await waitFor(() => {
      expect(screen.getByText("Update Available")).toBeTruthy();
    });
    expect(screen.getByText("v0.2.0")).toBeTruthy();
    expect(screen.getByText(/Faster WebGL2 canvas/)).toBeTruthy();

    // WCAG AA axe check on UpdatePromptDialog
    const axeRes = await axe.run(container);
    expect(axeRes.violations).toHaveLength(0);

    // Clicking Update & Restart triggers install_app_update
    fireEvent.click(screen.getByRole("button", { name: "Update & Restart" }));
    await waitFor(() => {
      expect(installMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByText(/Restarting into Allegedly v0.2.0/)).toBeTruthy();
    });
  });

  it("supports Skip This Version and suppresses future startup prompts until reset in Settings", async () => {
    const invoker: UpdateInvoker = async (cmd) => {
      if (cmd === "get_app_update_info") {
        return {
          currentVersion: "0.1.0",
          platform: "windows",
          arch: "x86_64",
          releasesUrl: "https://github.com/emrisca/allegedly/releases",
          updaterSupported: true,
        } as never;
      }
      if (cmd === "check_for_app_update") {
        return {
          status: "available",
          currentVersion: "0.1.0",
          latestVersion: "0.2.0",
          releaseNotes: "Release notes for 0.2.0",
          publishedAt: null,
          releasesUrl: "https://github.com/emrisca/allegedly/releases",
          message: null,
        } as never;
      }
      throw new Error(`Unexpected cmd: ${cmd}`);
    };

    render(<TestUpdaterHarness invoker={invoker} enableStartup />);
    await waitFor(() => {
      expect(screen.getByText("Update Available")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Skip This Version" }));
    await waitFor(() => {
      expect(screen.queryByText("Update Available")).toBeNull();
    });

    const stored = JSON.parse(
      window.localStorage.getItem(APP_UPDATE_PREFS_STORAGE_KEY) || "{}",
    ) as { skippedVersion?: string | null };
    expect(stored.skippedVersion).toBe("0.2.0");
  });

  it("renders Settings -> Updates tab with version info, Check for Updates, and auto-check switch", async () => {
    let checks = 0;
    const invoker: UpdateInvoker = async (cmd) => {
      if (cmd === "get_app_update_info") {
        return {
          currentVersion: "0.1.0",
          platform: "macos",
          arch: "aarch64",
          releasesUrl: "https://github.com/emrisca/allegedly/releases",
          updaterSupported: true,
        } as never;
      }
      if (cmd === "check_for_app_update") {
        checks += 1;
        return {
          status: "up_to_date",
          currentVersion: "0.1.0",
          latestVersion: null,
          releaseNotes: null,
          publishedAt: null,
          releasesUrl: "https://github.com/emrisca/allegedly/releases",
          message: "You are running the latest version of Allegedly.",
        } as never;
      }
      throw new Error(`Unexpected cmd: ${cmd}`);
    };

    render(<TestUpdaterHarness invoker={invoker} settingsOpen />);

    await waitFor(() => {
      expect(screen.getByText("macOS · Apple Silicon")).toBeTruthy();
    });
    expect(screen.getByText("v0.1.0")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Check for Updates" }));
    await waitFor(() => {
      expect(checks).toBe(1);
      expect(
        screen.getByText("You are running the latest version of Allegedly."),
      ).toBeTruthy();
    });

    // Toggle automatic update checks OFF
    const autoSwitch = screen.getByRole("switch", {
      name: "Check for updates automatically",
    });
    expect(autoSwitch.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(autoSwitch);
    expect(autoSwitch.getAttribute("aria-checked")).toBe("false");
  });
});
