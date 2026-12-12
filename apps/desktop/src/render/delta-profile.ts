/**
 * Delta Profile Renderer (Visible-Range / Session Net Delta by Price Level).
 *
 * Aggregates aggressive buy volume minus aggressive sell volume at each price bucket
 * across the visible chart range. Uses real tick-level prints from TradeFootprints
 * whenever available (including 24/7 avalon-node `/api/trades` hydration) and falls
 * back smoothly to candle OHLCV delta estimation for older bars without tick prints.
 */

import type { TradeFootprints } from "./trade-footprints";

export type DeltaProfileAnchorMode = "session" | "visible";

export interface DeltaProfileSettings {
  anchorMode: DeltaProfileAnchorMode;
  rows: number;
  widthPct: number;
  opacity: number;
  posColor: string;
  negColor: string;
  showValues: boolean;
  showNetDeltaBadge: boolean;
}

export const DEFAULT_DELTA_PROFILE_SETTINGS: DeltaProfileSettings = {
  anchorMode: "session",
  rows: 48,
  widthPct: 9,
  opacity: 0.65,
  posColor: "#089981",
  negColor: "#f23645",
  showValues: true,
  showNetDeltaBadge: true,
};

const DELTA_PROFILE_SETTINGS_KEY = "avalon.deltaProfileSettings.v1";

export function loadDeltaProfileSettings(): DeltaProfileSettings {
  try {
    const raw = localStorage.getItem(DELTA_PROFILE_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DeltaProfileSettings>;
      return {
        ...DEFAULT_DELTA_PROFILE_SETTINGS,
        ...parsed,
        anchorMode: parsed.anchorMode === "visible" ? "visible" : "session",
        rows: Math.max(16, Math.min(96, Number(parsed.rows) || DEFAULT_DELTA_PROFILE_SETTINGS.rows)),
        widthPct: Math.max(5, Math.min(24, Number(parsed.widthPct) || DEFAULT_DELTA_PROFILE_SETTINGS.widthPct)),
        opacity: Math.max(0.15, Math.min(1, Number(parsed.opacity) || DEFAULT_DELTA_PROFILE_SETTINGS.opacity)),
      };
    }
  } catch {
    // ignore corrupt storage
  }
  return { ...DEFAULT_DELTA_PROFILE_SETTINGS };
}

