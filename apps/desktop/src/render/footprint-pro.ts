/**
 * Footprint Pro Upgrades (ATAS / ExoCharts / MotiveWave style):
 * 1. Diagonal Stacked Imbalances (3+ consecutive ticks where ask(p) >= R*bid(p-1)
 *    or bid(p) >= R*ask(p+1)) with naked/untested zone extension rays.
 * 2. Unfinished Auctions (non-zero bid & ask prints at a bar's extreme high or low)
 *    with naked extension rays that terminate once mitigated by a subsequent bar.
 * 3. Per-Bar Delta / MaxΔ / MinΔ / CVD / Vol summary table pinned at the bottom
 *    of the chart pane, aligned column-for-column under each candle.
 * 4. Optional zoomed-in per-cell `bid × ask` volume numbers + POC outline.
 */

import type { CoordinateBridge } from "./webgl2-orderflow-overlay";
import type { FootprintBarData, TradeFootprints } from "./trade-footprints";

export interface FootprintProSettings {
  /** Diagonal imbalance multiplier (e.g. 3 = 300%). */
  imbalanceRatio: number;
  /** Minimum consecutive diagonal imbalances required for a stacked zone. */
  stackedMinCount: number;
  /** Render stacked buy/sell imbalance zones. */
  showStackedImbalances: boolean;
  /** Extend stacked imbalance zones right until tested by price. */
  extendStackedZones: boolean;
  /** Render unfinished auction markers & rays at bar highs/lows. */
  showUnfinishedAuctions: boolean;
  /** Render the bottom per-bar Delta / MaxΔ / MinΔ / CVD / Vol summary table. */
  showDeltaTable: boolean;
  /** Render exact bid × ask numbers inside footprint cells when zoomed in. */
  showCellNumbers: boolean;
}

export const DEFAULT_FOOTPRINT_PRO_SETTINGS: FootprintProSettings = {
  imbalanceRatio: 3,
  stackedMinCount: 3,
  showStackedImbalances: true,
  extendStackedZones: true,
  showUnfinishedAuctions: true,
  showDeltaTable: true,
  showCellNumbers: true,
};

export const FOOTPRINT_PRO_SETTINGS_STORAGE_KEY = "allegedly.footprintProSettings.v1";

