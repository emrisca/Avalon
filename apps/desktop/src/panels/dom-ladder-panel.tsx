import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  decodeFrameHeader,
  decodeLiveL2BookBatch,
  decodeLiveTradeBatch,
  formatFixedE9,
  FrameType,
  unpackTradeFlags,
  type LiveL2BookLevel,
  type LiveTradeRecord,
  type TransportAdapter,
} from "@avalon/ipc-client";
import {
  aggregateDomLevelsByTickGroup,
  computeBookImbalance,
  DOM_TICK_GROUPS,
  domBucket,
  exactDomDecimal,
  makeBookRows,
  type DomBookSnapshot,
  loadDomTickGroup,
  saveDomTickGroup,
  DomPullingStackingTracker,
  formatDomQty,
  formatSignedPullStack,
  loadDomLadderSettings,
  saveDomLadderSettings,
  type DomLadderSettings,
  type DomTickGroup,
  type DomLevel,
  type DomPullStackWindowSec,
} from "../render/dom-pulling-stacking";

import { UiButton, UiSelect } from "@avalon/ui-chrome";
const DomBookDialog = lazy(() => import("../components/dom-book-dialog"));

export interface DomLadderPanelProps {
  transport: TransportAdapter;
  symbol: string;
  tickSizeE9: bigint;
  compactDensity?: boolean;
}

const WINDOW_CYCLE: readonly DomPullStackWindowSec[] = [10, 30, 60, 0];

function windowLabel(sec: DomPullStackWindowSec): string {
  return sec === 0 ? "Sess" : `${sec}s`;
}

/**
 * 60 Hz Canvas2D SuperDOM Ladder (Pulling & Stacking + Session Volume + Book Imbalance)
 * & Time & Sales hot-path renderer (AGENTS.md #5 / E07).
 * Consumes binary ALG2 frames directly into mutable refs and repaints inside rAF
 * with zero React state updates or virtual-DOM diffing.
 */