export function saveDeltaProfileSettings(next: DeltaProfileSettings): void {
  try {
    localStorage.setItem(DELTA_PROFILE_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}

export interface DeltaProfileCandleInput {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DeltaProfileRow {
  price: number;
  buyVol: number;
  sellVol: number;
  delta: number;
}

export interface DeltaProfileBridge {
  priceToY: (price: number) => number | null;
  timeToX: (timeSec: number) => number | null;
}

export function computeDeltaProfile(
  candles: readonly DeltaProfileCandleInput[],
  footprints: TradeFootprints | null,
  tickFloat: number,
  visibleFromSec: number,
  visibleToSec: number,
  targetRows = 48,
  anchorMode: DeltaProfileAnchorMode = "session",
): {
  rows: DeltaProfileRow[];
  maxAbsDelta: number;
  totalDelta: number;
  rowStep: number;
  maxPosPrice: number | null;
  maxNegPrice: number | null;
} | null {
  if (!candles.length || !Number.isFinite(tickFloat) || tickFloat <= 0) return null;

  let anchorFrom = visibleFromSec;
  let anchorTo = visibleToSec;
  if (anchorMode === "session") {
    const latestTime = candles[candles.length - 1].time;
    const sessionStartSec = Math.floor(latestTime / 86_400) * 86_400;
    let inSessionCount = 0;
    for (let i = candles.length - 1; i >= 0; i--) {
      if (candles[i].time >= sessionStartSec) inSessionCount++;
      else break;
    }
    if (inSessionCount >= 2) {
      anchorFrom = sessionStartSec;
      anchorTo = latestTime;
    }
  }

  let lo = Infinity;
  let hi = -Infinity;
  const sessionCandles: DeltaProfileCandleInput[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (c.time < anchorFrom || c.time > anchorTo) continue;
    if (!Number.isFinite(c.low) || !Number.isFinite(c.high) || c.low <= 0 || c.high <= 0) continue;
    sessionCandles.push(c);
    if (c.low < lo) lo = c.low;
    if (c.high > hi) hi = c.high;
  }

  if (sessionCandles.length === 0 || !Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
    return null;
  }

  const rawStep = (hi - lo) / Math.max(12, Math.min(80, targetRows));
  const rowStep = Math.max(tickFloat, Math.ceil(rawStep / tickFloat) * tickFloat);
  const buckets = new Map<number, { buy: number; sell: number }>();

  const addToBucket = (price: number, buy: number, sell: number) => {
    const bPx = Math.round(price / rowStep) * rowStep;
    const prev = buckets.get(bPx);
    if (prev) {
      prev.buy += buy;
      prev.sell += sell;
    } else {
      buckets.set(bPx, { buy, sell });
    }
  };

  // Prefer real tick-level footprint bars where available
  const coveredBarTimes = new Set<number>();
  if (footprints) {
    const fpBars = footprints.getBarsSorted();
    for (let i = 0; i < fpBars.length; i++) {
      const bar = fpBars[i];
      if (bar.time < anchorFrom || bar.time > anchorTo) continue;
      if (bar.cells.size === 0) continue;
      coveredBarTimes.add(bar.time);
      for (const lv of bar.cells.values()) {
        const px = Number(lv.priceTick) * tickFloat;
        if (px >= lo - rowStep && px <= hi + rowStep) {
          addToBucket(px, Number(lv.askVolE9) / 1e9, Number(lv.bidVolE9) / 1e9);
        }
      }
    }
  }

  // Fallback candle-based delta distribution for session bars without tick prints
  for (let i = 0; i < sessionCandles.length; i++) {
    const c = sessionCandles[i];
    if (coveredBarTimes.has(c.time)) continue;
    const vol = Number.isFinite(c.volume) && c.volume > 0 ? c.volume : Math.abs(c.close - c.open) + tickFloat;
    const isUp = c.close >= c.open;
    const range = Math.max(rowStep, c.high - c.low);
    const closePos = Math.max(0, Math.min(1, (c.close - c.low) / range));
    const buyFrac = Math.max(0.15, Math.min(0.85, 0.28 + closePos * 0.44 + (isUp ? 0.08 : -0.08)));
    const buyVol = vol * buyFrac;
    const sellVol = Math.max(0, vol - buyVol);

    const startRow = Math.floor(c.low / rowStep) * rowStep;
    const endRow = Math.ceil(c.high / rowStep) * rowStep;
    const steps = Math.max(1, Math.min(60, Math.round((endRow - startRow) / rowStep) + 1));
    const perRowBuy = buyVol / steps;
    const perRowSell = sellVol / steps;
    for (let s = 0; s < steps; s++) {
      addToBucket(startRow + s * rowStep, perRowBuy, perRowSell);
    }
  }

  const rows: DeltaProfileRow[] = [];
  let maxAbsDelta = 0;
  let totalDelta = 0;
  let maxPos = 0;
  let maxNeg = 0;
  let maxPosPrice: number | null = null;
  let maxNegPrice: number | null = null;

  for (const [price, { buy, sell }] of buckets.entries()) {
    const delta = buy - sell;
    const absD = Math.abs(delta);
    if (absD > maxAbsDelta) maxAbsDelta = absD;
    totalDelta += delta;
    if (delta > maxPos) {
      maxPos = delta;
      maxPosPrice = price;
    }
    if (delta < maxNeg) {
      maxNeg = delta;
      maxNegPrice = price;
    }
    rows.push({ price, buyVol: buy, sellVol: sell, delta });
  }

  if (rows.length === 0 || maxAbsDelta <= 0) return null;
  rows.sort((a, b) => a.price - b.price);

  return { rows, maxAbsDelta, totalDelta, rowStep, maxPosPrice, maxNegPrice };
}

function fmtDelta(v: number): string {
  const sign = v >= 0 ? "+" : "-";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  if (abs >= 10) return `${sign}${abs.toFixed(1)}`;
  return `${sign}${abs.toFixed(2)}`;
}

function hexToRgbaAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return hex;
}

export function drawDeltaProfile(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bridge: DeltaProfileBridge,
  candles: readonly DeltaProfileCandleInput[],
  footprints: TradeFootprints | null,
  tickFloat: number,
  visibleFromSec: number,
  visibleToSec: number,
  settings: DeltaProfileSettings = DEFAULT_DELTA_PROFILE_SETTINGS,
): void {
  const computed = computeDeltaProfile(
    candles,
    footprints,
    tickFloat,
    visibleFromSec,
    visibleToSec,
    settings.rows,
    settings.anchorMode,
  );
  if (!computed) return;

  const { rows, maxAbsDelta, totalDelta, rowStep, maxPosPrice, maxNegPrice } = computed;
  const maxHalfW = Math.min(140, Math.max(32, width * (settings.widthPct / 100)));
  const centerX = width - maxHalfW - 10;

  ctx.save();

  // Subtle zero-delta vertical centerline
  ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(Math.round(centerX) + 0.5, 28);
  ctx.lineTo(Math.round(centerX) + 0.5, height - 8);
  ctx.stroke();

  const baseAlpha = Math.max(0.15, Math.min(1, settings.opacity));
  const peakAlpha = Math.min(1, baseAlpha + 0.25);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const y = bridge.priceToY(r.price);
    if (y === null || y < -12 || y > height + 12) continue;
    const yNext = bridge.priceToY(r.price + rowStep);
    const barH =
      yNext !== null && Number.isFinite(yNext)
        ? Math.max(2, Math.min(18, Math.abs(y - yNext) - 1))
        : 5;

    const norm = Math.min(1, Math.abs(r.delta) / maxAbsDelta);
    const barW = Math.max(1.5, norm * maxHalfW);
    const isPos = r.delta >= 0;
    const isPeak = (isPos && r.price === maxPosPrice) || (!isPos && r.price === maxNegPrice);

    const x0 = isPos ? centerX + 1 : centerX - barW;
    const baseHex = isPos ? settings.posColor : settings.negColor;
    ctx.fillStyle = hexToRgbaAlpha(baseHex, isPeak ? peakAlpha : baseAlpha);
    ctx.fillRect(x0, y - barH / 2, barW, barH);

    if (isPeak) {
      ctx.strokeStyle = baseHex;
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, y - barH / 2 + 0.5, Math.max(1, barW - 1), Math.max(1, barH - 1));
    }

    if (settings.showValues && barH >= 10 && norm >= 0.45 && barW >= 32) {
      ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      ctx.textBaseline = "middle";
      ctx.textAlign = isPos ? "left" : "right";
      ctx.fillText(fmtDelta(r.delta), isPos ? x0 + 3 : centerX - 3, y);
    }
  }

  // Compact Net Delta summary pill above centerline
  if (settings.showNetDeltaBadge) {
    const prefix = settings.anchorMode === "session" ? "Session Δ" : "Visible Δ";
    const badgeTxt = `${prefix} ${fmtDelta(totalDelta)}`;
    ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    const tw = ctx.measureText(badgeTxt).width + 12;
    const bx = Math.max(8, Math.min(width - tw - 6, centerX - tw / 2));
    const by = 6;
    const badgeHex = totalDelta >= 0 ? settings.posColor : settings.negColor;
    ctx.fillStyle = hexToRgbaAlpha(badgeHex, 0.24);
    ctx.strokeStyle = hexToRgbaAlpha(badgeHex, 0.65);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, 18, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = badgeHex;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeTxt, bx + tw / 2, by + 9.5);
  }

  ctx.restore();
}
