/**
 * Session Volume Profile (SVP) Renderer (OpenMarket / TradingView style):
 *
 * Groups candles by UTC trading day (session) and draws a sideways volume histogram
 * inside each session with:
 * - Value Area (70%) highlighted bars + muted outside-VA bars
 * - Session POC line (gold/amber) + Naked POC extension until tested
 * - Session VAH & VAL dashed reference lines
 */

import type { CoordinateBridge } from "./webgl2-orderflow-overlay";

export interface SvpCandleInput {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

const DAY_SEC = 86_400;
const BINS_PER_SESSION = 32;

interface SessionProfileData {
  dayStart: number;
  firstBarTime: number;
  lastBarTime: number;
  low: number;
  high: number;
  step: number;
  bins: { price: number; buyVol: number; sellVol: number; total: number }[];
  pocIdx: number;
  vahIdx: number;
  valIdx: number;
  maxBinVol: number;
}

export function buildSessionVolumeProfiles(
  candles: readonly SvpCandleInput[],
  valueAreaPct = 70,
): SessionProfileData[] {
  if (candles.length === 0) return [];
  const groups = new Map<number, SvpCandleInput[]>();
  for (const c of candles) {
    if (!Number.isFinite(c.time) || !Number.isFinite(c.high) || !Number.isFinite(c.low)) continue;
    const day = Math.floor(c.time / DAY_SEC) * DAY_SEC;
    let arr = groups.get(day);
    if (!arr) {
      arr = [];
      groups.set(day, arr);
    }
    arr.push(c);
  }

  const out: SessionProfileData[] = [];
  const sortedDays = [...groups.keys()].sort((a, b) => a - b);

  for (const dayStart of sortedDays) {
    const arr = groups.get(dayStart)!;
    let low = Infinity;
    let high = -Infinity;
    for (const c of arr) {
      if (c.low < low) low = c.low;
      if (c.high > high) high = c.high;
    }
    if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low) continue;

    const step = (high - low) / BINS_PER_SESSION;
    const bins = Array.from({ length: BINS_PER_SESSION }, (_, i) => ({
      price: low + (i + 0.5) * step,
      buyVol: 0,
      sellVol: 0,
      total: 0,
    }));

    let totalSessionVol = 0;
    for (const c of arr) {
      const vol = Math.max(0.01, c.volume ?? Math.abs(c.high - c.low) * 10);
      const isUp = c.close >= c.open;
      const i0 = Math.max(0, Math.min(BINS_PER_SESSION - 1, Math.floor((c.low - low) / step)));
      const i1 = Math.max(0, Math.min(BINS_PER_SESSION - 1, Math.floor((c.high - low) / step)));
      const span = Math.max(1, i1 - i0 + 1);
      const perBin = vol / span;
      for (let b = i0; b <= i1; b++) {
        if (isUp) bins[b].buyVol += perBin;
        else bins[b].sellVol += perBin;
        bins[b].total += perBin;
        totalSessionVol += perBin;
      }
    }

    let pocIdx = 0;
    let maxBinVol = 0;
    for (let i = 0; i < bins.length; i++) {
      if (bins[i].total > maxBinVol) {
        maxBinVol = bins[i].total;
        pocIdx = i;
      }
    }
    if (maxBinVol <= 0) continue;

    // Expand Value Area outward from POC
    const target = totalSessionVol * (valueAreaPct / 100);
    let lo = pocIdx;
    let hi = pocIdx;
    let acc = bins[pocIdx].total;
    while (acc < target && (lo > 0 || hi < bins.length - 1)) {
      const up = hi + 1 < bins.length ? bins[hi + 1].total : -1;
      const dn = lo - 1 >= 0 ? bins[lo - 1].total : -1;
      if (up >= dn && hi + 1 < bins.length) {
        hi++;
        acc += up;
      } else if (lo - 1 >= 0) {
        lo--;
        acc += dn;
      } else {
        break;
      }
    }

    out.push({
      dayStart,
      firstBarTime: arr[0].time,
      lastBarTime: arr[arr.length - 1].time,
      low,
      high,
      step,
      bins,
      pocIdx,
      vahIdx: hi,
      valIdx: lo,
      maxBinVol,
    });
  }

