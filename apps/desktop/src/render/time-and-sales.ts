/**
 * Time & Sales (Live Tape) engine with VWAP sweep grouping, adaptive whale
 * detection, side/size/notional filters, and rolling 60s tape speed & pressure.
 *
 * Designed for 60 Hz Canvas2D rendering with zero React allocations per tick.
 */

import type { LiveTradeRecord } from "@allegedly/ipc-client";
import { unpackTradeFlags } from "@allegedly/ipc-client";

export type TapeFilterMode = "all" | "min_qty" | "min_notional" | "whale_only";
export type TapeSideFilter = "both" | "buy" | "sell";

export interface TimeAndSalesSettings {
  filterMode: TapeFilterMode;
  sideFilter: TapeSideFilter;
  minQty: number;
  minNotional: number;
  /** Adaptive whale percentile cutoff (70..99). */
  whalePercentile: number;
  /** Sweep grouping window in ms (0 = off). */
  groupSweepsMs: number;
  /** Display USD notional instead of base qty. */
  showNotional: boolean;
  /** Play subtle Web Audio chime on whale prints. */
  soundOnWhale: boolean;
}

export const DEFAULT_TIME_AND_SALES_SETTINGS: TimeAndSalesSettings = {
  filterMode: "all",
  sideFilter: "both",
  minQty: 0.5,
  minNotional: 10_000,
  whalePercentile: 90,
  groupSweepsMs: 150,
  showNotional: false,
  soundOnWhale: false,
};

export const TIME_AND_SALES_SETTINGS_STORAGE_KEY = "allegedly.timeAndSalesSettings.v1";