export function loadFootprintProSettings(): FootprintProSettings {
  try {
    const raw = window.localStorage.getItem(FOOTPRINT_PRO_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FOOTPRINT_PRO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<FootprintProSettings>;
    const ratio = Number(parsed.imbalanceRatio);
    const stacked = Number(parsed.stackedMinCount);
    return {
      imbalanceRatio: Number.isFinite(ratio) && ratio >= 1.5 && ratio <= 10 ? ratio : 3,
      stackedMinCount: Number.isFinite(stacked) && stacked >= 2 && stacked <= 8 ? Math.round(stacked) : 3,
      showStackedImbalances:
        typeof parsed.showStackedImbalances === "boolean"
          ? parsed.showStackedImbalances
          : DEFAULT_FOOTPRINT_PRO_SETTINGS.showStackedImbalances,
      extendStackedZones:
        typeof parsed.extendStackedZones === "boolean"
          ? parsed.extendStackedZones
          : DEFAULT_FOOTPRINT_PRO_SETTINGS.extendStackedZones,
      showUnfinishedAuctions:
        typeof parsed.showUnfinishedAuctions === "boolean"
          ? parsed.showUnfinishedAuctions
          : DEFAULT_FOOTPRINT_PRO_SETTINGS.showUnfinishedAuctions,
      showDeltaTable:
        typeof parsed.showDeltaTable === "boolean"
          ? parsed.showDeltaTable
          : DEFAULT_FOOTPRINT_PRO_SETTINGS.showDeltaTable,
      showCellNumbers:
        typeof parsed.showCellNumbers === "boolean"
          ? parsed.showCellNumbers
          : DEFAULT_FOOTPRINT_PRO_SETTINGS.showCellNumbers,
    };
  } catch {
    return { ...DEFAULT_FOOTPRINT_PRO_SETTINGS };
  }
}

export function saveFootprintProSettings(settings: FootprintProSettings): void {
  try {
    window.localStorage.setItem(FOOTPRINT_PRO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Non-fatal
  }
}

export interface StackedImbalanceZone {
  barTime: number;
  side: "buy" | "sell";
  lowTick: bigint;
  highTick: bigint;
  count: number;
  /** Timestamp of first later bar whose range traded into this zone, or `null` if still naked. */
  testedAtTime: number | null;
}

export interface UnfinishedAuctionLevel {
  barTime: number;
  side: "high" | "low";
  priceTick: bigint;
  /** Timestamp of first later bar whose range traded through this tick, or `null` if still naked. */
  testedAtTime: number | null;
}

export interface FootprintBarSummary {
  time: number;
  buyVol: number;
  sellVol: number;
  totalVol: number;
  delta: number;
  maxDelta: number;
  minDelta: number;
  cvd: number;
  pocTick: bigint;
  highTick: bigint;
  lowTick: bigint;
  unfinishedHigh: boolean;
  unfinishedLow: boolean;
}

export interface FootprintProAnalysis {
  summaries: FootprintBarSummary[];
  stackedZones: StackedImbalanceZone[];
  unfinishedAuctions: UnfinishedAuctionLevel[];
}

/**
 * Compute diagonal imbalances, stacked imbalance zones (with mitigation tracking),
 * unfinished auctions (with mitigation tracking), and per-bar Delta / MaxΔ / MinΔ / CVD
 * across sorted footprint bars.
 */
export function analyzeFootprintBars(
  bars: readonly FootprintBarData[],
  settings: Pick<FootprintProSettings, "imbalanceRatio" | "stackedMinCount">,
): FootprintProAnalysis {
  const summaries: FootprintBarSummary[] = [];
  const stackedZones: StackedImbalanceZone[] = [];
  const unfinishedAuctions: UnfinishedAuctionLevel[] = [];

  if (bars.length === 0) {
    return { summaries, stackedZones, unfinishedAuctions };
  }

  const ratio = Math.max(1.5, settings.imbalanceRatio);
  const minStack = Math.max(2, Math.round(settings.stackedMinCount));
  let runningCvd = 0;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const buyVol = Number(bar.buyVolE9) / 1e9;
    const sellVol = Number(bar.sellVolE9) / 1e9;
    const delta = Number(bar.deltaE9) / 1e9;
    const maxDelta = Number(bar.maxDeltaE9) / 1e9;
    const minDelta = Number(bar.minDeltaE9) / 1e9;
    runningCvd += delta;

    // 1. Check mitigation of previously open naked zones/auctions by this bar's [lowTick, highTick]
    for (let z = 0; z < stackedZones.length; z++) {
      const zone = stackedZones[z];
      if (zone.testedAtTime === null && bar.lowTick <= zone.highTick && bar.highTick >= zone.lowTick) {
        zone.testedAtTime = bar.time;
      }
    }
    for (let u = 0; u < unfinishedAuctions.length; u++) {
      const ua = unfinishedAuctions[u];
      if (ua.testedAtTime === null && bar.lowTick <= ua.priceTick && bar.highTick >= ua.priceTick) {
        ua.testedAtTime = bar.time;
      }
    }

    // 2. Unfinished Auctions: both bid AND ask volume > 0 at bar extreme high or low
    // (on a finished auction, the high prints 0 bid or the low prints 0 ask).
    const highCell = bar.cells.get(bar.highTick);
    const lowCell = bar.cells.get(bar.lowTick);
    const hasSpreadRange = bar.highTick > bar.lowTick;
    const unfinishedHigh = Boolean(hasSpreadRange && highCell && highCell.bidVolE9 > 0n && highCell.askVolE9 > 0n);
    const unfinishedLow = Boolean(hasSpreadRange && lowCell && lowCell.bidVolE9 > 0n && lowCell.askVolE9 > 0n);

    // Only emit unfinished auction rays on completed bars (all bars except the rightmost forming bar)
    if (i < bars.length - 1) {
      if (unfinishedHigh) {
        unfinishedAuctions.push({
          barTime: bar.time,
          side: "high",
          priceTick: bar.highTick,
          testedAtTime: null,
        });
      }
      if (unfinishedLow) {
        unfinishedAuctions.push({
          barTime: bar.time,
          side: "low",
          priceTick: bar.lowTick,
          testedAtTime: null,
        });
      }
    }

    summaries.push({
      time: bar.time,
      buyVol,
      sellVol,
      totalVol: buyVol + sellVol,
      delta,
      maxDelta,
      minDelta,
      cvd: runningCvd,
      pocTick: bar.poc.priceTick,
      highTick: bar.highTick,
      lowTick: bar.lowTick,
      unfinishedHigh,
      unfinishedLow,
    });

    // 3. Diagonal Imbalances & Stacked Imbalance Runs
    const sortedTicks = [...bar.cells.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const buyImbalTicks: bigint[] = [];
    const sellImbalTicks: bigint[] = [];

    for (let tIdx = 0; tIdx < sortedTicks.length; tIdx++) {
      const tick = sortedTicks[tIdx];
      const cell = bar.cells.get(tick);
      if (!cell) continue;

      // Diagonal Buy Imbalance: ask(tick) >= ratio * bid(tick - 1)
      const below = bar.cells.get(tick - 1n);
      const askVal = Number(cell.askVolE9);
      const belowBidVal = below ? Number(below.bidVolE9) : 0;
      if (askVal > 0 && (belowBidVal === 0 ? askVal > 0 && below !== undefined : askVal >= belowBidVal * ratio)) {
        buyImbalTicks.push(tick);
      }

      // Diagonal Sell Imbalance: bid(tick) >= ratio * ask(tick + 1)
      const above = bar.cells.get(tick + 1n);
      const bidVal = Number(cell.bidVolE9);
      const aboveAskVal = above ? Number(above.askVolE9) : 0;
      if (bidVal > 0 && (aboveAskVal === 0 ? bidVal > 0 && above !== undefined : bidVal >= aboveAskVal * ratio)) {
        sellImbalTicks.push(tick);
      }
    }

    collectConsecutiveRuns(buyImbalTicks, minStack, (lowTick, highTick, count) => {
      stackedZones.push({
        barTime: bar.time,
        side: "buy",
        lowTick,
        highTick,
        count,
        testedAtTime: null,
      });
    });

    collectConsecutiveRuns(sellImbalTicks, minStack, (lowTick, highTick, count) => {
      stackedZones.push({
        barTime: bar.time,
        side: "sell",
        lowTick,
        highTick,
        count,
        testedAtTime: null,
      });
    });
  }

  return { summaries, stackedZones, unfinishedAuctions };
}

function collectConsecutiveRuns(
  sortedTicks: readonly bigint[],
  minCount: number,
  onRun: (lowTick: bigint, highTick: bigint, count: number) => void,
): void {
  if (sortedTicks.length < minCount) return;
  let runStart = sortedTicks[0];
  let runPrev = sortedTicks[0];
  let count = 1;

  for (let i = 1; i < sortedTicks.length; i++) {
    const tick = sortedTicks[i];
    if (tick === runPrev + 1n) {
      runPrev = tick;
      count += 1;
    } else {
      if (count >= minCount) onRun(runStart, runPrev, count);
      runStart = tick;
      runPrev = tick;
      count = 1;
    }
  }
  if (count >= minCount) onRun(runStart, runPrev, count);
}

export function formatCompactDelta(v: number, signed = true): string {
  if (!Number.isFinite(v)) return "0";
  const sign = signed && v > 0 ? "+" : v < 0 ? "-" : "";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(0)}K`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  if (abs >= 100) return `${sign}${abs.toFixed(0)}`;
  if (abs >= 10) return `${sign}${abs.toFixed(1)}`;
  if (abs >= 1) return `${sign}${abs.toFixed(2)}`;
  if (abs === 0) return "0";
  return `${sign}${abs.toFixed(2)}`;
}

/**
 * Draw Footprint Pro overlays (Stacked Imbalance zones, Unfinished Auctions,
 * zoomed-in cell numbers + POC box, and the bottom per-bar Delta/CVD table)
 * onto the chart Canvas2D context in CSS pixel coordinates.
 */
function isLightHexColor(hex?: string): boolean {
  if (!hex) return false;
  const cleaned = hex.replace("#", "").trim();
  if (cleaned.length < 6) return false;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return false;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
}

interface CachedFootprintAnalysis {
  revision: number;
  imbalanceRatio: number;
  stackedMinCount: number;
  analysis: FootprintProAnalysis;
}

const analysisCache = new WeakMap<TradeFootprints, CachedFootprintAnalysis>();

function getCachedFootprintAnalysis(
  footprints: TradeFootprints,
  settings: FootprintProSettings,
): FootprintProAnalysis {
  const rev = footprints.getRevision();
  const cached = analysisCache.get(footprints);
  if (
    cached &&
    cached.revision === rev &&
    cached.imbalanceRatio === settings.imbalanceRatio &&
    cached.stackedMinCount === settings.stackedMinCount
  ) {
    return cached.analysis;
  }
  const analysis = analyzeFootprintBars(footprints.getBarsSorted(), settings);
  analysisCache.set(footprints, {
    revision: rev,
    imbalanceRatio: settings.imbalanceRatio,
    stackedMinCount: settings.stackedMinCount,
    analysis,
  });
  return analysis;
}

export function drawFootprintProOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  footprints: TradeFootprints,
  tickSizeFloat: number,
  bridge: CoordinateBridge,
  settings: FootprintProSettings,
  canvasBackground?: string,
): void {
  const visible = bridge.visibleTimeRange;
  if (!visible || typeof visible.from !== "number" || typeof visible.to !== "number") return;
  if (tickSizeFloat <= 0) return;

  const allBars = footprints.getBarsSorted();
  if (allBars.length === 0) return;

  const analysis = getCachedFootprintAnalysis(footprints, settings);
  const light = canvasBackground
    ? isLightHexColor(canvasBackground)
    : typeof document !== "undefined" && document.documentElement.dataset.theme === "light";

  ctx.save();

  // 1. Stacked Imbalance Zones (support/resistance bands)
  if (settings.showStackedImbalances) {
    for (const zone of analysis.stackedZones) {
      if (zone.barTime > visible.to) continue;
      if (!settings.extendStackedZones && zone.barTime < visible.from) continue;
      if (zone.testedAtTime !== null && zone.testedAtTime < visible.from) continue;

      const x1Raw = bridge.timeToX(zone.barTime);
      const x1 = x1Raw !== null ? Math.max(0, x1Raw) : 0;
      const x2 = settings.extendStackedZones
        ? zone.testedAtTime !== null
          ? (bridge.timeToX(zone.testedAtTime) ?? width)
          : width
        : Math.min(width, x1 + Math.max(24, bridge.barSpacing * 1.4));

      if (x2 <= x1) continue;

      const yTop = bridge.priceToY((Number(zone.highTick) + 0.5) * tickSizeFloat);
      const yBot = bridge.priceToY((Number(zone.lowTick) - 0.5) * tickSizeFloat);
      if (yTop === null || yBot === null) continue;
      const top = Math.min(yTop, yBot);
      const bandH = Math.max(4, Math.abs(yBot - yTop));

      const isBuy = zone.side === "buy";
      const isNaked = zone.testedAtTime === null;
      ctx.fillStyle = isBuy
        ? `rgba(38, 166, 154, ${isNaked ? 0.16 : 0.08})`
        : `rgba(239, 83, 80, ${isNaked ? 0.16 : 0.08})`;
      ctx.fillRect(x1, top, x2 - x1, bandH);

      ctx.strokeStyle = isBuy
        ? `rgba(38, 166, 154, ${isNaked ? 0.55 : 0.25})`
        : `rgba(239, 83, 80, ${isNaked ? 0.55 : 0.25})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(x1 + 0.5, top + 0.5, Math.max(1, x2 - x1 - 1), Math.max(1, bandH - 1));

      if (x1Raw !== null && x1Raw >= 0 && x1Raw < width - 36) {
        ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = isBuy ? (light ? "#047857" : "#5eead4") : (light ? "#b91c1c" : "#fca5a5");
        ctx.fillText(`${zone.count}× ${isBuy ? "BUY" : "SELL"}`, x1 + 4, top + bandH / 2);
      }
    }
  }

  // 2. Unfinished Auctions (dashed amber rays)
  if (settings.showUnfinishedAuctions) {
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.1;
    for (const ua of analysis.unfinishedAuctions) {
      if (ua.barTime > visible.to) continue;
      if (ua.testedAtTime !== null && ua.testedAtTime < visible.from) continue;
      const x1Raw = bridge.timeToX(ua.barTime);
      const x1 = x1Raw !== null ? Math.max(0, x1Raw) : 0;
      const x2 = ua.testedAtTime !== null ? (bridge.timeToX(ua.testedAtTime) ?? width) : width;
      if (x2 <= x1) continue;

      const y = bridge.priceToY(Number(ua.priceTick) * tickSizeFloat);
      if (y === null || y < 0 || y > height) continue;

      const isNaked = ua.testedAtTime === null;
      ctx.strokeStyle = isNaked ? "rgba(245, 158, 11, 0.78)" : "rgba(245, 158, 11, 0.28)";
      ctx.beginPath();
      ctx.moveTo(x1, Math.round(y) + 0.5);
      ctx.lineTo(x2, Math.round(y) + 0.5);
      ctx.stroke();

      if (isNaked && x2 >= width - 4) {
        ctx.setLineDash([]);
        ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = light ? "#b45309" : "#fbbf24";
        ctx.fillText("UA", width - 4, y - 2);
        ctx.setLineDash([4, 3]);
      }
    }
    ctx.setLineDash([]);
  }

  // 3. Zoomed-in per-cell Bid × Ask numbers & Bar POC outline
  if (settings.showCellNumbers && bridge.barSpacing >= 42) {
    const halfW = Math.min(34, bridge.barSpacing / 2 - 2);
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textBaseline = "middle";
    for (const bar of allBars) {
      if (bar.time < visible.from || bar.time > visible.to) continue;
      const barX = bridge.timeToX(bar.time);
      if (barX === null) continue;
      for (const cell of bar.cells.values()) {
        const price = Number(cell.priceTick) * tickSizeFloat;
        const y = bridge.priceToY(price);
        if (y === null || y < 12 || y > height - 80) continue;
        const nextY = bridge.priceToY(price + tickSizeFloat);
        const rowH = nextY !== null ? Math.abs(y - nextY) : 0;
        if (rowH < 10) continue;

        const isPoc = cell === bar.poc;
        if (isPoc) {
          ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
          ctx.lineWidth = 1;
          ctx.strokeRect(barX - halfW, y - rowH / 2, halfW * 2, rowH);
        }

        const bidTxt = formatCompactDelta(Number(cell.bidVolE9) / 1e9, false);
        const askTxt = formatCompactDelta(Number(cell.askVolE9) / 1e9, false);
        ctx.textAlign = "right";
        ctx.fillStyle = light ? "#7f1d1d" : "#fca5a5";
        ctx.fillText(bidTxt, barX - 2, y);
        ctx.textAlign = "left";
        ctx.fillStyle = light ? "#065f46" : "#6ee7b7";
        ctx.fillText(askTxt, barX + 2, y);
      }
    }
  }

  // 4. Per-Bar Delta / MaxΔ / MinΔ / CVD / Vol Summary Table pinned at bottom
  if (settings.showDeltaTable && height >= 220) {
    const rowLabels = ["Δ", "MaxΔ", "MinΔ", "CVD", "Vol"] as const;
    const rowH = 15;
    const tableH = rowLabels.length * rowH;
    const tableY = height - tableH;
    const labelColW = 38;

    ctx.fillStyle = light ? "rgba(248, 250, 252, 0.92)" : "rgba(18, 20, 26, 0.90)";
    ctx.fillRect(0, tableY, width, tableH);

    // Top border & horizontal gridlines
    ctx.fillStyle = light ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.10)";
    ctx.fillRect(0, tableY, width, 1);
    ctx.fillStyle = light ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
    for (let r = 1; r < rowLabels.length; r++) {
      ctx.fillRect(0, tableY + r * rowH, width, 1);
    }

    // Draw per-bar cells aligned with each candle X
    const minSpacingForText = 36;
    const cellW = Math.max(6, Math.min(54, bridge.barSpacing - 2));
    ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const s of analysis.summaries) {
      if (s.time < visible.from || s.time > visible.to) continue;
      const x = bridge.timeToX(s.time);
      if (x === null || x < labelColW + 4 || x > width - 4) continue;

      // Delta row background tint
      ctx.fillStyle =
        s.delta > 0
          ? "rgba(38, 166, 154, 0.22)"
          : s.delta < 0
            ? "rgba(239, 83, 80, 0.22)"
            : "rgba(148, 163, 184, 0.08)";
      ctx.fillRect(x - cellW / 2, tableY + 1, cellW, rowH - 1);

      if (bridge.barSpacing >= minSpacingForText) {
        const vals: { text: string; color: string }[] = [
          {
            text: formatCompactDelta(s.delta, true),
            color: s.delta >= 0 ? (light ? "#047857" : "#34d399") : (light ? "#b91c1c" : "#f87171"),
          },
          {
            text: formatCompactDelta(s.maxDelta, true),
            color: light ? "#0f766e" : "#5eead4",
          },
          {
            text: formatCompactDelta(s.minDelta, true),
            color: light ? "#be123c" : "#fda4af",
          },
          {
            text: formatCompactDelta(s.cvd, true),
            color: s.cvd >= 0 ? (light ? "#0369a1" : "#60a5fa") : (light ? "#b45309" : "#fbbf24"),
          },
          {
            text: formatCompactDelta(s.totalVol, false),
            color: light ? "#475569" : "#9aa3b2",
          },
        ];
        for (let r = 0; r < vals.length; r++) {
          ctx.fillStyle = vals[r].color;
          ctx.fillText(vals[r].text, x, tableY + r * rowH + rowH / 2 + 0.5);
        }
      }
    }

    // Left pinned row-label column
    ctx.fillStyle = light ? "#f1f5f9" : "#16181f";
    ctx.fillRect(0, tableY + 1, labelColW, tableH - 1);
    ctx.fillStyle = light ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.10)";
    ctx.fillRect(labelColW, tableY, 1, tableH);
    ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = light ? "#475569" : "#868c9b";
    for (let r = 0; r < rowLabels.length; r++) {
      ctx.fillText(rowLabels[r], 5, tableY + r * rowH + rowH / 2 + 0.5);
    }
  }

  ctx.restore();
}
