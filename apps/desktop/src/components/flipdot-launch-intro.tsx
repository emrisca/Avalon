import { useLayoutEffect, useRef, useState } from "react";

const SEGMENTS = [
  [475, 245, 549, 245], [461, 269, 415, 369], [563, 269, 609, 369],
  [387, 399, 341, 498], [475, 504, 549, 504], [637, 399, 683, 498],
  [312, 528, 267, 628], [401, 634, 623, 634], [712, 528, 757, 628],
  [238, 658, 193, 758], [253, 763, 327, 763], [387, 658, 341, 758],
  [637, 658, 683, 758], [697, 763, 771, 763], [786, 658, 831, 758],
].map(([x1, y1, x2, y2]) => [(x1 - 512) / 340, (y1 - 504) / 340, (x2 - 512) / 340, (y2 - 504) / 340]);

export const MAX_GRID_DOTS = 2400;
export const SPRITE_FRAMES = 9;

const MIN_PITCH_CSS = 16;
const ELLIPSE_ROT = (-18 * Math.PI) / 180;
const MAX_FRAME_DT_SEC = 0.033;
const REVEAL_TIMEOUT_MS = 120;
const MAX_SWEEP_SEC = 0.72;
const MAX_SWEEP_FALLBACK_MS = 680;
const EXIT_SETTLE_BREATH_MS = 60;
const EXIT_FADE_MS = 200;

export interface IntroGridMetrics {
  width: number;
  height: number;
  ratio: number;
  pitch: number;
  tilePx: number;
  canvasWidth: number;
  canvasHeight: number;
  cols: number;
  rows: number;
  oxPx: number;
  oyPx: number;
}

export function computeIntroGridMetrics(
  rawWidth: number,
  rawHeight: number,
  devicePixelRatio: number,
): IntroGridMetrics {
  const width = Math.max(1, rawWidth || 1024);
  const height = Math.max(1, rawHeight || 640);
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  // Cap backing-store DPR (and drop to 1x on >2.2MP displays) so WebView2 never
  // allocates a massive 4K/5K 2D swapchain just for a 750ms dot-matrix intro.
  const ratio = width * height > 2_200_000 ? 1 : Math.min(1.5, Math.max(1, safeDpr));
  const canvasWidth = Math.max(1, Math.round(width * ratio));
  const canvasHeight = Math.max(1, Math.round(height * ratio));

  const usableW = Math.max(1, width - 20);
  const usableH = Math.max(1, height - 20);
  const areaPitch = Math.ceil(Math.sqrt((usableW * usableH) / MAX_GRID_DOTS));
  const pitch = Math.max(MIN_PITCH_CSS, areaPitch);
  const tilePx = Math.max(8, Math.round(pitch * ratio));

  const marginPx = Math.round(20 * ratio);
  let cols = Math.max(1, Math.floor((canvasWidth - marginPx) / tilePx));
  let rows = Math.max(1, Math.floor((canvasHeight - marginPx) / tilePx));
  while (cols * rows > MAX_GRID_DOTS && (cols > 1 || rows > 1)) {
    if (cols >= rows) cols -= 1;
    else rows -= 1;
  }

  const oxPx = Math.max(0, Math.floor((canvasWidth - cols * tilePx) / 2));
  const oyPx = Math.max(0, Math.floor((canvasHeight - rows * tilePx) / 2));

  return {
    width,
    height,
    ratio,
    pitch,
    tilePx,
    canvasWidth,
    canvasHeight,
    cols,
    rows,
    oxPx,
    oyPx,
  };
}

function distanceToSegment(x: number, y: number, segment: number[]) {
  const [x1, y1, x2, y2] = segment;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}

