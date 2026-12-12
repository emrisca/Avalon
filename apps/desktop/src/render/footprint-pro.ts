/**
 * Footprint Pro (OpenMarket / ATAS / ExoCharts-grade live order-flow footprint):
 * 1. Automatic & manual price-row grouping (`ticksPerBar`, 0 = Auto ~15px rows)
 *    so live markets with fine tick sizes (BTC, ETH, perps, CME) render crisp,
 *    readable Bid × Ask grids, accurate diagonal/horizontal imbalances, and real POC/VA.
 * 2. Six OpenMarket display modes: Split, Delta, Total, Cluster, Imbalance Only, Ladder.
 * 3. Diagonal & Horizontal Imbalance detection with Ratio, Skip-Zero, Min Volume,
 *    and Stacked Imbalance Zones with naked/untested zone extension rays.
 * 4. Profile layer: Bar POC + thickness + Naked POC extension, Value Area (70% default)
 *    VAH/VAL lines + VA Band shading + Naked VA extensions, Unfinished Auctions (UA)
 *    with mitigation tracking, and Largest/Smallest row highlight.
 * 5. Configurable per-bar Delta / MaxΔ / MinΔ / CVD / Vol / Buy / Sell / Δ% stats table
 *    pinned at Top or Bottom of the chart pane.
 */

import type { CoordinateBridge } from "./webgl2-orderflow-overlay";
import type { FootprintBarData, TradeFootprints } from "./trade-footprints";
import type { FootprintCell } from "@avalon/ipc-client";

export type FootprintDisplayMode =
  | "split"
  | "delta"
  | "total"
  | "cluster"
  | "imbalance_only"
  | "ladder";

export type FootprintUnit = "coin" | "usd";
export type FootprintImbalanceMethod = "diagonal" | "horizontal";
export type FootprintExtremeHighlight = "off" | "volume" | "delta";
export type FootprintStatsPosition = "bottom" | "top";

export interface FootprintProSettings {
  /** Display mode for footprint cells. */
  displayMode: FootprintDisplayMode;
  /** Volume unit: coins/contracts or USD notional. */
  unit: FootprintUnit;
  /** Native ticks grouped per footprint row (`0` = Auto scale to readable ~15px rows). */
  ticksPerBar: number;
  /** Imbalance comparison method: diagonal (default) or horizontal. */
  imbalanceMethod: FootprintImbalanceMethod;
  /** Imbalance multiplier (e.g. 3 = 300%). */
  imbalanceRatio: number;
  /** Skip imbalance when opposing side volume is zero (OpenMarket default: true). */
  skipZeroValues: boolean;
  /** Minimum volume on the stronger side before an imbalance counts. */
  imbalanceMinVolume: number;
  /** Minimum consecutive imbalances required for a stacked zone. */
  stackedMinCount: number;
  /** Render stacked buy/sell imbalance zones. */
  showStackedImbalances: boolean;
  /** Extend stacked imbalance zones right until tested by price. */
  extendStackedZones: boolean;
  /** Hide cells whose total volume is below `minCellVolume`. */
  bigTradesOnly: boolean;
  /** Minimum cell volume when `bigTradesOnly` is enabled. */
  minCellVolume: number;
  /** Hide dim `0` prints on empty sides. */
  hideZeros: boolean;
  /** Highlight each bar's POC row. */
  showPoc: boolean;
  /** POC outline thickness (1–4 px). */
  pocThickness: number;
  /** Extend naked bar POCs right until price trades back through them. */
  nakedPocExtension: boolean;
  /** Compute and draw per-bar Value Area (VAH/VAL). */
  showValueArea: boolean;
  /** Percentage of bar volume inside Value Area (default 70). */
  valueAreaPct: number;
  /** Shade the Value Area band behind cells. */
  showVaBand: boolean;
  /** Extend naked VAH/VAL lines right until price trades back through them. */
  nakedVaExtension: boolean;
  /** Render unfinished auction markers & rays at bar highs/lows. */
  showUnfinishedAuctions: boolean;
  /** Box each bar's largest & smallest row by volume or delta. */
  highlightExtremes: FootprintExtremeHighlight;
  /** Render the per-bar Delta / MaxΔ / MinΔ / CVD / Vol summary table. */
  showDeltaTable: boolean;
  /** Position of the stats table: bottom or top. */
  statsPosition: FootprintStatsPosition;
  /** Show extra Buy / Sell / Delta% rows in the stats table. */
  showBuySellStats: boolean;
  /** Render exact Bid × Ask numbers inside footprint cells when zoomed in. */
  showCellNumbers: boolean;
}

export const DEFAULT_FOOTPRINT_PRO_SETTINGS: FootprintProSettings = {
  displayMode: "split",
  unit: "coin",
  ticksPerBar: 0,
  imbalanceMethod: "diagonal",
  imbalanceRatio: 3,
  skipZeroValues: true,
  imbalanceMinVolume: 0,
  stackedMinCount: 3,
  showStackedImbalances: true,
  extendStackedZones: true,
  bigTradesOnly: false,
  minCellVolume: 0,
  hideZeros: false,
  showPoc: true,
  pocThickness: 1,
  nakedPocExtension: false,
  showValueArea: true,
  valueAreaPct: 70,
  showVaBand: true,
  nakedVaExtension: false,
  showUnfinishedAuctions: true,
  highlightExtremes: "off",
  showDeltaTable: true,
  statsPosition: "bottom",
  showBuySellStats: false,
  showCellNumbers: true,
};

export const FOOTPRINT_PRO_SETTINGS_STORAGE_KEY = "avalon.footprintProSettings.v1";