export function loadTimeAndSalesSettings(): TimeAndSalesSettings {
  try {
    const raw = window.localStorage.getItem(TIME_AND_SALES_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TIME_AND_SALES_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<TimeAndSalesSettings>;
    return {
      ...DEFAULT_TIME_AND_SALES_SETTINGS,
      ...parsed,
      whalePercentile: Math.max(
        70,
        Math.min(99, Number.isFinite(parsed.whalePercentile) ? Number(parsed.whalePercentile) : 90),
      ),
      groupSweepsMs: Math.max(
        0,
        Math.min(2000, Number.isFinite(parsed.groupSweepsMs) ? Number(parsed.groupSweepsMs) : 150),
      ),
    };
  } catch {
    return { ...DEFAULT_TIME_AND_SALES_SETTINGS };
  }
}

export function saveTimeAndSalesSettings(settings: TimeAndSalesSettings): void {
  try {
    window.localStorage.setItem(TIME_AND_SALES_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Non-fatal
  }
}

export interface TapeEntry {
  id: number;
  tsMs: number;
  price: number;
  qty: number;
  notional: number;
  side: "buy" | "sell";
  count: number;
  isSweep: boolean;
  arrivedAtMs: number;
}

export interface FilteredTapeRow {
  entry: TapeEntry;
  isWhale: boolean;
}

export interface TapeRollingStats {
  buyVol: number;
  sellVol: number;
  netDelta: number;
  buyRatio: number;
  printsPerSec: number;
  sampleCount: number;
}

export const MAX_TAPE_ENTRIES = 600;

export class TimeAndSalesStore {
  /** Stored newest-first (`entries[0]` is the latest print). */
  private entries: TapeEntry[] = [];
  private nextId = 1;
  private readonly maxEntries: number;
  private revision = 0;
  private cachedWhaleCutoff: { rev: number; pct: number; value: number } | null = null;

  constructor(maxEntries = MAX_TAPE_ENTRIES) {
    this.maxEntries = Math.max(32, maxEntries);
  }

  public clear(): void {
    this.entries = [];
    this.nextId = 1;
    this.revision++;
    this.cachedWhaleCutoff = null;
  }

  public getEntries(): readonly TapeEntry[] {
    return this.entries;
  }

  public size(): number {
    return this.entries.length;
  }

  public recordTrades(
    trades: readonly LiveTradeRecord[],
    groupSweepsMs = DEFAULT_TIME_AND_SALES_SETTINGS.groupSweepsMs,
    nowMs = Date.now(),
  ): TapeEntry[] {
    const touched: TapeEntry[] = [];
    const winMs = Math.max(0, groupSweepsMs);

    for (let i = 0; i < trades.length; i++) {
      const t = trades[i];
      const price = Number(t.priceE9) / 1e9;
      const qty = Number(t.qtyE9) / 1e9;
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) continue;

      const { side: rawSide } = unpackTradeFlags(t.flags);
      const side: "buy" | "sell" = rawSide === 2 ? "sell" : "buy";
      const rawTsMs = t.tsNs > 0n ? Number(t.tsNs / 1_000_000n) : nowMs;
      const tsMs = Number.isFinite(rawTsMs) && rawTsMs > 0 ? rawTsMs : nowMs;
      const notional = price * qty;

      const head = this.entries[0];
      if (
        head &&
        winMs > 0 &&
        head.side === side &&
        tsMs >= head.tsMs &&
        tsMs - head.tsMs <= winMs
      ) {
        const nextQty = head.qty + qty;
        const nextNotional = head.notional + notional;
        head.price = nextNotional / nextQty;
        head.qty = nextQty;
        head.notional = nextNotional;
        head.count += 1;
        head.isSweep = head.count >= 2;
        head.arrivedAtMs = nowMs;
        touched.push(head);
      } else {
        const entry: TapeEntry = {
          id: this.nextId++,
          tsMs,
          price,
          qty,
          notional,
          side,
          count: 1,
          isSweep: false,
          arrivedAtMs: nowMs,
        };
        this.entries.unshift(entry);
        touched.push(entry);
      }
    }

    if (this.entries.length > this.maxEntries) {
      this.entries.length = this.maxEntries;
    }
    if (touched.length > 0) {
      this.revision++;
      this.cachedWhaleCutoff = null;
    }
    return touched;
  }

  public getWhaleCutoffQty(percentile = 90): number {
    if (this.entries.length < 6) return Infinity;
    if (
      this.cachedWhaleCutoff &&
      this.cachedWhaleCutoff.rev === this.revision &&
      this.cachedWhaleCutoff.pct === percentile
    ) {
      return this.cachedWhaleCutoff.value;
    }
    const qtys = this.entries.map((e) => e.qty).sort((a, b) => a - b);
    const pct = Math.max(0.7, Math.min(0.99, percentile / 100));
    const idx = Math.min(qtys.length - 1, Math.floor(pct * (qtys.length - 1)));
    const value = qtys[idx] ?? Infinity;
    this.cachedWhaleCutoff = { rev: this.revision, pct: percentile, value };
    return value;
  }

  public getFilteredRows(settings: TimeAndSalesSettings, maxRows = 120): FilteredTapeRow[] {
    const whaleCutoff = this.getWhaleCutoffQty(settings.whalePercentile);
    const out: FilteredTapeRow[] = [];

    for (let i = 0; i < this.entries.length && out.length < maxRows; i++) {
      const e = this.entries[i];
      if (settings.sideFilter !== "both" && e.side !== settings.sideFilter) continue;
      const isWhale = e.qty >= whaleCutoff;
      if (settings.filterMode === "whale_only" && !isWhale) continue;
      if (settings.filterMode === "min_qty" && e.qty < settings.minQty) continue;
      if (settings.filterMode === "min_notional" && e.notional < settings.minNotional) continue;
      out.push({ entry: e, isWhale });
    }
    return out;
  }

  public getRollingStats(nowMs = Date.now(), windowMs = 60_000): TapeRollingStats {
    const cutoff = nowMs - Math.max(1000, windowMs);
    let buyVol = 0;
    let sellVol = 0;
    let count = 0;
    let oldestTs = nowMs;

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.tsMs < cutoff) break;
      if (e.side === "buy") buyVol += e.qty;
      else sellVol += e.qty;
      count += e.count;
      if (e.tsMs < oldestTs) oldestTs = e.tsMs;
    }

    const total = buyVol + sellVol;
    const elapsedSec = Math.max(1, (nowMs - oldestTs) / 1000);
    return {
      buyVol,
      sellVol,
      netDelta: buyVol - sellVol,
      buyRatio: total > 0 ? buyVol / total : 0.5,
      printsPerSec: count / Math.min(windowMs / 1000, elapsedSec),
      sampleCount: count,
    };
  }
}

export function formatTapeTime(tsMs: number): string {
  const d = new Date(tsMs);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function formatTapeSize(val: number, isUsd: boolean): string {
  const p = isUsd ? "$" : "";
  if (!Number.isFinite(val) || val <= 0) return `${p}0`;
  if (val >= 1_000_000) return `${p}${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 10_000) return `${p}${(val / 1_000).toFixed(0)}K`;
  if (val >= 1_000) return `${p}${(val / 1_000).toFixed(1)}K`;
  if (val >= 100) return `${p}${val.toFixed(0)}`;
  if (val >= 10) return `${p}${val.toFixed(1)}`;
  if (val >= 1) return `${p}${val.toFixed(2)}`;
  return `${p}${val.toFixed(3)}`;
}

/** Play a subtle non-intrusive Web Audio tone when a whale print hits the tape. */
export function playWhaleTapeChime(side: "buy" | "sell"): void {
  try {
    const AudioCtx =
      typeof window !== "undefined"
        ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = side === "buy" ? 740 : 440;
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    osc.onended = () => {
      void ctx.close();
    };
  } catch {
    // Non-fatal in headless / autoplay-blocked environments
  }
}