export function DomLadderPanel({
  transport,
  symbol,
  tickSizeE9,
  compactDensity = true,
}: DomLadderPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const compactRef = useRef<boolean>(compactDensity);
  compactRef.current = compactDensity;

  const [groupSetting, setGroupSetting] = useState(() => ({ symbol, value: loadDomTickGroup(symbol) }));
  const group = groupSetting.symbol === symbol ? groupSetting.value : loadDomTickGroup(symbol);
  const groupRef = useRef(group);
  groupRef.current = group;
  const [snapshot, setSnapshot] = useState<DomBookSnapshot | null>(null);
  const snapshotRef = useRef<() => DomBookSnapshot>(() => ({ symbol, tickGroup: group, capturedAt: new Date().toISOString(), rows: [] }));

  const [settings, setSettings] = useState<DomLadderSettings>(() => loadDomLadderSettings());
  const settingsRef = useRef<DomLadderSettings>(settings);
  settingsRef.current = settings;

  const [tracker] = useState(() => new DomPullingStackingTracker());
  const repaintRef = useRef<() => void>(() => {});

  const updateSettings = (patch: Partial<DomLadderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      settingsRef.current = next;
      saveDomLadderSettings(next);
      repaintRef.current();
      return next;
    });
  };

  const cycleWindow = () => {
    const idx = WINDOW_CYCLE.indexOf(settings.pullStackWindowSec);
    const next = WINDOW_CYCLE[(idx + 1) % WINDOW_CYCLE.length];
    updateSettings({ pullStackWindowSec: next });
  };

  const handleReset = () => {
    tracker.resetPullingStacking(Date.now());
    repaintRef.current();
  };

  useEffect(() => {
    repaintRef.current();
  }, [compactDensity, group]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    tracker.resetAll();
    let asks: LiveL2BookLevel[] = [];
    let bids: LiveL2BookLevel[] = [];
    const tape: LiveTradeRecord[] = [];
    let dirty = true;
    let rafId = 0;

    const groupedBook = () => {
      const group = groupRef.current;
      const stepE9 = group === 1 ? 0n : tickSizeE9 * BigInt(group);
      if (!cached || cached.rawBids !== bids || cached.rawAsks !== asks || cached.stepE9 !== stepE9) {
        cached = { rawBids: bids, rawAsks: asks, stepE9,
          bids: aggregateDomLevelsByTickGroup(bids, stepE9, "bid"),
          asks: aggregateDomLevelsByTickGroup(asks, stepE9, "ask") };
      }
      return cached;
    };
    let cached: { rawBids: LiveL2BookLevel[]; rawAsks: LiveL2BookLevel[]; stepE9: bigint; bids: DomLevel[]; asks: DomLevel[] } | undefined;
    snapshotRef.current = () => {
      const book = groupedBook();
      const now = Date.now();
      return {
        symbol, tickGroup: groupRef.current, capturedAt: new Date(now).toISOString(),
        rows: makeBookRows(book.bids, book.asks, tracker, book.stepE9, now, settingsRef.current.pullStackWindowSec),
      };
    };

    const paint = () => {
      rafId = 0;
      if (!dirty) return;
      dirty = false;

      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(240, host.clientWidth);
      const h = Math.max(200, host.clientHeight);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }

      const cfg = settingsRef.current;
      const nowMs = Date.now();
      const light = document.documentElement.dataset.theme === "light";

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = light ? "#ffffff" : "#12141a";
      ctx.fillRect(0, 0, w, h);

      // Adaptive column geometry based on panel width & active columns
      const showVol = cfg.showSessionVolume;
      const showPS = cfg.showPullingStacking && w >= 260;

      const volW = showVol ? Math.max(42, Math.floor(w * 0.17)) : 0;
      const psW = showPS ? Math.max(38, Math.floor(w * 0.14)) : 0;
      const priceW = Math.max(66, Math.floor(w * 0.25));
      const remW = Math.max(40, w - volW - psW * 2 - priceW);
      const bidW = Math.floor(remW / 2);
      const askW = remW - bidW;

      const xVol = 0;
      const xBidPs = xVol + volW;
      const xBid = xBidPs + psW;
      const xPrice = xBid + bidW;
      const xAsk = xPrice + priceW;
      const xAskPs = xAsk + askW;

      // Column headers strip
      const colHeaderH = 20;
      ctx.fillStyle = light ? "#f4f6f9" : "#16181f";
      ctx.fillRect(0, 0, w, colHeaderH);
      ctx.fillStyle = light ? "#d4d4d8" : "#262933";
      ctx.fillRect(0, colHeaderH - 1, w, 1);

      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = light ? "#64748b" : "#868c9b";
      ctx.textBaseline = "middle";
      const hdrY = colHeaderH / 2;

      if (showVol) {
        ctx.textAlign = "left";
        ctx.fillText("VOL", xVol + 6, hdrY);
      }
      if (showPS) {
        ctx.textAlign = "right";
        ctx.fillText("P/S", xBidPs + psW - 4, hdrY);
      }
      ctx.textAlign = "right";
      ctx.fillText("BID", xBid + bidW - 5, hdrY);
      ctx.textAlign = "center";
      ctx.fillText("PRICE", xPrice + priceW / 2, hdrY);
      ctx.textAlign = "left";
      ctx.fillText("ASK", xAsk + 5, hdrY);
      if (showPS) {
        ctx.textAlign = "left";
        ctx.fillText("P/S", xAskPs + 4, hdrY);
      }

      // Subtle vertical column dividers
      ctx.fillStyle = light ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
      const drawDivider = (x: number, yStart: number, yEnd: number) => {
        ctx.fillRect(x, yStart, 1, Math.max(0, yEnd - yStart));
      };

      const rowH = compactRef.current ? 18 : 22;
      const spreadH = cfg.showImbalanceBar ? 24 : 12;
      const tapeReserve = 128;
      const visibleSide = Math.min(
        12,
        Math.max(4, Math.floor((h - colHeaderH - spreadH - tapeReserve) / (rowH * 2))),
      );
      const book = groupedBook();
      const topAsks = book.asks.slice(0, visibleSide).reverse();
      const topBids = book.bids.slice(0, visibleSide);
      const askPrices = new Set(topAsks.map(level => level.priceE9));
      const groupDeltas = showPS && book.stepE9 > 0n ? {
        ask: tracker.groupedDeltas("ask", book.stepE9, nowMs, cfg.pullStackWindowSec),
        bid: tracker.groupedDeltas("bid", book.stepE9, nowMs, cfg.pullStackWindowSec),
      } : undefined;

      let maxQty = 1n;
      for (const l of topAsks) {
        if (l.qtyE9 > maxQty) maxQty = l.qtyE9;
      }
      for (const l of topBids) {
        if (l.qtyE9 > maxQty) maxQty = l.qtyE9;
      }
      const volume = showVol ? tracker.sessionVolumeView(book.stepE9) : undefined;
      const maxSessVol = volume?.maxE9 ?? 0n;
      const pocPrice = volume?.pocE9;
      const lastTrade = tracker.getLastTradePriceE9();
      const lastTradePrice = lastTrade === null ? null : domBucket(lastTrade, book.stepE9);
      const lastTradeSide = tracker.getLastTradeSide();

      const ladderTopY = colHeaderH + 2;
      const ladderEndY = ladderTopY + (topAsks.length + topBids.length) * rowH + spreadH;
      if (showVol) drawDivider(xBidPs, colHeaderH, ladderEndY);
      if (showPS) drawDivider(xBid, colHeaderH, ladderEndY);
      drawDivider(xPrice, colHeaderH, ladderEndY);
      drawDivider(xAsk, colHeaderH, ladderEndY);
      if (showPS) drawDivider(xAskPs, colHeaderH, ladderEndY);

      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";

      const drawSessionVolCell = (priceE9: bigint, rowY: number) => {
        if (!showVol) return;
        const sv = volume?.levels.get(priceE9);
        if (!sv || sv.totalE9 <= 0n || maxSessVol <= 0n) return;
        const barMaxW = Math.max(4, volW - 4);
        const totalW = Math.max(2, Number((sv.totalE9 * BigInt(barMaxW)) / maxSessVol));
        const buyW = Math.round((totalW * Number((sv.buyE9 * 1000n) / sv.totalE9)) / 1000);
        const sellW = Math.max(0, totalW - buyW);
        const isPoc = pocPrice !== null && pocPrice === priceE9;

        if (buyW > 0) {
          ctx.fillStyle = isPoc ? "rgba(245, 158, 11, 0.34)" : "rgba(38, 166, 154, 0.28)";
          ctx.fillRect(xVol + 2, rowY + 1, buyW, rowH - 2);
        }
        if (sellW > 0) {
          ctx.fillStyle = isPoc ? "rgba(245, 158, 11, 0.24)" : "rgba(239, 83, 80, 0.26)";
          ctx.fillRect(xVol + 2 + buyW, rowY + 1, sellW, rowH - 2);
        }
        if (isPoc) {
          ctx.fillStyle = "#f59e0b";
          ctx.fillRect(xVol, rowY + 1, 2, rowH - 2);
        }
        ctx.textAlign = "left";
        ctx.fillStyle = isPoc
          ? light ? "#b45309" : "#fbbf24"
          : light ? "#334155" : "#cbd5e1";
        ctx.fillText(formatDomQty(sv.totalE9), xVol + 5, rowY + rowH / 2);
      };

      const drawPriceCell = (priceE9: bigint, rowY: number, sideColor: string) => {
        const isLast = lastTradePrice !== null && lastTradePrice === priceE9;
        if (isLast) {
          ctx.fillStyle =
            lastTradeSide === 1
              ? "rgba(38, 166, 154, 0.24)"
              : lastTradeSide === 2
                ? "rgba(239, 83, 80, 0.24)"
                : "rgba(41, 98, 255, 0.22)";
          ctx.fillRect(xPrice + 1, rowY + 1, priceW - 2, rowH - 2);
        }
        ctx.textAlign = "center";
        ctx.fillStyle = isLast ? (light ? "#0f172a" : "#ffffff") : sideColor;
        ctx.fillText(exactDomDecimal(priceE9), xPrice + priceW / 2, rowY + rowH / 2);
      };

      const drawQuantity = (level: DomLevel, x: number, rowY: number, columnWidth: number) => {
        const text = formatDomQty(level.qtyE9);
        const badge = level.orderCount === null ? "" : ` (${level.orderCount})`;
        const isRight = ctx.textAlign === "right";
        const y = rowY + rowH / 2;
        const quantityFont = ctx.font;
        ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
        const badgeWidth = Math.min(ctx.measureText(badge).width, Math.floor(columnWidth * 0.53));
        ctx.font = quantityFont;
        if (!badge) {
          ctx.fillText(text, x, y, columnWidth - 8);
          return;
        }
        const textWidth = Math.min(ctx.measureText(text).width, columnWidth - badgeWidth - 8);
        ctx.fillText(text, isRight ? x - badgeWidth : x, y, textWidth);
        ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.fillStyle = light ? "#52525b" : "#a1a1aa";
        ctx.fillText(badge, isRight ? x : x + textWidth, y, badgeWidth);
        ctx.font = quantityFont;
      };

      let y = ladderTopY;

      // Asks (sell liquidity — top down to best ask)
      for (const lvl of topAsks) {
        drawSessionVolCell(lvl.priceE9, y);
        drawPriceCell(lvl.priceE9, y, light ? "#b42332" : "#f87171");

        const barW = Math.max(1, Number((lvl.qtyE9 * BigInt(Math.max(4, askW - 4))) / maxQty));
        ctx.fillStyle = "rgba(242, 54, 69, 0.20)";
        ctx.fillRect(xAsk + 1, y + 1, barW, rowH - 2);
        ctx.textAlign = "left";
        ctx.fillStyle = light ? "#27272a" : "#e4e4e7";
        drawQuantity(lvl, xAsk + 5, y, askW);

        if (showPS) {
          const delta = groupDeltas ? (groupDeltas.ask.get(lvl.priceE9) ?? 0n) : tracker.getPullStackDeltaE9("ask", lvl.priceE9, nowMs, cfg.pullStackWindowSec);
          const txt = formatSignedPullStack(delta);
          if (txt) {
            ctx.textAlign = "left";
            // Ask stacking (+): bearish wall building (rose); Ask pulling (-): liquidity vanishing (amber/cyan)
            ctx.fillStyle = delta > 0n
              ? (light ? "#be123c" : "#fb7185")
              : (light ? "#0369a1" : "#38bdf8");
            ctx.fillText(txt, xAskPs + 4, y + rowH / 2);
          }
        }
        y += rowH;
      }

      // Spread & Book Imbalance Divider
      const bestAsk = asks[0]?.priceE9;
      const bestBid = bids[0]?.priceE9;
      const spreadE9 = bestAsk !== undefined && bestBid !== undefined && bestAsk > bestBid ? bestAsk - bestBid : null;

      if (cfg.showImbalanceBar) {
        const imb = computeBookImbalance(topBids, topAsks);
        const bidPct = Math.round(imb.bidRatio * 100);
        const askPct = 100 - bidPct;
        ctx.fillStyle = light ? "#f1f3f7" : "#181b23";
        ctx.fillRect(0, y + 1, w, spreadH - 2);

        // Thin pressure bar along bottom edge of spread strip
        const barY = y + spreadH - 4;
        const bidBarW = Math.round(w * imb.bidRatio);
        ctx.fillStyle = "rgba(38, 166, 154, 0.75)";
        ctx.fillRect(0, barY, bidBarW, 2);
        ctx.fillStyle = "rgba(239, 83, 80, 0.75)";
        ctx.fillRect(bidBarW, barY, w - bidBarW, 2);

        ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        ctx.fillStyle = light ? "#08705f" : "#34d399";
        ctx.fillText(`${bidPct}% BID`, 8, y + (spreadH - 3) / 2);

        if (spreadE9 !== null) {
          ctx.textAlign = "center";
          ctx.fillStyle = light ? "#52525b" : "#9aa3b2";
          ctx.fillText(`Δ ${exactDomDecimal(spreadE9)}`, w / 2, y + (spreadH - 3) / 2);
        }

        ctx.textAlign = "right";
        ctx.fillStyle = light ? "#b42332" : "#f87171";
        ctx.fillText(`${askPct}% ASK`, w - 8, y + (spreadH - 3) / 2);
        ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      } else {
        ctx.fillStyle = light ? "#d4d4d8" : "#292b32";
        ctx.fillRect(8, y + spreadH / 2, w - 16, 1);
      }
      y += spreadH;

      // Bids (buy liquidity — best bid downward)
      for (const lvl of topBids) {
        if (!askPrices.has(lvl.priceE9)) drawSessionVolCell(lvl.priceE9, y);

        if (showPS) {
          const delta = groupDeltas ? (groupDeltas.bid.get(lvl.priceE9) ?? 0n) : tracker.getPullStackDeltaE9("bid", lvl.priceE9, nowMs, cfg.pullStackWindowSec);
          const txt = formatSignedPullStack(delta);
          if (txt) {
            ctx.textAlign = "right";
            // Bid stacking (+): bullish support building (emerald); Bid pulling (-): support pulled (amber)
            ctx.fillStyle = delta > 0n
              ? (light ? "#047857" : "#34d399")
              : (light ? "#b45309" : "#fbbf24");
            ctx.fillText(txt, xBidPs + psW - 4, y + rowH / 2);
          }
        }

        const barW = Math.max(1, Number((lvl.qtyE9 * BigInt(Math.max(4, bidW - 4))) / maxQty));
        ctx.fillStyle = "rgba(8, 153, 129, 0.22)";
        ctx.fillRect(xBid + bidW - 1 - barW, y + 1, barW, rowH - 2);
        ctx.textAlign = "right";
        ctx.fillStyle = light ? "#27272a" : "#e4e4e7";
        drawQuantity(lvl, xBid + bidW - 5, y, bidW);

        drawPriceCell(lvl.priceE9, y, light ? "#08705f" : "#34d399");
        y += rowH;
      }

      // Time & Sales tape footer section
      y += 4;
      ctx.fillStyle = light ? "#f1f3f7" : "#16181f";
      ctx.fillRect(0, y, w, 22);
      ctx.fillStyle = light ? "#d4d4d8" : "#292b32";
      ctx.fillRect(0, y, w, 1);
      ctx.fillRect(0, y + 21, w, 1);
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "left";
      ctx.fillStyle = light ? "#52525b" : "#9ca3af";
      ctx.fillText("TIME & SALES", 10, y + 11);
      y += 24;

      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      const tapeRowH = compactRef.current ? 15 : 19;
      const maxTapeRows = Math.max(0, Math.floor((h - y - 4) / tapeRowH));
      for (let i = 0; i < Math.min(tape.length, maxTapeRows); i++) {
        const t = tape[i];
        const { side } = unpackTradeFlags(t.flags);
        const isBuy = side === 1;
        ctx.textAlign = "left";
        ctx.fillStyle = light ? (isBuy ? "#08705f" : "#b42332") : (isBuy ? "#22c55e" : "#ef4444");
        ctx.fillText(isBuy ? "BUY " : "SELL", 10, y + tapeRowH / 2);
        ctx.fillStyle = light ? "#27272a" : "#e6e8ee";
        ctx.fillText(formatFixedE9(t.priceE9, 2), 52, y + tapeRowH / 2);
        ctx.textAlign = "right";
        ctx.fillStyle = light ? "#52525b" : "#9ca3af";
        ctx.fillText(formatDomQty(t.qtyE9), w - 10, y + tapeRowH / 2);
        y += tapeRowH;
      }

      ctx.restore();
    };

    const schedulePaint = () => {
      dirty = true;
      if (rafId === 0) {
        rafId = requestAnimationFrame(paint);
      }
    };
    repaintRef.current = schedulePaint;

    const unsub = transport.subscribeBinary(1, (buf) => {
      try {
        const hdr = decodeFrameHeader(buf);
        if (hdr.frameType === FrameType.LIVE_L2_BOOK_BATCH) {
          const { levels } = decodeLiveL2BookBatch(buf);
          bids = levels.filter((l) => l.sideActionFlags === 0);
          asks = levels.filter((l) => l.sideActionFlags !== 0);
          tracker.recordBookSnapshot(
            bids,
            asks,
            Date.now(),
            settingsRef.current.pullStackWindowSec,
          );
          schedulePaint();
        } else if (hdr.frameType === FrameType.LIVE_TRADE_BATCH) {
          const { trades } = decodeLiveTradeBatch(buf);
          tracker.recordTrades(trades);
          for (const t of trades) {
            tape.unshift(t);
          }
          if (tape.length > 40) tape.length = 40;
          schedulePaint();
        }
      } catch {
        // Ignore malformed frames
      }
    });

    const themeObserver = new MutationObserver(schedulePaint);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const ro = new ResizeObserver(schedulePaint);
    ro.observe(host);
    schedulePaint();

    return () => {
      unsub();
      ro.disconnect();
      themeObserver.disconnect();
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, [transport, symbol, tickSizeE9, tracker]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--app-panel-bg,#12141a)]">
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-[var(--app-border,#292b32)] bg-[var(--app-surface-bg,#16181f)] px-2 text-[11px]">
        <span className="truncate font-mono font-semibold text-[var(--app-text-strong,#e6e8ee)]">
          DOM · {symbol}
        </span>
        <div className="flex items-center gap-1">
          <UiSelect className="!h-5 !px-1 after:content-none!" aria-label="Group order book ticks"
            value={group} onChange={event => {
              const value = DOM_TICK_GROUPS.find(option => String(option) === event.target.value);
              if (value === undefined) return;
              setGroupSetting({ symbol, value });
              saveDomTickGroup(symbol, value);
            }}>
            {DOM_TICK_GROUPS.map(option => <option key={option} value={option}>{`${option}×`}</option>)}
          </UiSelect>
          <UiButton variant="ghost" size="icon-sm" className="!size-5" aria-label="Open book as table"
            title="Open book as table" onClick={() => setSnapshot(snapshotRef.current())}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M3 10h18M3 15h18M10 10v10" />
            </svg>
          </UiButton>
          <button
            type="button"
            title="Toggle Pulling & Stacking columns"
            aria-pressed={settings.showPullingStacking}
            onClick={() => updateSettings({ showPullingStacking: !settings.showPullingStacking })}
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
              settings.showPullingStacking
                ? "bg-[#2962ff]/20 text-[#60a5fa]"
                : "text-[#868c9b] hover:text-[var(--app-text,#d1d4dc)]"
            }`}
          >
            P/S
          </button>
          <button
            type="button"
            title="Toggle Session Volume column"
            aria-pressed={settings.showSessionVolume}
            onClick={() => updateSettings({ showSessionVolume: !settings.showSessionVolume })}
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
              settings.showSessionVolume
                ? "bg-[#2962ff]/20 text-[#60a5fa]"
                : "text-[#868c9b] hover:text-[var(--app-text,#d1d4dc)]"
            }`}
          >
            Vol
          </button>
          {settings.showPullingStacking && (
            <button
              type="button"
              title="Cycle Pulling & Stacking rolling window (10s / 30s / 60s / Session)"
              onClick={cycleWindow}
              className="rounded px-1.5 py-0.5 font-mono text-[10px] text-[#9aa3b2] hover:bg-white/5 hover:text-[var(--app-text-strong,#f0f3fa)]"
            >
              {windowLabel(settings.pullStackWindowSec)}
            </button>
          )}
          <button
            type="button"
            title="Reset Pulling & Stacking baselines"
            aria-label="Reset Pulling and Stacking baselines"
            onClick={handleReset}
            className="rounded px-1 py-0.5 text-[11px] text-[#868c9b] hover:bg-white/5 hover:text-[var(--app-text-strong,#f0f3fa)]"
          >
            ↺
          </button>
        </div>
      </div>
      {snapshot?.symbol === symbol && (
        <Suspense>
          <DomBookDialog snapshot={snapshot} close={() => setSnapshot(null)} />
        </Suspense>
      )}
      <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          aria-label={`DOM Ladder and Time and Sales for ${symbol}`}
          className="block h-full w-full"
        />
      </div>
    </div>
  );
}