const VALID_DISPLAY_MODES: readonly FootprintDisplayMode[] = [
  "split",
  "delta",
  "total",
  "cluster",
  "imbalance_only",
  "ladder",
];

export function loadFootprintProSettings(): FootprintProSettings {
  try {
    const raw = window.localStorage.getItem(FOOTPRINT_PRO_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FOOTPRINT_PRO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<FootprintProSettings>;
    const ratio = Number(parsed.imbalanceRatio);
    const stacked = Number(parsed.stackedMinCount);
    const ticksPerBar = Number(parsed.ticksPerBar);
    const vaPct = Number(parsed.valueAreaPct);
    const pocThick = Number(parsed.pocThickness);
    const minVol = Number(parsed.imbalanceMinVolume);
    const minCell = Number(parsed.minCellVolume);
    return {
      ...DEFAULT_FOOTPRINT_PRO_SETTINGS,
      ...parsed,
      displayMode: VALID_DISPLAY_MODES.includes(parsed.displayMode as FootprintDisplayMode)
        ? (parsed.displayMode as FootprintDisplayMode)
        : DEFAULT_FOOTPRINT_PRO_SETTINGS.displayMode,
      unit: parsed.unit === "usd" ? "usd" : "coin",
      ticksPerBar: Number.isFinite(ticksPerBar) && ticksPerBar >= 0 && ticksPerBar <= 5000 ? Math.round(ticksPerBar) : 0,
      imbalanceMethod: parsed.imbalanceMethod === "horizontal" ? "horizontal" : "diagonal",
      imbalanceRatio: Number.isFinite(ratio) && ratio >= 1.5 && ratio <= 10 ? ratio : 3,
      skipZeroValues: typeof parsed.skipZeroValues === "boolean" ? parsed.skipZeroValues : true,
      imbalanceMinVolume: Number.isFinite(minVol) && minVol >= 0 ? minVol : 0,
      stackedMinCount: Number.isFinite(stacked) && stacked >= 2 && stacked <= 8 ? Math.round(stacked) : 3,
      bigTradesOnly: typeof parsed.bigTradesOnly === "boolean" ? parsed.bigTradesOnly : false,
      minCellVolume: Number.isFinite(minCell) && minCell >= 0 ? minCell : 0,
      hideZeros: typeof parsed.hideZeros === "boolean" ? parsed.hideZeros : false,
      showPoc: typeof parsed.showPoc === "boolean" ? parsed.showPoc : true,
      pocThickness: Number.isFinite(pocThick) && pocThick >= 1 && pocThick <= 4 ? Math.round(pocThick) : 1,
      nakedPocExtension: typeof parsed.nakedPocExtension === "boolean" ? parsed.nakedPocExtension : false,
      showValueArea: typeof parsed.showValueArea === "boolean" ? parsed.showValueArea : true,
      valueAreaPct: Number.isFinite(vaPct) && vaPct >= 50 && vaPct <= 95 ? Math.round(vaPct) : 70,
      showVaBand: typeof parsed.showVaBand === "boolean" ? parsed.showVaBand : true,
      nakedVaExtension: typeof parsed.nakedVaExtension === "boolean" ? parsed.nakedVaExtension : false,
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
      highlightExtremes:
        parsed.highlightExtremes === "volume" || parsed.highlightExtremes === "delta"
          ? parsed.highlightExtremes
          : "off",
      showDeltaTable:
        typeof parsed.showDeltaTable === "boolean"
          ? parsed.showDeltaTable
          : DEFAULT_FOOTPRINT_PRO_SETTINGS.showDeltaTable,
      statsPosition: parsed.statsPosition === "top" ? "top" : "bottom",
      showBuySellStats: typeof parsed.showBuySellStats === "boolean" ? parsed.showBuySellStats : false,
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

export interface NakedProfileLevel {
  barTime: number;
  kind: "poc" | "vah" | "val";
  priceTick: bigint;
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
  vahTick: bigint;
  valTick: bigint;
  highTick: bigint;
  lowTick: bigint;
  unfinishedHigh: boolean;
  unfinishedLow: boolean;
  buyImbalTicks: Set<bigint>;
  sellImbalTicks: Set<bigint>;
}

export interface FootprintProAnalysis {
  summaries: FootprintBarSummary[];
  stackedZones: StackedImbalanceZone[];
  unfinishedAuctions: UnfinishedAuctionLevel[];
  nakedLevels: NakedProfileLevel[];
  stepTicks: bigint;
  groupedBars: FootprintBarData[];
}

/**
 * Choose a clean, readable row height in native ticks so live markets with fine
 * tick increments (e.g. BTC $0.01 / $0.50) render ~14–18px rows instead of sub-pixel rows.
 */
export function computeAutoTicksPerRow(
  bars: readonly FootprintBarData[],
  tickSizeFloat: number,
  bridge: CoordinateBridge,
): bigint {
  if (tickSizeFloat <= 0 || bars.length === 0) return 1n;
  const sampleBar = bars[bars.length - 1];
  const midPrice = Number(sampleBar.poc.priceTick) * tickSizeFloat;
  if (!Number.isFinite(midPrice) || midPrice <= 0) return 1n;

  const y0 = bridge.priceToY(midPrice);
  const y1 = bridge.priceToY(midPrice + tickSizeFloat);
  if (y0 === null || y1 === null) return 1n;
  const pxPerTick = Math.abs(y0 - y1);
  if (!Number.isFinite(pxPerTick) || pxPerTick <= 0) return 1n;

  const targetRowPx = 15;
  if (pxPerTick >= targetRowPx * 0.75) return 1n;
  const rawStep = targetRowPx / pxPerTick;
  // Snap to nice human-friendly multiples (1, 2, 5, 10, 20, 25, 50, 100, ...)
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, rawStep))));
  const norm = rawStep / mag;
  let nice = 1;
  if (norm <= 1.2) nice = 1;
  else if (norm <= 2.3) nice = 2;
  else if (norm <= 3.5) nice = 2.5;
  else if (norm <= 6.5) nice = 5;
  else nice = 10;
  return BigInt(Math.max(1, Math.round(nice * mag)));
}

