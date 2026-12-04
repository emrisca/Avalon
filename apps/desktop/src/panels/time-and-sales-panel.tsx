import { useEffect, useRef, useState } from "react";
import {
  decodeFrameHeader,
  decodeLiveTradeBatch,
  fetchVestTrades,
  FrameType,
  packTradeFlags,
  ProvenanceTier,
  type LiveTradeRecord,
  type TransportAdapter,
} from "@allegedly/ipc-client";
import {
  formatTapeSize,
  formatTapeTime,
  loadTimeAndSalesSettings,
  playWhaleTapeChime,
  saveTimeAndSalesSettings,
  TimeAndSalesStore,
  type TapeSideFilter,
  type TimeAndSalesSettings,
} from "../render/time-and-sales";

export interface TimeAndSalesPanelProps {
  transport: TransportAdapter;
  symbol: string;
  dataSource?: string;
  compactDensity?: boolean;
}

/**
 * 60 Hz Canvas2D Dedicated Time & Sales (Live Tape) panel.
 * Consumes binary ALG2 `LIVE_TRADE_BATCH` frames directly into mutable refs
 * with zero React re-renders per tick.
 */
export function TimeAndSalesPanel({
  transport,
  symbol,
  dataSource = "paper_sim",
  compactDensity = true,
}: TimeAndSalesPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const compactRef = useRef<boolean>(compactDensity);
  compactRef.current = compactDensity;

  const [settings, setSettings] = useState<TimeAndSalesSettings>(() => loadTimeAndSalesSettings());
  const settingsRef = useRef<TimeAndSalesSettings>(settings);
  settingsRef.current = settings;

  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  const storeRef = useRef<TimeAndSalesStore>(new TimeAndSalesStore());
  const repaintRef = useRef<() => void>(() => {});
  const lastChimeMsRef = useRef<number>(0);

  const updateSettings = (patch: Partial<TimeAndSalesSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      settingsRef.current = next;
      saveTimeAndSalesSettings(next);
      repaintRef.current();
      return next;
    });
  };

  const cycleSideFilter = () => {
    const order: readonly TapeSideFilter[] = ["both", "buy", "sell"];
    const next = order[(order.indexOf(settings.sideFilter) + 1) % order.length];
    updateSettings({ sideFilter: next });
  };

  useEffect(() => {
    repaintRef.current();
  }, [compactDensity, paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    storeRef.current.clear();
    let dirty = true;
    let rafId = 0;

    const paint = () => {
      rafId = 0;
      if (!dirty) return;
      dirty = false;

      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(220, host.clientWidth);
      const h = Math.max(180, host.clientHeight);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }

      const cfg = settingsRef.current;
      const store = storeRef.current;
      const nowMs = Date.now();
      const light = document.documentElement.dataset.theme === "light";

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = light ? "#ffffff" : "#12141a";
      ctx.fillRect(0, 0, w, h);

      // 1. Live 60s Tape Pressure & Speed Header Strip
      const pressureH = 24;
      const stats = store.getRollingStats(nowMs, 60_000);
      const buyPct = Math.round(stats.buyRatio * 100);
      ctx.fillStyle = light ? "#f4f6f9" : "#16181f";
      ctx.fillRect(0, 0, w, pressureH);

      // Pressure bar along bottom of strip
      const buyBarW = Math.round(w * stats.buyRatio);
      ctx.fillStyle = "rgba(38, 166, 154, 0.80)";
      ctx.fillRect(0, pressureH - 2, buyBarW, 2);
      ctx.fillStyle = "rgba(239, 83, 80, 0.80)";
      ctx.fillRect(buyBarW, pressureH - 2, w - buyBarW, 2);

      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textBaseline = "middle";
      const midY = (pressureH - 2) / 2;

      ctx.textAlign = "left";
      ctx.fillStyle = light ? "#08705f" : "#34d399";
      ctx.fillText(`${buyPct}% B`, 8, midY);

      ctx.textAlign = "center";
      const deltaSign = stats.netDelta > 0 ? "+" : stats.netDelta < 0 ? "-" : "";
      ctx.fillStyle =
        stats.netDelta >= 0
          ? light ? "#047857" : "#34d399"
          : light ? "#b42332" : "#f87171";
      ctx.fillText(
        `Δ ${deltaSign}${formatTapeSize(Math.abs(stats.netDelta), false)}`,
        w / 2,
        midY,
      );

      ctx.textAlign = "right";
      ctx.fillStyle = light ? "#64748b" : "#9aa3b2";
      ctx.fillText(`${stats.printsPerSec.toFixed(1)}/s`, w - 8, midY);

      // 2. Column headers (TIME · PRICE · SIZE/$)
      const colH = 20;
      const colY = pressureH;
      ctx.fillStyle = light ? "#f8fafc" : "#14171f";
      ctx.fillRect(0, colY, w, colH);
      ctx.fillStyle = light ? "#e2e8f0" : "#262933";
      ctx.fillRect(0, colY + colH - 1, w, 1);

      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = light ? "#64748b" : "#868c9b";
      const colMidY = colY + colH / 2;
      ctx.textAlign = "left";
      ctx.fillText("TIME", 8, colMidY);
      ctx.textAlign = "right";
      ctx.fillText("PRICE", Math.round(w * 0.6), colMidY);
      ctx.fillText(cfg.showNotional ? "USD" : "SIZE", w - 8, colMidY);

      // 3. Tape Rows
      const rowH = compactRef.current ? 18 : 22;
      const startY = colY + colH + 1;
      const maxRows = Math.max(1, Math.floor((h - startY) / rowH));
      const rows = store.getFilteredRows(cfg, maxRows);

      if (rows.length === 0) {
        ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = light ? "#94a3b8" : "#6b7280";
        ctx.fillText(
          pausedRef.current ? "Tape paused" : "Waiting for live prints…",
          w / 2,
          startY + 36,
        );
        ctx.restore();
        return;
      }

      let maxMetric = 1e-9;
      for (const r of rows) {
        const m = cfg.showNotional ? r.entry.notional : r.entry.qty;
        if (m > maxMetric) maxMetric = m;
      }

      let needsFlashFrame = false;
      let y = startY;
      for (let i = 0; i < rows.length; i++) {
        const { entry, isWhale } = rows[i];
        const isBuy = entry.side === "buy";
        const metric = cfg.showNotional ? entry.notional : entry.qty;
        const barW = Math.max(2, Math.round((metric / maxMetric) * (w - 12)));

        // Flash highlight for newly arrived whale prints (350ms fade)
        const ageMs = nowMs - entry.arrivedAtMs;
        if (isWhale && ageMs >= 0 && ageMs < 350) {
          const flashAlpha = (1 - ageMs / 350) * 0.28;
          ctx.fillStyle = isBuy
            ? `rgba(38, 166, 154, ${flashAlpha.toFixed(3)})`
            : `rgba(239, 83, 80, ${flashAlpha.toFixed(3)})`;
          ctx.fillRect(0, y, w, rowH);
          needsFlashFrame = true;
        }

        // Proportional horizontal volume bar
        ctx.fillStyle = isBuy
          ? isWhale
            ? "rgba(38, 166, 154, 0.24)"
            : "rgba(38, 166, 154, 0.11)"
          : isWhale
            ? "rgba(239, 83, 80, 0.24)"
            : "rgba(239, 83, 80, 0.11)";
        ctx.fillRect(w - barW, y + 1, barW, rowH - 2);

        // Whale left accent strip
        if (isWhale) {
          ctx.fillStyle = isBuy ? "#26a69a" : "#ef5350";
          ctx.fillRect(0, y + 1, 2.5, rowH - 2);
        }

        const rowMidY = y + rowH / 2;
        ctx.font = isWhale
          ? "700 11px ui-monospace, SFMono-Regular, Menlo, monospace"
          : "11px ui-monospace, SFMono-Regular, Menlo, monospace";

        // Time
        ctx.textAlign = "left";
        ctx.fillStyle = light ? "#64748b" : "#788090";
        ctx.fillText(formatTapeTime(entry.tsMs), 8, rowMidY);

        // Price
        ctx.textAlign = "right";
        ctx.fillStyle = isBuy
          ? light ? "#047857" : "#34d399"
          : light ? "#b91c1c" : "#f87171";
        ctx.fillText(entry.price.toFixed(2), Math.round(w * 0.6), rowMidY);

        // Size + optional sweep count badge
        const sizeTxt = formatTapeSize(metric, cfg.showNotional);
        const fullTxt = entry.isSweep ? `${sizeTxt} ×${entry.count}` : sizeTxt;
        ctx.fillStyle = isWhale
          ? light ? "#0f172a" : "#ffffff"
          : light ? "#334155" : "#d1d4dc";
        ctx.fillText(fullTxt, w - 8, rowMidY);

        y += rowH;
      }

      ctx.restore();

      if (needsFlashFrame) {
        dirty = true;
        rafId = requestAnimationFrame(paint);
      }
    };

    const schedulePaint = () => {
      dirty = true;
      if (rafId === 0) {
        rafId = requestAnimationFrame(paint);
      }
    };
    repaintRef.current = schedulePaint;

    const unsub = transport.subscribeBinary(1, (buf) => {
      if (pausedRef.current) return;
      try {
        const hdr = decodeFrameHeader(buf);
        if (hdr.frameType === FrameType.LIVE_TRADE_BATCH) {
          const { trades } = decodeLiveTradeBatch(buf);
          const nowMs = Date.now();
          const touched = storeRef.current.recordTrades(
            trades,
            settingsRef.current.groupSweepsMs,
            nowMs,
          );
          if (settingsRef.current.soundOnWhale && touched.length > 0 && nowMs - lastChimeMsRef.current >= 400) {
            const cutoff = storeRef.current.getWhaleCutoffQty(settingsRef.current.whalePercentile);
            const whale = touched.find((e) => e.qty >= cutoff);
            if (whale) {
              lastChimeMsRef.current = nowMs;
              playWhaleTapeChime(whale.side);
            }
          }
          schedulePaint();
        }
      } catch {
        // Ignore malformed frames
      }
    });

    const abortCtrl = new AbortController();
    if (dataSource === "vest_ws") {
      void fetchVestTrades(symbol, { signal: abortCtrl.signal })
        .then((vestTrades) => {
          if (abortCtrl.signal.aborted || vestTrades.length === 0) return;
          const sorted = [...vestTrades].sort((a, b) => a.timeMs - b.timeMs);
          const records: LiveTradeRecord[] = sorted.map((t, idx) => ({
            seq: BigInt(idx + 1),
            tsNs: BigInt(Math.max(1, Math.round(t.timeMs))) * 1_000_000n,
            priceE9: BigInt(Math.round(t.price * 1e9)),
            qtyE9: BigInt(Math.round(t.qty * 1e9)),
            flags: packTradeFlags(
              t.isBuyerMaker ? 2 : 1,
              ProvenanceTier.ExactTickAggr,
              0,
              false,
            ),
          }));
          storeRef.current.recordTrades(records, settingsRef.current.groupSweepsMs, Date.now());
          schedulePaint();
        })
        .catch(() => {});
    }

    const themeObserver = new MutationObserver(schedulePaint);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const ro = new ResizeObserver(schedulePaint);
    ro.observe(host);
    schedulePaint();

    return () => {
      abortCtrl.abort();
      unsub();
      ro.disconnect();
      themeObserver.disconnect();
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, [transport, symbol, dataSource]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--app-panel-bg,#12141a)]">
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-[var(--app-border,#292b32)] bg-[var(--app-surface-bg,#16181f)] px-2 text-[10px]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Cycle side filter (All / Buy / Sell)"
            onClick={cycleSideFilter}
            className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
              settings.sideFilter === "buy"
                ? "bg-[#26a69a]/20 text-[#34d399]"
                : settings.sideFilter === "sell"
                  ? "bg-[#ef5350]/20 text-[#f87171]"
                  : "bg-white/[0.06] text-[#d1d4dc]"
            }`}
          >
            {settings.sideFilter === "both" ? "All" : settings.sideFilter === "buy" ? "Buy" : "Sell"}
          </button>
          <button
            type="button"
            title="Toggle Whale-only filter (Top 10% prints)"
            aria-pressed={settings.filterMode === "whale_only"}
            onClick={() =>
              updateSettings({
                filterMode: settings.filterMode === "whale_only" ? "all" : "whale_only",
              })
            }
            className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
              settings.filterMode === "whale_only"
                ? "bg-[#2962ff]/20 text-[#60a5fa]"
                : "text-[#868c9b] hover:text-[#d1d4dc]"
            }`}
          >
            Whale
          </button>
          <button
            type="button"
            title="Toggle VWAP Sweep Grouping (150ms)"
            aria-pressed={settings.groupSweepsMs > 0}
            onClick={() => updateSettings({ groupSweepsMs: settings.groupSweepsMs > 0 ? 0 : 150 })}
            className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
              settings.groupSweepsMs > 0
                ? "bg-[#2962ff]/20 text-[#60a5fa]"
                : "text-[#868c9b] hover:text-[#d1d4dc]"
            }`}
          >
            Sweep
          </button>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Toggle Quantity vs USD Notional display"
            onClick={() => updateSettings({ showNotional: !settings.showNotional })}
            className="rounded px-1.5 py-0.5 font-mono text-[#9aa3b2] hover:bg-white/5 hover:text-[#f0f3fa]"
          >
            {settings.showNotional ? "$" : "Qty"}
          </button>
          <button
            type="button"
            title={settings.soundOnWhale ? "Whale chime ON" : "Whale chime OFF"}
            aria-label="Toggle whale audio chime"
            aria-pressed={settings.soundOnWhale}
            onClick={() => updateSettings({ soundOnWhale: !settings.soundOnWhale })}
            className={`rounded px-1 py-0.5 transition-colors ${
              settings.soundOnWhale ? "text-[#60a5fa]" : "text-[#6b7280] hover:text-[#d1d4dc]"
            }`}
          >
            ♪
          </button>
          <button
            type="button"
            title={paused ? "Resume live tape" : "Pause live tape"}
            aria-label={paused ? "Resume live tape" : "Pause live tape"}
            onClick={() => setPaused((p) => !p)}
            className={`rounded px-1 py-0.5 transition-colors ${
              paused ? "text-[#fbbf24]" : "text-[#868c9b] hover:text-[#f0f3fa]"
            }`}
          >
            {paused ? "▶" : "⏸"}
          </button>
          <button
            type="button"
            title="Clear tape"
            aria-label="Clear tape"
            onClick={() => {
              storeRef.current.clear();
              repaintRef.current();
            }}
            className="rounded px-1 py-0.5 text-[#868c9b] hover:bg-white/5 hover:text-[#f0f3fa]"
          >
            ↺
          </button>
        </div>
      </div>
      <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          aria-label={`Time and Sales live tape for ${symbol}`}
          className="block h-full w-full"
        />
      </div>
    </div>
  );
}
