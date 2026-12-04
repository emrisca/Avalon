/**
 * Large Trade Bubbles (Tape Prints on Chart) — Bookmap / ExoCharts-style
 * aggressive market-order visualization plotted directly on price & time.
 *
 * Design:
 * - Aggregates rapid consecutive same-side fills within `aggregateWindowMs`
 *   into a single VWAP burst so institutional sweeps render as one crisp bubble
 *   instead of dozens of overlapping micro-dots.
 * - Supports three filtering modes:
 *   1. `auto_percentile` (default): automatically highlights the top (100 - P)%
 *      largest bursts per symbol so it works out of the box on BTC, ETH, NVDA,
 *      NQ1!, etc. with zero manual threshold tuning.
 *   2. `min_qty`: exact base-asset quantity threshold.
 *   3. `min_notional`: exact USD/quote notional threshold (`price * qty`).
 * - Area-proportional `sqrt` bubble sizing + crisp translucent Bookmap rings +
 *   optional compact size labels inside larger bubbles.
 * - Optional IndexedDB persistence (`allegedly-trade-bubbles-v1`) per
 *   `source:symbol` so captured whale prints survive timeframe switches & restarts.
 */

import { alignTimeSecToTimeframe } from "@allegedly/ipc-client";

export type TradeBubbleFilterMode = "auto_percentile" | "min_qty" | "min_notional";
export type TradeBubbleRingStyle = "filled_ring" | "hollow_ring" | "solid";
export type TradeBubbleLabelUnit = "qty" | "notional";

export interface TradeBubblesSettings {
  filterMode: TradeBubbleFilterMode;
  /** Percentile cutoff (50..99) used when `filterMode === "auto_percentile"`. */
  percentileThreshold: number;
  /** Minimum base quantity used when `filterMode === "min_qty"`. */
  minQty: number;
  /** Minimum quote notional (price * qty) used when `filterMode === "min_notional"`. */
  minNotional: number;
  /** Consecutive same-side fill merge window in milliseconds (0 = raw ticks). */
  aggregateWindowMs: number;
  /** Minimum bubble radius in CSS px. */
  minRadiusPx: number;
  /** Maximum bubble radius in CSS px. */
  maxRadiusPx: number;
  /** Bubble opacity (0.15..1.0). */
  opacity: number;
  /** Buy aggressor fill/ring color (hex). */
  buyColor: string;
  /** Sell aggressor fill/ring color (hex). */
  sellColor: string;
  /** Visual rendering style of each bubble. */
  ringStyle: TradeBubbleRingStyle;
  /** Draw compact size text inside bubbles large enough to fit it. */
  showLabels: boolean;
  /** Whether inside-bubble labels display base qty or USD notional. */
  labelUnit: TradeBubbleLabelUnit;
  /** Maximum bubbles rendered simultaneously in the visible viewport (top-N by size). */
  maxVisibleBubbles: number;
}

export const DEFAULT_TRADE_BUBBLES_SETTINGS: TradeBubblesSettings = {
  filterMode: "auto_percentile",
  percentileThreshold: 85,
  minQty: 1,
  minNotional: 25_000,
  aggregateWindowMs: 250,
  minRadiusPx: 6,
  maxRadiusPx: 26,
  opacity: 0.78,
  buyColor: "#26a69a",
  sellColor: "#ef5350",
  ringStyle: "filled_ring",
  showLabels: true,
  labelUnit: "qty",
  maxVisibleBubbles: 120,
};

export const TRADE_BUBBLES_SETTINGS_STORAGE_KEY = "allegedly.tradeBubblesSettings.v1";

