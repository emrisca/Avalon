/**
 * Delta Bubbles Pro (OpenMarket-style order-flow bubbles, trapped-trader markers,
 * reaction zones, and volume delta strip):
 *
 * 1. Busiest-price delta bubbles: log-scaled green (buy delta) or pink (sell delta)
 *    bubble at each bar's highest-volume price row when |delta| >= bubbleThreshold.
 * 2. Closed-bar Long / Short markers (never repaint):
 *    - Green Diamond (under candle) / Pink Diamond (over candle) when all enabled
 *      conditions (Trapped wick, Volume delta, Wick share %) align.
 *    - Green Triangle Up / Pink Triangle Down when the candle closed against its delta.
 *    - Glow ring on Delta Divergence (new N-bar low/high with diverging running delta).
 *    - Optional Marker Recaps (`D` bar delta, `T` trapped wick delta).
 * 3. Reaction Zones: cyan (buy) / red (sell) boxes for price rows with extreme delta
 *    (>= minRowDelta & >= relativeMultiplier × avgRowDelta), extending right until
 *    retested after `minRetestBars`.
 * 4. Optional bottom Volume Delta histogram strip with repeated Long/Short markers.
 */

import type { CoordinateBridge } from "./webgl2-orderflow-overlay";
import type { FootprintBarData, TradeFootprints } from "./trade-footprints";
import { computeAutoTicksPerRow, formatCompactDelta, groupFootprintBars } from "./footprint-pro";

export interface DeltaBubblesProSettings {
  /** Native ticks per row (`0` = Auto). */
  priceStepsPerRow: number;
  /** Minimum |delta| at the busiest price row to draw a bubble. */
  bubbleThreshold: number;
  /** Hide bubbles on bars that do not have a Long/Short marker. */
  hideBubblesWithoutMarker: boolean;
  /** Minimum bar |delta| for Volume Delta condition and bright histogram bars. */
  volumeDeltaThreshold: number;
  /** Minimum trapped wick volume for the Trapped condition. */
  trappedThreshold: number;
  /** Enable Wick share filter. */
  wickFilterEnabled: boolean;
  /** Minimum wick share of candle range (%). */
  wickSharePct: number;
  /** Enable Trapped wick condition on markers. */
  useTrappedCondition: boolean;
  /** Enable Volume delta condition on markers. */
  useVolumeDeltaCondition: boolean;
  /** Highlight markers with delta divergence glow. */
  deltaDivergences: boolean;
  /** Lookback bars for delta divergence check (default 25). */
  divergenceLookback: number;
  /** Draw Long/Short markers on chart. */
  showMarkersOnChart: boolean;
  /** Print compact `D / T` recaps beside recent markers. */
  showMarkerRecaps: boolean;
  /** Draw Reaction Zones. */
  showReactionZones: boolean;
  /** Minimum row |delta| to open a reaction zone. */
  reactionMinRowDelta: number;
  /** Row |delta| must be >= multiplier × average row |delta| in bar. */
  reactionRelativeMultiplier: number;
  /** Minimum bars a reaction zone must stand before a retest ends it. */
  reactionMinRetestBars: number;
  /** Draw Volume Delta strip at bottom of chart pane. */
  showDeltaPane: boolean;
}

export const DEFAULT_DELTA_BUBBLES_PRO_SETTINGS: DeltaBubblesProSettings = {
  priceStepsPerRow: 0,
  bubbleThreshold: 5,
  hideBubblesWithoutMarker: false,
  volumeDeltaThreshold: 10,
  trappedThreshold: 5,
  wickFilterEnabled: true,
  wickSharePct: 35,
  useTrappedCondition: true,
  useVolumeDeltaCondition: true,
  deltaDivergences: true,
  divergenceLookback: 25,
  showMarkersOnChart: true,
  showMarkerRecaps: false,
  showReactionZones: true,
  reactionMinRowDelta: 10,
  reactionRelativeMultiplier: 2.5,
  reactionMinRetestBars: 3,
  showDeltaPane: true,
};

