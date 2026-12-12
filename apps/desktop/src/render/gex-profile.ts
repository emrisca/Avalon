/**
 * GEX Profile & Expected Move Canvas2D Renderers (OpenMarket reference visual style).
 *
 * - Right-anchored horizontal GEX strike bars (green positive / coral-red negative)
 * - Clean horizontal lines + right-aligned soft capsules for Call Wall, Put Wall,
 *   Gamma Flip, Max Pain, and Top ★
 * - Top summary legend readout (`Net GEX · Call Wall · Put Wall · Flip · Max Pain`)
 * - Expected Move bottom strip showing per-expiry implied move % bars (`1d`, `3d`, `7d`, ...)
 */

import type { CoordinateBridge } from "./webgl2-orderflow-overlay";
import type { DeribitOptionsSnapshot } from "../data/deribit-options";

function fmtUsdCompact(v: number, signed = false): string {
  if (!Number.isFinite(v)) return "$0";
  const sign = signed && v > 0 ? "+" : v < 0 ? "-" : "";
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function drawGexProfileOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snapshot: DeribitOptionsSnapshot | null,
  bridge: CoordinateBridge,
): void {
  if (!snapshot || snapshot.strikes.length === 0 || width <= 0 || height <= 0) return;

  const spot = snapshot.spotPrice;
  const minStrike = spot * 0.65;
  const maxStrike = spot * 1.35;
  const windowStrikes = snapshot.strikes.filter(
    (s) => s.strike >= minStrike && s.strike <= maxStrike && Math.abs(s.netGexUsd) > 0,
  );
  if (windowStrikes.length === 0) return;

  const maxAbs = Math.max(...windowStrikes.map((s) => Math.abs(s.netGexUsd)), 1);
  const maxBarW = Math.min(220, width * 0.24);

  ctx.save();

  // 1. Right-anchored horizontal GEX bars per strike
  for (let i = 0; i < windowStrikes.length; i++) {
    const s = windowStrikes[i];
    const y = bridge.priceToY(s.strike);
    if (y === null || y < 8 || y > height - 16) continue;
    const nextStrike = windowStrikes[i + 1]?.strike ?? s.strike * 1.015;
    const yNext = bridge.priceToY(nextStrike);
    const barH =
      yNext !== null ? Math.max(3, Math.min(14, Math.abs(y - yNext) * 0.68)) : 6;
    const barW = Math.max(2, (Math.abs(s.netGexUsd) / maxAbs) * maxBarW);
    const isPos = s.netGexUsd >= 0;

    ctx.fillStyle = isPos ? "rgba(38, 166, 154, 0.42)" : "rgba(234, 88, 60, 0.44)";
    ctx.fillRect(width - barW, y - barH / 2, barW, barH);
    ctx.strokeStyle = isPos ? "rgba(52, 211, 153, 0.72)" : "rgba(251, 113, 133, 0.72)";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(width - barW + 0.5, y - barH / 2 + 0.5, Math.max(1, barW - 1), Math.max(1, barH - 1));
  }

  // 2. Key Levels (Call Wall, Put Wall, Gamma Flip, Max Pain, Top ★)
  const keyLevels: { price: number; label: string; color: string; dash: number[] }[] = [];
  if (snapshot.callWall !== null) {
    keyLevels.push({ price: snapshot.callWall, label: "Call wall", color: "#34d399", dash: [] });
  }
  if (snapshot.putWall !== null) {
    keyLevels.push({ price: snapshot.putWall, label: "Put wall", color: "#fb7185", dash: [] });
  }
  if (snapshot.gammaFlip !== null) {
    keyLevels.push({ price: snapshot.gammaFlip, label: "Gamma flip", color: "#fbbf24", dash: [5, 4] });
  }
  if (snapshot.maxPain !== null) {
    keyLevels.push({ price: snapshot.maxPain, label: "Max pain", color: "#94a3b8", dash: [2, 3] });
  }
  if (snapshot.topStrike !== null && snapshot.topStrike !== snapshot.callWall && snapshot.topStrike !== snapshot.putWall) {
    keyLevels.push({ price: snapshot.topStrike, label: "Top ★", color: "#c084fc", dash: [] });
  }

  ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textBaseline = "middle";

  for (const lvl of keyLevels) {
    const y = bridge.priceToY(lvl.price);
    if (y === null || y < 14 || y > height - 18) continue;

    ctx.strokeStyle = lvl.color;
    ctx.lineWidth = 1.25;
    ctx.setLineDash(lvl.dash);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(width, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    // Right-aligned soft capsule pill matching OpenMarket GEX Profile
    const pillText = `${lvl.label} ${Math.round(lvl.price).toLocaleString("en-US")}`;
    const textW = ctx.measureText(pillText).width;
    const pillW = textW + 12;
    const pillH = 16;
    const pillX = width - pillW - 6;
    const pillY = y - pillH / 2;

    ctx.fillStyle = "rgba(18, 20, 26, 0.88)";
    ctx.fillRect(pillX, pillY, pillW, pillH);
    ctx.strokeStyle = lvl.color;
    ctx.lineWidth = 1;
    ctx.strokeRect(pillX + 0.5, pillY + 0.5, pillW - 1, pillH - 1);

    ctx.fillStyle = lvl.color;
    ctx.textAlign = "right";
    ctx.fillText(pillText, width - 12, y + 0.5);
  }

  // 3. Compact top-right summary bar (clear of the top-left symbol/indicator legend)
  const netSignColor = snapshot.netGexUsd >= 0 ? "#34d399" : "#fb7185";
  const summaryParts = [
    `Deribit ${snapshot.currency} GEX: ${fmtUsdCompact(snapshot.netGexUsd, true)}`,
    snapshot.callWall ? `Call Wall ${Math.round(snapshot.callWall)}` : null,
    snapshot.putWall ? `Put Wall ${Math.round(snapshot.putWall)}` : null,
    snapshot.gammaFlip ? `Flip ${Math.round(snapshot.gammaFlip)}` : null,
    snapshot.maxPain ? `Max Pain ${Math.round(snapshot.maxPain)}` : null,
  ].filter(Boolean);
  const summaryTxt = summaryParts.join("  ·  ");
  const sw = ctx.measureText(summaryTxt).width + 18;
  const sx = Math.max(12, width - sw - 12);
  const sy = 10;
  ctx.fillStyle = "rgba(15, 18, 25, 0.88)";
  ctx.fillRect(sx, sy, sw, 20);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
  ctx.lineWidth = 1;
  ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, 19);
  ctx.fillStyle = netSignColor;
  ctx.textAlign = "left";
  ctx.fillText(summaryTxt, sx + 9, sy + 10.5);

  ctx.restore();
}

