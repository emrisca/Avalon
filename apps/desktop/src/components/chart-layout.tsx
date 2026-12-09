import { useEffect, useRef, useState } from "react";
import { LIVE_MARKET_DATA_SYMBOLS, OfflineSimTransportAdapter, type TransportAdapter } from "@avalon/ipc-client";
import { UiButton, UiSwitch, type ChartSettings, type MarketDataFeedId } from "@avalon/ui-chrome";
import { ChartPanel, type ChartPanelProps } from "../panels/chart-panel";
import { getSymbolMeta } from "../data/symbols";

export const layouts = {
  single: { label: "Single chart", rows: 1, columns: 1, lightMode: false },
  columns: { label: "Side by side", rows: 1, columns: 2, lightMode: false },
  rows: { label: "Stacked", rows: 2, columns: 1, lightMode: false },
  grid3x1: { label: "Three across", rows: 1, columns: 3, lightMode: false },
  quad: { label: "Four charts", rows: 2, columns: 2, lightMode: false },
  grid3x3: { label: "Nine charts (3×3)", rows: 3, columns: 3, lightMode: true },
  grid4x4: { label: "Wall (4×4)", rows: 4, columns: 4, lightMode: true },
} as const;

export type ChartLayout = keyof typeof layouts;

export interface GridSyncSettings {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  time: boolean;
}

export const DEFAULT_GRID_SYNC_SETTINGS: GridSyncSettings = {
  symbol: false,
  interval: false,
  crosshair: true,
  time: false,
};

const GRID_SYNC_STORAGE_KEY = "avalon.chartGridSync.v1";

