/**
 * Auto-saved Named Workspaces & Composable Terminal Widgets store.
 *
 * Inspired by OpenMarket Workspaces & Widgets:
 * - Zero "Save" button: every change auto-persists to `localStorage`
 *   (and automatically mirrors to `<app_data_dir>/user_prefs.json`).
 * - Supports multiple named setups (switch, create, rename, duplicate,
 *   delete, export JSON, import JSON).
 */

import type { MarketDataFeedId } from "@avalon/ui-chrome";
import type { ChartLayout, GridSyncSettings } from "../components/chart-layout";

export type TerminalWidgetKind =
  | "orderbook"
  | "ob_delta"
  | "volume_stats"
  | "liquidity_stats"
  | "market_stats"
  | "options_dashboard"
  | "whale_tape";

export interface TerminalWidgetItem {
  id: string;
  kind: TerminalWidgetKind;
  /** Optional symbol pin; when omitted follows active chart symbol. */
  pinnedSymbol?: string;
  /** Whale Tape side filter. */
  tapeSide?: "all" | "buy" | "sell";
  /** Whale Tape minimum quantity filter. */
  tapeMinQty?: number;
  /** Orderbook display unit. */
  unit?: "coin" | "usd";
}

export const TERMINAL_WIDGET_CATALOG: ReadonlyArray<{
  kind: TerminalWidgetKind;
  name: string;
  description: string;
  allowMultiple: boolean;
}> = [
  {
    kind: "orderbook",
    name: "Orderbook",
    description: "Live resting bids & asks with spread and COIN/USD units.",
    allowMultiple: true,
  },
  {
    kind: "ob_delta",
    name: "OB Delta",
    description: "Pulling & stacking liquidity shift across top book levels.",
    allowMultiple: true,
  },
  {
    kind: "volume_stats",
    name: "Volume Stats",
    description: "Session / 24h Buy vs Sell volume split & net delta.",
    allowMultiple: false,
  },
  {
    kind: "liquidity_stats",
    name: "Liquidity Stats",
    description: "Resting bid vs ask depth within ±2.5% of mid-price.",
    allowMultiple: false,
  },
  {
    kind: "market_stats",
    name: "Market Stats",
    description: "Live trades/sec frequency, spread (bps), and book imbalance.",
    allowMultiple: false,
  },
  {
    kind: "options_dashboard",
    name: "Deribit Options Dashboard",
    description: "Live BTC/ETH Net GEX, Call/Put Wall, Gamma Flip, ATM IV & Expected Move.",
    allowMultiple: false,
  },
  {
    kind: "whale_tape",
    name: "Filtered Whale Tape",
    description: "Live trade prints filterable by side and minimum size.",
    allowMultiple: true,
  },
];

export const DEFAULT_TERMINAL_WIDGETS: readonly TerminalWidgetItem[] = [
  { id: "w-vol-stats", kind: "volume_stats" },
  { id: "w-liq-stats", kind: "liquidity_stats" },
  { id: "w-whale-tape", kind: "whale_tape", tapeSide: "all", tapeMinQty: 0 },
];

export interface AvalonWorkspace {
  id: string;
  name: string;
  updatedAtMs: number;
  symbol: string;
  timeframe: string;
  dataSource: MarketDataFeedId;
  chartLayout: ChartLayout;
  gridSync: GridSyncSettings;
  widgets: TerminalWidgetItem[];
}

export interface WorkspacesState {
  activeId: string;
  workspaces: AvalonWorkspace[];
}

export const WORKSPACES_STORAGE_KEY = "avalon.workspaces.v1";

export function createDefaultWorkspace(overrides?: Partial<AvalonWorkspace>): AvalonWorkspace {
  return {
    id: overrides?.id ?? `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: overrides?.name ?? "Order Flow Desk",
    updatedAtMs: Date.now(),
    symbol: overrides?.symbol ?? "BTC/USD",
    timeframe: overrides?.timeframe ?? "1m",
    dataSource: overrides?.dataSource ?? "paper_sim",
    chartLayout: overrides?.chartLayout ?? "single",
    gridSync: overrides?.gridSync ?? {
      symbol: false,
      interval: false,
      crosshair: true,
      time: false,
    },
    widgets: overrides?.widgets
      ? overrides.widgets.map((w) => ({ ...w }))
      : DEFAULT_TERMINAL_WIDGETS.map((w) => ({ ...w })),
  };
}

export function loadWorkspacesState(fallback?: Partial<AvalonWorkspace>): WorkspacesState {
  try {
    const raw = window.localStorage.getItem(WORKSPACES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspacesState>;
      if (Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0) {
        const clean = parsed.workspaces
          .filter((w): w is AvalonWorkspace => Boolean(w && typeof w.id === "string" && typeof w.name === "string"))
          .map((w) => ({
            ...createDefaultWorkspace(fallback),
            ...w,
            gridSync: {
              symbol: Boolean(w.gridSync?.symbol),
              interval: Boolean(w.gridSync?.interval),
              crosshair: w.gridSync?.crosshair !== false,
              time: Boolean(w.gridSync?.time),
            },
            widgets:
              Array.isArray(w.widgets) && w.widgets.length > 0
                ? w.widgets
                : DEFAULT_TERMINAL_WIDGETS.map((item) => ({ ...item })),
          }));
        if (clean.length > 0) {
          const activeId = clean.some((w) => w.id === parsed.activeId)
            ? (parsed.activeId as string)
            : clean[0].id;
          return { activeId, workspaces: clean };
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  const initial = createDefaultWorkspace({ id: "ws-default", name: "Order Flow Desk", ...fallback });
  return { activeId: initial.id, workspaces: [initial] };
}

export function saveWorkspacesState(state: WorkspacesState): void {
  try {
    window.localStorage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function exportWorkspaceJson(ws: AvalonWorkspace): string {
  return JSON.stringify(
    {
      schema: "avalon.workspace.v1",
      exportedAt: new Date().toISOString(),
      workspace: ws,
    },
    null,
    2,
  );
}

export function parseImportedWorkspaceJson(raw: string): AvalonWorkspace | null {
  try {
    const parsed = JSON.parse(raw) as { workspace?: Partial<AvalonWorkspace> } & Partial<AvalonWorkspace>;
    const src = parsed.workspace && typeof parsed.workspace === "object" ? parsed.workspace : parsed;
    if (!src || typeof src.name !== "string") return null;
    return createDefaultWorkspace({
      ...src,
      id: `ws-imp-${Date.now().toString(36)}`,
      name: `${src.name.trim() || "Imported"} (Imported)`,
    });
  } catch {
    return null;
  }
}