/** Group raw native-tick footprint bars into `stepTicks`-wide rows. */
export function groupFootprintBars(
  bars: readonly FootprintBarData[],
  stepTicks: bigint,
): FootprintBarData[] {
  if (stepTicks <= 1n) return [...bars];
  const out: FootprintBarData[] = [];
  for (const bar of bars) {
    const groupedCells = new Map<bigint, FootprintCell>();
    let poc: FootprintCell | null = null;
    let highTick: bigint | null = null;
    let lowTick: bigint | null = null;

    for (const cell of bar.cells.values()) {
      const bucket = (cell.priceTick / stepTicks) * stepTicks;
      let dst = groupedCells.get(bucket);
      if (!dst) {
        dst = {
          priceTick: bucket,
          bidVolE9: 0n,
          askVolE9: 0n,
          tradeCount: 0,
          imbalanceFlags: 0,
        };
        groupedCells.set(bucket, dst);
      }
      dst.bidVolE9 += cell.bidVolE9;
      dst.askVolE9 += cell.askVolE9;
      dst.tradeCount += cell.tradeCount;
      if (highTick === null || bucket > highTick) highTick = bucket;
      if (lowTick === null || bucket < lowTick) lowTick = bucket;
      if (!poc || dst.bidVolE9 + dst.askVolE9 > poc.bidVolE9 + poc.askVolE9) {
        poc = dst;
      }
    }
    if (!poc || highTick === null || lowTick === null) continue;
    out.push({
      time: bar.time,
      cells: groupedCells,
      poc,
      buyVolE9: bar.buyVolE9,
      sellVolE9: bar.sellVolE9,
      deltaE9: bar.deltaE9,
      maxDeltaE9: bar.maxDeltaE9,
      minDeltaE9: bar.minDeltaE9,
      highTick,
      lowTick,
    });
  }
  return out;
}

/** Compute per-bar Value Area (VAH / VAL) expanding outward from POC until >= `vaPct`% of volume. */
function computeBarValueArea(
  bar: FootprintBarData,
  sortedTicks: readonly bigint[],
  vaPct: number,
): { vahTick: bigint; valTick: bigint } {
  const pocTick = bar.poc.priceTick;
  if (sortedTicks.length <= 1) return { vahTick: pocTick, valTick: pocTick };

  const totalVol = Number(bar.buyVolE9 + bar.sellVolE9);
  if (totalVol <= 0) return { vahTick: pocTick, valTick: pocTick };
  const target = (totalVol * Math.max(50, Math.min(95, vaPct))) / 100;

  let pocIdx = sortedTicks.indexOf(pocTick);
  if (pocIdx < 0) pocIdx = Math.floor(sortedTicks.length / 2);

  let lo = pocIdx;
  let hi = pocIdx;
  const volAt = (idx: number) => {
    const c = bar.cells.get(sortedTicks[idx]);
    return c ? Number(c.bidVolE9 + c.askVolE9) : 0;
  };
  let acc = volAt(pocIdx);

  while (acc < target && (lo > 0 || hi < sortedTicks.length - 1)) {
    const upVol = hi + 1 < sortedTicks.length ? volAt(hi + 1) : -1;
    const dnVol = lo - 1 >= 0 ? volAt(lo - 1) : -1;
    if (upVol >= dnVol && hi + 1 < sortedTicks.length) {
      hi += 1;
      acc += upVol;
    } else if (lo - 1 >= 0) {
      lo -= 1;
      acc += dnVol;
    } else {
      break;
    }
  }

  return { vahTick: sortedTicks[hi], valTick: sortedTicks[lo] };
}

/**
 * Compute diagonal/horizontal imbalances, stacked imbalance zones (with mitigation tracking),
 * unfinished auctions (with mitigation tracking), Value Area (VAH/VAL), naked levels, and
 * per-bar Delta / MaxΔ / MinΔ / CVD across sorted footprint bars.
 */
