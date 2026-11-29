import { useEffect, useRef, useState } from "react";
import { LIVE_MARKET_DATA_SYMBOLS, OfflineSimTransportAdapter, type TransportAdapter } from "@allegedly/ipc-client";
import { UiButton, UiSelect, type ChartSettings, type MarketDataFeedId } from "@allegedly/ui-chrome";
import { ChartPanel, type ChartPanelProps } from "../panels/chart-panel";
import { getSymbolMeta, WATCHLIST_SYMBOLS } from "../data/symbols";

export const layouts = {
  single: { label: "Single chart", rows: 1, columns: 1 },
  columns: { label: "Side by side", rows: 1, columns: 2 },
  rows: { label: "Stacked", rows: 2, columns: 1 },
  quad: { label: "Four charts", rows: 2, columns: 2 },
} as const;

export type ChartLayout = keyof typeof layouts;

export function readLayout(): ChartLayout {
  try {
    const value = localStorage.getItem("allegedly.chartLayout.v1");
    if (value && Object.prototype.hasOwnProperty.call(layouts, value)) return value as ChartLayout;
  } catch { /* Storage may be unavailable. */ }
  return "single";
}

function LayoutIcon({ layout }: { layout: ChartLayout }) {
  const { rows, columns } = layouts[layout];
  return <svg width="20" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" aria-hidden="true">
    <rect x="1" y="1" width="18" height="14" rx="2" />
    {columns === 2 && <path d="M10 1v14" />}
    {rows === 2 && <path d="M1 8h18" />}
  </svg>;
}

export function LayoutPicker({ value, onChange }: { value: ChartLayout; onChange: (next: ChartLayout) => void }) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  return <div ref={host} className="relative" onBlur={(e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  }} onKeyDown={(e) => {
    if (e.key === "Escape") {
      setOpen(false);
      host.current?.querySelector("button")?.focus();
    }
  }}>
    <UiButton aria-label="Window layout" title="Window layout" aria-expanded={open} size="icon" variant="ghost" onClick={() => setOpen(!open)}>
      <LayoutIcon layout={value} />
    </UiButton>
    {open && <div role="group" aria-label="Chart layouts" className="absolute right-0 top-full z-50 mt-1 grid w-44 gap-1 rounded-lg border border-[var(--app-border,#32343b)] bg-[var(--app-panel-bg,#17191e)] p-1 shadow-xl">
      {(Object.keys(layouts) as ChartLayout[]).map((layout) =>
        <UiButton key={layout} variant={value === layout ? "secondary" : "ghost"} aria-pressed={value === layout}
          className="justify-start" onClick={() => {
            onChange(layout);
            setOpen(false);
            host.current?.querySelector("button")?.focus();
          }}>
          <LayoutIcon layout={layout} />{layouts[layout].label}
        </UiButton>)}
    </div>}
  </div>;
}

const intervals = ["1m", "5m", "15m", "30m", "1h", "4h", "D", "W", "M"];

function initialSelection(pane: number, symbol: string, timeframe: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(`allegedly.comparison.${pane}`) ?? "null");
    if (WATCHLIST_SYMBOLS.some((item) => item.symbol === saved?.symbol) && typeof saved.timeframe === "string") {
      return { symbol: String(saved.symbol), timeframe: String(saved.timeframe) };
    }
  } catch { /* Use the primary chart as the starting point. */ }
  return { symbol, timeframe };
}

export function ComparisonChart({ pane, primarySymbol, primaryTimeframe, primarySource, primaryTransport, primaryReady, settings, active, drawingProps }:
  { pane: number; primarySymbol: string; primaryTimeframe: string; primarySource: MarketDataFeedId;
    primaryTransport: TransportAdapter; primaryReady: boolean; settings: ChartSettings; active: boolean; drawingProps: Pick<ChartPanelProps,
      "activeTool" | "onSelectTool" | "historyActionsRef" | "onHistoryMetaChange" | "magnetEnabled" | "drawingsLocked" | "drawingsHidden" | "showFloatingBar" | "favoriteTools" | "activeIconStamp" | "stayInDrawingMode"> }) {
  const [selection, setSelection] = useState(() => initialSelection(pane, primarySymbol, primaryTimeframe));
  const { symbol, timeframe } = selection;
  const sharesFeed = symbol === primarySymbol;
  const supportsLive = LIVE_MARKET_DATA_SYMBOLS.some((supported) => supported === symbol);
  const source = sharesFeed || supportsLive ? primarySource : "paper_sim";
  const [paneTransport] = useState(() => new OfflineSimTransportAdapter());
  useEffect(() => {
    if (sharesFeed) return;
    void paneTransport.invokeJson("set_market_data_source", { source, symbol });
    return () => paneTransport.dispose();
  }, [paneTransport, sharesFeed, source, symbol]);
  useEffect(() => {
    try { localStorage.setItem(`allegedly.comparison.${pane}`, JSON.stringify(selection)); }
    catch { /* The pane still works without storage. */ }
  }, [pane, selection]);
  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--app-border,#32343b)] bg-[var(--app-chrome-bg,#131722)] px-1 py-0.5">
      <UiSelect aria-label={`Chart ${pane} symbol`} value={symbol} onChange={(e) => setSelection({ ...selection, symbol: e.target.value })}>
        {[...new Set([symbol, ...WATCHLIST_SYMBOLS.map((item) => item.symbol)])].map((s) => <option key={s} value={s}>{s}</option>)}
      </UiSelect>
      <UiSelect aria-label={`Chart ${pane} timeframe`} value={timeframe} onChange={(e) => setSelection({ ...selection, timeframe: e.target.value })}>
        {[...new Set([...intervals, timeframe])].map((t) => <option key={t} value={t}>{t}</option>)}
      </UiSelect>
      <span className="truncate px-1 text-[11px] text-zinc-400">{source === "paper_sim" ? "Paper / Sim" : source === "kraken_ws_v2" ? "Kraken" : "Coinbase"}</span>
    </div>
    <div className="min-h-0 flex-1"><ChartPanel {...drawingProps} paneId={pane} keyboardActive={active}
      symbol={symbol} timeframe={timeframe} chartSettings={settings} tickSizeE9={getSymbolMeta(symbol).tickSizeE9}
      dataSource={source} marketStreamReady={!sharesFeed || primaryReady} transport={sharesFeed ? primaryTransport : paneTransport} /></div>
  </div>;
}
