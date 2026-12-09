import { StrictMode, startTransition, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { applyAppAppearanceToDocument, loadStoredAppAppearance } from "@avalon/ui-chrome";
import "./styles.css";
import { App } from "./App";
import { FlipdotLaunchIntro } from "./components/flipdot-launch-intro";
import { hydrateUserPrefsFromDisk, installLocalStorageMirror } from "./persistence/user-prefs-sync";

// Apply stored/system theme synchronously before React mounts so both the root backdrop
// and FlipdotLaunchIntro match the active Light/Dark appearance from frame 0.
applyAppAppearanceToDocument(loadStoredAppAppearance());

function invokeTauriWindowCommand(cmd: string, args?: Record<string, unknown>): Promise<void> {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === "function") {
    return Promise.resolve(invoke(cmd, args))
      .then(() => undefined)
      .catch(() => undefined);
  }
  return Promise.resolve();
}

function LaunchShell() {
  const reducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const [mountApp, setMountApp] = useState(reducedMotion);
  const [appVisible, setAppVisible] = useState(reducedMotion);
  const [launchComplete, setLaunchComplete] = useState(reducedMotion);

  const handleFirstFramePainted = useCallback((light: boolean) => {
    return invokeTauriWindowCommand("reveal_launch_window", { light });
  }, []);

  const handleSweepSettled = useCallback(() => {
    // Mount <App /> invisibly once the flipdot sweep has settled so zero
    // chart/IPC startup work stalls the main thread during the intro animation.
    startTransition(() => {
      setMountApp(true);
    });
  }, []);

  const handleStartExit = useCallback(() => {
    setMountApp(true);
    setAppVisible(true);
  }, []);

  const handleIntroComplete = useCallback(() => {
    setLaunchComplete(true);
    invokeTauriWindowCommand("set_traffic_lights_visible", { visible: true });
  }, []);

  return (
    <>
      {mountApp && (
        <div
          className={
            appVisible
              ? "h-full w-full opacity-100"
              : "pointer-events-none h-full w-full opacity-0"
          }
        >
          <App launchComplete={launchComplete} />
        </div>
      )}
      <FlipdotLaunchIntro
        onFirstFramePainted={handleFirstFramePainted}
        onSweepSettled={handleSweepSettled}
        onStartExit={handleStartExit}
        onComplete={handleIntroComplete}
      />
    </>
  );
}

async function bootApp(): Promise<void> {
  // Hydrate durable disk-backed user preferences (survives Windows NSIS/MSI WebView2 updates)
  // before React mounts <App />, with a short timeout guard so launch is never blocked.
  await Promise.race([
    hydrateUserPrefsFromDisk(),
    new Promise<void>((resolve) => setTimeout(resolve, 350)),
  ]).catch(() => undefined);
  installLocalStorageMirror();
  applyAppAppearanceToDocument(loadStoredAppAppearance());

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <LaunchShell />
    </StrictMode>,
  );
}

void bootApp();