export function drawExpectedMoveOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snapshot: DeribitOptionsSnapshot | null,
  bridge: CoordinateBridge,
): void {
  if (!snapshot || snapshot.expectedMoves.length === 0 || height < 200) return;

  ctx.save();

  // 1. Front expiry ±1σ expected move horizontal bands on the main chart
  const front = snapshot.expectedMoves[0];
  if (front && front.expectedMoveUsd > 0) {
    const hiPx = snapshot.spotPrice + front.expectedMoveUsd;
    const loPx = Math.max(0, snapshot.spotPrice - front.expectedMoveUsd);
    const yHi = bridge.priceToY(hiPx);
    const yLo = bridge.priceToY(loPx);
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = "rgba(129, 140, 248, 0.72)";
    if (yHi !== null && yHi > 10 && yHi < height - 70) {
      ctx.beginPath();
      ctx.moveTo(0, yHi);
      ctx.lineTo(width, yHi);
      ctx.stroke();
      ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "#a5b4fc";
      ctx.textAlign = "right";
      ctx.fillText(`+EM (${front.expiryLabel} +${front.expectedMovePct.toFixed(1)}%)`, width - 8, yHi - 4);
    }
    if (yLo !== null && yLo > 10 && yLo < height - 70) {
      ctx.beginPath();
      ctx.moveTo(0, yLo);
      ctx.lineTo(width, yLo);
      ctx.stroke();
      ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "#a5b4fc";
      ctx.textAlign = "right";
      ctx.fillText(`-EM (${front.expiryLabel} -${front.expectedMovePct.toFixed(1)}%)`, width - 8, yLo + 10);
    }
    ctx.setLineDash([]);
  }

  // 2. Bottom per-expiry Expected Move % bar strip (matches OpenMarket ref-implied-move.png)
  const paneH = 68;
  const paneY = height - paneH;
  ctx.fillStyle = "rgba(13, 16, 22, 0.88)";
  ctx.fillRect(0, paneY, width, paneH);
  ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
  ctx.fillRect(0, paneY, width, 1);

  const bars = snapshot.expectedMoves;
  const maxPct = Math.max(...bars.map((b) => b.expectedMovePct), 1);
  const slotW = Math.max(36, Math.min(72, (width - 24) / bars.length));

  ctx.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#a5b4fc";
  ctx.fillText(
    `Expected Move (${snapshot.currency} Deribit · Front ATM IV ${front.atmIvPct.toFixed(1)}%)`,
    8,
    paneY + 4,
  );

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const x = 14 + i * slotW;
    if (x + 20 > width) break;
    const barW = Math.min(20, slotW * 0.45);
    const barH = Math.max(4, (b.expectedMovePct / maxPct) * (paneH - 32));
    const y = paneY + paneH - 14 - barH;

    ctx.fillStyle = "rgba(129, 140, 248, 0.85)";
    ctx.fillRect(x, y, barW, barH);

    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = "#e0e7ff";
    ctx.fillText(`${b.expectedMovePct.toFixed(1)}%`, x + barW / 2, y - 1);

    ctx.textBaseline = "top";
    ctx.fillStyle = "#94a3b8";
    const dte = b.daysToExpiry < 2 ? `${Math.round(b.daysToExpiry * 24)}h` : `${Math.round(b.daysToExpiry)}d`;
    ctx.fillText(dte, x + barW / 2, paneY + paneH - 12);
  }

  ctx.restore();
}
