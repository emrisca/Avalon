import type { CoordinateBridge } from "./webgl2-orderflow-overlay";

export type HeatmapPaletteId = "thermal" | "inferno" | "cyan_amber" | "monochrome";
export type HeatmapRenderStyle = "volumetric" | "classic";
export type HeatmapDenomination = "coin" | "usd";
export type HeatmapDisplayMode = "heatmap" | "profile" | "both";

export interface HeatmapSettings {
  palette: HeatmapPaletteId;
  opacity: number;
  contrastGamma: number;
  minSizeCutoffPct: number;
  bucketTicks: number;
  showCurrentDepthBars: boolean;
  extendLatestToRight: boolean;
  /** OpenMarket heatmap style: volumetric (size-scaled beads) or classic (even tiles). */
  style?: HeatmapRenderStyle;
  /** Denomination unit for order sizes: coin/contracts or USD notional. */
  denomination?: HeatmapDenomination;
  /** Display mode: heatmap over time, right-edge depth profile, or both. */
  displayMode?: HeatmapDisplayMode;
  /** Print exact resting order size on large heatmap bands when there is room. */
  showValues?: boolean;
}

export const DEFAULT_HEATMAP_SETTINGS: HeatmapSettings = {
  palette: "thermal",
  opacity: 0.72,
  contrastGamma: 0.75,
  minSizeCutoffPct: 8,
  bucketTicks: 0,
  showCurrentDepthBars: true,
  extendLatestToRight: true,
  style: "volumetric",
  denomination: "coin",
  displayMode: "both",
  showValues: false,
};

const SETTINGS_STORAGE_KEY = "avalon.heatmap_settings.v1";

export function loadHeatmapSettings(): HeatmapSettings {
  if (typeof window === "undefined" || !window.localStorage) return { ...DEFAULT_HEATMAP_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_HEATMAP_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<HeatmapSettings>;
    return {
      ...DEFAULT_HEATMAP_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_HEATMAP_SETTINGS };
  }
}

export function saveHeatmapSettings(settings: HeatmapSettings): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export interface HeatmapLevel {
  price: number;
  size: number;
  side: "bid" | "ask";
}

export interface HeatmapColumn {
  timeSec: number;
  bids: [number, number][];
  asks: [number, number][];
}

export const MAX_HEATMAP_COLUMNS = 360;
const MAX_LEVELS_PER_SIDE = 64;

type RGB = [number, number, number];

const PALETTE_STOPS: Record<Exclude<HeatmapPaletteId, "cyan_amber">, readonly [number, RGB][]> = {
  thermal: [
    [0.0, [13, 27, 62]],
    [0.25, [15, 118, 138]],
    [0.52, [45, 212, 191]],
    [0.76, [245, 158, 11]],
    [0.92, [253, 224, 71]],
    [1.0, [255, 251, 235]],
  ],
  inferno: [
    [0.0, [20, 11, 52]],
    [0.3, [120, 28, 109]],
    [0.58, [215, 75, 62]],
    [0.82, [251, 159, 58]],
    [1.0, [252, 255, 164]],
  ],
  monochrome: [
    [0.0, [30, 36, 48]],
    [0.4, [82, 92, 112]],
    [0.75, [186, 194, 210]],
    [1.0, [248, 250, 252]],
  ],
};