export const DELTA_BUBBLES_PRO_PRESETS: Record<string, Partial<DeltaBubblesProSettings>> = {
  auto: {
    priceStepsPerRow: 0,
    bubbleThreshold: 5,
    volumeDeltaThreshold: 10,
    trappedThreshold: 5,
    reactionMinRowDelta: 10,
  },
  btc_1m: {
    priceStepsPerRow: 5,
    bubbleThreshold: 15,
    volumeDeltaThreshold: 40,
    trappedThreshold: 25,
    reactionMinRowDelta: 30,
  },
  btc_5m: {
    priceStepsPerRow: 10,
    bubbleThreshold: 50,
    volumeDeltaThreshold: 150,
    trappedThreshold: 100,
    reactionMinRowDelta: 120,
  },
  btc_15m: {
    priceStepsPerRow: 20,
    bubbleThreshold: 100,
    volumeDeltaThreshold: 350,
    trappedThreshold: 250,
    reactionMinRowDelta: 300,
  },
  btc_1h: {
    priceStepsPerRow: 50,
    bubbleThreshold: 250,
    volumeDeltaThreshold: 800,
    trappedThreshold: 500,
    reactionMinRowDelta: 600,
  },
};

export const DELTA_BUBBLES_PRO_STORAGE_KEY = "avalon.deltaBubblesProSettings.v1";

