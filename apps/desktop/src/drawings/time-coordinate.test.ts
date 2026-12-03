import { describe, expect, it, vi } from "vitest";
import type { Logical, UTCTimestamp } from "lightweight-charts";
import {
  coordinateToTimeSec,
  timeSecToCoordinate,
  type TimeBarLike,
  type TimeScaleLike,
} from "./time-coordinate";
import {
  createDefaultPositionAnchors,
  DrawingEngine,
  hitTestDrawing,
} from "./drawing-engine";
import { drawVectorDrawing } from "./render-drawings";

/**
 * Faithful mock of Lightweight Charts v5's TimeScaleApi coordinate semantics:
 * - `timeToCoordinate(t)` ONLY matches exact loaded bar timestamps (else `null`).
 * - `logicalToCoordinate(logical)` returns `0` for ANY non-integer logical index
 *   (matching LWC's `_internal_indexToCoordinate` `!isInteger(index)` behavior).
 * - `coordinateToLogical(x)` returns an integer via `Math.ceil`.
 * - `coordinateToTime(x)` returns the bar timestamp at that integer index, or `null` outside.
 */
function createLwcTimeScaleMock(
  candles: readonly TimeBarLike[],
  barSpacing: number,
  originX = 100,
): TimeScaleLike {
  const timeToIdx = new Map<number, number>();
  candles.forEach((c, idx) => timeToIdx.set(Number(c.time), idx));

  const indexToX = (idx: number): number => originX + idx * barSpacing;

  return {
    timeToCoordinate(time: UTCTimestamp): number | null {
      const idx = timeToIdx.get(Number(time));
      return idx === undefined ? null : indexToX(idx);
    },
    logicalToCoordinate(logical: Logical): number | null {
      if (candles.length === 0) return null;
      const n = Number(logical);
      if (!Number.isInteger(n)) return 0; // Authentic LWC v5 behavior!
      return indexToX(n);
    },
    coordinateToLogical(x: number): number | null {
      if (candles.length === 0) return null;
      return Math.ceil((x - originX) / barSpacing);
    },
    coordinateToTime(x: number): unknown {
      if (candles.length === 0) return null;
      const idx = Math.ceil((x - originX) / barSpacing);
      if (idx < 0 || idx >= candles.length) return null;
      return candles[idx].time;
    },
    options() {
      return { barSpacing };
    },
  };
}

function makeBars(startSec: number, stepSec: number, count: number): TimeBarLike[] {
  return Array.from({ length: count }, (_, i) => ({
    time: (startSec + i * stepSec) as UTCTimestamp,
  }));
}

