import { useLayoutEffect, useRef, useState } from "react";

const APP_MOUNT_DELAY_MS = 350;
const INTRO_DURATION_MS = 2200;
const EXIT_FADE_MS = 220;

export interface FlipdotLaunchIntroProps {
  onFirstFramePainted?: (light: boolean) => void | Promise<void>;
  onSweepSettled?: () => void;
  onStartExit?: () => void;
  onComplete?: () => void;
}

export function FlipdotLaunchIntro({
  onFirstFramePainted,
  onSweepSettled,
  onStartExit,
  onComplete,
}: FlipdotLaunchIntroProps = {}) {
  const skipRef = useRef<(() => void) | null>(null);
  const completedRef = useRef(false);
  const callbacksRef = useRef({ onFirstFramePainted, onSweepSettled, onStartExit, onComplete });
  callbacksRef.current = { onFirstFramePainted, onSweepSettled, onStartExit, onComplete };

  const [visible, setVisible] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [exiting, setExiting] = useState(false);

  useLayoutEffect(() => {
    if (!visible) {
      if (!completedRef.current) {
        completedRef.current = true;
        callbacksRef.current.onSweepSettled?.();
        callbacksRef.current.onStartExit?.();
        void callbacksRef.current.onFirstFramePainted?.(false);
        callbacksRef.current.onComplete?.();
      }
      return;
    }

    let disposed = false;
    let settled = false;
    let exitStarted = false;
    let completed = false;
    let firstFrameNotified = false;

    let rafId = 0;
    let mountTimer = 0;
    let exitTimer = 0;
    let finishTimer = 0;

    const notifyFirstFrame = () => {
      if (firstFrameNotified || disposed) return;
      firstFrameNotified = true;
      void callbacksRef.current.onFirstFramePainted?.(false);
    };

    const notifySettled = () => {
      if (settled || disposed) return;
      settled = true;
      callbacksRef.current.onSweepSettled?.();
    };

    const finishNow = () => {
      if (completed || disposed) return;
      completed = true;
      completedRef.current = true;
      window.clearTimeout(mountTimer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(finishTimer);
      notifyFirstFrame();
      notifySettled();
      if (!exitStarted) {
        exitStarted = true;
        callbacksRef.current.onStartExit?.();
      }
      setVisible(false);
      callbacksRef.current.onComplete?.();
    };

    const beginExit = () => {
      if (exitStarted || disposed) return;
      exitStarted = true;
      notifySettled();
      callbacksRef.current.onStartExit?.();
      setExiting(true);
      finishTimer = window.setTimeout(finishNow, EXIT_FADE_MS);
    };

    skipRef.current = finishNow;

    rafId = window.requestAnimationFrame(() => {
      notifyFirstFrame();
    });

    // Mount the main app invisibly in the background once the logo is on screen
    mountTimer = window.setTimeout(notifySettled, APP_MOUNT_DELAY_MS);
    // Fade out cleanly as the final loading-bar sweep erases
    exitTimer = window.setTimeout(beginExit, INTRO_DURATION_MS);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " " || e.key === "Enter") {
        finishNow();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      disposed = true;
      skipRef.current = null;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(mountTimer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(finishTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      data-testid="launch-intro"
      data-exiting={exiting ? "true" : "false"}
      onClick={() => skipRef.current?.()}
      className="allegedly-launch-stage"
    >
      <svg
        className="allegedly-launch-logo"
        viewBox="150 160 724 650"
        role="img"
        aria-label="Allegedly A"
      >
        <path
          fill="#fff"
          d="M512 214 L817 751 L704 751 L512 360 L354 637 L548 545 L586 616 L302 751 L205 751 Z"
        />
      </svg>
      <div className="allegedly-launch-loading" role="status" aria-label="Loading" />
    </div>
  );
}