export function loadDeltaBubblesProSettings(): DeltaBubblesProSettings {
  try {
    const raw = window.localStorage.getItem(DELTA_BUBBLES_PRO_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DELTA_BUBBLES_PRO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<DeltaBubblesProSettings>;
    return {
      ...DEFAULT_DELTA_BUBBLES_PRO_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_DELTA_BUBBLES_PRO_SETTINGS };
  }
}

export function saveDeltaBubblesProSettings(settings: DeltaBubblesProSettings): void {
  try {
    window.localStorage.setItem(DELTA_BUBBLES_PRO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Non-fatal
  }
}

export interface DeltaBubblePoint {
  time: number;
  price: number;
  delta: number;
  totalVol: number;
}

export interface DeltaProMarker {
  time: number;
  side: "long" | "short";
  price: number;
  closedAgainstDelta: boolean;
  divergence: boolean;
  barDelta: number;
  trappedDelta: number;
}

export interface DeltaReactionZone {
  barTime: number;
  barIndex: number;
  side: "buy" | "sell";
  price: number;
  delta: number;
  retestedAtTime: number | null;
}

export interface DeltaBubblesProAnalysis {
  bubbles: DeltaBubblePoint[];
  markers: DeltaProMarker[];
  reactionZones: DeltaReactionZone[];
  barDeltas: { time: number; delta: number }[];
}

export interface SimpleOhlcBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export function analyzeDeltaBubblesPro(
  groupedBars: readonly FootprintBarData[],
  candlesByTime: ReadonlyMap<number, SimpleOhlcBar>,
  tickSizeFloat: number,
  settings: DeltaBubblesProSettings,
): DeltaBubblesProAnalysis {
  const bubbles: DeltaBubblePoint[] = [];
  const markers: DeltaProMarker[] = [];
  const reactionZones: DeltaReactionZone[] = [];
  const barDeltas: { time: number; delta: number }[] = [];

  if (groupedBars.length === 0 || tickSizeFloat <= 0) {
    return { bubbles, markers, reactionZones, barDeltas };
  }

  let runningDelta = 0;
  const runningHistory: { low: number; high: number; cumDelta: number }[] = [];

  for (let i = 0; i < groupedBars.length; i++) {
    const bar = groupedBars[i];
    const barDelta = Number(bar.deltaE9) / 1e9;
    runningDelta += barDelta;
    barDeltas.push({ time: bar.time, delta: barDelta });

    const candle = candlesByTime.get(bar.time);
    const barHigh = candle?.high ?? Number(bar.highTick) * tickSizeFloat;
    const barLow = candle?.low ?? Number(bar.lowTick) * tickSizeFloat;
    const barOpen = candle?.open ?? barLow;
    const barClose = candle?.close ?? barHigh;
    const barRange = Math.max(tickSizeFloat, barHigh - barLow);

    // Check reaction zone retests (only after minRetestBars)
    for (const zone of reactionZones) {
      if (
        zone.retestedAtTime === null &&
        i - zone.barIndex >= settings.reactionMinRetestBars &&
        barLow <= zone.price &&
        barHigh >= zone.price
      ) {
        zone.retestedAtTime = bar.time;
      }
    }

    // Find busiest row (for bubble) & max-|delta| row (for reaction zone) & wick trapped volume
    const bodyLow = Math.min(barOpen, barClose);
    const bodyHigh = Math.max(barOpen, barClose);
    let busiestPrice = Number(bar.poc.priceTick) * tickSizeFloat;
    let busiestVol = 0;
    let busiestDelta = 0;

    let maxAbsDeltaRowPrice = busiestPrice;
    let maxAbsDeltaRowVal = 0;
    let sumAbsRowDelta = 0;
    let rowCount = 0;
    let lowerWickSell = 0;
    let upperWickBuy = 0;

    for (const cell of bar.cells.values()) {
      const px = Number(cell.priceTick) * tickSizeFloat;
      const bid = Number(cell.bidVolE9) / 1e9;
      const ask = Number(cell.askVolE9) / 1e9;
      const tot = bid + ask;
      const d = ask - bid;
      rowCount++;
      sumAbsRowDelta += Math.abs(d);

      if (tot > busiestVol) {
        busiestVol = tot;
        busiestPrice = px;
        busiestDelta = d;
      }
      if (Math.abs(d) > Math.abs(maxAbsDeltaRowVal)) {
        maxAbsDeltaRowVal = d;
        maxAbsDeltaRowPrice = px;
      }
      if (px <= bodyLow) lowerWickSell += bid;
      if (px >= bodyHigh) upperWickBuy += ask;
    }

    // Reaction Zone trigger (>= 3 rows, >= minRowDelta, >= relativeMultiplier * avgRowDelta)
    if (settings.showReactionZones && rowCount >= 3) {
      const avgAbsRowDelta = sumAbsRowDelta / rowCount;
      if (
        Math.abs(maxAbsDeltaRowVal) >= settings.reactionMinRowDelta &&
        avgAbsRowDelta > 0 &&
        Math.abs(maxAbsDeltaRowVal) >= avgAbsRowDelta * settings.reactionRelativeMultiplier
      ) {
        reactionZones.push({
          barTime: bar.time,
          barIndex: i,
          side: maxAbsDeltaRowVal >= 0 ? "buy" : "sell",
          price: maxAbsDeltaRowPrice,
          delta: maxAbsDeltaRowVal,
          retestedAtTime: null,
        });
      }
    }

    // Closed-bar Long / Short markers (skip rightmost forming bar so markers never repaint)
    let hasMarker = false;
    if (i < groupedBars.length - 1) {
      const lowerWickShare = ((bodyLow - barLow) / barRange) * 100;
      const upperWickShare = ((barHigh - bodyHigh) / barRange) * 100;

      const longOk =
        (!settings.useTrappedCondition || lowerWickSell >= settings.trappedThreshold) &&
        (!settings.useVolumeDeltaCondition || barDelta <= -settings.volumeDeltaThreshold) &&
        (!settings.wickFilterEnabled || lowerWickShare >= settings.wickSharePct);

      const shortOk =
        (!settings.useTrappedCondition || upperWickBuy >= settings.trappedThreshold) &&
        (!settings.useVolumeDeltaCondition || barDelta >= settings.volumeDeltaThreshold) &&
        (!settings.wickFilterEnabled || upperWickShare >= settings.wickSharePct);

      const closedAgainstDelta =
        (barClose > barOpen && barDelta < 0) || (barClose < barOpen && barDelta > 0);

      // Delta divergence check against prior N bars
      const lookbackStart = Math.max(0, runningHistory.length - Math.max(5, settings.divergenceLookback));
      let lowestPrev = Infinity;
      let lowestPrevCumDelta = 0;
      let highestPrev = -Infinity;
      let highestPrevCumDelta = 0;
      for (let k = lookbackStart; k < runningHistory.length; k++) {
        if (runningHistory[k].low < lowestPrev) {
          lowestPrev = runningHistory[k].low;
          lowestPrevCumDelta = runningHistory[k].cumDelta;
        }
        if (runningHistory[k].high > highestPrev) {
          highestPrev = runningHistory[k].high;
          highestPrevCumDelta = runningHistory[k].cumDelta;
        }
      }

      if (longOk) {
        hasMarker = true;
        const divergence =
          settings.deltaDivergences &&
          runningHistory.length > 0 &&
          barLow <= lowestPrev &&
          runningDelta > lowestPrevCumDelta;
        markers.push({
          time: bar.time,
          side: "long",
          price: barLow,
          closedAgainstDelta,
          divergence,
          barDelta,
          trappedDelta: lowerWickSell,
        });
      } else if (shortOk) {
        hasMarker = true;
        const divergence =
          settings.deltaDivergences &&
          runningHistory.length > 0 &&
          barHigh >= highestPrev &&
          runningDelta < highestPrevCumDelta;
        markers.push({
          time: bar.time,
          side: "short",
          price: barHigh,
          closedAgainstDelta,
          divergence,
          barDelta,
          trappedDelta: upperWickBuy,
        });
      }
    }

    if (
      Math.abs(busiestDelta) >= settings.bubbleThreshold &&
      (!settings.hideBubblesWithoutMarker || hasMarker)
    ) {
      bubbles.push({
        time: bar.time,
        price: busiestPrice,
        delta: busiestDelta,
        totalVol: busiestVol,
      });
    }

    runningHistory.push({ low: barLow, high: barHigh, cumDelta: runningDelta });
  }

  return { bubbles, markers, reactionZones, barDeltas };
}

export function drawDeltaBubblesProOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  footprints: TradeFootprints,
  candles: readonly SimpleOhlcBar[],
  tickSizeFloat: number,
  bridge: CoordinateBridge,
  settings: DeltaBubblesProSettings,
): void {
  const visible = bridge.visibleTimeRange;
  if (!visible || typeof visible.from !== "number" || typeof visible.to !== "number") return;
  if (tickSizeFloat <= 0) return;

  const rawBars = footprints.getBarsSorted();
  if (rawBars.length === 0) return;

  const stepTicks =
    settings.priceStepsPerRow > 0
      ? BigInt(Math.round(settings.priceStepsPerRow))
      : computeAutoTicksPerRow(rawBars, tickSizeFloat, bridge);
  const groupedBars = groupFootprintBars(rawBars, stepTicks);
  const stepPrice = Number(stepTicks) * tickSizeFloat;

  const candlesByTime = new Map<number, SimpleOhlcBar>();
  for (const c of candles) candlesByTime.set(c.time, c);

  const analysis = analyzeDeltaBubblesPro(groupedBars, candlesByTime, tickSizeFloat, settings);

  ctx.save();

  // 1. Reaction Zones (cyan buy / red sell boxes)
  if (settings.showReactionZones) {
    for (const z of analysis.reactionZones) {
      if (z.barTime > visible.to) continue;
      if (z.retestedAtTime !== null && z.retestedAtTime < visible.from) continue;
      const x1Raw = bridge.timeToX(z.barTime);
      const x1 = x1Raw !== null ? Math.max(0, x1Raw) : 0;
      const x2 = z.retestedAtTime !== null ? (bridge.timeToX(z.retestedAtTime) ?? width) : width;
      if (x2 <= x1) continue;

      const yTop = bridge.priceToY(z.price + stepPrice * 0.5);
      const yBot = bridge.priceToY(z.price - stepPrice * 0.5);
      if (yTop === null || yBot === null) continue;
      const top = Math.min(yTop, yBot);
      const boxH = Math.max(4, Math.abs(yBot - yTop));
      const active = z.retestedAtTime === null;
      ctx.fillStyle =
        z.side === "buy"
          ? `rgba(6, 182, 212, ${active ? 0.18 : 0.06})`
          : `rgba(244, 63, 94, ${active ? 0.18 : 0.06})`;
      ctx.fillRect(x1, top, x2 - x1, boxH);
      ctx.strokeStyle =
        z.side === "buy"
          ? `rgba(34, 211, 238, ${active ? 0.65 : 0.22})`
          : `rgba(251, 113, 133, ${active ? 0.65 : 0.22})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(x1 + 0.5, top + 0.5, Math.max(1, x2 - x1 - 1), Math.max(1, boxH - 1));
    }
  }

  // 2. Busiest-Price Delta Bubbles (log-scaled green buy / pink sell)
  const threshold = Math.max(0.0001, settings.bubbleThreshold);
  for (const b of analysis.bubbles) {
    if (b.time < visible.from || b.time > visible.to) continue;
    const x = bridge.timeToX(b.time);
    const y = bridge.priceToY(b.price);
    if (x === null || y === null || y < 10 || y > height - 64) continue;

    const ratio = Math.max(1, Math.abs(b.delta) / threshold);
    const radius = Math.max(7, Math.min(26, 7 + Math.log2(ratio) * 4.2));
    const isBuy = b.delta >= 0;

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = isBuy ? "rgba(34, 197, 94, 0.34)" : "rgba(236, 72, 153, 0.34)";
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = isBuy ? "rgba(74, 222, 128, 0.92)" : "rgba(244, 114, 182, 0.92)";
    ctx.stroke();

    if (radius >= 10) {
      ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(formatCompactDelta(b.delta, true), x, y);
    }
  }

  // 3. Closed-Bar Long / Short Markers (Diamonds & Triangles + Divergence Glow)
  if (settings.showMarkersOnChart) {
    for (const m of analysis.markers) {
      if (m.time < visible.from || m.time > visible.to) continue;
      const x = bridge.timeToX(m.time);
      const yAnchor = bridge.priceToY(m.price);
      if (x === null || yAnchor === null) continue;

      const isLong = m.side === "long";
      const y = isLong ? yAnchor + 14 : yAnchor - 14;
      const sz = 6;
      const fill = isLong ? "#22c55e" : "#ec4899";

      if (m.divergence) {
        ctx.beginPath();
        ctx.arc(x, y, sz + 4, 0, Math.PI * 2);
        ctx.fillStyle = isLong ? "rgba(34, 197, 94, 0.28)" : "rgba(236, 72, 153, 0.28)";
        ctx.fill();
      }

      ctx.beginPath();
      if (m.closedAgainstDelta) {
        // Triangle pointing up (Long) or down (Short)
        if (isLong) {
          ctx.moveTo(x, y - sz);
          ctx.lineTo(x + sz, y + sz);
          ctx.lineTo(x - sz, y + sz);
        } else {
          ctx.moveTo(x, y + sz);
          ctx.lineTo(x + sz, y - sz);
          ctx.lineTo(x - sz, y - sz);
        }
      } else {
        // Diamond
        ctx.moveTo(x, y - sz);
        ctx.lineTo(x + sz, y);
        ctx.lineTo(x, y + sz);
        ctx.lineTo(x - sz, y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.stroke();

      if (settings.showMarkerRecaps) {
        ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = fill;
        ctx.fillText(
          `D:${formatCompactDelta(m.barDelta, true)} T:${formatCompactDelta(m.trappedDelta, false)}`,
          x + sz + 4,
          y,
        );
      }
    }
  }

  // 4. Bottom Volume Delta Histogram Strip
  if (settings.showDeltaPane && height >= 200) {
    const paneH = 54;
    const paneY = height - paneH;
    const midY = paneY + paneH / 2;

    ctx.fillStyle = "rgba(14, 16, 22, 0.78)";
    ctx.fillRect(0, paneY, width, paneH);
    ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
    ctx.fillRect(0, paneY, width, 1);
    ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
    ctx.fillRect(0, midY, width, 1);

    let maxAbs = 0;
    for (const d of analysis.barDeltas) {
      if (d.time >= visible.from && d.time <= visible.to) {
        if (Math.abs(d.delta) > maxAbs) maxAbs = Math.abs(d.delta);
      }
    }

    if (maxAbs > 0) {
      const colW = Math.max(2, Math.min(18, bridge.barSpacing * 0.55));
      for (const d of analysis.barDeltas) {
        if (d.time < visible.from || d.time > visible.to) continue;
        const x = bridge.timeToX(d.time);
        if (x === null) continue;
        const barH = Math.max(1.5, (Math.abs(d.delta) / maxAbs) * (paneH / 2 - 6));
        const aboveThresh = Math.abs(d.delta) >= settings.volumeDeltaThreshold;
        ctx.fillStyle =
          d.delta >= 0
            ? aboveThresh
              ? "rgba(34, 211, 238, 0.85)"
              : "rgba(34, 211, 238, 0.28)"
            : aboveThresh
              ? "rgba(244, 63, 94, 0.85)"
              : "rgba(244, 63, 94, 0.28)";
        if (d.delta >= 0) {
          ctx.fillRect(x - colW / 2, midY - barH, colW, barH);
        } else {
          ctx.fillRect(x - colW / 2, midY, colW, barH);
        }
      }
    }

    ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("Delta Bubbles Pro", 6, paneY + 3);
  }

  ctx.restore();
}