describe("TradingView-style drawing time-to-X scaling across timeframes", () => {
  const BASE_DAY = 1_704_067_200; // 2024-01-01 00:00:00 UTC
  const BAR_SPACING = 12;

  it("interpolates sub-bar timestamps accurately on higher timeframes without returning null or snapping to 0", () => {
    const bars1h = makeBars(BASE_DAY, 3600, 48); // 48 hourly bars
    const scale1h = createLwcTimeScaleMock(bars1h, BAR_SPACING, 100);

    // Anchors placed on 15m at 10:15 and 11:45 (6 bars on 15m = 1.5 hours)
    const tStart = BASE_DAY + 10 * 3600 + 15 * 60; // 10:15
    const tEnd = BASE_DAY + 11 * 3600 + 45 * 60; // 11:45

    // Verify raw LWC timeToCoordinate returns null for both sub-bar timestamps
    expect(scale1h.timeToCoordinate(tStart as UTCTimestamp)).toBeNull();
    expect(scale1h.timeToCoordinate(tEnd as UTCTimestamp)).toBeNull();

    const x10 = timeSecToCoordinate(scale1h, bars1h, BASE_DAY + 10 * 3600, 3600);
    const x11 = timeSecToCoordinate(scale1h, bars1h, BASE_DAY + 11 * 3600, 3600);
    const xStart = timeSecToCoordinate(scale1h, bars1h, tStart, 3600);
    const xEnd = timeSecToCoordinate(scale1h, bars1h, tEnd, 3600);

    expect(x10).toBe(100 + 10 * BAR_SPACING);
    expect(x11).toBe(100 + 11 * BAR_SPACING);
    expect(xStart).not.toBeNull();
    expect(xEnd).not.toBeNull();
    expect(xStart).toBeCloseTo(x10! + 0.25 * BAR_SPACING, 6);
    expect(xEnd).toBeCloseTo(x11! + 0.75 * BAR_SPACING, 6);
    // Width = 1.5 bars on 1h (exact 4x shrink from 6 bars on 15m)
    expect(xEnd! - xStart!).toBeCloseTo(1.5 * BAR_SPACING, 6);
  });

  it("scales drawing horizontal width proportionally across 1m <-> 5m <-> 15m <-> 1h <-> 1D", () => {
    // 2-hour drawing: 10:00 -> 12:00 UTC
    const t0 = BASE_DAY + 10 * 3600;
    const t1 = BASE_DAY + 12 * 3600;

    const timeframes = [
      { label: "1m", step: 60, count: 1440, expectedBars: 120 },
      { label: "5m", step: 300, count: 288, expectedBars: 24 },
      { label: "15m", step: 900, count: 96, expectedBars: 8 },
      { label: "1h", step: 3600, count: 48, expectedBars: 2 },
      { label: "1D", step: 86400, count: 10, expectedBars: 2 / 24 },
    ];

    const widths: Record<string, number> = {};
    for (const tf of timeframes) {
      const bars = makeBars(BASE_DAY, tf.step, tf.count);
      const scale = createLwcTimeScaleMock(bars, BAR_SPACING, 100);
      const x0 = timeSecToCoordinate(scale, bars, t0, tf.step);
      const x1 = timeSecToCoordinate(scale, bars, t1, tf.step);
      expect(x0, `${tf.label} x0`).not.toBeNull();
      expect(x1, `${tf.label} x1`).not.toBeNull();
      expect(x1!).toBeGreaterThan(x0!);
      widths[tf.label] = x1! - x0!;
      expect(widths[tf.label]).toBeCloseTo(tf.expectedBars * BAR_SPACING, 6);
    }

    // 8 bars on 15m -> 2 bars on 1h (4x shrink)
    expect(widths["15m"] / widths["1h"]).toBeCloseTo(4, 6);
    // 2 bars on 1h -> 24 bars on 5m (12x expand)
    expect(widths["5m"] / widths["1h"]).toBeCloseTo(12, 6);
    // 1h -> 1D (24x shrink)
    expect(widths["1h"] / widths["1D"]).toBeCloseTo(24, 6);
  });

  it("extrapolates future timestamps smoothly past the latest bar (e.g. Long/Short position tool)", () => {
    // Latest bar at 20:00 UTC across timeframes
    const lastBarTime = BASE_DAY + 20 * 3600;
    const placed15m = createDefaultPositionAnchors(
      "long_position",
      { timeSec: lastBarTime, priceTick: 10_000n },
      900,
      2,
      { visiblePriceSpanTicks: 1000n },
    );
    const [entryAnchor, endAnchor] = placed15m.anchors;
    const spanSec = endAnchor.timeSec - entryAnchor.timeSec; // 14 * 900s = 12,600s = 3.5h

    // On 15m: 14 bars right of last bar
    const bars15m = makeBars(BASE_DAY, 900, 81); // ends at BASE_DAY + 80 * 900 = BASE_DAY + 20h
    const scale15m = createLwcTimeScaleMock(bars15m, BAR_SPACING, 100);
    const xStart15m = timeSecToCoordinate(scale15m, bars15m, entryAnchor.timeSec, 900);
    const xEnd15m = timeSecToCoordinate(scale15m, bars15m, endAnchor.timeSec, 900);
    expect(xEnd15m! - xStart15m!).toBeCloseTo(14 * BAR_SPACING, 6);

    // Switch to 1h: 3.5 bars right of last bar (fractional future bar!)
    const bars1h = makeBars(BASE_DAY, 3600, 21); // ends at BASE_DAY + 20h
    const scale1h = createLwcTimeScaleMock(bars1h, BAR_SPACING, 100);
    const xStart1h = timeSecToCoordinate(scale1h, bars1h, entryAnchor.timeSec, 3600);
    const xEnd1h = timeSecToCoordinate(scale1h, bars1h, endAnchor.timeSec, 3600);
    expect(xEnd1h).not.toBe(0);
    expect(xEnd1h! - xStart1h!).toBeCloseTo((spanSec / 3600) * BAR_SPACING, 6);

    // Switch to 1D: last bar is BASE_DAY (00:00), entry is +20h, end is +23.5h
    const bars1d = makeBars(BASE_DAY - 5 * 86400, 86400, 6); // ends at BASE_DAY
    const scale1d = createLwcTimeScaleMock(bars1d, BAR_SPACING, 100);
    const xStart1d = timeSecToCoordinate(scale1d, bars1d, entryAnchor.timeSec, 86400);
    const xEnd1d = timeSecToCoordinate(scale1d, bars1d, endAnchor.timeSec, 86400);
    expect(xEnd1d! - xStart1d!).toBeCloseTo((spanSec / 86400) * BAR_SPACING, 6);
  });

  it("extrapolates past timestamps smoothly left of the first bar and ignores weekend gaps at right edge", () => {
    // Weekend gap between bar 1 (Fri 16:00) and bar 2 (Mon 09:00 = +65h) on 1h chart
    const barsWithGap: TimeBarLike[] = [
      { time: (BASE_DAY + 15 * 3600) as UTCTimestamp },
      { time: (BASE_DAY + 16 * 3600) as UTCTimestamp },
      { time: (BASE_DAY + 81 * 3600) as UTCTimestamp },
    ];
    const scale = createLwcTimeScaleMock(barsWithGap, BAR_SPACING, 100);

    // 2 hours before first bar -> -2 * BAR_SPACING left of first bar
    const pastX = timeSecToCoordinate(scale, barsWithGap, BASE_DAY + 13 * 3600, 3600);
    expect(pastX).toBeCloseTo(100 - 2 * BAR_SPACING, 6);

    // 1.5 hours after last bar -> +1.5 * BAR_SPACING right of last bar (NOT compressed by 65h gap)
    const futureX = timeSecToCoordinate(scale, barsWithGap, BASE_DAY + 82.5 * 3600, 3600);
    expect(futureX).toBeCloseTo(100 + 2 * BAR_SPACING + 1.5 * BAR_SPACING, 6);
  });

  it("round-trips coordinateToTimeSec <-> timeSecToCoordinate for sub-bar, past, and future X positions", () => {
    const bars1h = makeBars(BASE_DAY, 3600, 24);
    const scale = createLwcTimeScaleMock(bars1h, BAR_SPACING, 100);

    const testXs = [
      100 - 2.5 * BAR_SPACING, // 2.5 bars before first bar
      100, // exact first bar
      100 + 5.25 * BAR_SPACING, // 25% inside bar 5 (05:15)
      100 + 12.75 * BAR_SPACING, // 75% inside bar 12 (12:45)
      100 + 23 * BAR_SPACING, // exact last bar
      100 + 27.5 * BAR_SPACING, // 4.5 bars into future whitespace
    ];

    for (const x of testXs) {
      const t = coordinateToTimeSec(scale, bars1h, x, 3600, BASE_DAY);
      const backX = timeSecToCoordinate(scale, bars1h, t, 3600);
      expect(backX).not.toBeNull();
      expect(backX!).toBeCloseTo(x, 3);
    }
  });

  it("supports hit-testing and proportional rendering of drawings after switching from 15m to 1h", () => {
    const engine = new DrawingEngine();
    // Place a rectangle on 15m spanning 10:15 -> 13:45 (14 bars = 3.5h -> 42px wide on 1h)
    const t0 = BASE_DAY + 10 * 3600 + 15 * 60;
    const t1 = BASE_DAY + 13 * 3600 + 45 * 60;
    const rect = engine.add("box_zone", "BTC/USD", [
      { timeSec: t0, priceTick: 1000n },
      { timeSec: t1, priceTick: 1100n },
    ]);

    const bars1h = makeBars(BASE_DAY, 3600, 24);
    const scale1h = createLwcTimeScaleMock(bars1h, BAR_SPACING, 100);
    const toPixel = (a: { timeSec: number; priceTick: bigint }) => ({
      x: timeSecToCoordinate(scale1h, bars1h, a.timeSec, 3600),
      y: 400 - (Number(a.priceTick) - 900),
    });

    const p0 = toPixel(rect.anchors[0]);
    const p1 = toPixel(rect.anchors[1]);
    expect(p0.x).not.toBeNull();
    expect(p1.x).not.toBeNull();

    // Hit-test midpoint of rectangle body on 1h
    const bodyHit = hitTestDrawing([rect], (p0.x! + p1.x!) / 2, (p0.y! + p1.y!) / 2, toPixel, 800, 600);
    expect(bodyHit).toMatchObject({ drawing: rect, hitKind: "body" });

    // Hit-test corner handle on 1h
    const cornerHit = hitTestDrawing([rect], p1.x!, p1.y!, toPixel, 800, 600);
    expect(cornerHit).toMatchObject({ drawing: rect, hitKind: "anchor" });

    // Verify fib_retracement spanning 10:15 -> 11:45 (1.5h = 18px on 1h) shrinks proportionally instead of clamping to 90px
    const fibAnchors = [
      { timeSec: t0, priceTick: 1000n },
      { timeSec: BASE_DAY + 11 * 3600 + 45 * 60, priceTick: 1100n },
    ];
    const fillRectCalls: Array<[number, number, number, number]> = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn((x: number, y: number, w: number, h: number) => fillRectCalls.push([x, y, w, h])),
      fillText: vi.fn(),
      setLineDash: vi.fn(),
      strokeStyle: "",
      fillStyle: "",
      lineWidth: 1,
      font: "",
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    const bridge = {
      timeToX: (timeSec: number) => timeSecToCoordinate(scale1h, bars1h, timeSec, 3600),
      priceToY: (price: number) => 400 - (price - 900),
      barSpacing: BAR_SPACING,
      visibleTimeRange: null,
    };

    drawVectorDrawing(
      ctx,
      800,
      600,
      "fib_retracement",
      fibAnchors,
      "#a78bfa",
      1,
      bridge,
      [],
      [],
      undefined,
      false,
    );
    expect(fillRectCalls).toHaveLength(1);
    // 1.5 bars * 12px = 18px (not stuck at 90px!)
    expect(fillRectCalls[0][2]).toBeCloseTo(1.5 * BAR_SPACING, 6);
  });
});
