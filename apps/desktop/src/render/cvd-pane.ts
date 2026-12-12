/**
 * Dedicated CVD & Volume Delta Lower Strip Renderer:
 *
 * Plots per-bar Volume Delta histogram (emerald buy / coral sell) overlaid with
 * a crisp Cumulative Volume Delta (CVD) cyan line and live numeric readout.
 */

import type { CoordinateBridge } from "./webgl2-orderflow-overlay";
import type { TradeFootprints } from "./trade-footprints";
import { formatCompactDelta } from "./footprint-pro";

export function drawCvdPaneOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  footprints: TradeFootprints,
  bridge: CoordinateBridge,
): void {
  const visible = bridge.visibleTimeRange;
  if (!visible || typeof visible.from !== "number" || typeof visible.to !== "number") return;
  if (height < 220) return;

  const bars = footprints.getBarsSorted();
  if (bars.length === 0) return;

  const paneH = 74;
  const paneY = height - paneH;
  const midY = paneY + paneH * 0.56;

  // Build visible delta & running CVD series
  let runningCvd = 0;
  const series: { time: number; delta: number; cvd: number }[] = [];
  for (const b of bars) {
    const d = Number(b.deltaE9) / 1e9;
    runningCvd += d;
    if (b.time >= visible.from && b.time <= visible.to) {
      series.push({ time: b.time, delta: d, cvd: runningCvd });
    }
  }
  if (series.length === 0) return;

  const maxAbsDelta = Math.max(...series.map((s) => Math.abs(s.delta)), 1e-6);
  const minCvd = Math.min(...series.map((s) => s.cvd));
  const maxCvd = Math.max(...series.map((s) => s.cvd));
  const cvdRange = Math.max(1e-6, maxCvd - minCvd);

  ctx.save();
  ctx.fillStyle = "rgba(13, 16, 22, 0.86)";
  ctx.fillRect(0, paneY, width, paneH);
  ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
  ctx.fillRect(0, paneY, width, 1);
  ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
  ctx.fillRect(0, midY, width, 1);

  const colW = Math.max(2, Math.min(18, bridge.barSpacing * 0.55));
  const halfH = paneH * 0.34;

  // 1. Per-bar Volume Delta histogram
  for (const s of series) {
    const x = bridge.timeToX(s.time);
    if (x === null) continue;
    const h = Math.max(1.5, (Math.abs(s.delta) / maxAbsDelta) * halfH);
    ctx.fillStyle = s.delta >= 0 ? "rgba(38, 166, 154, 0.55)" : "rgba(239, 83, 80, 0.55)";
    if (s.delta >= 0) ctx.fillRect(x - colW / 2, midY - h, colW, h);
    else ctx.fillRect(x - colW / 2, midY, colW, h);
  }

  // 2. Smooth Cumulative Volume Delta (CVD) cyan line
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  let started = false;
  for (const s of series) {
    const x = bridge.timeToX(s.time);
    if (x === null) continue;
    const norm = (s.cvd - minCvd) / cvdRange;
    const y = paneY + paneH - 8 - norm * (paneH - 24);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();

  // 3. Header readout
  const last = series[series.length - 1];
  ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("CVD & Delta", 8, paneY + 4);
  ctx.fillStyle = "#38bdf8";
  ctx.fillText(`CVD ${formatCompactDelta(last.cvd, true)}`, 86, paneY + 4);
  ctx.fillStyle = last.delta >= 0 ? "#34d399" : "#f87171";
  ctx.fillText(`Δ ${formatCompactDelta(last.delta, true)}`, 168, paneY + 4);

  ctx.restore();
}