function isLightDocumentTheme(): boolean {
  if (typeof document !== "undefined") {
    const theme = document.documentElement.dataset.theme;
    if (theme === "light") return true;
    if (theme === "dark") return false;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: light)").matches;
  }
  return false;
}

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
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
        void callbacksRef.current.onFirstFramePainted?.(isLightDocumentTheme());
        callbacksRef.current.onComplete?.();
      }
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !ctx) {
      if (!completedRef.current) {
        completedRef.current = true;
        callbacksRef.current.onSweepSettled?.();
        callbacksRef.current.onStartExit?.();
        void callbacksRef.current.onFirstFramePainted?.(isLightDocumentTheme());
        callbacksRef.current.onComplete?.();
      }
      setVisible(false);
      return;
    }

    let disposed = false;
    let firstFrameNotified = false;
    let playbackStarted = false;
    let exitScheduled = false;
    let completed = false;

    let frame = 0;
    let settleRaf1 = 0;
    let settleRaf2 = 0;
    let revealTimeout = 0;
    let maxSweepTimer = 0;
    let fadeTimer = 0;
    let finishTimer = 0;

    let start = 0;
    let previous = 0;
    let light = isLightDocumentTheme();
    let metrics = computeIntroGridMetrics(
      window.innerWidth,
      window.innerHeight,
      window.devicePixelRatio || 1,
    );

    // Pre-rendered tiny sprite strip (SPRITE_FRAMES opaque tiles) + single resting socket tile
    // so the static grid paints in 1 pattern fillRect and per-frame updates only stamp dirty cells.
    const spriteStrip = document.createElement("canvas");
    const spriteCtx = spriteStrip.getContext("2d", { alpha: false });
    const socketTile = document.createElement("canvas");
    const socketCtx = socketTile.getContext("2d", { alpha: false });

    let dotCount = 0;
    let cellX = new Int16Array(0);
    let cellY = new Int16Array(0);
    let diagonal = new Float32Array(0);
    let flags = new Uint8Array(0); // bit 0 = logo, bit 1 = halo
    let angle = new Float32Array(0);
    let velocity = new Float32Array(0);
    let speed = new Float32Array(0);
    let lastSprite = new Uint8Array(0);

    const buildSprites = () => {
      const { tilePx, ratio } = metrics;
      spriteStrip.width = tilePx * SPRITE_FRAMES;
      spriteStrip.height = tilePx;
      socketTile.width = tilePx;
      socketTile.height = tilePx;

      const bgColor = light ? "#f1f3f6" : "#07080a";
      const socketFill = light ? "#dce0e8" : "#11141a";
      const socketStroke = light ? "#c9ced9" : "#262b35";
      const socketInner = light ? "#e8ebf1" : "#1a1e26";
      const edgeColor = light ? "#6e7788" : "#6d7483";
      const frontColor = light ? "#111318" : "#f6f7f9";
      const backColor = light ? "#c9ced9" : "#262b35";

      const radiusPx = tilePx * 0.375;
      const outerR = radiusPx * 1.09;
      const innerR = radiusPx * 0.91;
      const center = tilePx * 0.5;

      const drawTile = (targetCtx: CanvasRenderingContext2D, offsetX: number, spriteIdx: number) => {
        const cx = offsetX + center;
        const cy = center;

        targetCtx.fillStyle = bgColor;
        targetCtx.fillRect(offsetX, 0, tilePx, tilePx);

        targetCtx.fillStyle = socketFill;
        targetCtx.strokeStyle = socketStroke;
        targetCtx.lineWidth = Math.max(0.75, 0.8 * ratio);
        targetCtx.beginPath();
        targetCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();

        targetCtx.fillStyle = socketInner;
        targetCtx.beginPath();
        targetCtx.arc(cx, cy, innerR, 0, Math.PI * 2);
        targetCtx.fill();

        if (spriteIdx > 0) {
          const theta = (spriteIdx / (SPRITE_FRAMES - 1)) * Math.PI;
          const cos = Math.abs(Math.cos(theta));
          const ry = Math.max(0.95 * ratio, radiusPx * cos);
          targetCtx.fillStyle =
            cos < 0.19 ? edgeColor : theta >= Math.PI / 2 ? frontColor : backColor;
          targetCtx.beginPath();
          if (typeof targetCtx.ellipse === "function") {
            targetCtx.ellipse(cx, cy, radiusPx, ry, ELLIPSE_ROT, 0, Math.PI * 2);
          } else {
            targetCtx.arc(cx, cy, Math.max(1, ry), 0, Math.PI * 2);
          }
          targetCtx.fill();
        }
      };

      if (spriteCtx) {
        spriteCtx.setTransform(1, 0, 0, 1, 0, 0);
        for (let s = 0; s < SPRITE_FRAMES; s++) {
          drawTile(spriteCtx, s * tilePx, s);
        }
      }
      if (socketCtx) {
        socketCtx.setTransform(1, 0, 0, 1, 0, 0);
        drawTile(socketCtx, 0, 0);
      }
    };

    const paintStaticGrid = () => {
      const { canvasWidth, canvasHeight, cols, rows, tilePx, oxPx, oyPx } = metrics;
      const bgColor = light ? "#f1f3f6" : "#07080a";
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, canvasWidth, canvasHeight);

      if (socketCtx && typeof ctx.createPattern === "function") {
        const pattern = ctx.createPattern(socketTile, "repeat");
        if (pattern) {
          ctx.save();
          ctx.translate(oxPx, oyPx);
          ctx.fillStyle = pattern;
          ctx.fillRect(0, 0, cols * tilePx, rows * tilePx);
          ctx.restore();
          return;
        }
      }

      if (spriteCtx) {
        for (let i = 0; i < dotCount; i++) {
          ctx.drawImage(spriteStrip, 0, 0, tilePx, tilePx, cellX[i], cellY[i], tilePx, tilePx);
        }
      }
    };

    const rebuildGrid = () => {
      light = isLightDocumentTheme();
      metrics = computeIntroGridMetrics(
        window.innerWidth,
        window.innerHeight,
        window.devicePixelRatio || 1,
      );
      const { width, height, ratio, pitch, tilePx, canvasWidth, canvasHeight, cols, rows, oxPx, oyPx } =
        metrics;

      canvas.width = canvasWidth;
      canvas.height = canvasHeight;

      dotCount = cols * rows;
      cellX = new Int16Array(dotCount);
      cellY = new Int16Array(dotCount);
      diagonal = new Float32Array(dotCount);
      flags = new Uint8Array(dotCount);
      angle = new Float32Array(dotCount);
      velocity = new Float32Array(dotCount);
      speed = new Float32Array(dotCount);
      lastSprite = new Uint8Array(dotCount);

      const half = Math.max(72, Math.min(Math.min(width, height) * 0.25, 220));
      const stroke = Math.max(0.095, (pitch * 0.72) / half);
      const haloThreshold = stroke + (pitch * 1.4) / half;
      const invRatio = 1 / ratio;

      let idx = 0;
      for (let row = 0; row < rows; row++) {
        const py = oyPx + row * tilePx;
        const cssY = (py + tilePx * 0.5) * invRatio;
        const ny = (cssY - height * 0.43) / half;
        const diagY = (cssY / height) * 0.28;

        for (let col = 0; col < cols; col++) {
          const px = oxPx + col * tilePx;
          const cssX = (px + tilePx * 0.5) * invRatio;
          const nx = (cssX - width * 0.5) / half;

          let distance = Infinity;
          for (let s = 0; s < SEGMENTS.length; s++) {
            const d = distanceToSegment(nx, ny, SEGMENTS[s]);
            if (d < distance) distance = d;
          }

          cellX[idx] = px;
          cellY[idx] = py;
          diagonal[idx] = (cssX / width) * 0.72 + diagY;
          flags[idx] = (distance <= stroke ? 1 : 0) | (distance <= haloThreshold ? 2 : 0);
          speed[idx] = 0.86 + (((col * 37 + row * 67) % 100) / 100) * 0.32;
          idx += 1;
        }
      }

      buildSprites();
      paintStaticGrid();
    };

    const stepAndPaintDirty = (elapsed: number, dt: number, forceRepaintNonZero = false): boolean => {
      const { tilePx } = metrics;
      const wave = elapsed * 2.15 - 0.12;
      const damp = dt > 0 ? Math.exp(-28 * dt) : 1;
      const maxIdx = SPRITE_FRAMES - 1;
      const invPi = maxIdx / Math.PI;
      let anyMoving = false;

      ctx.setTransform(1, 0, 0, 1, 0, 0);

      for (let i = 0; i < dotCount; i++) {
        const diag = diagonal[i];
        const flag = flags[i];
        const isLogo = (flag & 1) !== 0;
        const isHalo = (flag & 2) !== 0;
        const active =
          (isLogo && diag <= wave + 0.08) ||
          Math.abs(diag - wave) < 0.085 ||
          (Math.abs(diag - (wave - 0.26)) < 0.04 && !isHalo);
        const goal = active ? Math.PI : 0;

        let curAngle = angle[i];
        let curVel = velocity[i];

        if (dt > 0) {
          if (curAngle === goal && curVel === 0) {
            if (!forceRepaintNonZero || lastSprite[i] === 0) continue;
          } else {
            const diff = goal - curAngle;
            if (Math.abs(diff) > 0.002 || Math.abs(curVel) > 0.004) {
              curVel = (curVel + diff * 460 * speed[i] * dt) * damp;
              curAngle = Math.max(0, Math.min(Math.PI, curAngle + curVel * dt));
              angle[i] = curAngle;
              velocity[i] = curVel;
              anyMoving = true;
            } else {
              curAngle = goal;
              angle[i] = goal;
              velocity[i] = 0;
            }
          }
        } else if (forceRepaintNonZero) {
          curAngle = goal;
          angle[i] = goal;
          velocity[i] = 0;
        }

        const spriteIdx = Math.round(curAngle * invPi);
        if (spriteIdx !== lastSprite[i] || (forceRepaintNonZero && spriteIdx > 0)) {
          lastSprite[i] = spriteIdx;
          if (spriteCtx) {
            ctx.drawImage(
              spriteStrip,
              spriteIdx * tilePx,
              0,
              tilePx,
              tilePx,
              cellX[i],
              cellY[i],
              tilePx,
              tilePx,
            );
          }
        }
      }

      return anyMoving || wave < 1.32;
    };

    const scheduleExitSequence = () => {
      if (disposed || exitScheduled || completed) return;
      exitScheduled = true;
      cancelAnimationFrame(frame);
      frame = 0;
      clearTimeout(maxSweepTimer);

      // Mount <App /> behind the now-static intro so zero React/chart/IPC work
      // ever contends with the flipdot animation frames.
      callbacksRef.current.onSweepSettled?.();

      fadeTimer = window.setTimeout(() => {
        if (disposed || completed) return;
        callbacksRef.current.onStartExit?.();
        setExiting(true);
      }, EXIT_SETTLE_BREATH_MS);

      finishTimer = window.setTimeout(() => {
        if (disposed || completed) return;
        completed = true;
        completedRef.current = true;
        setVisible(false);
        callbacksRef.current.onComplete?.();
      }, EXIT_SETTLE_BREATH_MS + EXIT_FADE_MS);
    };

    const skipIntro = () => {
      if (disposed || completed) return;
      completed = true;
      completedRef.current = true;
      cancelAnimationFrame(settleRaf1);
      cancelAnimationFrame(settleRaf2);
      cancelAnimationFrame(frame);
      clearTimeout(revealTimeout);
      clearTimeout(maxSweepTimer);
      clearTimeout(fadeTimer);
      clearTimeout(finishTimer);

      if (!firstFrameNotified) {
        firstFrameNotified = true;
        void callbacksRef.current.onFirstFramePainted?.(light);
      }
      if (!exitScheduled) {
        exitScheduled = true;
        callbacksRef.current.onSweepSettled?.();
      }
      callbacksRef.current.onStartExit?.();
      setVisible(false);
      callbacksRef.current.onComplete?.();
    };
    skipRef.current = skipIntro;

    const draw = (now: number) => {
      if (disposed || completed) return;
      if (!start) start = now;
      const elapsed = (now - start) / 1000;
      const dt = previous ? Math.min(MAX_FRAME_DT_SEC, Math.max(0.001, (now - previous) / 1000)) : 0.016;
      previous = now;

      const keepAnimating = stepAndPaintDirty(elapsed, dt);
      if (keepAnimating && elapsed < MAX_SWEEP_SEC) {
        frame = requestAnimationFrame(draw);
      } else {
        frame = 0;
        scheduleExitSequence();
      }
    };

    const startSweepAfterReveal = () => {
      if (disposed || playbackStarted || completed) return;
      playbackStarted = true;
      clearTimeout(revealTimeout);

      // Wait 2 rAFs after the native window becomes visible so WebView2 finishes
      // cold-paint / maximize resize before frame 1 of the sweep clock starts.
      settleRaf1 = requestAnimationFrame(() => {
        if (disposed || completed) return;
        settleRaf2 = requestAnimationFrame(() => {
          if (disposed || completed) return;
          start = 0;
          previous = 0;
          frame = requestAnimationFrame(draw);
          maxSweepTimer = window.setTimeout(scheduleExitSequence, MAX_SWEEP_FALLBACK_MS);
        });
      });
    };

    const handleResize = () => {
      rebuildGrid();
      if (start > 0) {
        const elapsedNow = (performance.now() - start) / 1000;
        stepAndPaintDirty(elapsedNow, 0, true);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === " " || event.code === "Space") {
        event.preventDefault();
        skipIntro();
      }
    };

    // Synchronously paint the resting socket matrix (1 pattern fillRect) before reveal
    // so there is never a blank frame or glimpse of the chart underneath.
    rebuildGrid();
    window.addEventListener("resize", handleResize);
    window.addEventListener("keydown", handleKeyDown);

    // Reveal the native window, then wait for reveal completion (or short fallback)
    // before running the 2-rAF settle and starting the sweep clock.
    firstFrameNotified = true;
    const revealResult = callbacksRef.current.onFirstFramePainted?.(light);
    revealTimeout = window.setTimeout(startSweepAfterReveal, REVEAL_TIMEOUT_MS);
    Promise.resolve(revealResult)
      .then(() => {
        startSweepAfterReveal();
      })
      .catch(() => {
        startSweepAfterReveal();
      });

    return () => {
      disposed = true;
      skipRef.current = null;
      cancelAnimationFrame(settleRaf1);
      cancelAnimationFrame(settleRaf2);
      cancelAnimationFrame(frame);
      clearTimeout(revealTimeout);
      clearTimeout(maxSweepTimer);
      clearTimeout(fadeTimer);
      clearTimeout(finishTimer);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [visible]);

  if (!visible) return null;
  const light = isLightDocumentTheme();
  return (
    <div
      aria-hidden="true"
      onClick={() => skipRef.current?.()}
      style={{ backgroundColor: light ? "#f1f3f6" : "#07080a" }}
      className={`fixed inset-0 z-[9999] will-change-[opacity] transition-opacity duration-200 ease-out ${
        exiting ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
