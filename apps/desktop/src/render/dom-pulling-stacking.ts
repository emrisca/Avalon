/**
 * DOM Pulling & Stacking + Session Volume Tracker (Jigsaw / MotiveWave SuperDOM style).
 *
 * - Tracks net resting liquidity changes (`+stacking` / `-pulling`) at every L2 price level
 *   over either a rolling time window (10s / 30s / 60s) or since session/manual reset (`0`).
 * - Accumulates session traded volume per price level (`buyE9`, `sellE9`, `totalE9`) and
 *   continuously tracks the DOM Session Point of Control (`pocPriceE9`) and max level volume.
 * - Computes top-of-book bid/ask liquidity imbalance percentage.
 * - Designed for 60Hz Canvas2D hot-path rendering with zero React state allocations per tick.
 */

import type { LiveL2BookLevel, LiveTradeRecord } from "@avalon/ipc-client";
import { formatFixedE9, unpackTradeFlags } from "@avalon/ipc-client";

export type DomPullStackWindowSec = 0 | 10 | 30 | 60;

export interface DomLadderSettings {
  showPullingStacking: boolean;
  showSessionVolume: boolean;
  showImbalanceBar: boolean;
  /** Rolling window in seconds for Pulling/Stacking deltas (`0` = since reset/session). */
  pullStackWindowSec: DomPullStackWindowSec;
}

export const DEFAULT_DOM_LADDER_SETTINGS: DomLadderSettings = {
  showPullingStacking: true,
  showSessionVolume: true,
  showImbalanceBar: true,
  pullStackWindowSec: 30,
};

export const DOM_LADDER_SETTINGS_STORAGE_KEY = "avalon.domLadderSettings.v1";

