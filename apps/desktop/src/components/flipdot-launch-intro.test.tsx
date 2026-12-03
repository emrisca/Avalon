import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import {
  FlipdotLaunchIntro,
  MAX_GRID_DOTS,
  SPRITE_FRAMES,
  computeIntroGridMetrics,
} from "./flipdot-launch-intro";

interface MockCtxRecord {
  arcCalls: number;
  ellipseCalls: number;
  fillRectCalls: number;
  drawImageCalls: number;
  createPatternCalls: number;
  canvas: HTMLCanvasElement;
}

function createMockCanvasContext(canvas: HTMLCanvasElement, record: MockCtxRecord) {
  return {
    canvas,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    setTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    arc: vi.fn(() => {
      record.arcCalls += 1;
    }),
    ellipse: vi.fn(() => {
      record.ellipseCalls += 1;
    }),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(() => {
      record.fillRectCalls += 1;
    }),
    drawImage: vi.fn(() => {
      record.drawImageCalls += 1;
    }),
    createPattern: vi.fn(() => {
      record.createPatternCalls += 1;
      return {} as CanvasPattern;
    }),
  } as unknown as CanvasRenderingContext2D;
}

describe("FlipdotLaunchIntro performance & lifecycle", () => {
  let ctxRecords: MockCtxRecord[] = [];
  let rafQueue: { id: number; cb: FrameRequestCallback }[] = [];
  let nextRafId = 1;
  let originalGetContext: typeof HTMLCanvasElement.prototype.getContext;
  let originalRaf: typeof window.requestAnimationFrame;
  let originalCancelRaf: typeof window.cancelAnimationFrame;
  let originalMatchMedia: typeof window.matchMedia;

  const flushRaf = (nowMs: number) => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const entry of batch) {
      entry.cb(nowMs);
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    ctxRecords = [];
    rafQueue = [];
    nextRafId = 1;

    Object.defineProperty(window, "innerWidth", { value: 1920, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 1080, configurable: true });
    Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });

    originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(function (this: HTMLCanvasElement) {
      const existing = ctxRecords.find((r) => r.canvas === this);
      if (existing) {
        return createMockCanvasContext(this, existing);
      }
      const record: MockCtxRecord = {
        arcCalls: 0,
        ellipseCalls: 0,
        fillRectCalls: 0,
        drawImageCalls: 0,
        createPatternCalls: 0,
        canvas: this,
      };
      ctxRecords.push(record);
      return createMockCanvasContext(this, record);
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    originalRaf = window.requestAnimationFrame;
    originalCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    window.cancelAnimationFrame = vi.fn((id: number) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    });

    originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    cleanup();
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancelRaf;
    window.matchMedia = originalMatchMedia;
    vi.useRealTimers();
  });

  it("caps grid cells and DPR even on 4K HiDPI displays", () => {
    const hd = computeIntroGridMetrics(1920, 1080, 2);
    expect(hd.ratio).toBeLessThanOrEqual(1.5);
    expect(hd.cols * hd.rows).toBeLessThanOrEqual(MAX_GRID_DOTS);

    const uhd = computeIntroGridMetrics(3840, 2160, 2);
    expect(uhd.ratio).toBe(1);
    expect(uhd.cols * uhd.rows).toBeLessThanOrEqual(MAX_GRID_DOTS);
    expect(uhd.canvasWidth).toBe(3840);
    expect(uhd.canvasHeight).toBe(2160);
  });

  it("pre-renders sprites once, uses 1 pattern fillRect for static sockets, and emits zero arc/ellipse calls per frame", async () => {
    let resolveReveal!: () => void;
    const onFirstFramePainted = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveReveal = resolve;
        }),
    );
    const onSweepSettled = vi.fn();
    const onStartExit = vi.fn();
    const onComplete = vi.fn();

    render(
      <FlipdotLaunchIntro
        onFirstFramePainted={onFirstFramePainted}
        onSweepSettled={onSweepSettled}
        onStartExit={onStartExit}
        onComplete={onComplete}
      />,
    );

    expect(onFirstFramePainted).toHaveBeenCalledTimes(1);
    // Main canvas is ctxRecords[0]; spriteStrip and socketTile are offscreen canvases.
    const mainCtx = ctxRecords[0];
    expect(mainCtx.arcCalls).toBe(0);
    expect(mainCtx.ellipseCalls).toBe(0);
    expect(mainCtx.createPatternCalls).toBe(1);
    // Background fillRect + 1 pattern fillRect for the entire resting socket grid
    expect(mainCtx.fillRectCalls).toBe(2);
    // Sprite strip pre-renders only SPRITE_FRAMES tiles once (not thousands of dots)
    const spriteCtx = ctxRecords[1];
    expect(spriteCtx.ellipseCalls).toBe(SPRITE_FRAMES - 1);

    // Sweep must NOT start before reveal completes + 2 settle rAFs
    expect(rafQueue.length).toBe(0);

    await act(async () => {
      resolveReveal();
      await Promise.resolve();
    });

    // 2-rAF post-reveal settle
    expect(rafQueue.length).toBe(1);
    act(() => flushRaf(16));
    expect(mainCtx.drawImageCalls).toBe(0);
    act(() => flushRaf(32));
    expect(mainCtx.drawImageCalls).toBe(0);

    // Now the sweep runs with dirty-only drawImage blits and zero arc/ellipse calls
    const drawsBefore = mainCtx.drawImageCalls;
    let framesRun = 0;
    for (let t = 48; t <= 800; t += 16) {
      if (rafQueue.length === 0) break;
      framesRun += 1;
      act(() => flushRaf(t));
    }
    expect(mainCtx.arcCalls).toBe(0);
    expect(mainCtx.ellipseCalls).toBe(0);
    const totalBlits = mainCtx.drawImageCalls - drawsBefore;
    expect(totalBlits).toBeGreaterThan(0);
    // Dirty-only updates: average blits per frame must be a small fraction of the full grid
    expect(totalBlits / Math.max(1, framesRun)).toBeLessThan(MAX_GRID_DOTS * 0.25);

    // Sweep settled -> onSweepSettled fires once, then exit fade & complete
    expect(onSweepSettled).toHaveBeenCalledTimes(1);
    expect(onStartExit).toHaveBeenCalledTimes(0);

    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(onStartExit).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    // Callbacks must not double-fire when visible transitions to false
    expect(onFirstFramePainted).toHaveBeenCalledTimes(1);
    expect(onSweepSettled).toHaveBeenCalledTimes(1);
  });

  it("supports instant skip on click, Escape, and Space", () => {
    const onSweepSettled = vi.fn();
    const onStartExit = vi.fn();
    const onComplete = vi.fn();

    const { container } = render(
      <FlipdotLaunchIntro
        onSweepSettled={onSweepSettled}
        onStartExit={onStartExit}
        onComplete={onComplete}
      />,
    );

    const overlay = container.firstElementChild as HTMLElement;
    expect(overlay).toBeTruthy();
    fireEvent.click(overlay);

    expect(onSweepSettled).toHaveBeenCalledTimes(1);
    expect(onStartExit).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(container.firstElementChild).toBeNull();

    // Also verify Escape key skip
    const onCompleteEsc = vi.fn();
    render(<FlipdotLaunchIntro onComplete={onCompleteEsc} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCompleteEsc).toHaveBeenCalledTimes(1);

    // Also verify Space key skip
    const onCompleteSpace = vi.fn();
    render(<FlipdotLaunchIntro onComplete={onCompleteSpace} />);
    fireEvent.keyDown(window, { key: " ", code: "Space" });
    expect(onCompleteSpace).toHaveBeenCalledTimes(1);
  });

  it("respects prefers-reduced-motion: reduce by completing immediately", () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    const onFirstFramePainted = vi.fn();
    const onSweepSettled = vi.fn();
    const onStartExit = vi.fn();
    const onComplete = vi.fn();

    const { container } = render(
      <FlipdotLaunchIntro
        onFirstFramePainted={onFirstFramePainted}
        onSweepSettled={onSweepSettled}
        onStartExit={onStartExit}
        onComplete={onComplete}
      />,
    );

    expect(container.firstElementChild).toBeNull();
    expect(onFirstFramePainted).toHaveBeenCalledTimes(1);
    expect(onSweepSettled).toHaveBeenCalledTimes(1);
    expect(onStartExit).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