export function loadGridSyncSettings(): GridSyncSettings {
  try {
    const raw = localStorage.getItem(GRID_SYNC_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GRID_SYNC_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GridSyncSettings>;
    return {
      symbol: Boolean(parsed.symbol),
      interval: Boolean(parsed.interval),
      crosshair: parsed.crosshair !== false,
      time: Boolean(parsed.time),
    };
  } catch {
    return { ...DEFAULT_GRID_SYNC_SETTINGS };
  }
}

export function saveGridSyncSettings(next: GridSyncSettings): void {
  try {
    localStorage.setItem(GRID_SYNC_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* Storage is optional. */
  }
}

export function readLayout(): ChartLayout {
  try {
    const value = localStorage.getItem("avalon.chartLayout.v1");
    if (value && Object.prototype.hasOwnProperty.call(layouts, value)) return value as ChartLayout;
  } catch { /* Storage may be unavailable. */ }
  return "single";
}

function LayoutIcon({ layout }: { layout: ChartLayout }) {
  const { rows, columns } = layouts[layout];
  const colLines: number[] = [];
  for (let c = 1; c < columns; c++) colLines.push(1 + (18 * c) / columns);
  const rowLines: number[] = [];
  for (let r = 1; r < rows; r++) rowLines.push(1 + (14 * r) / rows);
  return (
    <svg width="20" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" aria-hidden="true">
      <rect x="1" y="1" width="18" height="14" rx="2" />
      {colLines.map((x) => (
        <path key={`c-${x}`} d={`M${x.toFixed(1)} 1v14`} />
      ))}
      {rowLines.map((y) => (
        <path key={`r-${y}`} d={`M1 ${y.toFixed(1)}h18`} />
      ))}
    </svg>
  );
}

export function LayoutPicker({
  value,
  onChange,
  gridSync,
  onGridSyncChange,
}: {
  value: ChartLayout;
  onChange: (next: ChartLayout) => void;
  gridSync?: GridSyncSettings;
  onGridSyncChange?: (next: GridSyncSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const resolvedSync = gridSync ?? DEFAULT_GRID_SYNC_SETTINGS;

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return (
    <div
      ref={host}
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setOpen(false);
          host.current?.querySelector("button")?.focus();
        }
      }}
    >
      <UiButton
        aria-label="Window layout"
        title="Window layout & grid sync"
        aria-expanded={open}
        size="icon"
        variant="ghost"
        onClick={() => setOpen(!open)}
      >
        <LayoutIcon layout={value} />
      </UiButton>
      {open && (
        <div
          role="group"
          aria-label="Chart layouts"
          className="absolute right-0 top-full z-50 mt-1 w-56 rounded-lg border border-[var(--app-border,#32343b)] bg-[var(--app-panel-bg,#17191e)] p-1.5 shadow-xl"
        >
          <div className="grid gap-0.5">
            {(Object.keys(layouts) as ChartLayout[]).map((layout) => (
              <UiButton
                key={layout}
                variant={value === layout ? "secondary" : "ghost"}
                aria-pressed={value === layout}
                className="justify-between text-[11px]"
                onClick={() => {
                  onChange(layout);
                  setOpen(false);
                  host.current?.querySelector("button")?.focus();
                }}
              >
                <span className="flex items-center gap-2">
                  <LayoutIcon layout={layout} />
                  {layouts[layout].label}
                </span>
                {layouts[layout].lightMode && (
                  <span className="rounded bg-white/[0.08] px-1 py-0.5 text-[9px] text-[var(--app-muted,#868c9b)]">
                    Light
                  </span>
                )}
              </UiButton>
            ))}
          </div>

          {onGridSyncChange && (
            <div className="mt-2 border-t border-[var(--app-border,#2a2e39)] pt-2">
              <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--app-muted,#787b86)]">
                Sync across charts
              </div>
              <div className="space-y-1 px-1">
                {(
                  [
                    ["symbol", "Symbol"],
                    ["interval", "Interval"],
                    ["crosshair", "Crosshair"],
                    ["time", "Time"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="flex items-center justify-between py-0.5 text-[11px]">
                    <span className="text-[var(--app-text,#d1d4dc)]">{label}</span>
                    <UiSwitch
                      aria-label={`Sync ${label}`}
                      checked={resolvedSync[key]}
                      onCheckedChange={(checked) =>
                        onGridSyncChange({ ...resolvedSync, [key]: checked })
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function initialSelection(pane: number, symbol: string, timeframe: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(`avalon.comparison.${pane}`) ?? "null");
    if (typeof saved?.symbol === "string" && saved.symbol && typeof saved.timeframe === "string") {
      return { symbol: String(saved.symbol), timeframe: String(saved.timeframe) };
    }
  } catch { /* Use the primary chart as the starting point. */ }
  return { symbol, timeframe };
}

export function ComparisonChart({
  pane,
  primarySymbol,
  selection,
  primarySource,
  primaryTransport,
  primaryReady,
  settings,
  active,
  drawingProps,
}: {
  pane: number;
  primarySymbol: string;
  selection: { symbol: string; timeframe: string };
  primarySource: MarketDataFeedId;
  primaryTransport: TransportAdapter;
  primaryReady: boolean;
  settings: ChartSettings;
  active: boolean;
  drawingProps: Pick<
    ChartPanelProps,
    | "activeTool"
    | "onSelectTool"
    | "historyActionsRef"
    | "onHistoryMetaChange"
    | "magnetEnabled"
    | "drawingsLocked"
    | "drawingsHidden"
    | "showFloatingBar"
    | "favoriteTools"
    | "activeIconStamp"
    | "stayInDrawingMode"
  >;
}) {
  const { symbol, timeframe } = selection;
  const sharesFeed = symbol === primarySymbol;
  const supportsLive = LIVE_MARKET_DATA_SYMBOLS.some((supported) => supported === symbol);
  const source = sharesFeed || supportsLive ? primarySource : "paper_sim";
  const [paneTransport] = useState(() => new OfflineSimTransportAdapter());
  useEffect(() => {
    if (sharesFeed) {
      paneTransport.dispose();
      return;
    }
    void paneTransport.invokeJson("set_market_data_source", { source, symbol });
  }, [paneTransport, sharesFeed, source, symbol]);
  useEffect(() => () => paneTransport.dispose(), [paneTransport]);
  useEffect(() => {
    try {
      localStorage.setItem(`avalon.comparison.${pane}`, JSON.stringify(selection));
    } catch {
      /* The pane still works without storage. */
    }
  }, [pane, selection]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <ChartPanel
          {...drawingProps}
          paneId={pane}
          keyboardActive={active}
          symbol={symbol}
          timeframe={timeframe}
          chartSettings={settings}
          tickSizeE9={getSymbolMeta(symbol).tickSizeE9}
          dataSource={source}
          marketStreamReady={!sharesFeed || primaryReady}
          transport={sharesFeed ? primaryTransport : paneTransport}
        />
      </div>
    </div>
  );
}