export function loadDomLadderSettings(): DomLadderSettings {
  try {
    const raw = window.localStorage.getItem(DOM_LADDER_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DOM_LADDER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<DomLadderSettings>;
    const win = parsed.pullStackWindowSec;
    const validWin: DomPullStackWindowSec =
      win === 0 || win === 10 || win === 30 || win === 60
        ? win
        : DEFAULT_DOM_LADDER_SETTINGS.pullStackWindowSec;
    return {
      showPullingStacking:
        typeof parsed.showPullingStacking === "boolean"
          ? parsed.showPullingStacking
          : DEFAULT_DOM_LADDER_SETTINGS.showPullingStacking,
      showSessionVolume:
        typeof parsed.showSessionVolume === "boolean"
          ? parsed.showSessionVolume
          : DEFAULT_DOM_LADDER_SETTINGS.showSessionVolume,
      showImbalanceBar:
        typeof parsed.showImbalanceBar === "boolean"
          ? parsed.showImbalanceBar
          : DEFAULT_DOM_LADDER_SETTINGS.showImbalanceBar,
      pullStackWindowSec: validWin,
    };
  } catch {
    return { ...DEFAULT_DOM_LADDER_SETTINGS };
  }
}

export function saveDomLadderSettings(settings: DomLadderSettings): void {
  try {
    window.localStorage.setItem(DOM_LADDER_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Non-fatal
  }
}

export const DOM_TICK_GROUPS = [1, 2, 5, 10, 25] as const;
export type DomTickGroup = (typeof DOM_TICK_GROUPS)[number];

export function loadDomTickGroup(symbol: string): DomTickGroup {
  try {
    const saved = Number(localStorage.getItem(`avalon.domTickGroup.${symbol}`));
    return DOM_TICK_GROUPS.find(group => group === saved) ?? 1;
  } catch {
    return 1;
  }
}

export function saveDomTickGroup(symbol: string, group: DomTickGroup): void {
  try {
    localStorage.setItem(`avalon.domTickGroup.${symbol}`, String(group));
  } catch {
    // The active grouping still works when storage is unavailable.
  }
}

export function domBucket(priceE9: bigint, stepE9: bigint): bigint {
  return stepE9 > 0n ? (priceE9 / stepE9) * stepE9 : priceE9;
}

export interface DomLevel {
  priceE9: bigint;
  qtyE9: bigint;
  orderCount: number | null;
}

export function aggregateDomLevelsByTickGroup(
  levels: readonly LiveL2BookLevel[], stepE9: bigint, side: "bid" | "ask",
): DomLevel[] {
  const buckets = new Map<bigint, DomLevel>();
  for (const level of levels) {
    if (level.priceE9 <= 0n || level.qtyE9 <= 0n) continue;
    const priceE9 = domBucket(level.priceE9, stepE9);
    const count = level.orderCount > 0 ? level.orderCount : null;
    const entry = buckets.get(priceE9);
    if (entry) {
      entry.qtyE9 += level.qtyE9;
      entry.orderCount = entry.orderCount === null || count === null ? null : entry.orderCount + count;
    } else {
      buckets.set(priceE9, { priceE9, qtyE9: level.qtyE9, orderCount: count });
    }
  }
  return [...buckets.values()].sort((a, b) => {
    const order = a.priceE9 < b.priceE9 ? -1 : a.priceE9 > b.priceE9 ? 1 : 0;
    return side === "bid" ? -order : order;
  });
}

export interface SessionVolumeAtPrice {
  buyE9: bigint;
  sellE9: bigint;
  totalE9: bigint;
}

interface QtySample {
  tsMs: number;
  qtyE9: bigint;
}

const MAX_TRACKED_PRICE_LEVELS = 600;
const MAX_SAMPLES_PER_LEVEL = 64;

export class DomPullingStackingTracker {
  private readonly bidHistory = new Map<bigint, QtySample[]>();
  private readonly askHistory = new Map<bigint, QtySample[]>();
  private readonly bidCurrent = new Map<bigint, bigint>();
  private readonly askCurrent = new Map<bigint, bigint>();
  private readonly sessionVolume = new Map<bigint, SessionVolumeAtPrice>();
  private groupedVolume: {
    stepE9: bigint; levels: Map<bigint, SessionVolumeAtPrice>;
    maxE9: bigint; pocE9: bigint | null;
  } | null = null;
  private maxSessionVolE9 = 0n;
  private pocPriceE9: bigint | null = null;
  private lastTradePriceE9: bigint | null = null;
  private lastTradeSide: 1 | 2 | 0 = 0;

  public resetAll(): void {
    this.bidHistory.clear();
    this.askHistory.clear();
    this.bidCurrent.clear();
    this.askCurrent.clear();
    this.sessionVolume.clear();
    this.groupedVolume = null;
    this.maxSessionVolE9 = 0n;
    this.pocPriceE9 = null;
    this.lastTradePriceE9 = null;
    this.lastTradeSide = 0;
  }

  /** Re-anchor pulling/stacking baselines to current resting sizes without wiping session volume. */
  public resetPullingStacking(nowMs = Date.now()): void {
    this.bidHistory.clear();
    this.askHistory.clear();
    for (const [price, qty] of this.bidCurrent.entries()) {
      this.bidHistory.set(price, [{ tsMs: nowMs, qtyE9: qty }]);
    }
    for (const [price, qty] of this.askCurrent.entries()) {
      this.askHistory.set(price, [{ tsMs: nowMs, qtyE9: qty }]);
    }
  }

  public recordBookSnapshot(
    bids: readonly LiveL2BookLevel[],
    asks: readonly LiveL2BookLevel[],
    nowMs = Date.now(),
    windowSec: DomPullStackWindowSec = 30,
  ): void {
    this.ingestSide(bids, this.bidCurrent, this.bidHistory, nowMs, windowSec);
    this.ingestSide(asks, this.askCurrent, this.askHistory, nowMs, windowSec);
  }

  private ingestSide(
    levels: readonly LiveL2BookLevel[],
    currentMap: Map<bigint, bigint>,
    historyMap: Map<bigint, QtySample[]>,
    nowMs: number,
    windowSec: DomPullStackWindowSec,
  ): void {
    const seen = new Set<bigint>();
    const cutoffMs = windowSec > 0 ? nowMs - windowSec * 1000 : 0;

    for (let i = 0; i < levels.length; i++) {
      const lv = levels[i];
      if (lv.priceE9 <= 0n) continue;
      seen.add(lv.priceE9);
      const prev = currentMap.get(lv.priceE9);
      currentMap.set(lv.priceE9, lv.qtyE9);

      let hist = historyMap.get(lv.priceE9);
      if (!hist) {
        hist = [{ tsMs: nowMs, qtyE9: lv.qtyE9 }];
        historyMap.set(lv.priceE9, hist);
      } else if (prev !== lv.qtyE9) {
        hist.push({ tsMs: nowMs, qtyE9: lv.qtyE9 });
        if (hist.length > MAX_SAMPLES_PER_LEVEL) {
          hist.splice(0, hist.length - MAX_SAMPLES_PER_LEVEL);
        }
      }

      if (windowSec > 0 && hist.length > 1) {
        this.pruneSamples(hist, cutoffMs);
      }
    }

    // Any previously resting level that disappeared from the snapshot was pulled to 0
    for (const [price, prevQty] of currentMap.entries()) {
      if (seen.has(price)) continue;
      if (prevQty > 0n) {
        currentMap.set(price, 0n);
        const hist = historyMap.get(price);
        if (hist) {
          hist.push({ tsMs: nowMs, qtyE9: 0n });
          if (windowSec > 0 && hist.length > 1) {
            this.pruneSamples(hist, cutoffMs);
          }
        }
      }
    }

    if (historyMap.size > MAX_TRACKED_PRICE_LEVELS) {
      let toDrop = historyMap.size - MAX_TRACKED_PRICE_LEVELS;
      for (const k of historyMap.keys()) {
        if (seen.has(k)) continue;
        historyMap.delete(k);
        currentMap.delete(k);
        toDrop -= 1;
        if (toDrop <= 0) break;
      }
    }
  }

  private pruneSamples(hist: QtySample[], cutoffMs: number): void {
    // Keep the last sample at or before cutoffMs as the rolling baseline anchor
    let anchorIdx = 0;
    for (let i = 0; i < hist.length - 1; i++) {
      if (hist[i].tsMs <= cutoffMs) {
        anchorIdx = i;
      } else {
        break;
      }
    }
    if (anchorIdx > 0) {
      hist.splice(0, anchorIdx);
    }
  }

  /**
   * Net resting size change (`currentQty - baselineQty`) at `priceE9`:
   * - `> 0n` => Stacking (limit liquidity added)
   * - `< 0n` => Pulling (limit liquidity cancelled / pulled)
   */
  public getPullStackDeltaE9(
    side: "bid" | "ask",
    priceE9: bigint,
    nowMs = Date.now(),
    windowSec: DomPullStackWindowSec = 30,
  ): bigint {
    const historyMap = side === "bid" ? this.bidHistory : this.askHistory;
    const currentMap = side === "bid" ? this.bidCurrent : this.askCurrent;
    const hist = historyMap.get(priceE9);
    const current = currentMap.get(priceE9);
    if (!hist || hist.length === 0 || current === undefined) return 0n;

    if (windowSec > 0 && hist.length > 1) {
      this.pruneSamples(hist, nowMs - windowSec * 1000);
    }
    const baseline = hist[0].qtyE9;
    return current - baseline;
  }

  public recordTrades(trades: readonly LiveTradeRecord[]): void {
    for (let i = 0; i < trades.length; i++) {
      const t = trades[i];
      if (t.priceE9 <= 0n || t.qtyE9 <= 0n) continue;
      const { side } = unpackTradeFlags(t.flags);
      const isBuy = side === 1;
      const isSell = side === 2;
      this.lastTradePriceE9 = t.priceE9;
      this.lastTradeSide = isBuy ? 1 : isSell ? 2 : 0;

      const buyE9 = isBuy ? t.qtyE9 : isSell ? 0n : t.qtyE9 / 2n;
      const volume = { buyE9, sellE9: t.qtyE9 - buyE9, totalE9: t.qtyE9 };
      const entry = this.addVolumeAt(this.sessionVolume, t.priceE9, volume);
      if (this.groupedVolume) this.addGroupedVolume(t.priceE9, volume);
      if (entry.totalE9 > this.maxSessionVolE9) {
        this.maxSessionVolE9 = entry.totalE9;
        this.pocPriceE9 = t.priceE9;
      }
    }
  }

  public groupedDeltas(
    side: "bid" | "ask", stepE9: bigint, nowMs: number, windowSec: DomPullStackWindowSec,
  ): Map<bigint, bigint> {
    const result = new Map<bigint, bigint>();
    const levels = side === "bid" ? this.bidHistory : this.askHistory;
    for (const price of levels.keys()) {
      const delta = this.getPullStackDeltaE9(side, price, nowMs, windowSec);
      if (delta === 0n) continue;
      const bucket = domBucket(price, stepE9);
      result.set(bucket, (result.get(bucket) ?? 0n) + delta);
    }
    return result;
  }

  private addVolumeAt(levels: Map<bigint, SessionVolumeAtPrice>, price: bigint, volume: SessionVolumeAtPrice): SessionVolumeAtPrice {
    const entry = levels.get(price);
    if (!entry) {
      const added = { ...volume };
      levels.set(price, added);
      return added;
    }
    entry.buyE9 += volume.buyE9;
    entry.sellE9 += volume.sellE9;
    entry.totalE9 += volume.totalE9;
    return entry;
  }

  private addGroupedVolume(price: bigint, volume: SessionVolumeAtPrice): void {
    const group = this.groupedVolume;
    if (!group) return;
    const bucket = domBucket(price, group.stepE9);
    const entry = this.addVolumeAt(group.levels, bucket, volume);
    if (entry.totalE9 > group.maxE9) {
      group.maxE9 = entry.totalE9;
      group.pocE9 = bucket;
    }
  }

  public sessionVolumeView(stepE9: bigint) {
    if (stepE9 === 0n) {
      this.groupedVolume = null;
      return { levels: this.sessionVolume, maxE9: this.maxSessionVolE9, pocE9: this.pocPriceE9 };
    }
    if (this.groupedVolume?.stepE9 !== stepE9) {
      this.groupedVolume = { stepE9, levels: new Map(), maxE9: 0n, pocE9: null };
      for (const [price, volume] of this.sessionVolume) this.addGroupedVolume(price, volume);
    }
    return this.groupedVolume;
  }

  public getSessionVolume(priceE9: bigint): SessionVolumeAtPrice | null {
    return this.sessionVolume.get(priceE9) ?? null;
  }

  public getMaxSessionVolumeE9(): bigint {
    return this.maxSessionVolE9;
  }

  public getPocPriceE9(): bigint | null {
    return this.pocPriceE9;
  }

  public getLastTradePriceE9(): bigint | null {
    return this.lastTradePriceE9;
  }

  public getLastTradeSide(): 1 | 2 | 0 {
    return this.lastTradeSide;
  }
}

export interface BookImbalance {
  bidTotalE9: bigint;
  askTotalE9: bigint;
  /** Fraction of total visible resting liquidity on the bid side (`0..1`). */
  bidRatio: number;
}

export function computeBookImbalance(
  bids: readonly Pick<LiveL2BookLevel, "qtyE9">[],
  asks: readonly Pick<LiveL2BookLevel, "qtyE9">[],
): BookImbalance {
  let bidTotalE9 = 0n;
  for (let i = 0; i < bids.length; i++) {
    if (bids[i].qtyE9 > 0n) bidTotalE9 += bids[i].qtyE9;
  }
  let askTotalE9 = 0n;
  for (let i = 0; i < asks.length; i++) {
    if (asks[i].qtyE9 > 0n) askTotalE9 += asks[i].qtyE9;
  }
  const sum = bidTotalE9 + askTotalE9;
  if (sum <= 0n) return { bidTotalE9: 0n, askTotalE9: 0n, bidRatio: 0.5 };
  const bidRatio = Number((bidTotalE9 * 10_000n) / sum) / 10_000;
  return { bidTotalE9, askTotalE9, bidRatio };
}

export function formatDomQty(qtyE9: bigint): string {
  const v = Number(qtyE9) / 1e9;
  if (!Number.isFinite(v) || v <= 0) return "";
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 10_000) return `${(v / 1_000).toFixed(0)}K`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  if (v >= 100) return v.toFixed(0);
  if (v >= 10) return v.toFixed(1);
  if (v >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

export function formatSignedPullStack(deltaE9: bigint): string {
  if (deltaE9 === 0n) return "";
  const neg = deltaE9 < 0n;
  const absVal = neg ? -deltaE9 : deltaE9;
  // Ignore tiny sub-0.001 dust changes so the column stays readable
  if (absVal < 1_000_000n) return "";
  let formatted = formatDomQty(absVal);
  if (!formatted) return "";
  // Trim redundant trailing fractional zeros (e.g. "0.500" -> "0.5") so narrow P/S columns never clip
  if (formatted.includes(".") && !/[KM]$/.test(formatted)) {
    formatted = formatted.replace(/\.?0+$/, "");
  }
  return `${neg ? "-" : "+"}${formatted}`;
}

export interface DomBookRow {
  price: string;
  bidOrders: number | null;
  bidSize: string;
  bidPS: string;
  askPS: string;
  askSize: string;
  askOrders: number | null;
  sessionVolume: string;
  cumulativeBid: string | null;
  cumulativeAsk: string | null;
}

export interface DomBookSnapshot {
  symbol: string;
  tickGroup: number;
  capturedAt: string;
  rows: DomBookRow[];
}

export function exactDomDecimal(valueE9: bigint): string {
  return formatFixedE9(valueE9, 9).replace(/0+$/, "").replace(/\.$/, "");
}

export function makeBookRows(
  bids: readonly DomLevel[], asks: readonly DomLevel[], tracker: DomPullingStackingTracker,
  stepE9: bigint, now: number, window: DomPullStackWindowSec,
): DomBookRow[] {
  const bidDeltas = tracker.groupedDeltas("bid", stepE9, now, window);
  const askDeltas = tracker.groupedDeltas("ask", stepE9, now, window);
  const volume = tracker.sessionVolumeView(stepE9).levels;
  const rows = new Map<bigint, DomBookRow>();
  const rowAt = (price: bigint) => {
    let row = rows.get(price);
    if (!row) {
      row = {
        price: exactDomDecimal(price), bidOrders: null, bidSize: "0",
        bidPS: exactDomDecimal(bidDeltas.get(price) ?? 0n),
        askPS: exactDomDecimal(askDeltas.get(price) ?? 0n),
        askSize: "0", askOrders: null,
        sessionVolume: exactDomDecimal(volume.get(price)?.totalE9 ?? 0n),
        cumulativeBid: null, cumulativeAsk: null,
      };
      rows.set(price, row);
    }
    return row;
  };
  let cumulative = 0n;
  for (const bid of bids) {
    const row = rowAt(bid.priceE9);
    cumulative += bid.qtyE9;
    row.bidSize = exactDomDecimal(bid.qtyE9);
    row.bidOrders = bid.orderCount;
    row.cumulativeBid = exactDomDecimal(cumulative);
  }
  cumulative = 0n;
  for (const ask of asks) {
    const row = rowAt(ask.priceE9);
    cumulative += ask.qtyE9;
    row.askSize = exactDomDecimal(ask.qtyE9);
    row.askOrders = ask.orderCount;
    row.cumulativeAsk = exactDomDecimal(cumulative);
  }
  for (const [price, delta] of bidDeltas) if (delta !== 0n) rowAt(price);
  for (const [price, delta] of askDeltas) if (delta !== 0n) rowAt(price);
  return [...rows.entries()].sort(([a, first], [b, second]) => {
    const firstCleared = first.bidSize === "0" && first.askSize === "0";
    const secondCleared = second.bidSize === "0" && second.askSize === "0";
    return Number(firstCleared) - Number(secondCleared) || (a > b ? -1 : a < b ? 1 : 0);
  }).map(([, row]) => row);
}