export function loadTradeBubblesSettings(): TradeBubblesSettings {
  try {
    const raw = window.localStorage.getItem(TRADE_BUBBLES_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TRADE_BUBBLES_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<TradeBubblesSettings>;
    return {
      ...DEFAULT_TRADE_BUBBLES_SETTINGS,
      ...parsed,
      percentileThreshold: clampNum(parsed.percentileThreshold, 50, 99, DEFAULT_TRADE_BUBBLES_SETTINGS.percentileThreshold),
      minQty: Math.max(0, Number.isFinite(parsed.minQty) ? Number(parsed.minQty) : DEFAULT_TRADE_BUBBLES_SETTINGS.minQty),
      minNotional: Math.max(0, Number.isFinite(parsed.minNotional) ? Number(parsed.minNotional) : DEFAULT_TRADE_BUBBLES_SETTINGS.minNotional),
      aggregateWindowMs: clampNum(parsed.aggregateWindowMs, 0, 5000, DEFAULT_TRADE_BUBBLES_SETTINGS.aggregateWindowMs),
      minRadiusPx: clampNum(parsed.minRadiusPx, 3, 20, DEFAULT_TRADE_BUBBLES_SETTINGS.minRadiusPx),
      maxRadiusPx: clampNum(parsed.maxRadiusPx, 10, 56, DEFAULT_TRADE_BUBBLES_SETTINGS.maxRadiusPx),
      opacity: clampNum(parsed.opacity, 0.15, 1, DEFAULT_TRADE_BUBBLES_SETTINGS.opacity),
      maxVisibleBubbles: clampNum(parsed.maxVisibleBubbles, 10, 400, DEFAULT_TRADE_BUBBLES_SETTINGS.maxVisibleBubbles),
    };
  } catch {
    return { ...DEFAULT_TRADE_BUBBLES_SETTINGS };
  }
}

export function saveTradeBubblesSettings(settings: TradeBubblesSettings): void {
  try {
    window.localStorage.setItem(TRADE_BUBBLES_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Non-fatal in private browsing / storage quota exceeded
  }
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export interface TradeBubblePrint {
  /** Monotonic local print id. */
  id: number;
  /** Unix timestamp in milliseconds (for burst aggregation). */
  tsMs: number;
  /** Unix timestamp in whole seconds (for chart time axis). */
  tsSec: number;
  /** VWAP execution price of the burst. */
  price: number;
  /** Total aggregated base quantity. */
  qty: number;
  /** Total aggregated quote notional (`price * qty`). */
  notional: number;
  /** Aggressor side (`"buy"` = lifted offer, `"sell"` = hit bid). */
  side: "buy" | "sell";
  /** Number of individual fills merged into this burst. */
  count: number;
}

export interface RawTradeBubbleInput {
  tsMs: number;
  price: number;
  qty: number;
  side: "buy" | "sell";
}

export const MAX_STORED_BUBBLE_PRINTS = 2500;

export class TradeBubblesStore {
  private prints: TradeBubblePrint[] = [];
  private nextId = 1;
  private maxPrints: number;

  constructor(maxPrints = MAX_STORED_BUBBLE_PRINTS) {
    this.maxPrints = Math.max(64, maxPrints);
  }

  public clear(): void {
    this.prints = [];
    this.nextId = 1;
  }

  public getPrints(): readonly TradeBubblePrint[] {
    return this.prints;
  }

  public size(): number {
    return this.prints.length;
  }

  public hydrate(cached: readonly TradeBubblePrint[]): void {
    if (!cached || cached.length === 0) return;
    const valid = cached
      .filter(
        (p) =>
          p &&
          Number.isFinite(p.tsSec) &&
          p.tsSec > 0 &&
          Number.isFinite(p.price) &&
          p.price > 0 &&
          Number.isFinite(p.qty) &&
          p.qty > 0 &&
          (p.side === "buy" || p.side === "sell"),
      )
      .slice(-this.maxPrints);
    if (valid.length === 0) return;
    const existingMaxTs = this.prints.length > 0 ? this.prints[this.prints.length - 1].tsMs : 0;
    const merged = existingMaxTs > 0
      ? [...valid.filter((p) => p.tsMs < this.prints[0].tsMs), ...this.prints]
      : [...valid];
    this.prints = merged.slice(-this.maxPrints);
    let maxId = 0;
    for (const p of this.prints) {
      if (p.id > maxId) maxId = p.id;
    }
    this.nextId = maxId + 1;
  }

  /**
   * Record one or more incoming tape fills, merging consecutive same-side fills
   * that fall within `aggregateWindowMs` into a single VWAP burst.
   * Returns `true` if at least one print was added or updated.
   */
  public recordTrades(
    trades: readonly RawTradeBubbleInput[],
    aggregateWindowMs = DEFAULT_TRADE_BUBBLES_SETTINGS.aggregateWindowMs,
  ): boolean {
    let changed = false;
    const winMs = Math.max(0, aggregateWindowMs);

    for (const tr of trades) {
      if (!Number.isFinite(tr.price) || tr.price <= 0 || !Number.isFinite(tr.qty) || tr.qty <= 0) {
        continue;
      }
      const tsMs = Number.isFinite(tr.tsMs) && tr.tsMs > 0 ? tr.tsMs : Date.now();
      const notional = tr.price * tr.qty;
      const last = this.prints.length > 0 ? this.prints[this.prints.length - 1] : null;

      if (
        last &&
        winMs > 0 &&
        last.side === tr.side &&
        tsMs >= last.tsMs &&
        tsMs - last.tsMs <= winMs
      ) {
        const nextQty = last.qty + tr.qty;
        const nextNotional = last.notional + notional;
        last.price = nextNotional / nextQty;
        last.qty = nextQty;
        last.notional = nextNotional;
        last.count += 1;
        changed = true;
      } else {
        this.prints.push({
          id: this.nextId++,
          tsMs,
          tsSec: Math.floor(tsMs / 1000),
          price: tr.price,
          qty: tr.qty,
          notional,
          side: tr.side,
          count: 1,
        });
        changed = true;
      }
    }

    if (this.prints.length > this.maxPrints) {
      this.prints.splice(0, this.prints.length - this.maxPrints);
    }
    return changed;
  }
}

export interface BubbleDrawCoordBridge {
  timeframe: string;
  barSpacing: number;
  visibleTimeRange: { from: number; to: number } | null;
  timeToX(timeSec: number): number | null;
  priceToY(price: number): number | null;
}

export interface ComputedBubble {
  print: TradeBubblePrint;
  x: number;
  y: number;
  radius: number;
  norm: number;
}

/**
 * Filter, rank, and project visible tape prints into screen-space bubbles.
 * Pure function so it is 100% deterministic and unit-testable.
 */
export function selectVisibleBubbles(
  prints: readonly TradeBubblePrint[],
  settings: TradeBubblesSettings,
  bridge: BubbleDrawCoordBridge,
): ComputedBubble[] {
  if (prints.length === 0) return [];

  const fromSec = bridge.visibleTimeRange?.from ?? -Infinity;
  const toSec = bridge.visibleTimeRange?.to ?? Infinity;
  const metricOf = (p: TradeBubblePrint) =>
    settings.filterMode === "min_notional" ? p.notional : p.qty;

  // 1. Collect prints inside visible time window (with small 1-bar padding).
  const inRange: TradeBubblePrint[] = [];
  for (let i = 0; i < prints.length; i++) {
    const p = prints[i];
    const aligned = alignTimeSecToTimeframe(p.tsSec, bridge.timeframe);
    if (aligned < fromSec || aligned > toSec) continue;
    inRange.push(p);
  }
  if (inRange.length === 0) return [];

  // 2. Determine size cutoff threshold.
  let cutoff = 0;
  if (settings.filterMode === "min_qty") {
    cutoff = settings.minQty;
  } else if (settings.filterMode === "min_notional") {
    cutoff = settings.minNotional;
  } else {
    // auto_percentile over the visible window (or full store if visible window is tiny)
    const sample = inRange.length >= 12 ? inRange : prints;
    const sortedVals = sample.map((p) => p.qty).sort((a, b) => a - b);
    const pct = Math.max(0.5, Math.min(0.99, settings.percentileThreshold / 100));
    const idx = Math.min(sortedVals.length - 1, Math.floor(pct * (sortedVals.length - 1)));
    cutoff = sortedVals[idx] ?? 0;
  }

  // 3. Filter passing prints.
  let passing = inRange.filter((p) => metricOf(p) >= cutoff);
  if (passing.length === 0) return [];

  // 4. Cap to top-N largest visible bubbles so zoomed-out views stay crisp.
  const maxVis = Math.max(10, Math.round(settings.maxVisibleBubbles));
  if (passing.length > maxVis) {
    passing = [...passing]
      .sort((a, b) => metricOf(b) - metricOf(a))
      .slice(0, maxVis);
  }

  // 5. Compute normalization range (sqrt-scaled area from cutoff..p98/max).
  let minMetric = Infinity;
  let maxMetric = 0;
  for (const p of passing) {
    const m = metricOf(p);
    if (m < minMetric) minMetric = m;
    if (m > maxMetric) maxMetric = m;
  }
  const span = Math.max(1e-12, maxMetric - minMetric);
  const minR = Math.max(3, settings.minRadiusPx);
  const maxR = Math.max(minR + 2, settings.maxRadiusPx);

  // 6. Project to screen coordinates using exact sub-bar `tsSec` (falling back to aligned bucket)
  // so multiple sweeps inside one candle spread cleanly across time like Bookmap; sort largest last.
  passing.sort((a, b) => metricOf(a) - metricOf(b));
  const out: ComputedBubble[] = [];
  for (const p of passing) {
    const x =
      bridge.timeToX(p.tsSec) ??
      bridge.timeToX(alignTimeSecToTimeframe(p.tsSec, bridge.timeframe));
    const y = bridge.priceToY(p.price);
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const rawNorm = maxMetric > minMetric ? (metricOf(p) - minMetric) / span : 0.5;
    const norm = Math.max(0, Math.min(1, Math.sqrt(Math.max(0, rawNorm))));
    const radius = minR + norm * (maxR - minR);
    out.push({ print: p, x, y, radius, norm });
  }
  return out;
}

export function formatBubbleLabel(print: TradeBubblePrint, unit: TradeBubbleLabelUnit): string {
  const val = unit === "notional" ? print.notional : print.qty;
  const prefix = unit === "notional" ? "$" : "";
  if (val >= 1_000_000) return `${prefix}${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 10_000) return `${prefix}${(val / 1_000).toFixed(0)}K`;
  if (val >= 1_000) return `${prefix}${(val / 1_000).toFixed(1)}K`;
  if (val >= 100) return `${prefix}${val.toFixed(0)}`;
  if (val >= 10) return `${prefix}${val.toFixed(1)}`;
  if (val >= 1) return `${prefix}${val.toFixed(2)}`;
  return `${prefix}${val.toFixed(3)}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace("#", "").trim();
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  } else if (cleaned.length >= 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [38, 166, 154];
}

/**
 * Draw Large Trade Bubbles onto the chart Canvas2D overlay (in CSS pixel coordinates).
 */
export function drawTradeBubbles(
  ctx: CanvasRenderingContext2D,
  prints: readonly TradeBubblePrint[],
  settings: TradeBubblesSettings,
  bridge: BubbleDrawCoordBridge,
): number {
  const bubbles = selectVisibleBubbles(prints, settings, bridge);
  if (bubbles.length === 0) return 0;

  const [buyR, buyG, buyB] = hexToRgb(settings.buyColor);
  const [sellR, sellG, sellB] = hexToRgb(settings.sellColor);
  const alpha = Math.max(0.15, Math.min(1, settings.opacity));

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i];
    const isBuy = b.print.side === "buy";
    const r = isBuy ? buyR : sellR;
    const g = isBuy ? buyG : sellG;
    const bl = isBuy ? buyB : sellB;

    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);

    if (settings.ringStyle === "solid") {
      ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${(alpha * 0.85).toFixed(3)})`;
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.35).toFixed(3)})`;
      ctx.stroke();
    } else if (settings.ringStyle === "hollow_ring") {
      ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${(alpha * 0.1).toFixed(3)})`;
      ctx.fill();
      ctx.lineWidth = b.norm >= 0.75 ? 2.2 : 1.6;
      ctx.strokeStyle = `rgba(${r}, ${g}, ${bl}, ${Math.min(1, alpha + 0.12).toFixed(3)})`;
      ctx.stroke();
    } else {
      // filled_ring (Bookmap-style translucent core + bright rim)
      const fillAlpha = alpha * (0.28 + b.norm * 0.22);
      ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${fillAlpha.toFixed(3)})`;
      ctx.fill();
      ctx.lineWidth = b.norm >= 0.75 ? 2.0 : 1.4;
      ctx.strokeStyle = `rgba(${r}, ${g}, ${bl}, ${Math.min(1, alpha + 0.15).toFixed(3)})`;
      ctx.stroke();
    }

    // Subtle outer halo on top-decile whale prints
    if (b.norm >= 0.82 && b.radius >= 14) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius + 2.5, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${r}, ${g}, ${bl}, ${(alpha * 0.35).toFixed(3)})`;
      ctx.stroke();
    }

    // Compact label inside sufficiently large bubbles
    if (settings.showLabels && b.radius >= 12) {
      const label = formatBubbleLabel(b.print, settings.labelUnit);
      const fontSize = Math.max(9, Math.min(12, Math.round(b.radius * 0.62)));
      ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = `rgba(248, 250, 252, ${Math.min(1, alpha + 0.18).toFixed(3)})`;
      ctx.fillText(label, b.x, b.y + 0.5);
    }
  }

  ctx.restore();
  return bubbles.length;
}

// ---------------------------------------------------------------------------
// IndexedDB persistence (`allegedly-trade-bubbles-v1`) per source:symbol
// ---------------------------------------------------------------------------

const BUBBLES_DB_NAME = "allegedly-trade-bubbles-v1";
const BUBBLES_STORE_NAME = "prints";
const BUBBLES_DB_VERSION = 1;

let bubblesDbPromise: Promise<IDBDatabase | null> | null = null;

function openBubblesDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (bubblesDbPromise) return bubblesDbPromise;
  bubblesDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(BUBBLES_DB_NAME, BUBBLES_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BUBBLES_STORE_NAME)) {
          db.createObjectStore(BUBBLES_STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return bubblesDbPromise;
}

export async function readCachedTradeBubbles(
  source: string,
  symbol: string,
): Promise<TradeBubblePrint[]> {
  const db = await openBubblesDb();
  if (!db) return [];
  const key = `${source}:${symbol}`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BUBBLES_STORE_NAME, "readonly");
      const req = tx.objectStore(BUBBLES_STORE_NAME).get(key);
      req.onsuccess = () => {
        const rec = req.result as { prints?: TradeBubblePrint[] } | undefined;
        resolve(Array.isArray(rec?.prints) ? rec.prints : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function writeCachedTradeBubbles(
  source: string,
  symbol: string,
  prints: readonly TradeBubblePrint[],
): Promise<void> {
  const db = await openBubblesDb();
  if (!db) return;
  const key = `${source}:${symbol}`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BUBBLES_STORE_NAME, "readwrite");
      tx.objectStore(BUBBLES_STORE_NAME).put({
        key,
        updatedAtMs: Date.now(),
        prints: prints.slice(-MAX_STORED_BUBBLE_PRINTS),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearCachedTradeBubbles(source: string, symbol: string): Promise<void> {
  const db = await openBubblesDb();
  if (!db) return;
  const key = `${source}:${symbol}`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BUBBLES_STORE_NAME, "readwrite");
      tx.objectStore(BUBBLES_STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