  return out;
}

export function drawSessionVolumeProfileOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  candles: readonly SvpCandleInput[],
  bridge: CoordinateBridge,
): void {
  const visible = bridge.visibleTimeRange;
  if (!visible || typeof visible.from !== "number" || typeof visible.to !== "number") return;
  const profiles = buildSessionVolumeProfiles(candles, 70);
  if (profiles.length === 0) return;

  ctx.save();

  for (let pIdx = 0; pIdx < profiles.length; pIdx++) {
    const prof = profiles[pIdx];
    if (prof.lastBarTime < visible.from || prof.firstBarTime > visible.to) continue;

    const x0Raw = bridge.timeToX(prof.firstBarTime);
    const x1Raw = bridge.timeToX(prof.lastBarTime);
    const x0 = x0Raw !== null ? Math.max(0, x0Raw) : 0;
    const x1 = x1Raw !== null ? Math.min(width, x1Raw + bridge.barSpacing) : width;
    const spanW = x1 - x0;
    if (spanW < 10) continue;
    const maxBarW = Math.min(140, spanW * 0.42);

    // Draw sideways histogram bars
    for (let i = 0; i < prof.bins.length; i++) {
      const bin = prof.bins[i];
      if (bin.total <= 0) continue;
      const yTop = bridge.priceToY(bin.price + prof.step * 0.5);
      const yBot = bridge.priceToY(bin.price - prof.step * 0.5);
      if (yTop === null || yBot === null) continue;
      const top = Math.min(yTop, yBot);
      const rowH = Math.max(1.5, Math.abs(yBot - yTop) - 0.8);
      if (top + rowH < 0 || top > height) continue;

      const inVa = i >= prof.valIdx && i <= prof.vahIdx;
      const totalW = (bin.total / prof.maxBinVol) * maxBarW;
      const buyW = (bin.buyVol / bin.total) * totalW;
      const sellW = totalW - buyW;

      ctx.fillStyle = inVa ? "rgba(38, 166, 154, 0.44)" : "rgba(100, 116, 139, 0.22)";
      ctx.fillRect(x0, top, buyW, rowH);
      ctx.fillStyle = inVa ? "rgba(239, 83, 80, 0.44)" : "rgba(100, 116, 139, 0.16)";
      ctx.fillRect(x0 + buyW, top, sellW, rowH);
    }

    // POC line (with naked extension until a later session tests it)
    const pocPx = prof.bins[prof.pocIdx].price;
    const yPoc = bridge.priceToY(pocPx);
    if (yPoc !== null && yPoc >= 0 && yPoc <= height) {
      let pocEndX = x1;
      if (pIdx < profiles.length - 1) {
        let tested = false;
        for (let f = pIdx + 1; f < profiles.length; f++) {
          if (profiles[f].low <= pocPx && profiles[f].high >= pocPx) {
            const fx = bridge.timeToX(profiles[f].firstBarTime);
            if (fx !== null) pocEndX = Math.min(width, fx);
            tested = true;
            break;
          }
        }
        if (!tested) pocEndX = width;
      }
      ctx.strokeStyle = "rgba(250, 204, 21, 0.85)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(yPoc) + 0.5);
      ctx.lineTo(pocEndX, Math.round(yPoc) + 0.5);
      ctx.stroke();
    }

    // VAH & VAL dashed lines
    const yVah = bridge.priceToY(prof.bins[prof.vahIdx].price);
    const yVal = bridge.priceToY(prof.bins[prof.valIdx].price);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    if (yVah !== null && yVah >= 0 && yVah <= height) {
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(yVah) + 0.5);
      ctx.lineTo(x1, Math.round(yVah) + 0.5);
      ctx.stroke();
    }
    if (yVal !== null && yVal >= 0 && yVal <= height) {
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(yVal) + 0.5);
      ctx.lineTo(x1, Math.round(yVal) + 0.5);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  ctx.restore();
}