export function analyzeFootprintBars(
  bars: readonly FootprintBarData[],
  settings: Pick<FootprintProSettings, "imbalanceRatio" | "stackedMinCount"> &
    Partial<
      Pick<
        FootprintProSettings,
        "imbalanceMethod" | "skipZeroValues" | "imbalanceMinVolume" | "valueAreaPct"
      >
    >,
  stepTicks: bigint = 1n,
): FootprintProAnalysis {
  const summaries: FootprintBarSummary[] = [];
  const stackedZones: StackedImbalanceZone[] = [];
  const unfinishedAuctions: UnfinishedAuctionLevel[] = [];
  const nakedLevels: NakedProfileLevel[] = [];
  const groupedBars = groupFootprintBars(bars, stepTicks);

  if (groupedBars.length === 0) {
    return { summaries, stackedZones, unfinishedAuctions, nakedLevels, stepTicks, groupedBars };
  }

  const ratio = Math.max(1.5, settings.imbalanceRatio);
  const minStack = Math.max(2, Math.round(settings.stackedMinCount));
  const method = settings.imbalanceMethod ?? "diagonal";
  const skipZero = settings.skipZeroValues ?? false;
  const minVolE9 = Math.max(0, settings.imbalanceMinVolume ?? 0) * 1e9;
  const vaPct = settings.valueAreaPct ?? 70;
  let runningCvd = 0;

  for (let i = 0; i < groupedBars.length; i++) {
    const bar = groupedBars[i];
    const buyVol = Number(bar.buyVolE9) / 1e9;
    const sellVol = Number(bar.sellVolE9) / 1e9;
    const delta = Number(bar.deltaE9) / 1e9;
    const maxDelta = Number(bar.maxDeltaE9) / 1e9;
    const minDelta = Number(bar.minDeltaE9) / 1e9;
    runningCvd += delta;

    // 1. Check mitigation of previously open naked zones/auctions/levels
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
    for (let n = 0; n < nakedLevels.length; n++) {
      const nl = nakedLevels[n];
      if (nl.testedAtTime === null && bar.lowTick <= nl.priceTick && bar.highTick >= nl.priceTick) {
        nl.testedAtTime = bar.time;
      }
    }

    // 2. Unfinished Auctions: both bid AND ask volume > 0 at bar extreme high or low
    const highCell = bar.cells.get(bar.highTick);
    const lowCell = bar.cells.get(bar.lowTick);
    const hasSpreadRange = bar.highTick > bar.lowTick;
    const unfinishedHigh = Boolean(hasSpreadRange && highCell && highCell.bidVolE9 > 0n && highCell.askVolE9 > 0n);
    const unfinishedLow = Boolean(hasSpreadRange && lowCell && lowCell.bidVolE9 > 0n && lowCell.askVolE9 > 0n);

    const sortedTicks = [...bar.cells.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const { vahTick, valTick } = computeBarValueArea(bar, sortedTicks, vaPct);

    // Emit completed-bar unfinished auctions & naked POC/VAH/VAL levels
    if (i < groupedBars.length - 1) {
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
      nakedLevels.push(
        { barTime: bar.time, kind: "poc", priceTick: bar.poc.priceTick, testedAtTime: null },
        { barTime: bar.time, kind: "vah", priceTick: vahTick, testedAtTime: null },
        { barTime: bar.time, kind: "val", priceTick: valTick, testedAtTime: null },
      );
    }

    // 3. Imbalances (Diagonal or Horizontal) & Stacked Imbalance Runs
    const buyImbalTicks: bigint[] = [];
    const sellImbalTicks: bigint[] = [];

    for (let tIdx = 0; tIdx < sortedTicks.length; tIdx++) {
      const tick = sortedTicks[tIdx];
      const cell = bar.cells.get(tick);
      if (!cell) continue;

      const askVal = Number(cell.askVolE9);
      const bidVal = Number(cell.bidVolE9);

      if (method === "horizontal") {
        if (askVal > 0 && askVal >= minVolE9) {
          if (bidVal === 0 ? !skipZero : askVal >= bidVal * ratio) {
            buyImbalTicks.push(tick);
          }
        }
        if (bidVal > 0 && bidVal >= minVolE9) {
          if (askVal === 0 ? !skipZero : bidVal >= askVal * ratio) {
            sellImbalTicks.push(tick);
          }
        }
      } else {
        // Diagonal Buy Imbalance: ask(tick) >= ratio * bid(tick - stepTicks)
        const below = bar.cells.get(tick - stepTicks);
        const belowBidVal = below ? Number(below.bidVolE9) : 0;
        if (askVal > 0 && askVal >= minVolE9) {
          if (belowBidVal === 0 ? !skipZero && below !== undefined : askVal >= belowBidVal * ratio) {
            buyImbalTicks.push(tick);
          }
        }

        // Diagonal Sell Imbalance: bid(tick) >= ratio * ask(tick + stepTicks)
        const above = bar.cells.get(tick + stepTicks);
        const aboveAskVal = above ? Number(above.askVolE9) : 0;
        if (bidVal > 0 && bidVal >= minVolE9) {
          if (aboveAskVal === 0 ? !skipZero && above !== undefined : bidVal >= aboveAskVal * ratio) {
            sellImbalTicks.push(tick);
          }
        }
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
      vahTick,
      valTick,
      highTick: bar.highTick,
      lowTick: bar.lowTick,
      unfinishedHigh,
      unfinishedLow,
      buyImbalTicks: new Set(buyImbalTicks),
      sellImbalTicks: new Set(sellImbalTicks),
    });

    collectConsecutiveRuns(buyImbalTicks, minStack, stepTicks, (lowTick, highTick, count) => {
      stackedZones.push({
        barTime: bar.time,
        side: "buy",
        lowTick,
        highTick,
        count,
        testedAtTime: null,
      });
    });

    collectConsecutiveRuns(sellImbalTicks, minStack, stepTicks, (lowTick, highTick, count) => {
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

  return { summaries, stackedZones, unfinishedAuctions, nakedLevels, stepTicks, groupedBars };
}

function collectConsecutiveRuns(
  sortedTicks: readonly bigint[],
  minCount: number,
  stepTicks: bigint,
  onRun: (lowTick: bigint, highTick: bigint, count: number) => void,
): void {
  if (sortedTicks.length < minCount) return;
  let runStart = sortedTicks[0];
  let runPrev = sortedTicks[0];
  let count = 1;

  for (let i = 1; i < sortedTicks.length; i++) {
    const tick = sortedTicks[i];
    if (tick === runPrev + stepTicks) {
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
  stepTicks: bigint;
  imbalanceRatio: number;
  stackedMinCount: number;
  imbalanceMethod: FootprintImbalanceMethod;
  skipZeroValues: boolean;
  imbalanceMinVolume: number;
  valueAreaPct: number;
  analysis: FootprintProAnalysis;
}

const analysisCache = new WeakMap<TradeFootprints, CachedFootprintAnalysis>();

function getCachedFootprintAnalysis(
  footprints: TradeFootprints,
  settings: FootprintProSettings,
  stepTicks: bigint,
): FootprintProAnalysis {
  const rev = footprints.getRevision();
  const cached = analysisCache.get(footprints);
  if (
    cached &&
    cached.revision === rev &&
    cached.stepTicks === stepTicks &&
    cached.imbalanceRatio === settings.imbalanceRatio &&
    cached.stackedMinCount === settings.stackedMinCount &&
    cached.imbalanceMethod === settings.imbalanceMethod &&
    cached.skipZeroValues === settings.skipZeroValues &&
    cached.imbalanceMinVolume === settings.imbalanceMinVolume &&
    cached.valueAreaPct === settings.valueAreaPct
  ) {
    return cached.analysis;
  }
  const analysis = analyzeFootprintBars(footprints.getBarsSorted(), settings, stepTicks);
  analysisCache.set(footprints, {
    revision: rev,
    stepTicks,
    imbalanceRatio: settings.imbalanceRatio,
    stackedMinCount: settings.stackedMinCount,
    imbalanceMethod: settings.imbalanceMethod,
    skipZeroValues: settings.skipZeroValues,
    imbalanceMinVolume: settings.imbalanceMinVolume,
    valueAreaPct: settings.valueAreaPct,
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

  const rawBars = footprints.getBarsSorted();
  if (rawBars.length === 0) return;

  const stepTicks =
    settings.ticksPerBar > 0
      ? BigInt(Math.round(settings.ticksPerBar))
      : computeAutoTicksPerRow(rawBars, tickSizeFloat, bridge);
  const stepPrice = Number(stepTicks) * tickSizeFloat;

  const analysis = getCachedFootprintAnalysis(footprints, settings, stepTicks);
  const allBars = analysis.groupedBars;
  if (allBars.length === 0) return;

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

      const yTop = bridge.priceToY(Number(zone.highTick) * tickSizeFloat + stepPrice * 0.5);
      const yBot = bridge.priceToY(Number(zone.lowTick) * tickSizeFloat - stepPrice * 0.5);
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

  // 1b. Naked POC / VAH / VAL extensions
  if (settings.nakedPocExtension || settings.nakedVaExtension) {
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    for (const nl of analysis.nakedLevels) {
      if (nl.kind === "poc" && !settings.nakedPocExtension) continue;
      if ((nl.kind === "vah" || nl.kind === "val") && !settings.nakedVaExtension) continue;
      if (nl.barTime > visible.to) continue;
      if (nl.testedAtTime !== null && nl.testedAtTime < visible.from) continue;

      const x1Raw = bridge.timeToX(nl.barTime);
      const x1 = x1Raw !== null ? Math.max(0, x1Raw) : 0;
      const x2 = nl.testedAtTime !== null ? (bridge.timeToX(nl.testedAtTime) ?? width) : width;
      if (x2 <= x1) continue;

      const y = bridge.priceToY(Number(nl.priceTick) * tickSizeFloat);
      if (y === null || y < 0 || y > height) continue;

      const isNaked = nl.testedAtTime === null;
      ctx.strokeStyle =
        nl.kind === "poc"
          ? isNaked
            ? "rgba(250, 204, 21, 0.7)"
            : "rgba(250, 204, 21, 0.22)"
          : isNaked
            ? "rgba(148, 163, 184, 0.55)"
            : "rgba(148, 163, 184, 0.18)";
      ctx.beginPath();
      ctx.moveTo(x1, Math.round(y) + 0.5);
      ctx.lineTo(x2, Math.round(y) + 0.5);
      ctx.stroke();
    }
    ctx.setLineDash([]);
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

  // 3. Footprint Cells (compact bars when zoomed out; full shaded Bid × Ask / Delta / Total / Cluster / Ladder when zoomed in)
  const summaryByTime = new Map<number, FootprintBarSummary>();
  for (const s of analysis.summaries) summaryByTime.set(s.time, s);

  if (bridge.barSpacing >= 18) {
    const halfW = Math.min(44, Math.max(7, bridge.barSpacing * 0.44));
    const drawNumbers = settings.showCellNumbers && bridge.barSpacing >= 46;
    ctx.font = bridge.barSpacing >= 64 ? "10px ui-monospace, SFMono-Regular, Menlo, monospace" : "9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textBaseline = "middle";

    for (const bar of allBars) {
      if (bar.time < visible.from || bar.time > visible.to) continue;
      const barX = bridge.timeToX(bar.time);
      if (barX === null) continue;
      const summary = summaryByTime.get(bar.time);

      // Compute bar max cell volume / delta for shading intensity & extremes
      let maxCellVol = 0;
      let maxCellDeltaAbs = 0;
      let largestTick: bigint | null = null;
      let largestVal = -Infinity;
      let smallestTick: bigint | null = null;
      let smallestVal = Infinity;

      for (const cell of bar.cells.values()) {
        const price = Number(cell.priceTick) * tickSizeFloat;
        const mult = settings.unit === "usd" ? price : 1;
        const bid = (Number(cell.bidVolE9) / 1e9) * mult;
        const ask = (Number(cell.askVolE9) / 1e9) * mult;
        const tot = bid + ask;
        const d = ask - bid;
        if (tot > maxCellVol) maxCellVol = tot;
        if (Math.abs(d) > maxCellDeltaAbs) maxCellDeltaAbs = Math.abs(d);
        if (settings.highlightExtremes !== "off") {
          const metric = settings.highlightExtremes === "delta" ? d : tot;
          if (metric > largestVal) {
            largestVal = metric;
            largestTick = cell.priceTick;
          }
          if (metric < smallestVal) {
            smallestVal = metric;
            smallestTick = cell.priceTick;
          }
        }
      }
      if (maxCellVol <= 0) continue;

      // Optional Value Area Band shading behind cells
      if (settings.showValueArea && settings.showVaBand && summary) {
        const yVah = bridge.priceToY(Number(summary.vahTick) * tickSizeFloat + stepPrice * 0.5);
        const yVal = bridge.priceToY(Number(summary.valTick) * tickSizeFloat - stepPrice * 0.5);
        if (yVah !== null && yVal !== null) {
          const vaTop = Math.min(yVah, yVal);
          const vaH = Math.max(2, Math.abs(yVal - yVah));
          ctx.fillStyle = light ? "rgba(59, 130, 246, 0.06)" : "rgba(148, 163, 184, 0.07)";
          ctx.fillRect(barX - halfW, vaTop, halfW * 2, vaH);
          // VAH / VAL crisp horizontal ticks
          ctx.strokeStyle = light ? "rgba(71, 85, 105, 0.45)" : "rgba(203, 213, 225, 0.35)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(barX - halfW, vaTop + 0.5);
          ctx.lineTo(barX + halfW, vaTop + 0.5);
          ctx.moveTo(barX - halfW, vaTop + vaH - 0.5);
          ctx.lineTo(barX + halfW, vaTop + vaH - 0.5);
          ctx.stroke();
        }
      }

      for (const cell of bar.cells.values()) {
        const price = Number(cell.priceTick) * tickSizeFloat;
        const y = bridge.priceToY(price);
        if (y === null || y < 12 || y > height - (settings.showDeltaTable ? 84 : 16)) continue;
        const nextY = bridge.priceToY(price + stepPrice);
        const rowH = nextY !== null ? Math.max(2, Math.abs(y - nextY)) : 0;
        if (rowH < 2) continue;

        const mult = settings.unit === "usd" ? price : 1;
        const bid = (Number(cell.bidVolE9) / 1e9) * mult;
        const ask = (Number(cell.askVolE9) / 1e9) * mult;
        const tot = bid + ask;
        const d = ask - bid;

        if (settings.bigTradesOnly && tot < settings.minCellVolume) continue;

        const isBuyImbal = summary?.buyImbalTicks.has(cell.priceTick) ?? false;
        const isSellImbal = summary?.sellImbalTicks.has(cell.priceTick) ?? false;
        const isPoc = cell.priceTick === bar.poc.priceTick;
        const drawH = Math.max(2, rowH - 1);
        const topY = y - drawH / 2;

        // Cell shading by Display Mode (OpenMarket institutional crisp cell grid)
        const cellBorderCol = light ? "rgba(15, 23, 42, 0.14)" : "rgba(11, 13, 18, 0.72)";
        if (settings.displayMode === "delta") {
          const frac = maxCellDeltaAbs > 0 ? Math.min(1, Math.abs(d) / maxCellDeltaAbs) : 0;
          const barW = Math.max(2, frac * halfW * 1.9);
          ctx.fillStyle =
            d >= 0
              ? `rgba(38, 166, 154, ${0.18 + frac * 0.42})`
              : `rgba(239, 83, 80, ${0.18 + frac * 0.42})`;
          ctx.fillRect(barX - barW / 2, topY, barW, drawH);
        } else if (settings.displayMode === "total") {
          const frac = Math.min(1, tot / maxCellVol);
          const barW = Math.max(2, frac * halfW * 1.9);
          ctx.fillStyle = `rgba(74, 144, 226, ${0.18 + frac * 0.44})`;
          ctx.fillRect(barX - barW / 2, topY, barW, drawH);
        } else if (settings.displayMode === "cluster") {
          const frac = maxCellDeltaAbs > 0 ? Math.min(1, Math.abs(d) / maxCellDeltaAbs) : 0;
          ctx.fillStyle =
            d >= 0
              ? `rgba(38, 166, 154, ${0.12 + frac * 0.42})`
              : `rgba(239, 83, 80, ${0.12 + frac * 0.42})`;
          ctx.fillRect(barX - halfW, topY, halfW * 2, drawH);
          ctx.strokeStyle = cellBorderCol;
          ctx.lineWidth = 1;
          ctx.strokeRect(barX - halfW + 0.5, topY + 0.5, halfW * 2 - 1, drawH - 1);
        } else {
          // Split / Imbalance Only / Ladder — full-width clean Bid | Ask half-cells with 1px grid
          const dimNonImbal =
            settings.displayMode === "imbalance_only" && !isBuyImbal && !isSellImbal;
          const bidFrac = Math.min(1, bid / maxCellVol);
          const askFrac = Math.min(1, ask / maxCellVol);
          const cellW = halfW - 0.5;

          // Subtle base backdrop for crisp cell readability
          ctx.fillStyle = light ? "rgba(241, 245, 249, 0.85)" : "rgba(22, 25, 34, 0.86)";
          ctx.fillRect(barX - halfW, topY, halfW * 2, drawH);

          // Left half (Bid / Aggressive Selling)
          if (bid > 0) {
            const ladderSkip = settings.displayMode === "ladder" && ask > bid;
            const alpha = dimNonImbal ? 0.05 : ladderSkip ? 0.06 : 0.14 + bidFrac * 0.34;
            ctx.fillStyle = `rgba(225, 68, 82, ${alpha})`;
            ctx.fillRect(barX - halfW, topY, cellW, drawH);
          }
          // Right half (Ask / Aggressive Buying)
          if (ask > 0) {
            const ladderSkip = settings.displayMode === "ladder" && bid > ask;
            const alpha = dimNonImbal ? 0.05 : ladderSkip ? 0.06 : 0.14 + askFrac * 0.34;
            ctx.fillStyle = `rgba(38, 166, 154, ${alpha})`;
            ctx.fillRect(barX + 0.5, topY, cellW, drawH);
          }

          // Clean 1px cell grid & center divider
          ctx.strokeStyle = cellBorderCol;
          ctx.lineWidth = 1;
          ctx.strokeRect(barX - halfW + 0.5, topY + 0.5, halfW * 2 - 1, drawH - 1);
          ctx.beginPath();
          ctx.moveTo(barX + 0.5, topY);
          ctx.lineTo(barX + 0.5, topY + drawH);
          ctx.stroke();

          // OpenMarket-style crisp 1.5px colored outline around individual imbalance half-cells
          if (isSellImbal) {
            ctx.strokeStyle = "#f43f5e";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(barX - halfW + 1, topY + 1, cellW - 1.5, drawH - 2);
          }
          if (isBuyImbal) {
            ctx.strokeStyle = "#34d399";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(barX + 1, topY + 1, cellW - 1.5, drawH - 2);
          }
        }

        // POC outline box (crisp high-contrast white/amber frame around entire POC row)
        if (settings.showPoc && isPoc) {
          ctx.strokeStyle = light ? "rgba(217, 119, 6, 0.95)" : "rgba(248, 250, 252, 0.92)";
          ctx.lineWidth = Math.max(1.5, settings.pocThickness);
          ctx.strokeRect(barX - halfW + 0.5, topY + 0.5, halfW * 2 - 1, drawH - 1);
        }

        // Largest / Smallest row highlight boxes
        if (settings.highlightExtremes !== "off") {
          if (cell.priceTick === largestTick) {
            ctx.strokeStyle = "#f5c542";
            ctx.lineWidth = 1.25;
            ctx.strokeRect(barX - halfW, topY, halfW * 2, drawH);
          } else if (cell.priceTick === smallestTick) {
            ctx.strokeStyle = "#9aa4b2";
            ctx.lineWidth = 1.25;
            ctx.strokeRect(barX - halfW, topY, halfW * 2, drawH);
          }
        }

        // Cell numbers when zoomed in and row has room (centered in each half-cell, high-contrast)
        if (drawNumbers && rowH >= 10) {
          const dimText =
            settings.displayMode === "imbalance_only" && !isBuyImbal && !isSellImbal;
          ctx.textAlign = "center";
          if (settings.displayMode === "delta") {
            ctx.fillStyle =
              d >= 0
                ? light
                  ? "#065f46"
                  : "#6ee7b7"
                : light
                  ? "#7f1d1d"
                  : "#fca5a5";
            ctx.fillText(formatCompactDelta(d, true), barX, y + 0.5);
          } else if (settings.displayMode === "total") {
            ctx.fillStyle = light ? "#0f172a" : "#f1f5f9";
            ctx.fillText(formatCompactDelta(tot, false), barX, y + 0.5);
          } else {
            const bidTxt = settings.hideZeros && bid <= 0 ? "" : formatCompactDelta(bid, false);
            const askTxt = settings.hideZeros && ask <= 0 ? "" : formatCompactDelta(ask, false);
            if (bidTxt) {
              ctx.fillStyle = dimText
                ? "rgba(148,163,184,0.35)"
                : bid <= 0
                  ? light
                    ? "rgba(100,116,139,0.55)"
                    : "rgba(148,163,184,0.48)"
                  : light
                    ? "#0f172a"
                    : "#f1f5f9";
              ctx.fillText(bidTxt, barX - halfW / 2, y + 0.5);
            }
            if (askTxt) {
              ctx.fillStyle = dimText
                ? "rgba(148,163,184,0.35)"
                : ask <= 0
                  ? light
                    ? "rgba(100,116,139,0.55)"
                    : "rgba(148,163,184,0.48)"
                  : light
                    ? "#0f172a"
                    : "#f1f5f9";
              ctx.fillText(askTxt, barX + halfW / 2, y + 0.5);
            }
          }
        }
      }
    }
  } else {
    // Compact zoomed-out footprint heat strips + POC markers so Footprint is always visible
    const halfW = Math.max(2, Math.min(6, bridge.barSpacing * 0.4));
    for (const bar of allBars) {
      if (bar.time < visible.from || bar.time > visible.to) continue;
      const barX = bridge.timeToX(bar.time);
      if (barX === null) continue;

      let maxCellVol = 0;
      for (const cell of bar.cells.values()) {
        const tot = Number(cell.bidVolE9 + cell.askVolE9) / 1e9;
        if (tot > maxCellVol) maxCellVol = tot;
      }
      if (maxCellVol <= 0) continue;

      for (const cell of bar.cells.values()) {
        const price = Number(cell.priceTick) * tickSizeFloat;
        const y = bridge.priceToY(price);
        if (y === null || y < 12 || y > height - (settings.showDeltaTable ? 84 : 16)) continue;
        const nextY = bridge.priceToY(price + stepPrice);
        const rowH = nextY !== null ? Math.max(2, Math.abs(y - nextY)) : 2;
        const bid = Number(cell.bidVolE9) / 1e9;
        const ask = Number(cell.askVolE9) / 1e9;
        const tot = bid + ask;
        const frac = Math.min(1, tot / maxCellVol);
        const isPos = ask >= bid;
        ctx.fillStyle = isPos
          ? `rgba(38, 166, 154, ${0.22 + frac * 0.48})`
          : `rgba(239, 83, 80, ${0.22 + frac * 0.48})`;
        ctx.fillRect(barX - halfW, y - rowH / 2, halfW * 2, Math.max(2, rowH - 0.5));
        if (settings.showPoc && cell.priceTick === bar.poc.priceTick) {
          ctx.fillStyle = light ? "#0f172a" : "#ffffff";
          ctx.fillRect(barX - halfW, y - 0.5, halfW * 2, 1.5);
        }
      }
    }
    // Subtle zoom hint above the delta table
    const hint = "Footprint compact · Zoom in for Bid × Ask numbers";
    ctx.font = "500 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    const hw = ctx.measureText(hint).width + 14;
    const hy = settings.showDeltaTable && settings.statsPosition === "bottom" ? height - 102 : height - 28;
    const hx = Math.max(10, width - hw - 12);
    ctx.fillStyle = light ? "rgba(241, 245, 249, 0.88)" : "rgba(18, 20, 26, 0.82)";
    ctx.fillRect(hx, hy, hw, 18);
    ctx.fillStyle = light ? "#475569" : "#9aa3b2";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(hint, hx + 7, hy + 9.5);
  }

  // 4. Per-Bar Delta / MaxΔ / MinΔ / CVD / Vol (+ optional Buy/Sell/Δ%) Summary Table
  if (settings.showDeltaTable && height >= 220) {
    const rowLabels = settings.showBuySellStats
      ? (["Δ", "Δ%", "MaxΔ", "MinΔ", "CVD", "Buy", "Sell", "Vol"] as const)
      : (["Δ", "MaxΔ", "MinΔ", "CVD", "Vol"] as const);
    const rowH = 15;
    const tableH = rowLabels.length * rowH;
    const tableY = settings.statsPosition === "top" ? 0 : height - tableH;
    const labelColW = 38;

    ctx.fillStyle = light ? "rgba(248, 250, 252, 0.92)" : "rgba(18, 20, 26, 0.90)";
    ctx.fillRect(0, tableY, width, tableH);

    // Border & horizontal gridlines
    ctx.fillStyle = light ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.10)";
    ctx.fillRect(0, tableY, width, 1);
    ctx.fillStyle = light ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
    for (let r = 1; r < rowLabels.length; r++) {
      ctx.fillRect(0, tableY + r * rowH, width, 1);
    }

    const minSpacingForText = 36;
    const cellW = Math.max(6, Math.min(54, bridge.barSpacing - 2));
    ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const s of analysis.summaries) {
      if (s.time < visible.from || s.time > visible.to) continue;
      const x = bridge.timeToX(s.time);
      if (x === null || x < labelColW + 4 || x > width - 4) continue;

      ctx.fillStyle =
        s.delta > 0
          ? "rgba(38, 166, 154, 0.22)"
          : s.delta < 0
            ? "rgba(239, 83, 80, 0.22)"
            : "rgba(148, 163, 184, 0.08)";
      ctx.fillRect(x - cellW / 2, tableY + 1, cellW, rowH - 1);

      if (bridge.barSpacing >= minSpacingForText) {
        const deltaPct = s.totalVol > 0 ? Math.round((s.delta / s.totalVol) * 100) : 0;
        const vals: { text: string; color: string }[] = settings.showBuySellStats
          ? [
              {
                text: formatCompactDelta(s.delta, true),
                color: s.delta >= 0 ? (light ? "#047857" : "#34d399") : (light ? "#b91c1c" : "#f87171"),
              },
              {
                text: `${deltaPct >= 0 ? "+" : ""}${deltaPct}%`,
                color: deltaPct >= 0 ? (light ? "#047857" : "#34d399") : (light ? "#b91c1c" : "#f87171"),
              },
              { text: formatCompactDelta(s.maxDelta, true), color: light ? "#0f766e" : "#5eead4" },
              { text: formatCompactDelta(s.minDelta, true), color: light ? "#be123c" : "#fda4af" },
              {
                text: formatCompactDelta(s.cvd, true),
                color: s.cvd >= 0 ? (light ? "#0369a1" : "#60a5fa") : (light ? "#b45309" : "#fbbf24"),
              },
              { text: formatCompactDelta(s.buyVol, false), color: light ? "#065f46" : "#6ee7b7" },
              { text: formatCompactDelta(s.sellVol, false), color: light ? "#7f1d1d" : "#fca5a5" },
              { text: formatCompactDelta(s.totalVol, false), color: light ? "#475569" : "#9aa3b2" },
            ]
          : [
              {
                text: formatCompactDelta(s.delta, true),
                color: s.delta >= 0 ? (light ? "#047857" : "#34d399") : (light ? "#b91c1c" : "#f87171"),
              },
              { text: formatCompactDelta(s.maxDelta, true), color: light ? "#0f766e" : "#5eead4" },
              { text: formatCompactDelta(s.minDelta, true), color: light ? "#be123c" : "#fda4af" },
              {
                text: formatCompactDelta(s.cvd, true),
                color: s.cvd >= 0 ? (light ? "#0369a1" : "#60a5fa") : (light ? "#b45309" : "#fbbf24"),
              },
              { text: formatCompactDelta(s.totalVol, false), color: light ? "#475569" : "#9aa3b2" },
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