function interpolateStops(stops: readonly [number, RGB][], t: number): RGB {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (clamped >= t0 && clamped <= t1) {
      const f = t1 === t0 ? 0 : (clamped - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

export function sampleHeatmapColor(
  palette: HeatmapPaletteId,
  intensity: number,
  side: "bid" | "ask",
  maxOpacity: number,
): string {
  const t = Math.max(0, Math.min(1, intensity));
  const alpha = Math.max(0.06, Math.min(1, (0.14 + 0.86 * t) * maxOpacity));
  if (palette === "cyan_amber") {
    const bidStops: readonly [number, RGB][] = [
      [0.0, [10, 58, 66]],
      [0.5, [16, 185, 129]],
      [1.0, [110, 231, 183]],
    ];
    const askStops: readonly [number, RGB][] = [
      [0.0, [68, 24, 28]],
      [0.5, [245, 101, 101]],
      [1.0, [253, 186, 116]],
    ];
    const [r, g, b] = interpolateStops(side === "bid" ? bidStops : askStops, t);
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
  }
  const [r, g, b] = interpolateStops(PALETTE_STOPS[palette], t);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

export function getPalettePreviewGradient(palette: HeatmapPaletteId): string {
  if (palette === "cyan_amber") {
    return "linear-gradient(90deg, #0a3a42 0%, #10b981 45%, #f56565 55%, #fdba74 100%)";
  }
  const stops = PALETTE_STOPS[palette]
    .map(([pos, [r, g, b]]) => `rgb(${r},${g},${b}) ${Math.round(pos * 100)}%`)
    .join(", ");
  return `linear-gradient(90deg, ${stops})`;
}

/**
 * Rolling ring buffer of timestamped L2 order book snapshots for Bookmap-style
 * liquidity heatmap rendering.
 */
export class OrderbookHeatmapStore {
  private columns: HeatmapColumn[] = [];
  private maxColumns: number;

  constructor(maxColumns = MAX_HEATMAP_COLUMNS) {
    this.maxColumns = maxColumns;
  }

  public clear(): void {
    this.columns = [];
  }

  public getColumns(): readonly HeatmapColumn[] {
    return this.columns;
  }

  public hydrate(cols: readonly HeatmapColumn[]): void {
    if (!Array.isArray(cols) || cols.length === 0) return;
    const merged = new Map<number, HeatmapColumn>();
    for (const c of cols) {
      if (Number.isFinite(c.timeSec) && c.timeSec > 0) {
        merged.set(c.timeSec, c);
      }
    }
    for (const c of this.columns) {
      merged.set(c.timeSec, c);
    }
    const sorted = Array.from(merged.values()).sort((a, b) => a.timeSec - b.timeSec);
    this.columns =
      sorted.length > this.maxColumns ? sorted.slice(sorted.length - this.maxColumns) : sorted;
  }

  /**
   * Records an L2 snapshot. Snapshots within `minStepSec` of the latest column
   * update the latest column in place; newer timestamps append a new column.
   */
  public recordSnapshot(
    timeSec: number,
    levels: readonly HeatmapLevel[],
    minStepSec = 2,
  ): boolean {
    if (!Number.isFinite(timeSec) || timeSec <= 0 || levels.length === 0) return false;
    const bids: [number, number][] = [];
    const asks: [number, number][] = [];
    for (const lv of levels) {
      if (!Number.isFinite(lv.price) || lv.price <= 0 || !Number.isFinite(lv.size) || lv.size <= 0) {
        continue;
      }
      if (lv.side === "bid") {
        bids.push([lv.price, lv.size]);
      } else {
        asks.push([lv.price, lv.size]);
      }
    }
    if (bids.length === 0 && asks.length === 0) return false;

    bids.sort((a, b) => b[0] - a[0]);
    asks.sort((a, b) => a[0] - b[0]);
    if (bids.length > MAX_LEVELS_PER_SIDE) bids.length = MAX_LEVELS_PER_SIDE;
    if (asks.length > MAX_LEVELS_PER_SIDE) asks.length = MAX_LEVELS_PER_SIDE;

    const bucketedTime =
      minStepSec > 1 ? Math.floor(timeSec / minStepSec) * minStepSec : Math.floor(timeSec);

    const last = this.columns[this.columns.length - 1];
    if (last && bucketedTime <= last.timeSec) {
      last.bids = bids;
      last.asks = asks;
      return true;
    }

    this.columns.push({ timeSec: bucketedTime, bids, asks });
    if (this.columns.length > this.maxColumns) {
      this.columns.splice(0, this.columns.length - this.maxColumns);
    }
    return true;
  }
}

/* ── IndexedDB Persistence for Recorded Heatmap Snapshots ────────────────── */

const HEATMAP_DB_NAME = "avalon-heatmap-v1";
const HEATMAP_STORE_NAME = "snapshots";
const HEATMAP_DB_VERSION = 1;
const MAX_HEATMAP_KEYS = 20;

interface HeatmapCacheRecord {
  key: string;
  updatedAtMs: number;
  columns: HeatmapColumn[];
}

let heatmapDbPromise: Promise<IDBDatabase | null> | null = null;

function openHeatmapDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (heatmapDbPromise) return heatmapDbPromise;
  heatmapDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(HEATMAP_DB_NAME, HEATMAP_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HEATMAP_STORE_NAME)) {
          db.createObjectStore(HEATMAP_STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return heatmapDbPromise;
}

export async function readCachedHeatmap(source: string, symbol: string): Promise<HeatmapColumn[]> {
  const db = await openHeatmapDb();
  if (!db) return [];
  const key = `${source}:${symbol}`;
  return new Promise<HeatmapColumn[]>((resolve) => {
    try {
      const tx = db.transaction(HEATMAP_STORE_NAME, "readonly");
      const req = tx.objectStore(HEATMAP_STORE_NAME).get(key);
      req.onsuccess = () => {
        const rec = req.result as HeatmapCacheRecord | undefined;
        resolve(Array.isArray(rec?.columns) ? rec.columns : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function writeCachedHeatmap(
  source: string,
  symbol: string,
  columns: readonly HeatmapColumn[],
): Promise<void> {
  if (columns.length === 0) return;
  const db = await openHeatmapDb();
  if (!db) return;
  const key = `${source}:${symbol}`;
  const rec: HeatmapCacheRecord = {
    key,
    updatedAtMs: Date.now(),
    columns:
      columns.length > MAX_HEATMAP_COLUMNS
        ? columns.slice(columns.length - MAX_HEATMAP_COLUMNS)
        : [...columns],
  };
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(HEATMAP_STORE_NAME, "readwrite");
      const store = tx.objectStore(HEATMAP_STORE_NAME);
      store.put(rec);
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const all = (allReq.result as HeatmapCacheRecord[]) ?? [];
        if (all.length > MAX_HEATMAP_KEYS) {
          all.sort((a, b) => a.updatedAtMs - b.updatedAtMs);
          for (let i = 0; i < all.length - MAX_HEATMAP_KEYS; i++) {
            if (all[i].key !== key) store.delete(all[i].key);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/* ── Canvas Renderer (Runs Behind Candles at zOrder: "bottom") ───────────── */

export function drawOrderbookHeatmap(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  store: OrderbookHeatmapStore,
  bridge: CoordinateBridge,
  settings: HeatmapSettings,
  tickSizeFloat: number,
  barStepSec: number,
): void {
  const columns = store.getColumns();
  if (columns.length === 0 || width <= 0 || height <= 0) return;

  const safeTick = Number.isFinite(tickSizeFloat) && tickSizeFloat > 0 ? tickSizeFloat : 0.5;
  const bucketPriceStep =
    settings.bucketTicks > 0 ? settings.bucketTicks * safeTick : safeTick;

  // Map columns to screen X coordinates
  const positioned: { col: HeatmapColumn; x: number }[] = [];
  for (const col of columns) {
    const x = bridge.timeToX(col.timeSec);
    if (x === null || !Number.isFinite(x)) continue;
    positioned.push({ col, x });
  }
  if (positioned.length === 0) return;

  const denom: HeatmapDenomination = settings.denomination ?? "coin";
  const renderStyle: HeatmapRenderStyle = settings.style ?? "volumetric";
  const displayMode: HeatmapDisplayMode =
    settings.displayMode ?? (settings.showCurrentDepthBars ? "both" : "heatmap");
  const showHeatmap = displayMode === "heatmap" || displayMode === "both";
  const showProfile = displayMode === "profile" || displayMode === "both" || settings.showCurrentDepthBars;
  const showValues = Boolean(settings.showValues);
  const valOf = (px: number, sz: number) => (denom === "usd" ? px * sz : sz);

  // Find max visible liquidity size for normalization
  let maxSize = 0;
  const visibleSlice: { col: HeatmapColumn; x0: number; x1: number }[] = [];
  const defaultColW = Math.max(4, Math.min(28, bridge.barSpacing * 0.8));

  for (let i = 0; i < positioned.length; i++) {
    const cur = positioned[i];
    const next = positioned[i + 1];
    const x0 = cur.x;
    let x1 = next
      ? Math.max(x0 + 2, next.x)
      : settings.extendLatestToRight
        ? width
        : x0 + Math.max(defaultColW, (barStepSec > 0 ? bridge.barSpacing : 8));
    if (next && next.x - x0 > bridge.barSpacing * 3) {
      x1 = x0 + Math.max(defaultColW, bridge.barSpacing);
    }
    if (x1 < 0 || x0 > width) continue;
    visibleSlice.push({ col: cur.col, x0: Math.max(0, x0), x1: Math.min(width, x1) });
    for (const [px, sz] of cur.col.bids) {
      const v = valOf(px, sz);
      if (v > maxSize) maxSize = v;
    }
    for (const [px, sz] of cur.col.asks) {
      const v = valOf(px, sz);
      if (v > maxSize) maxSize = v;
    }
  }

  if (maxSize <= 0 || visibleSlice.length === 0) return;

  const minCutoff = maxSize * (Math.max(0, Math.min(80, settings.minSizeCutoffPct)) / 100);
  const gamma = Math.max(0.3, Math.min(3.0, settings.contrastGamma));

  ctx.save();

  if (showHeatmap) {
    for (const { col, x0, x1 } of visibleSlice) {
      const colW = Math.max(1.5, x1 - x0);

      const drawSide = (levels: readonly [number, number][], side: "bid" | "ask") => {
        let aggregated: [number, number][];
        if (settings.bucketTicks > 1) {
          const map = new Map<number, number>();
          for (const [px, sz] of levels) {
            const bPx = Math.round(px / bucketPriceStep) * bucketPriceStep;
            map.set(bPx, (map.get(bPx) ?? 0) + sz);
          }
          aggregated = Array.from(map.entries());
        } else {
          aggregated = levels as [number, number][];
        }

        // Infer effective price step from the column's own level spacing so
        // pre-bucketed remote depth (e.g. $10 BTC bands) renders as solid horizontal bands
        // instead of 2px hairline dots.
        let effectiveStep = bucketPriceStep;
        if (aggregated.length >= 2) {
          let minDiff = Infinity;
          for (let k = 1; k < Math.min(aggregated.length, 12); k++) {
            const d = Math.abs(aggregated[k][0] - aggregated[k - 1][0]);
            if (d > 0 && d < minDiff) minDiff = d;
          }
          if (Number.isFinite(minDiff) && minDiff > effectiveStep) {
            effectiveStep = minDiff;
          }
        }

        for (const [px, sz] of aggregated) {
          const metric = valOf(px, sz);
          if (metric < minCutoff) continue;
          const yCenter = bridge.priceToY(px);
          if (yCenter === null || yCenter < -16 || yCenter > height + 16) continue;
          const yNext = bridge.priceToY(px + effectiveStep);
          const baseBandH =
            yNext !== null && Number.isFinite(yNext)
              ? Math.max(2, Math.min(24, Math.abs(yCenter - yNext)))
              : 4;
          const norm = Math.pow(Math.min(1, metric / maxSize), gamma);
          const bandH =
            renderStyle === "volumetric"
              ? Math.max(1.5, baseBandH * (0.35 + 0.65 * norm))
              : baseBandH;
          ctx.fillStyle = sampleHeatmapColor(settings.palette, norm, side, settings.opacity);
          ctx.fillRect(x0, yCenter - bandH / 2, colW + 0.5, bandH);

          if (showValues && colW >= 32 && bandH >= 9 && norm >= 0.45) {
            ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
            const lbl =
              metric >= 1_000_000
                ? `${denom === "usd" ? "$" : ""}${(metric / 1_000_000).toFixed(1)}M`
                : metric >= 1_000
                  ? `${denom === "usd" ? "$" : ""}${(metric / 1_000).toFixed(1)}K`
                  : `${denom === "usd" ? "$" : ""}${metric.toFixed(1)}`;
            ctx.fillText(lbl, x0 + colW / 2, yCenter);
          }
        }
      };

      drawSide(col.bids, "bid");
      drawSide(col.asks, "ask");
    }
  }

  // Optional right-edge live resting depth histogram bars
  if (showProfile) {
    const latest = columns[columns.length - 1];
    const barMaxW = Math.min(72, Math.max(28, width * 0.08));
    const drawEdgeBars = (levels: readonly [number, number][], color: string) => {
      ctx.fillStyle = color;
      for (const [px, sz] of levels) {
        const metric = valOf(px, sz);
        if (metric < minCutoff) continue;
        const y = bridge.priceToY(px);
        if (y === null || y < -8 || y > height + 8) continue;
        const bw = Math.max(2, (metric / maxSize) * barMaxW);
        ctx.fillRect(width - bw, y - 1.5, bw, 3);
      }
    };
    drawEdgeBars(latest.bids, "rgba(8, 153, 129, 0.55)");
    drawEdgeBars(latest.asks, "rgba(242, 54, 69, 0.55)");
  }

  ctx.restore();
}
