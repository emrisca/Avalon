import { StudiesSlot } from "./desks/chart/Studies";
import {chartSymbol} from "./desks/chart/PaperOverlay";
import {Inspector,type Snapshot} from "./desks/chart/Inspector";
import {SYMBOL_CATALOG as terminalCatalog} from "./data/symbols";
import { Terminal } from "./components/command-palette/Terminal";
import { LiveDeskView } from "./components/live-desk/LiveDeskView";
import { CompaqStatusPill } from "./components/live-desk/LiveConnectionControl";
import { loadLiveConnection, saveLiveUrl, type LiveConnection } from "./components/live-desk/live-client";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { McptStatusPill, QuantLabView } from "./components/quant-lab/QuantLabView";
import { evaluatePine, pineStudyResponse, type SavedPineScript } from "./lib/pine-sidecar-client";
import {
  ComparisonChart,
  LayoutPicker,
  initialSelection,
  layouts,
  loadGridSyncSettings,
  readLayout,
  saveGridSyncSettings,
  type ChartLayout,
  type GridSyncSettings,
} from "./components/chart-layout";
import { WorkspaceSwitcher } from "./components/workspace-switcher";
import { WidgetsPanel } from "./panels/widgets-panel";
import { ChartChatPanel } from "./panels/chart-chat-panel";
import {
  createDefaultWorkspace,
  loadWorkspacesState,
  saveWorkspacesState,
  type AvalonWorkspace,
  type TerminalWidgetItem,
  type WorkspacesState,
} from "./workspaces/workspace-store";
import { useAppUpdater } from "./updates/app-updater";
import { DEFAULT_VWAP } from "./indicators/vwap-settings";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookState,
  isTauriRuntime,
  OfflineSimTransportAdapter,
  TauriTransportAdapter,
  decodeFrameHeader,
  decodeStreamStatusFrame,
  FrameType,
  ProvenanceTier,
  LIVE_MARKET_DATA_SYMBOLS,
  fetchVestTickerLatest,
  isVestSymbolSupported,
  mapVestSymbolToCanonical,
  type BootConfig,
  type BuiltinStudyKind,
  type HistoricalOhlcBar,
  type MarketDataSourceId,
  type MarketDataSourceRequest,
  type MarketDataStatusDto,
  type PaperAccountSnapshot,
  type ReplayControlAction,
  type ReplayStatusSnapshot,
  type ResolvedSetting,
  type StudyRunRequest,
  type StudyRunResponse,
  type TransportAdapter,
  type WorkspacePatchResult,
  type WorkspaceState,
} from "@avalon/ipc-client";
import {
  ChromeToolbar,
  cloneChartSettings,
  CLASSIC_CANDLE_COLORS,
  DEFAULT_CHART_SETTINGS,
  DEFAULT_CHART_TEMPLATES,
  MONOCHROME_CANDLE_COLORS,
  inferCandleStyle,
  StatusBar,
  UpdatePromptDialog,
  WorkspaceHost,
  type CandleVisualStyle,
  type ChartBarType,
  type ChartSettings,
  type ChartTabItem,
  type ChartSettingsTemplate,
  type MarketDataFeedId,
  type QuickRangePreset,
  applyAppAppearanceToDocument,
  getMarketProviderMeta,
  getAppAppearanceForMode,
  hasStoredAppAppearance,
  isProviderConfigured,
  isValidMarketProviderId,
  loadStoredAppAppearance,
  loadStoredProviderConfigs,
  saveStoredAppAppearance,
  saveStoredProviderConfigs,
  type AppAppearanceSettings,
  type MarketProviderConfigMap,
  type MarketProviderId,
  type WorkspaceLayoutMode,
} from "@avalon/ui-chrome";
import {
  DEFAULT_TIMEFRAME_VISIBILITY,
  IndicatorSettingsDialog,
  type IndicatorConfig,
  type IndicatorPriceSource,
} from "./components/indicator-settings-dialog";
import {
  IndicatorsDialog,
  type IndicatorLayerState,
} from "./components/indicators-dialog";
import { LeftDrawingRail, type CursorStyle } from "./components/left-drawing-rail";
import { ReplayBar } from "./components/replay-bar";
import { BacktestPanel } from "./components/backtest-panel";
import {
  closeOpenPosition,
  createBacktestState,
  evaluateReplayBar,
  executeMarketOrder,
  findBarIndexAtOrBefore,
  placePendingOrder,
  replayCursorIndex,
  runStrategyBacktest,
  summarizeBacktest,
  updatePositionBracket,
  type BacktestConfig,
  type BacktestState,
  type BuiltinStrategyParams,
} from "./replay/backtest-engine";
import { runCustomStrategyScript } from "./replay/strategy-script";
import {
  createDefaultAlertDraft,
  evaluateAlertsOnPrice,
  fireDesktopAlertNotification,
  formatAlertConditionSummary,
  formatAlertPrice,
  loadStoredAlertLogs,
  loadStoredAlerts,
  saveStoredAlertLogs,
  saveStoredAlerts,
  type AlertLogEntry,
  type ChartAlert,
} from "./alerts/alert-engine";
import {
  ALERT_SOUND_PRESET_LABELS,
  loadAlertSoundSettings,
  playAlertSound,
  saveAlertSoundSettings,
  type AlertSoundSettings,
} from "./alerts/alert-sound";
import {
  buildAlertEmailPayload,
  DEFAULT_ALERT_EMAIL_CONFIG,
  dispatchAlertEmailNotification,
  isAlertEmailConfigured,
  loadAlertEmailConfig,
  saveAlertEmailConfig,
  type AlertEmailConfig,
} from "./alerts/email-alert";
import {
  buildAlertPhonePayload,
  DEFAULT_ALERT_PHONE_CONFIG,
  dispatchAlertPhoneNotification,
  getPhoneDestinationLabel,
  isAlertPhoneConfigured,
  loadAlertPhoneConfig,
  saveAlertPhoneConfig,
  type AlertPhoneConfig,
} from "./alerts/phone-alert";
import { AlertDialog } from "./components/alert-dialog";
import { AlertsPanel, type AlertsPanelSubTab } from "./components/alerts-panel";
import { AlertToastStack, type AlertToastItem } from "./components/alert-toast-stack";
import {
  ObjectTreePanel,
  type DataWindowSnapshot,
  type DrawingGroupNode,
  type ObjectTreeIndicatorItem,
} from "./components/object-tree-panel";
import {
  checkBracketHit,
  checkLimitOrderTriggered,
  deriveLiveChartBracketTargets,
  orderBracketKey,
  positionBracketKey,
  type DraftLimitOrder,
  type OrderBracket,
  type OrderBracketMap,
} from "./trading/live-order-brackets";
import { RightIconRail, type RightDrawerTab } from "./components/right-icon-rail";
import { formatDisplaySymbol, getSymbolMeta, WATCHLIST_SYMBOLS } from "./data/symbols";
import {
  loadStoredFavorites,
  saveStoredFavorites,
  type DrawingObject,
  type DrawingToolKind,
  type PlacedDrawingKind,
} from "./drawings/drawing-engine";
import {
  ChartPanel,
  type ChartHistoryActions,
  type ChartSeriesSnapshot,
  type StudyOverlaySeries,
} from "./panels/chart-panel";
import { DomLadderPanel } from "./panels/dom-ladder-panel";
import { TimeAndSalesPanel } from "./panels/time-and-sales-panel";
import { PaperOmsPanel } from "./panels/paper-oms-panel";
import { SymbolSearchDialog, type SymbolSearchMode } from "./components/symbol-search-dialog";
import {
  fetchNodeHealth,
  loadStoredRemoteNodeUrl,
  saveNodeDiscordWebhook,
  saveStoredRemoteNodeUrl,
  setRemoteNodeTransport,
  syncNodeAlerts,
  testNodeDiscord,
} from "./data/avalon-node-client";
import { WatchlistPanel, type WatchlistItemEntry } from "./panels/watchlist-panel";
import type { OverlayVisibility } from "./render/webgl2-orderflow-overlay";

const DEFAULT_BOOT_CONFIG: BootConfig = {
  updates_check_on_startup: false,
  live_armed: false,
  offline_mode: true,
};

const DEFAULT_PAPER_ACCOUNT: PaperAccountSnapshot = {
  mode: "PAPER / SIM",
  live_armed: false,
  net_position_e9: {},
  orders: [],
};

const DEFAULT_REPLAY_STATUS: ReplayStatusSnapshot = {
  playing: false,
  speed: "1x",
  cursor: 0,
  total_ticks: 2000,
  bars_sealed: 0,
  final_vwap_e9: null,
  sha256_hex: "0".repeat(64),
  determinism_verified: false,
};

const STUDY_COLORS: Record<string, string> = {
  sma: "#38bdf8",
  ema: "#f59e0b",
  vwap: "#2962ff",
  wilder_rsi: "#34d399",
  cvd: "#22d3ee",
  footprint_delta: "#e879f9",
  luau: "#fb7185",
};

const CHART_SETTINGS_STORAGE_KEY = "avalon.chartSettings.v1";
const CHART_TEMPLATES_STORAGE_KEY = "avalon.chartTemplates.v1";
const RIGHT_DRAWER_WIDTH_STORAGE_KEY = "avalon.rightDrawerWidth.v1";
const WATCHLIST_WIDTH_STORAGE_KEY = "avalon.watchlistWidth.v1";
const DEFAULT_WATCHLIST_WIDTH = 248;
const MIN_WATCHLIST_WIDTH = 248;
const DEFAULT_RIGHT_DRAWER_WIDTH = 312;
// Minimum width where all Watchlist columns (Symbol/Provider, Last, Chg, Chg%),
// flag ribbon, padding, and active symbol detail footer fit without clipping.
const MIN_RIGHT_DRAWER_WIDTH = 308;
const MAX_RIGHT_DRAWER_WIDTH = 520;

function getMaxRightDrawerWidth(): number {
  if (typeof window === "undefined") return MAX_RIGHT_DRAWER_WIDTH;
  return Math.max(
    MIN_RIGHT_DRAWER_WIDTH,
    Math.min(MAX_RIGHT_DRAWER_WIDTH, Math.floor(window.innerWidth * 0.45)),
  );
}

function clampRightDrawerWidth(width: number): number {
  return Math.min(getMaxRightDrawerWidth(), Math.max(MIN_RIGHT_DRAWER_WIDTH, Math.round(width)));
}

function loadStoredRightDrawerWidth(): number {
  if (typeof window === "undefined") return DEFAULT_RIGHT_DRAWER_WIDTH;
  try {
    const raw = window.localStorage.getItem(RIGHT_DRAWER_WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_RIGHT_DRAWER_WIDTH;
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_RIGHT_DRAWER_WIDTH;
    return clampRightDrawerWidth(parsed);
  } catch {
    return DEFAULT_RIGHT_DRAWER_WIDTH;
  }
}

function loadStoredChartSettings(): ChartSettings {
  if (typeof window === "undefined") return cloneChartSettings(DEFAULT_CHART_SETTINGS);
  try {
    const raw = window.localStorage.getItem(CHART_SETTINGS_STORAGE_KEY);
    const bidAskReviewed = window.localStorage.getItem("avalon.bidAskOptIn.v1") === "1";
    window.localStorage.setItem("avalon.bidAskOptIn.v1", "1");
    const classicDefaultApplied = window.localStorage.getItem("avalon.chartDefaultsClassic.v1") === "1";
    window.localStorage.setItem("avalon.chartDefaultsClassic.v1", "1");
    if (!raw) return cloneChartSettings(DEFAULT_CHART_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<ChartSettings>;
    const mergedSymbol = { ...DEFAULT_CHART_SETTINGS.symbol, ...(parsed.symbol ?? {}) };
    if (
      !classicDefaultApplied &&
      mergedSymbol.bodyUpColor.toLowerCase() === MONOCHROME_CANDLE_COLORS.bodyUpColor.toLowerCase() &&
      mergedSymbol.bodyDownColor.toLowerCase() === MONOCHROME_CANDLE_COLORS.bodyDownColor.toLowerCase()
    ) {
      Object.assign(mergedSymbol, CLASSIC_CANDLE_COLORS);
    }
    return {
      symbol: mergedSymbol,
      statusLine: { ...DEFAULT_CHART_SETTINGS.statusLine, ...(parsed.statusLine ?? {}) },
      scales: { ...DEFAULT_CHART_SETTINGS.scales, ...(parsed.scales ?? {}), bidAndAsk: bidAskReviewed ? parsed.scales?.bidAndAsk ?? "hidden" : "hidden" },
      canvas: { ...DEFAULT_CHART_SETTINGS.canvas, ...(parsed.canvas ?? {}) },
      trading: { ...DEFAULT_CHART_SETTINGS.trading, ...(parsed.trading ?? {}) },
      alerts: { ...DEFAULT_CHART_SETTINGS.alerts, ...(parsed.alerts ?? {}) },
      events: { ...DEFAULT_CHART_SETTINGS.events, ...(parsed.events ?? {}) },
    };
  } catch {
    return cloneChartSettings(DEFAULT_CHART_SETTINGS);
  }
}

function loadStoredChartTemplates(): ChartSettingsTemplate[] {
  if (typeof window === "undefined") {
    return DEFAULT_CHART_TEMPLATES.map((t) => ({
      ...t,
      settings: cloneChartSettings(t.settings),
    }));
  }
  try {
    const raw = window.localStorage.getItem(CHART_TEMPLATES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_CHART_TEMPLATES.map((t) => ({
        ...t,
        settings: cloneChartSettings(t.settings),
      }));
    }
    const parsed = JSON.parse(raw) as ChartSettingsTemplate[];
    if (!Array.isArray(parsed)) {
      return DEFAULT_CHART_TEMPLATES.map((t) => ({
        ...t,
        settings: cloneChartSettings(t.settings),
      }));
    }
    const classicTplApplied = window.localStorage.getItem("avalon.chartTemplatesClassic.v1") === "1";
    window.localStorage.setItem("avalon.chartTemplatesClassic.v1", "1");
    return parsed.map((t) => {
      const symbol = { ...DEFAULT_CHART_SETTINGS.symbol, ...(t.settings?.symbol ?? {}) };
      if (
        !classicTplApplied &&
        String(t.id) === "01" &&
        symbol.bodyUpColor.toLowerCase() === MONOCHROME_CANDLE_COLORS.bodyUpColor.toLowerCase() &&
        symbol.bodyDownColor.toLowerCase() === MONOCHROME_CANDLE_COLORS.bodyDownColor.toLowerCase()
      ) {
        Object.assign(symbol, CLASSIC_CANDLE_COLORS);
      }
      return {
        id: String(t.id),
        name: String(t.name),
        settings: {
          symbol,
          statusLine: { ...DEFAULT_CHART_SETTINGS.statusLine, ...(t.settings?.statusLine ?? {}) },
          scales: { ...DEFAULT_CHART_SETTINGS.scales, ...(t.settings?.scales ?? {}) },
          canvas: { ...DEFAULT_CHART_SETTINGS.canvas, ...(t.settings?.canvas ?? {}) },
          trading: { ...DEFAULT_CHART_SETTINGS.trading, ...(t.settings?.trading ?? {}) },
          alerts: { ...DEFAULT_CHART_SETTINGS.alerts, ...(t.settings?.alerts ?? {}) },
          events: { ...DEFAULT_CHART_SETTINGS.events, ...(t.settings?.events ?? {}) },
        },
      };
    });
  } catch {
    return DEFAULT_CHART_TEMPLATES.map((t) => ({
      ...t,
      settings: cloneChartSettings(t.settings),
    }));
  }
}


const OVERLAY_VISIBILITY_STORAGE_KEY = "avalon.overlayVisibility.v1";
const ACTIVE_STUDIES_STORAGE_KEY = "avalon.activeStudies.v1";
const SHOW_VOLUME_STORAGE_KEY = "avalon.showVolume.v1";

interface PersistedStudyEntry {
  id: string;
  label: string;
  builtin: BuiltinStudyKind | null;
  period: number;
  luauScript: string | null;
  config?: IndicatorConfig;
}

const DEFAULT_OVERLAY_VISIBILITY: OverlayVisibility = {
  footprint: false,
  vrvp: false,
  tpo: false,
  heatmap: false,
  tradeBubbles: false,
  deltaBubblesPro: false,
  sessionVp: false,
  deltaProfile: false,
  cvdPane: false,
  gexProfile: false,
  expectedMove: false,
  marketStructure: false,
  vwapKeyLevels: false,
  tradingSessions: false,
};

function loadPersistedOverlayVisibility(): OverlayVisibility {
  if (typeof window === "undefined") return { ...DEFAULT_OVERLAY_VISIBILITY };
  try {
    const raw = window.localStorage.getItem(OVERLAY_VISIBILITY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OVERLAY_VISIBILITY };
    const parsed = JSON.parse(raw) as Partial<OverlayVisibility>;
    return { ...DEFAULT_OVERLAY_VISIBILITY, ...parsed };
  } catch {
    return { ...DEFAULT_OVERLAY_VISIBILITY };
  }
}

function loadPersistedStudies(): PersistedStudyEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ACTIVE_STUDIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PersistedStudyEntry =>
        Boolean(item) && typeof item === "object" && typeof (item as PersistedStudyEntry).id === "string",
    );
  } catch {
    return [];
  }
}

function sanitizeFiniteSeries(values: readonly number[] | undefined): number[] {
  if (!values || values.length === 0) return [];
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    out[i] = typeof v === "number" && Number.isFinite(v) ? v : 0;
  }
  return out;
}

function extractPriceSource(snap: ChartSeriesSnapshot, source: IndicatorPriceSource): number[] {
  const closes = sanitizeFiniteSeries(snap.closes);
  if (source === "close") return closes;
  const opens = snap.opens ?? closes;
  const highs = snap.highs ?? closes;
  const lows = snap.lows ?? closes;
  const n = closes.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const o = opens[i] ?? closes[i];
    const h = highs[i] ?? closes[i];
    const l = lows[i] ?? closes[i];
    const c = closes[i];
    if (source === "open") out[i] = o;
    else if (source === "high") out[i] = h;
    else if (source === "low") out[i] = l;
    else if (source === "hl2") out[i] = (h + l) / 2;
    else if (source === "hlc3") out[i] = (h + l + c) / 3;
    else out[i] = (o + h + l + c) / 4;
  }
  return out;
}

export interface AppProps {
  transport?: TransportAdapter;
  launchComplete?: boolean;
}


const WATCHLIST_STORAGE_KEY = "avalon.watchlist.v1";

function loadStoredWatchlist(): WatchlistItemEntry[] {
  const defaults: WatchlistItemEntry[] = WATCHLIST_SYMBOLS.map((m) => ({
    symbol: m.symbol,
    providerId: m.defaultProvider,
    flag: null,
  }));
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as WatchlistItemEntry[];
    if (!Array.isArray(parsed) || parsed.length === 0) return defaults;
    return parsed
      .filter((x) => x && typeof x.symbol === "string")
      .map((x) => ({
        symbol: x.symbol,
        providerId:
          x.providerId && isValidMarketProviderId(x.providerId)
            ? x.providerId
            : getSymbolMeta(x.symbol).defaultProvider,
        flag: x.flag ?? null,
      }));
  } catch {
    return defaults;
  }
}

const STUDY_SETTINGS_KEY = "avalon.indicator.latest-settings.v1";

function loadLatestStudySettings(key: string): IndicatorConfig | null {
  try {
    const stored = JSON.parse(localStorage.getItem(STUDY_SETTINGS_KEY) ?? "{}");
    const config = stored?.[key];
    return config && typeof config === "object" && !Array.isArray(config) ? config as IndicatorConfig : null;
  } catch {
    return null;
  }
}

function saveLatestStudySettings(config: IndicatorConfig): void {
  try {
    const key = config.builtin ? `builtin:${config.builtin}` : `custom:${config.id}`;
    const parsed: unknown = JSON.parse(localStorage.getItem(STUDY_SETTINGS_KEY) ?? "{}");
    const stored = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
    localStorage.setItem(STUDY_SETTINGS_KEY, JSON.stringify({ ...stored, [key]: config }));
  } catch {
    // Storage may be unavailable.
  }
}

export function App({ transport: providedTransport, launchComplete = true }: AppProps) {
  const transport = useMemo<TransportAdapter>(
    () =>
      providedTransport ??
      (isTauriRuntime() ? new TauriTransportAdapter() : new OfflineSimTransportAdapter()),
    [providedTransport],
  );

  const [inspection,inspect]=useState<Snapshot[]>();
  const [workspaceView, setWorkspaceView] = useState("chart-desk");
  const [mcptCores, setMcptCores] = useState<number | null>(null);
  const quantActive = workspaceView === "quant-lab";
  const liveActive = workspaceView === "live-desk";
  const deskActive = workspaceView === "chart-desk";
  const [liveConnection, setLiveConnection] = useState(loadLiveConnection);
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const [liveStrategy, setLiveStrategy] = useState<{ id: string }>();
  const openLiveStrategy = useCallback((identifier: string) => {
    setLiveStrategy({ id: identifier });
    setWorkspaceView("live-desk");
  }, []);
  const connectLive = useCallback((connection: LiveConnection) => {
    saveLiveUrl(connection.url);
    setLiveCount(null);
    setLiveConnection(connection);
  }, []);

  const [bootHydrated, setBootHydrated] = useState(false);
  const [bootConfig, setBootConfig] = useState<BootConfig>(DEFAULT_BOOT_CONFIG);
  const [symbol, setSymbol] = useState<string>("BTC/USD");
  const [timeframe, setTimeframe] = useState<string>("D");
  const [tabs, setTabs] = useState<Array<{ id: string; symbol: string; timeframe: string }>>([
    { id: "tab-1", symbol: "BTC/USD", timeframe: "D" },
  ]);
  const sourceRequestRef = useRef(0);
  const [marketStreamReady, setMarketStreamReady] = useState(true);
  const [dataSource, setDataSource] = useState<MarketDataFeedId>("paper_sim");
  const [dataSourceConnected, setDataSourceConnected] = useState<boolean>(true);
  const [dataSourceError, setDataSourceError] = useState<string | null>(null);
  const [activeTabId, setActiveTabId] = useState<string>("tab-1");
  const [alerts, setAlerts] = useState<ChartAlert[]>(() => loadStoredAlerts());
  const [alertLogs, setAlertLogs] = useState<AlertLogEntry[]>(() => loadStoredAlertLogs());
  const [emailConfig, setEmailConfig] = useState<AlertEmailConfig>(DEFAULT_ALERT_EMAIL_CONFIG);
  const emailConfigRef = useRef<AlertEmailConfig>(emailConfig);
  emailConfigRef.current = emailConfig;
  const [phoneConfig, setPhoneConfig] = useState<AlertPhoneConfig>(DEFAULT_ALERT_PHONE_CONFIG);
  const phoneConfigRef = useRef<AlertPhoneConfig>(phoneConfig);
  phoneConfigRef.current = phoneConfig;
  const [soundSettings, setSoundSettings] = useState<AlertSoundSettings>(() =>
    loadAlertSoundSettings(),
  );
  const soundSettingsRef = useRef<AlertSoundSettings>(soundSettings);
  soundSettingsRef.current = soundSettings;
  const [alertToasts, setAlertToasts] = useState<AlertToastItem[]>([]);
  const [alertsSubTab, setAlertsSubTab] = useState<AlertsPanelSubTab>("alerts");

  const pushAlertToast = useCallback((toast: AlertToastItem) => {
    setAlertToasts((prev) => [toast, ...prev].slice(0, 6));
  }, []);

  const dismissAlertToast = useCallback((toastId: string) => {
    setAlertToasts((prev) => prev.filter((item) => item.id !== toastId));
  }, []);

  useEffect(() => {
    let active = true;
    void loadAlertEmailConfig().then((loaded) => {
      if (active) setEmailConfig(loaded);
    });
    void loadAlertPhoneConfig().then((loaded) => {
      if (active) setPhoneConfig(loaded);
    });
    return () => {
      active = false;
    };
  }, []);
  const [alertDialogState, setAlertDialogState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    alert: ChartAlert | null;
  }>({ open: false, mode: "create", alert: null });
  const alertsRef = useRef<ChartAlert[]>(alerts);
  alertsRef.current = alerts;
  const prevPriceBySymbolRef = useRef<Map<string, number>>(new Map());
  const [alertsCount, setAlertsCount] = useState<number>(() =>
    loadStoredAlerts().filter((a) => a.status === "active").length,
  );
  const [objectTreeSubTab, setObjectTreeSubTab] = useState<"tree" | "data">("tree");
  const [drawingGroups, setDrawingGroups] = useState<DrawingGroupNode[]>(() => {
    if (typeof window === "undefined" || !window.localStorage) return [];
    try {
      const raw = window.localStorage.getItem("avalon.drawing_groups.v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as DrawingGroupNode[]) : [];
    } catch {
      return [];
    }
  });
  const [objectTreeIndicatorOrder, setObjectTreeIndicatorOrder] = useState<string[]>(() => {
    if (typeof window === "undefined" || !window.localStorage) return [];
    try {
      const raw = window.localStorage.getItem("avalon.object_tree_indicator_order.v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
      return [];
    }
  });
  const [drawingsSnapshot, setDrawingsSnapshot] = useState<readonly DrawingObject[]>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [indicatorHiddenState, setIndicatorHiddenState] = useState<{
    hiddenStudyIds: ReadonlySet<string>;
    hiddenOrderflowLayers: ReadonlySet<keyof OverlayVisibility>;
    volumeHidden: boolean;
  }>({
    hiddenStudyIds: new Set(),
    hiddenOrderflowLayers: new Set(),
    volumeHidden: false,
  });
  const [dataWindowSnapshot, setDataWindowSnapshot] = useState<DataWindowSnapshot | null>(null);
  const [stateRev, setStateRev] = useState<number>(0);
  const [bookState, setBookState] = useState<number>(BookState.Live);
  const [provenanceTier, setProvenanceTier] = useState<number>(ProvenanceTier.ExactTickAggr);
  const [droppedTotal, setDroppedTotal] = useState<number>(0);
  const [account, setAccount] = useState<PaperAccountSnapshot>(DEFAULT_PAPER_ACCOUNT);
  const accountRef = useRef<PaperAccountSnapshot>(DEFAULT_PAPER_ACCOUNT);
  accountRef.current = account;
  const [liveOrderBrackets, setLiveOrderBrackets] = useState<OrderBracketMap>(() => {
    if (typeof window === "undefined" || !window.localStorage) return {};
    try {
      const raw = window.localStorage.getItem("avalon.live_order_brackets.v1");
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as OrderBracketMap) : {};
    } catch {
      return {};
    }
  });
  const liveOrderBracketsRef = useRef<OrderBracketMap>(liveOrderBrackets);
  liveOrderBracketsRef.current = liveOrderBrackets;
  const bracketClosingSymbolsRef = useRef<Set<string>>(new Set());
  const fillingLimitOrdersRef = useRef<Set<string>>(new Set());
  const [draftLimitOrder, setDraftLimitOrder] = useState<DraftLimitOrder | null>(null);
  const [replayStatus, setReplayStatus] = useState<ReplayStatusSnapshot>(DEFAULT_REPLAY_STATUS);
  const [activeStudies, setActiveStudies] = useState<StudyRunResponse[]>([]);
  const [studyConfigs, setStudyConfigs] = useState<Record<string, IndicatorConfig>>({});
  const [studyPreview, setStudyPreview] = useState<IndicatorConfig | null>(null);
  const [editingStudyId, setEditingStudyId] = useState<string | null>(null);
  const [studyError, setStudyError] = useState<string | null>(null);
  const [settings, setSettings] = useState<ResolvedSetting[]>([]);
  const [exportedToml, setExportedToml] = useState<string | null>(null);
  const [layoutEpoch, setLayoutEpoch] = useState<number>(0);
  const [compactDensity, setCompactDensity] = useState<boolean>(true);
  const [showProvenanceOverlay, setShowProvenanceOverlay] = useState<boolean>(true);

  // Institutional layout & chart chrome state
  const [chartLayout, setChartLayout] = useState(readLayout);
  const [gridSync, setGridSync] = useState<GridSyncSettings>(loadGridSyncSettings);
  const [workspacesState, setWorkspacesState] = useState<WorkspacesState>(() =>
    loadWorkspacesState({ symbol, timeframe, dataSource, chartLayout }),
  );
  const activeWorkspace = useMemo(
    () =>
      workspacesState.workspaces.find((w) => w.id === workspacesState.activeId) ??
      workspacesState.workspaces[0],
    [workspacesState],
  );
  const [activePane, setActivePane] = useState(1);
  const watchlistVariantParam = new URLSearchParams(window.location.search).get("watchlist");
  const watchlistVariant = watchlistVariantParam === "compact" ? "compact" : "slim";
  const [comparisonSelections, setComparisonSelections] = useState(() => Object.fromEntries(
    Array.from({ length: 15 }, (_, idx) => idx + 2).map((pane) => [pane, initialSelection(pane, symbol, timeframe)]),
  ) as Record<number, { symbol: string; timeframe: string }>);
  const [chartGridHost, setChartGridHost] = useState<HTMLDivElement | null>(null);
  const { rows, columns } = layouts[chartLayout];
  const handleGridSyncChange = useCallback((next: GridSyncSettings) => {
    setGridSync(next);
    saveGridSyncSettings(next);
  }, []);
  const selectLayout = useCallback((next: ChartLayout) => {
    setLayoutMode("focus");
    setChartLayout(next);
    setActivePane(1);
    try { localStorage.setItem("avalon.chartLayout.v1", next); } catch { /* Storage is optional. */ }
  }, []);

  // Auto-save active workspace whenever symbol, timeframe, dataSource, chartLayout, or gridSync changes
  useEffect(() => {
    setWorkspacesState((prev) => {
      const cur = prev.workspaces.find((w) => w.id === prev.activeId);
      if (
        cur &&
        cur.symbol === symbol &&
        cur.timeframe === timeframe &&
        cur.dataSource === dataSource &&
        cur.chartLayout === chartLayout &&
        cur.gridSync.symbol === gridSync.symbol &&
        cur.gridSync.interval === gridSync.interval &&
        cur.gridSync.crosshair === gridSync.crosshair &&
        cur.gridSync.time === gridSync.time
      ) {
        return prev;
      }
      const next: WorkspacesState = {
        ...prev,
        workspaces: prev.workspaces.map((w) =>
          w.id === prev.activeId
            ? {
                ...w,
                symbol,
                timeframe,
                dataSource,
                chartLayout,
                gridSync,
                updatedAtMs: Date.now(),
              }
            : w,
        ),
      };
      saveWorkspacesState(next);
      return next;
    });
  }, [symbol, timeframe, dataSource, chartLayout, gridSync]);

  const handleUpdateWorkspaceWidgets = useCallback((nextWidgets: TerminalWidgetItem[]) => {
    setWorkspacesState((prev) => {
      const next: WorkspacesState = {
        ...prev,
        workspaces: prev.workspaces.map((w) =>
          w.id === prev.activeId ? { ...w, widgets: nextWidgets, updatedAtMs: Date.now() } : w,
        ),
      };
      saveWorkspacesState(next);
      return next;
    });
  }, []);
  const [layoutMode, setLayoutMode] = useState<WorkspaceLayoutMode>("focus");
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [rightTab, setRightTab] = useState<RightDrawerTab>("watchlist");

  // Alt+Z toggles distraction-free Zen / Simple Mode; Escape exits Zen Mode.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "z" || e.key === "Z" || e.code === "KeyZ")) {
        e.preventDefault();
        setZenMode((v) => !v);
      } else if (e.key === "Escape" && zenMode) {
        setZenMode(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [zenMode]);
  const [domSubTab, setDomSubTab] = useState<"dom" | "tape">("dom");
  // Prevent stale persisted Paper Sim positions (e.g. from paper_oms.sqlite) from ghost-appearing
  // when switching to a live market data provider unless the user actively submits a paper order
  // on that live feed during the session.
  const [liveFeedPaperTradingActive, setLiveFeedPaperTradingActive] = useState<Set<string>>(() => new Set());
  const [externalLiveTick, setExternalLiveTick] = useState<{ symbol: string; price: number; tsMs: number } | null>(null);
  const [rightDrawerWidth, setRightDrawerWidth] = useState<number>(loadStoredRightDrawerWidth);
  const [watchlistWidth, setWatchlistWidth] = useState(() => {
    try { return Math.min(getMaxRightDrawerWidth(), Math.max(MIN_WATCHLIST_WIDTH, Number(localStorage.getItem(WATCHLIST_WIDTH_STORAGE_KEY)) || DEFAULT_WATCHLIST_WIDTH)); }
    catch { return DEFAULT_WATCHLIST_WIDTH; }
  });
  const activeDrawerWidth = rightTab === "watchlist" ? watchlistWidth : rightDrawerWidth;
  const [isResizingRightDrawer, setIsResizingRightDrawer] = useState<boolean>(false);
  const rightResizeDragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(RIGHT_DRAWER_WIDTH_STORAGE_KEY, String(rightDrawerWidth));
    } catch {
      // ignore storage failures
    }
  }, [rightDrawerWidth]);

  useEffect(() => {
    try { localStorage.setItem(WATCHLIST_WIDTH_STORAGE_KEY, String(watchlistWidth)); } catch { /* Storage is optional. */ }
  }, [watchlistWidth]);

  useEffect(() => {
    const handleWindowResize = () => {
      setRightDrawerWidth((curr) => clampRightDrawerWidth(curr));
      setWatchlistWidth((curr) => Math.min(getMaxRightDrawerWidth(), Math.max(MIN_WATCHLIST_WIDTH, curr)));
    };
    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, []);

  const handleRightResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      rightResizeDragRef.current = { startX: e.clientX, startWidth: activeDrawerWidth };
      setIsResizingRightDrawer(true);
    },
    [activeDrawerWidth],
  );

  const handleRightResizePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = rightResizeDragRef.current;
    if (!drag) return;
    const delta = drag.startX - e.clientX;
    if (rightTab === "watchlist") setWatchlistWidth(Math.min(getMaxRightDrawerWidth(), Math.max(MIN_WATCHLIST_WIDTH, Math.round(drag.startWidth + delta))));
    else setRightDrawerWidth(clampRightDrawerWidth(drag.startWidth + delta));
  }, [rightTab]);

  const handleRightResizePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!rightResizeDragRef.current) return;
    rightResizeDragRef.current = null;
    setIsResizingRightDrawer(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const handleRightResizeKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 24 : 12;
    if (rightTab === "watchlist") {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home") {
        e.preventDefault();
        setWatchlistWidth((curr) => e.key === "Home" ? DEFAULT_WATCHLIST_WIDTH : Math.min(getMaxRightDrawerWidth(), Math.max(MIN_WATCHLIST_WIDTH, curr + (e.key === "ArrowLeft" ? step : -step))));
      }
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setRightDrawerWidth((curr) => clampRightDrawerWidth(curr + step));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setRightDrawerWidth((curr) => clampRightDrawerWidth(curr - step));
    } else if (e.key === "Home") {
      e.preventDefault();
      setRightDrawerWidth(DEFAULT_RIGHT_DRAWER_WIDTH);
    }
  }, [rightTab]);
  const [replayOpen, setReplayOpen] = useState<boolean>(false);
  const [replayBars, setReplayBars] = useState<readonly HistoricalOhlcBar[]>([]);
  const [replaySourceLabel, setReplaySourceLabel] = useState<string>("Paper Sim");
  const [replayCursorTime, setReplayCursorTime] = useState<number | null>(null);
  const replayCursor = replayCursorIndex(replayBars, replayCursorTime);
  const replayDatasetRef = useRef<readonly HistoricalOhlcBar[]>([]);
  const [replayCutMode, setReplayCutMode] = useState<boolean>(false);
  const [replayQty, setReplayQty] = useState<number>(0.1);
  const [backtestDrawerOpen, setBacktestDrawerOpen] = useState<boolean>(false);
  const [backtestState, setBacktestState] = useState<BacktestState>(() => createBacktestState());
  const replayStartTimeRef = useRef<number | null>(null);
  const [chartSettings, setChartSettings] = useState<ChartSettings>(loadStoredChartSettings);
  const [chartTemplates, setChartTemplates] = useState<ChartSettingsTemplate[]>(
    loadStoredChartTemplates,
  );
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<string>("symbol");
  const [highlightProviderId, setHighlightProviderId] = useState<MarketProviderId | null>(null);
  const [appAppearance, setAppAppearance] = useState<AppAppearanceSettings>(()=>hasStoredAppAppearance()?loadStoredAppAppearance():getAppAppearanceForMode("dark"));
  const appearanceIsExplicitRef = useRef(hasStoredAppAppearance());
  const [providerConfigs, setProviderConfigs] = useState<MarketProviderConfigMap>(
    loadStoredProviderConfigs,
  );
  const [watchlistItems, setWatchlistItems] = useState<WatchlistItemEntry[]>(loadStoredWatchlist);
  const [activeProviderId, setActiveProviderId] = useState<MarketProviderId>("paper_sim");
  const [mobileServerStatus, setMobileServerStatus] = useState<
    import("@avalon/ui-chrome").MobileServerStatus | null
  >(null);
  const [mobileServerBusy, setMobileServerBusy] = useState<boolean>(false);
  const [mobileServerError, setMobileServerError] = useState<string | null>(null);
  const [remoteNodeUrl, setRemoteNodeUrl] = useState<string>(loadStoredRemoteNodeUrl);
  const [remoteNodeStatus, setRemoteNodeStatus] = useState<{
    connected: boolean;
    hostname?: string;
    heatmapRows?: number;
    tradeRows?: number;
    gexRows?: number;
    candleRows?: number;
    activeAlerts?: number;
    discordConfigured?: boolean;
    error?: string | null;
  } | null>(null);

  const refreshRemoteNodeHealth = useCallback((url: string) => {
    if (!url) {
      setRemoteNodeStatus(null);
      return;
    }
    void fetchNodeHealth(url)
      .then((h) => {
        setRemoteNodeStatus({
          connected: Boolean(h.ok),
          hostname: h.hostname,
          heatmapRows: h.heatmap_rows,
          tradeRows: h.trade_rows ?? 0,
          gexRows: h.gex_rows ?? 0,
          candleRows: h.candle_rows ?? 0,
          activeAlerts: h.active_alerts,
          discordConfigured: h.discord_configured,
          error: null,
        });
      })
      .catch((err) => {
        setRemoteNodeStatus({
          connected: false,
          error: `Could not reach ${url} (${String(err)})`,
        });
      });
  }, []);

  useEffect(() => {
    setRemoteNodeTransport(transport);
    return () => setRemoteNodeTransport(null);
  }, [transport]);

  useEffect(() => {
    if (!remoteNodeUrl) {
      setRemoteNodeStatus(null);
      return;
    }
    refreshRemoteNodeHealth(remoteNodeUrl);
    const id = window.setInterval(() => refreshRemoteNodeHealth(remoteNodeUrl), 30_000);
    return () => window.clearInterval(id);
  }, [remoteNodeUrl, refreshRemoteNodeHealth]);

  // Automatically sync desktop chart alerts to the 24/7 remote Avalon Node for Discord notifications
  useEffect(() => {
    if (!remoteNodeUrl) return;
    const timer = window.setTimeout(() => {
      void syncNodeAlerts(remoteNodeUrl, alerts)
        .then((res) => {
          setRemoteNodeStatus((prev) =>
            prev ? { ...prev, connected: true, activeAlerts: res.active_alerts, error: null } : prev,
          );
        })
        .catch(() => {});
    }, 300);
    return () => window.clearTimeout(timer);
  }, [remoteNodeUrl, alerts]);

  const handleSaveRemoteNodeUrl = useCallback(
    (nextUrl: string) => {
      const saved = saveStoredRemoteNodeUrl(nextUrl);
      setRemoteNodeUrl(saved);
      if (saved) {
        refreshRemoteNodeHealth(saved);
      } else {
        setRemoteNodeStatus(null);
      }
    },
    [refreshRemoteNodeHealth],
  );

  const handleSaveRemoteDiscordWebhook = useCallback(
    async (webhookUrl: string) => {
      if (!remoteNodeUrl) throw new Error("Connect a server URL first");
      const res = await saveNodeDiscordWebhook(remoteNodeUrl, webhookUrl);
      setRemoteNodeStatus((prev) =>
        prev ? { ...prev, discordConfigured: res.discord_configured } : prev,
      );
    },
    [remoteNodeUrl],
  );

  const handleTestRemoteDiscord = useCallback(
    async (webhookUrl?: string) => {
      if (!remoteNodeUrl) throw new Error("Connect a server URL first");
      await testNodeDiscord(remoteNodeUrl, webhookUrl);
      refreshRemoteNodeHealth(remoteNodeUrl);
    },
    [remoteNodeUrl, refreshRemoteNodeHealth],
  );

  useEffect(() => {
    void transport
      .invokeJson<Record<string, never>, import("@avalon/ui-chrome").MobileServerStatus>(
        "get_mobile_server_status",
        {},
      )
      .then((res) => setMobileServerStatus(res))
      .catch(() => {});
  }, [transport]);

  const handleStartMobileServer = useCallback(
    (port?: number) => {
      setMobileServerBusy(true);
      setMobileServerError(null);
      void transport
        .invokeJson<{ port?: number }, import("@avalon/ui-chrome").MobileServerStatus>(
          "start_mobile_server",
          port ? { port } : {},
        )
        .then((res) => setMobileServerStatus(res))
        .catch((err: unknown) => {
          setMobileServerError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => setMobileServerBusy(false));
    },
    [transport],
  );

  const handleStopMobileServer = useCallback(() => {
    setMobileServerBusy(true);
    setMobileServerError(null);
    void transport
      .invokeJson<Record<string, never>, import("@avalon/ui-chrome").MobileServerStatus>(
        "stop_mobile_server",
        {},
      )
      .then((res) => setMobileServerStatus(res))
      .catch((err: unknown) => {
        setMobileServerError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setMobileServerBusy(false));
  }, [transport]);

  const appUpdates = useAppUpdater();
  const [symbolSearchOpen, setSymbolSearchOpen] = useState<boolean>(false);
  const [symbolSearchQuery, setSymbolSearchQuery] = useState<string>("");
  const [symbolSearchMode, setSymbolSearchMode] = useState<SymbolSearchMode>("switch");

  useEffect(() => {
    applyAppAppearanceToDocument(appAppearance);
  }, [appAppearance]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const syncSystemAppearance = () => {
      if (!appearanceIsExplicitRef.current) setAppAppearance(getAppAppearanceForMode("dark"));
    };
    media.addEventListener("change", syncSystemAppearance);
    return () => media.removeEventListener("change", syncSystemAppearance);
  }, []);

  const handleAppAppearanceChange = useCallback((next: AppAppearanceSettings) => {
    appearanceIsExplicitRef.current = true;
    setAppAppearance(next);
    saveStoredAppAppearance(next);
  }, []);

  const handleProviderConfigsChange = useCallback((next: MarketProviderConfigMap) => {
    setProviderConfigs(next);
    saveStoredProviderConfigs(next);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(watchlistItems));
    } catch {
      // ignore storage quota errors
    }
  }, [watchlistItems]);

  const openSettingsAtTab = useCallback((tab: string, providerId?: MarketProviderId) => {
    setSettingsInitialTab(tab);
    setHighlightProviderId(providerId ?? null);
    setSettingsOpen(true);
  }, []);
  const [studiesSlot, setStudiesSlot] = useState<HTMLDivElement | null>(null);
  const [indicatorsOpen, setIndicatorsOpen] = useState<boolean>(false);
  const [overlayVisibility, setOverlayVisibility] = useState<OverlayVisibility>(() =>
    loadPersistedOverlayVisibility(),
  );
  const [showVolume, setShowVolume] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(SHOW_VOLUME_STORAGE_KEY);
      if (saved === "true") return true;
      if (saved === "false") return false;
    }
    return chartSettings.statusLine.volume;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(OVERLAY_VISIBILITY_STORAGE_KEY, JSON.stringify(overlayVisibility));
    } catch {
      // ignore storage quota errors
    }
  }, [overlayVisibility]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(SHOW_VOLUME_STORAGE_KEY, String(showVolume));
    } catch {
      // ignore storage quota errors
    }
  }, [showVolume]);
  const [candleStyle, setCandleStyle] = useState<CandleVisualStyle>(() => inferCandleStyle(chartSettings));
  const [barType, setBarType] = useState<ChartBarType>("candles");

  const handleBarTypeChange = useCallback((next: ChartBarType) => {
    setBarType(next);
    if (next === "volume_footprint") {
      setOverlayVisibility((prev) => ({ ...prev, footprint: true }));
    } else if (next === "tpo") {
      setOverlayVisibility((prev) => ({ ...prev, tpo: true }));
    } else if (next === "session_vp") {
      setOverlayVisibility((prev) => ({ ...prev, vrvp: true }));
    }
  }, []);
  const [activeTool, setActiveTool] = useState<DrawingToolKind>("cursor");
  const [cursorStyle, setCursorStyle] = useState<CursorStyle>(() => {
    try {
      const saved = localStorage.getItem("avalon.cursorStyle.v1");
      if (saved === "cross" || saved === "dot" || saved === "arrow" || saved === "eraser") return saved;
    } catch {
      // ignore
    }
    return "cross";
  });
  const handleSelectCursorStyle = useCallback((next: CursorStyle) => {
    setCursorStyle(next);
    try {
      localStorage.setItem("avalon.cursorStyle.v1", next);
    } catch {
      // ignore
    }
  }, []);
  const [magnetEnabled, setMagnetEnabled] = useState<boolean>(false);
  const [cmdHeld, setCmdHeld] = useState<boolean>(false);
  useEffect(() => {
    const isEditable = (target: EventTarget | null) =>      target instanceof HTMLInputElement ||      target instanceof HTMLTextAreaElement ||      target instanceof HTMLSelectElement ||      (target instanceof HTMLElement && target.isContentEditable);
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.key === "Meta" || e.key === "Control") setCmdHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Meta" || e.key === "Control") setCmdHeld(false);
    };
    const onBlur = () => setCmdHeld(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  const [showFloatingBar, setShowFloatingBar] = useState<boolean>(true);
  const [stayInDrawingMode, setStayInDrawingMode] = useState<boolean>(false);
  const [drawingsLocked, setDrawingsLocked] = useState<boolean>(false);
  const [drawingsHidden, setDrawingsHidden] = useState<boolean>(false);
  const [favoriteTools, setFavoriteTools] = useState<PlacedDrawingKind[]>(loadStoredFavorites);
  const [activeIconStamp, setActiveIconStamp] = useState<string>("★");
  const [activeRange, setActiveRange] = useState<QuickRangePreset>("1Y");
  const [autoScale, setAutoScale] = useState<boolean>(true);
  const [logScale, setLogScale] = useState<boolean>(false);
  const [historyMeta, setHistoryMeta] = useState<{
    canUndo: boolean;
    canRedo: boolean;
    count: number;
  }>({ canUndo: false, canRedo: false, count: 0 });
  const [livePrices, setLivePrices] = useState<
    Record<string, { last: number; change: number; changePct: number }>
  >({});

  const chartHistoryActionsRef = useRef<ChartHistoryActions | null>(null);
  const [comparisonTools, setComparisonTools] = useState<Record<number, DrawingToolKind>>({});
  const [comparisonHistory, setComparisonHistory] = useState<Record<number, typeof historyMeta>>({});
  const [comparisonActions] = useState(() => Object.fromEntries([2, 3, 4].map((pane) =>
    [pane, { current: null as ChartHistoryActions | null }])));
  const focusedPane = layoutMode === "focus" ? activePane : 1;
  const focusedSelection = focusedPane === 1 ? { symbol, timeframe } : comparisonSelections[focusedPane];
  const updateFocusedSelection = (patch: Partial<{ symbol: string; timeframe: string }>) => {
    setComparisonSelections((prev) => ({ ...prev, [focusedPane]: { ...prev[focusedPane], ...patch } }));
  };
  const focusedHistory = focusedPane === 1 ? historyMeta : comparisonHistory[focusedPane];
  const focusedActions = focusedPane === 1 ? chartHistoryActionsRef : comparisonActions[focusedPane];
  const selectFocusedTool = (tool: DrawingToolKind) => {
    if (focusedPane === 1) setActiveTool(tool);
    else setComparisonTools((prev) => ({ ...prev, [focusedPane]: tool }));
  };
  const seriesSnapshotRef = useRef<ChartSeriesSnapshot>({
    times: [],
    closes: [],
    volumes: [],
    buyVolumes: [],
    sellVolumes: [],
  });

  // The chart mounts behind the intro. Measure after the terminal is visible and hydrated.
  useEffect(() => {
    if (transport.kind !== "tauri" || !launchComplete || !bootHydrated) return;
    let cancelled = false;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (cancelled) return;
        const firstPaintMs = Math.max(0, Math.round(performance.now()));
        void transport
          .invokeJson<{ first_paint_ms: number }, void>("report_ui_ready", {
            first_paint_ms: firstPaintMs,
          })
          .catch(() => {});
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      if (raf2 !== 0) cancelAnimationFrame(raf2);
    };
  }, [transport, launchComplete, bootHydrated]);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const [cfg, ws, acct, rep, cfgCascade] = await Promise.all([
          transport.invokeJson<Record<string, never>, BootConfig>("get_boot_config", {}),
          transport.invokeJson<Record<string, never>, WorkspaceState>("get_workspace_state", {}),
          transport.invokeJson<Record<string, never>, PaperAccountSnapshot>("get_paper_account", {}),
          transport.invokeJson<Record<string, never>, ReplayStatusSnapshot>("get_replay_status", {}),
          transport.invokeJson<Record<string, never>, ResolvedSetting[]>("get_settings_cascade", {}),
        ]);
        if (!mounted) return;
        setBootConfig(cfg);
        setStateRev(ws.state_rev);
        if (ws.state_rev > 0 && ws.link_group_symbols.A) {
          setSymbol(ws.link_group_symbols.A);
        }
        setAccount(acct);
        setReplayStatus(rep);
        setSettings(cfgCascade);
        setBootHydrated(true);
      } catch {
        // Keep safe offline defaults (updates_check_on_startup=false, live_armed=false)
      }
    })();

    const unsub = transport.subscribeBinary(1, (buf) => {
      try {
        const hdr = decodeFrameHeader(buf);
        if (hdr.frameType === FrameType.STREAM_STATUS_FRAME) {
          const { status } = decodeStreamStatusFrame(buf);
          setBookState(status.bookState);
          setProvenanceTier(status.provenanceTier);
          setDroppedTotal(status.droppedTotal);
        }
      } catch {
        // Ignore non-status frames
      }
    });

    return () => {
      mounted = false;
      unsub();
      transport.dispose?.();
    };
  }, [transport]);

  useEffect(() => {
    if (dataSource === "paper_sim") return;
    let alive = true;
    const pollStatus = () => {
      void transport
        .invokeJson<Record<string, never>, MarketDataStatusDto>("get_market_data_status", {})
        .then((st) => {
          if (!alive) return;
          setDataSourceConnected(st.connected);
          setDataSourceError(st.last_error);
        })
        .catch(() => {});
    };
    pollStatus();
    const handle = setInterval(pollStatus, 1500);
    return () => {
      alive = false;
      clearInterval(handle);
    };
  }, [transport, dataSource]);

  const applyMarketDataSource = useCallback(
    (nextSource: MarketDataFeedId, targetSymbol: string) => {
      const liveSupported =
        nextSource === "vest_ws"
          ? isVestSymbolSupported(targetSymbol)
          : (LIVE_MARKET_DATA_SYMBOLS as readonly string[]).includes(targetSymbol);
      const resolvedSymbol =
        nextSource !== "paper_sim" && !liveSupported ? LIVE_MARKET_DATA_SYMBOLS[0] : targetSymbol;

      if (resolvedSymbol !== targetSymbol) {
        setSymbol(resolvedSymbol);
        setTabs((prev) =>
          prev.map((t) => (t.id === activeTabId ? { ...t, symbol: resolvedSymbol } : t)),
        );
      }

      const request = ++sourceRequestRef.current;
      setMarketStreamReady(false);
      setDataSource(nextSource);
      setDataSourceError(null);
      setDataSourceConnected(nextSource === "paper_sim");

      void transport
        .invokeJson<MarketDataSourceRequest, MarketDataStatusDto>("set_market_data_source", {
          source: nextSource as MarketDataSourceId,
          symbol: resolvedSymbol,
        })
        .then((st) => {
          if (request !== sourceRequestRef.current) return;
          setMarketStreamReady(st.symbol === resolvedSymbol && st.source === nextSource);
          setDataSource(st.source);
          setDataSourceConnected(st.connected);
          setDataSourceError(st.last_error);
        })
        .catch((err: unknown) => {
          if (request !== sourceRequestRef.current) return;
          setDataSourceConnected(false);
          setDataSourceError(err instanceof Error ? err.message : String(err));
        });
    },
    [transport, activeTabId],
  );

  const handleDataSourceChange = useCallback(
    (nextSource: MarketDataFeedId) => {
      applyMarketDataSource(nextSource, symbol);
    },
    [applyMarketDataSource, symbol],
  );

  const handleSymbolChange = useCallback(
    (nextSymbol: string) => {
      setSymbol(nextSymbol);
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTabId ? { ...t, symbol: nextSymbol } : t)),
      );
      if (dataSource !== "paper_sim") {
        const liveSupported =
          dataSource === "vest_ws"
            ? isVestSymbolSupported(nextSymbol)
            : (LIVE_MARKET_DATA_SYMBOLS as readonly string[]).includes(nextSymbol);
        applyMarketDataSource(liveSupported ? dataSource : "paper_sim", nextSymbol);
      }
      void transport
        .invokeJson<unknown, WorkspacePatchResult>("apply_workspace_patch", {
          observed_rev: stateRev,
          set_link_symbol: ["A", nextSymbol],
        })
        .then((res) => {
          setStateRev(res.current_rev);
        })
        .catch(() => {});
    },
    [transport, stateRev, activeTabId, dataSource, applyMarketDataSource],
  );

  const handleTimeframeChange = useCallback(
    (nextTf: string) => {
      setTimeframe(nextTf);
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTabId ? { ...t, timeframe: nextTf } : t)),
      );
    },
    [activeTabId],
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      const target = tabs.find((t) => t.id === tabId);
      if (!target) return;
      setActiveTabId(tabId);
      setSymbol(target.symbol);
      setTimeframe(target.timeframe);
    },
    [tabs],
  );

  const handleAddTab = useCallback(() => {
    const used = new Set(tabs.map((t) => t.symbol));
    const candidate =
      WATCHLIST_SYMBOLS.find((m) => !used.has(m.symbol))?.symbol ??
      WATCHLIST_SYMBOLS[tabs.length % WATCHLIST_SYMBOLS.length]?.symbol ??
      "ES1!";
    const nextId = `tab-${Date.now()}`;
    setTabs((prev) => [...prev, { id: nextId, symbol: candidate, timeframe }]);
    setActiveTabId(nextId);
    setSymbol(candidate);
  }, [tabs, timeframe]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      if (tabs.length <= 1) return;
      const idx = tabs.findIndex((t) => t.id === tabId);
      const nextTabs = tabs.filter((t) => t.id !== tabId);
      setTabs(nextTabs);
      if (tabId === activeTabId) {
        const fallback = nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0];
        if (fallback) {
          setActiveTabId(fallback.id);
          setSymbol(fallback.symbol);
          setTimeframe(fallback.timeframe);
        }
      }
    },
    [tabs, activeTabId],
  );

  useEffect(() => {
    saveStoredAlerts(alerts);
    setAlertsCount(alerts.filter((a) => a.status === "active").length);
  }, [alerts]);

  useEffect(() => {
    saveStoredAlertLogs(alertLogs);
  }, [alertLogs]);

  useEffect(() => {
    try {
      window.localStorage.setItem("avalon.drawing_groups.v1", JSON.stringify(drawingGroups));
    } catch {
      // ignore storage quota errors
    }
  }, [drawingGroups]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "avalon.object_tree_indicator_order.v1",
        JSON.stringify(objectTreeIndicatorOrder),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [objectTreeIndicatorOrder]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "avalon.live_order_brackets.v1",
        JSON.stringify(liveOrderBrackets),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [liveOrderBrackets]);

  useEffect(() => {
    if (rightTab !== "trade" || replayOpen) {
      setDraftLimitOrder(null);
    }
  }, [rightTab, replayOpen]);

  const pendingLivePricesRef = useRef<
    Map<string, { last: number; change: number; changePct: number }>
  >(new Map());
  const livePriceFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLivePriceCommitMsRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (livePriceFlushTimerRef.current !== null) {
        clearTimeout(livePriceFlushTimerRef.current);
        livePriceFlushTimerRef.current = null;
      }
    };
  }, []);

  const scheduleLivePricesFlush = useCallback(() => {
    if (livePriceFlushTimerRef.current !== null) return;
    const elapsed = performance.now() - lastLivePriceCommitMsRef.current;
    const delayMs = elapsed >= 250 ? 16 : Math.max(16, 250 - elapsed);
    livePriceFlushTimerRef.current = setTimeout(() => {
      livePriceFlushTimerRef.current = null;
      lastLivePriceCommitMsRef.current = performance.now();
      const pending = pendingLivePricesRef.current;
      if (pending.size === 0) return;
      const entries = Array.from(pending.entries());
      pending.clear();
      setLivePrices((prev) => {
        let changed = false;
        let next: Record<string, { last: number; change: number; changePct: number }> | null = null;
        for (const [sym, sample] of entries) {
          const cur = prev[sym];
          if (
            cur &&
            cur.last === sample.last &&
            cur.change === sample.change &&
            cur.changePct === sample.changePct
          ) {
            continue;
          }
          if (!next) next = { ...prev };
          next[sym] = sample;
          changed = true;
        }
        return changed && next ? next : prev;
      });
    }, delayMs);
  }, []);

  const handleLivePriceSample = useCallback((sym: string, last: number, previousClose?: number | null) => {
    const meta = getSymbolMeta(sym);
    const openRef = previousClose === undefined ? Math.max(0.01, meta.basePrice - meta.seedChange) : (previousClose ?? NaN);
    const change = last - openRef;
    const changePct = (change / openRef) * 100;
    // Coalesce Watchlist/UI price state commits per animation frame to avoid full React tree
    // re-renders on every tick, while still evaluating price alerts synchronously below (0ms delay).
    pendingLivePricesRef.current.set(sym, { last, change, changePct });
    scheduleLivePricesFlush();

    const prevPrice = prevPriceBySymbolRef.current.get(sym) ?? null;
    prevPriceBySymbolRef.current.set(sym, last);

    // 1) Evaluate working limit orders — when triggered, fill and promote Armed TP/SL -> Live Position TP/SL
    if (!replayOpen && Number.isFinite(last) && last > 0) {
      for (const ord of accountRef.current.orders) {
        if (
          ord.symbol !== sym ||
          ord.status !== "working" ||
          !ord.limit_price_e9 ||
          fillingLimitOrdersRef.current.has(ord.order_id)
        ) {
          continue;
        }
        const limitPrice = Number(ord.limit_price_e9) / 1e9;
        const side: "buy" | "sell" = ord.side.toLowerCase() === "buy" ? "buy" : "sell";
        if (!checkLimitOrderTriggered(side, limitPrice, last)) continue;

        fillingLimitOrdersRef.current.add(ord.order_id);
        const ordKey = orderBracketKey(ord.order_id);
        const armedBracket = liveOrderBracketsRef.current[ordKey];
        const posKey = positionBracketKey(sym);
        void transport
          .invokeJson<unknown, PaperAccountSnapshot>("submit_paper_order", {
            symbol: sym,
            side,
            order_type: "market",
            qty_e9: ord.qty_e9,
          })
          .then((nextAccount) => {
            setAccount({
              ...nextAccount,
              orders: nextAccount.orders.map((o) =>
                o.order_id === ord.order_id
                  ? { ...o, status: "filled", fill_price_e9: ord.limit_price_e9 }
                  : o,
              ),
            });
            if (armedBracket && (armedBracket.takeProfit !== undefined || armedBracket.stopLoss !== undefined)) {
              setLiveOrderBrackets((prev) => {
                const copy = { ...prev };
                delete copy[ordKey];
                copy[posKey] = {
                  takeProfit: armedBracket.takeProfit ?? copy[posKey]?.takeProfit,
                  stopLoss: armedBracket.stopLoss ?? copy[posKey]?.stopLoss,
                };
                return copy;
              });
              chartHistoryActionsRef.current?.showToast?.(
                `Limit filled @ ${limitPrice.toLocaleString("en-US", {
                  minimumFractionDigits: meta.decimals,
                  maximumFractionDigits: meta.decimals,
                })} — TP/SL now live`,
              );
            } else {
              chartHistoryActionsRef.current?.showToast?.(
                `Limit filled @ ${limitPrice.toLocaleString("en-US", {
                  minimumFractionDigits: meta.decimals,
                  maximumFractionDigits: meta.decimals,
                })}`,
              );
            }
          })
          .catch(() => {})
          .finally(() => {
            fillingLimitOrdersRef.current.delete(ord.order_id);
          });
      }
    }

    // 2) Evaluate live position TP / SL brackets synchronously on incoming ticks
    if (!replayOpen && Number.isFinite(last) && last > 0 && !bracketClosingSymbolsRef.current.has(sym)) {
      const rawPos = accountRef.current.net_position_e9[sym];
      const posKey = positionBracketKey(sym);
      const bracket = liveOrderBracketsRef.current[posKey];
      if (rawPos && bracket) {
        try {
          const posE9 = BigInt(rawPos);
          if (posE9 !== 0n) {
            const side: "buy" | "sell" = posE9 > 0n ? "buy" : "sell";
            const hit = checkBracketHit(side, last, bracket);
            if (hit) {
              bracketClosingSymbolsRef.current.add(sym);
              const absQtyE9 = posE9 > 0n ? posE9 : -posE9;
              const closeSide: "buy" | "sell" = side === "buy" ? "sell" : "buy";
              void transport
                .invokeJson<unknown, PaperAccountSnapshot>("submit_paper_order", {
                  symbol: sym,
                  side: closeSide,
                  order_type: "market",
                  qty_e9: absQtyE9.toString(),
                })
                .then((nextAccount) => {
                  setAccount(nextAccount);
                  setLiveOrderBrackets((prev) => {
                    const copy = { ...prev };
                    delete copy[posKey];
                    return copy;
                  });
                  chartHistoryActionsRef.current?.showToast?.(
                    `${hit === "tp" ? "Take Profit" : "Stop Loss"} triggered @ ${last.toLocaleString("en-US", {
                      minimumFractionDigits: meta.decimals,
                      maximumFractionDigits: meta.decimals,
                    })}`,
                  );
                })
                .catch(() => {})
                .finally(() => {
                  bracketClosingSymbolsRef.current.delete(sym);
                });
            }
          }
        } catch {
          // ignore malformed position
        }
      }
    }
    if (alertsRef.current.length > 0 && Number.isFinite(last)) {
      const nowMs = Date.now();
      const barTimeSec = Math.floor(nowMs / 60_000) * 60;
      const result = evaluateAlertsOnPrice({
        alerts: alertsRef.current,
        symbol: sym,
        prevPrice,
        nextPrice: last,
        barTimeSec,
        nowMs,
      });
      if (result.changed) {
        alertsRef.current = result.alerts;
        setAlerts(result.alerts);
      }
      if (result.triggered.length > 0) {
        setAlertLogs((prev) => [...result.triggered, ...prev].slice(0, 100));
        for (const logItem of result.triggered) {
          const matchedAlert = result.alerts.find((al) => al.id === logItem.alertId);
          if (!matchedAlert) continue;
          const soundPlayed = matchedAlert.notifications.sound
            ? playAlertSound(soundSettingsRef.current)
            : false;
          if (matchedAlert.notifications.toasts) {
            const targetPriceText =
              logItem.targetPrice !== null && logItem.targetPrice !== undefined
                ? formatAlertPrice(logItem.targetPrice, meta.decimals)
                : formatAlertPrice(logItem.price, meta.decimals);
            pushAlertToast({
              id: `toast-${logItem.id}`,
              symbol: logItem.symbol,
              conditionLabel: logItem.conditionLabel ?? "Crossing",
              targetPrice: targetPriceText,
              triggerPrice: formatAlertPrice(logItem.price, meta.decimals),
              triggeredAt: logItem.triggeredAt,
              customMessage: logItem.message,
              soundPlayed,
              autoDismissMs: 8000,
            });
          }
          if (matchedAlert.notifications.app) {
            fireDesktopAlertNotification(
              `Avalon Alert: ${logItem.symbol}`,
              logItem.message,
            );
          }
          const curPhoneCfg = phoneConfigRef.current;
          if (matchedAlert.notifications.phone && isAlertPhoneConfigured(curPhoneCfg)) {
            const phonePayload = buildAlertPhonePayload(matchedAlert, logItem, meta.decimals);
            void dispatchAlertPhoneNotification(curPhoneCfg, phonePayload)
              .then((res) => {
                setAlertLogs((prev) =>
                  prev.map((item) =>
                    item.id === logItem.id
                      ? { ...item, phoneStatus: "sent", phoneNote: res.message }
                      : item,
                  ),
                );
              })
              .catch((err: unknown) => {
                const msg = err instanceof Error ? err.message : String(err);
                setAlertLogs((prev) =>
                  prev.map((item) =>
                    item.id === logItem.id
                      ? { ...item, phoneStatus: "failed", phoneNote: msg }
                      : item,
                  ),
                );
              });
          }
          const curEmailCfg = emailConfigRef.current;
          if (matchedAlert.notifications.email && isAlertEmailConfigured(curEmailCfg)) {
            const emailPayload = buildAlertEmailPayload(matchedAlert, logItem, meta.decimals);
            void dispatchAlertEmailNotification(curEmailCfg, emailPayload)
              .then((res) => {
                setAlertLogs((prev) =>
                  prev.map((item) =>
                    item.id === logItem.id
                      ? { ...item, emailStatus: "sent", emailNote: res.message }
                      : item,
                  ),
                );
              })
              .catch((err: unknown) => {
                const msg = err instanceof Error ? err.message : String(err);
                setAlertLogs((prev) =>
                  prev.map((item) =>
                    item.id === logItem.id
                      ? { ...item, emailStatus: "failed", emailNote: msg }
                      : item,
                  ),
                );
              });
          }
        }
      }
    }
  }, [scheduleLivePricesFlush, pushAlertToast]);

  // Poll Vest Markets public /v2/ticker/latest when Vest Markets feed is active
  // to keep Watchlist prices live and evaluate cross-symbol alerts continuously.
  useEffect(() => {
    if (dataSource !== "vest_ws") return;
    let cancelled = false;
    const poll = () => {
      void fetchVestTickerLatest()
        .then((tickers) => {
          if (cancelled) return;
          const nowMs = Date.now();
          for (const t of tickers) {
            const canonical = mapVestSymbolToCanonical(t.symbol);
            const px = t.lastPrice || t.markPrice;
            if (!Number.isFinite(px) || px <= 0) continue;
            const prevClose = Number.isFinite(t.priceChange) ? px - t.priceChange : undefined;
            handleLivePriceSample(canonical, px, prevClose);
            if (canonical === symbol) {
              setExternalLiveTick((prev) =>
                prev && prev.symbol === canonical && prev.price === px
                  ? prev
                  : { symbol: canonical, price: px, tsMs: nowMs },
              );
            }
          }
        })
        .catch(() => {
          // Non-fatal: WebSocket stream still drives active symbol
        });
    };
    poll();
    const timer = window.setInterval(poll, 2_500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [dataSource, symbol, handleLivePriceSample]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHART_SETTINGS_STORAGE_KEY, JSON.stringify(chartSettings));
    } catch {
      // Ignore storage quota errors in restricted sandboxes
    }
  }, [chartSettings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHART_TEMPLATES_STORAGE_KEY, JSON.stringify(chartTemplates));
    } catch {
      // Ignore storage quota errors in restricted sandboxes
    }
  }, [chartTemplates]);

  const handleCandleStyleChange = useCallback((next: CandleVisualStyle) => {
    setCandleStyle(next);
    setChartSettings((prev) => ({
      ...prev,
      symbol:
        next === "monochrome"
          ? {
              ...prev.symbol,
              ...MONOCHROME_CANDLE_COLORS,
            }
          : {
              ...prev.symbol,
              ...CLASSIC_CANDLE_COLORS,
            },
    }));
  }, []);

  const handleApplyChartTemplate = useCallback((tpl: ChartSettingsTemplate) => {
    setChartSettings(cloneChartSettings(tpl.settings));
    setCandleStyle(inferCandleStyle(tpl.settings));
  }, []);

  const handleSaveChartTemplate = useCallback((name: string, nextSettings: ChartSettings) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setChartTemplates((prev) => {
      const existingIdx = prev.findIndex((t) => t.name.trim().toLowerCase() === trimmed.toLowerCase());
      const nextEntry: ChartSettingsTemplate = {
        id: existingIdx >= 0 ? prev[existingIdx].id : `tpl-${Date.now()}`,
        name: trimmed,
        settings: cloneChartSettings(nextSettings),
      };
      if (existingIdx >= 0) {
        const copy = [...prev];
        copy[existingIdx] = nextEntry;
        return copy;
      }
      return [...prev, nextEntry];
    });
  }, []);

  const handleDeleteChartTemplate = useCallback((templateId: string) => {
    setChartTemplates((prev) => prev.filter((t) => t.id !== templateId));
  }, []);

  const handleApplyChartDefaults = useCallback(() => {
    setChartSettings(cloneChartSettings(DEFAULT_CHART_SETTINGS));
    setCandleStyle("classic");
  }, []);

  const handleUpdateOrderBracket = useCallback(
    (key: string, patch: { takeProfit?: number | null; stopLoss?: number | null }) => {
      if (key.startsWith("replay:pos:")) {
        setBacktestState((prev) => {
          if (!prev.position) return prev;
          const nextTp =
            patch.takeProfit === null
              ? undefined
              : patch.takeProfit !== undefined
                ? patch.takeProfit
                : prev.position.takeProfit;
          const nextSl =
            patch.stopLoss === null
              ? undefined
              : patch.stopLoss !== undefined
                ? patch.stopLoss
                : prev.position.stopLoss;
          return {
            ...prev,
            position: { ...prev.position, takeProfit: nextTp, stopLoss: nextSl },
          };
        });
        return;
      }
      if (replayOpen && key.startsWith("order:")) {
        const ordId = key.slice("order:".length);
        setBacktestState((prev) => ({
          ...prev,
          pendingOrders: prev.pendingOrders.map((ord) => {
            if (ord.id !== ordId) return ord;
            const nextTp =
              patch.takeProfit === null
                ? undefined
                : patch.takeProfit !== undefined
                  ? patch.takeProfit
                  : ord.takeProfit;
            const nextSl =
              patch.stopLoss === null
                ? undefined
                : patch.stopLoss !== undefined
                  ? patch.stopLoss
                  : ord.stopLoss;
            return { ...ord, takeProfit: nextTp, stopLoss: nextSl };
          }),
        }));
        return;
      }
      setLiveOrderBrackets((prev) => {
        const cur = prev[key] ?? {};
        const nextTakeProfit =
          patch.takeProfit === null
            ? undefined
            : patch.takeProfit !== undefined
              ? patch.takeProfit
              : cur.takeProfit;
        const nextStopLoss =
          patch.stopLoss === null
            ? undefined
            : patch.stopLoss !== undefined
              ? patch.stopLoss
              : cur.stopLoss;
        if (nextTakeProfit === undefined && nextStopLoss === undefined) {
          const copy = { ...prev };
          delete copy[key];
          return copy;
        }
        return {
          ...prev,
          [key]: { takeProfit: nextTakeProfit, stopLoss: nextStopLoss },
        };
      });
    },
    [replayOpen],
  );

  const handleSubmitOrder = useCallback(
    (
      side: "buy" | "sell",
      orderType: "market" | "limit",
      explicitPrice?: number,
      qty?: number,
      bracket?: OrderBracket,
    ) => {
      if (dataSource !== "paper_sim") {
        setLiveFeedPaperTradingActive((prev) => {
          if (prev.has(dataSource)) return prev;
          const next = new Set(prev);
          next.add(dataSource);
          return next;
        });
      }
      const meta = getSymbolMeta(symbol);
      const liveMarkFromFeed = livePrices[symbol]?.last;
      const closes = seriesSnapshotRef.current.closes;
      const lastBarClose =
        closes.length > 0 && Number.isFinite(closes[closes.length - 1])
          ? closes[closes.length - 1]
          : undefined;
      const currentMarkPrice =
        typeof liveMarkFromFeed === "number" && Number.isFinite(liveMarkFromFeed) && liveMarkFromFeed > 0
          ? liveMarkFromFeed
          : typeof lastBarClose === "number" && lastBarClose > 0
            ? lastBarClose
            : meta.basePrice;
      const markPriceE9 = BigInt(Math.max(1, Math.round(currentMarkPrice * 1e9))).toString();

      let limitPrice: string | undefined;
      if (orderType === "limit") {
        const tickE9 = meta.tickSizeE9;
        const tickFloat = Number(tickE9) / 1e9;
        if (typeof explicitPrice === "number" && Number.isFinite(explicitPrice) && explicitPrice > 0) {
          const snappedTicks = BigInt(Math.max(1, Math.round(explicitPrice / tickFloat)));
          limitPrice = (snappedTicks * tickE9).toString();
        } else {
          const baseTicks = BigInt(Math.max(1, Math.round(currentMarkPrice / tickFloat)));
          const offsetTicks = side === "buy" ? -2n : 2n;
          const limitTicks = baseTicks + offsetTicks > 0n ? baseTicks + offsetTicks : 1n;
          limitPrice = (limitTicks * tickE9).toString();
        }
      }
      void transport
        .invokeJson<unknown, PaperAccountSnapshot>("submit_paper_order", {
          symbol,
          side,
          order_type: orderType,
          qty_e9: BigInt(Math.max(1, Math.round((qty ?? 0.5) * 1e9))).toString(),
          limit_price_e9: limitPrice,
          mark_price_e9: markPriceE9,
        })
        .then((nextAccount) => {
          setAccount(nextAccount);
          if (bracket && (bracket.takeProfit !== undefined || bracket.stopLoss !== undefined)) {
            if (orderType === "market") {
              handleUpdateOrderBracket(positionBracketKey(symbol), bracket);
            } else {
              const workingForSymbol = [...nextAccount.orders]
                .reverse()
                .find((o) => o.symbol === symbol && o.status === "working");
              if (workingForSymbol) {
                handleUpdateOrderBracket(orderBracketKey(workingForSymbol.order_id), bracket);
              } else {
                handleUpdateOrderBracket(positionBracketKey(symbol), bracket);
              }
            }
          }
          const actionLabel = orderType === "market" ? "Filled" : "Placed";
          const modeLabel = dataSource === "paper_sim" ? "Sim" : "Sim Forward-Test";
          chartHistoryActionsRef.current?.showToast?.(
            `${modeLabel} ${actionLabel}: ${side.toUpperCase()} ${(qty ?? 0.5).toFixed(2)} ${formatDisplaySymbol(symbol)} @ ${currentMarkPrice.toLocaleString("en-US", { minimumFractionDigits: meta.decimals, maximumFractionDigits: meta.decimals })}`,
          );
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          chartHistoryActionsRef.current?.showToast?.(`Order rejected: ${msg}`);
        });
    },
    [transport, symbol, dataSource, livePrices, handleUpdateOrderBracket],
  );

  const handleKillSwitch = useCallback(() => {
    void transport
      .invokeJson<Record<string, never>, PaperAccountSnapshot>("kill_switch_cancel_all", {})
      .then((nextAccount) => {
        setAccount(nextAccount);
        setLiveOrderBrackets((prev) => {
          const next: OrderBracketMap = {};
          for (const [k, v] of Object.entries(prev)) {
            if (!k.startsWith("order:")) next[k] = v;
          }
          return next;
        });
      })
      .catch(() => {});
  }, [transport]);

  const handleConfirmDraftLimitOrder = useCallback(
    (draft: DraftLimitOrder) => {
      handleSubmitOrder(
        draft.side,
        "limit",
        draft.price,
        draft.qty,
        draft.takeProfit !== undefined || draft.stopLoss !== undefined
          ? { takeProfit: draft.takeProfit, stopLoss: draft.stopLoss }
          : undefined,
      );
      setDraftLimitOrder(null);
      const meta = getSymbolMeta(draft.symbol);
      chartHistoryActionsRef.current?.showToast?.(
        `${draft.side === "buy" ? "Buy" : "Sell"} Limit placed @ ${draft.price.toLocaleString("en-US", {
          minimumFractionDigits: meta.decimals,
          maximumFractionDigits: meta.decimals,
        })}`,
      );
    },
    [handleSubmitOrder],
  );

  const handleMoveWorkingOrder = useCallback(
    (orderId: string, nextPrice: number) => {
      if (!Number.isFinite(nextPrice) || nextPrice <= 0) return;
      if (replayOpen) {
        setBacktestState((prev) => ({
          ...prev,
          pendingOrders: prev.pendingOrders.map((ord) =>
            ord.id === orderId ? { ...ord, price: nextPrice } : ord,
          ),
        }));
        return;
      }
      const priceE9 = BigInt(Math.max(1, Math.round(nextPrice * 1e9))).toString();
      setAccount((prev) => ({
        ...prev,
        orders: prev.orders.map((ord) =>
          ord.order_id === orderId && ord.status === "working"
            ? { ...ord, limit_price_e9: priceE9 }
            : ord,
        ),
      }));
    },
    [replayOpen],
  );

  const handleCancelWorkingOrder = useCallback(
    (orderId: string) => {
      if (replayOpen) {
        setBacktestState((prev) => ({
          ...prev,
          pendingOrders: prev.pendingOrders.filter((ord) => ord.id !== orderId),
        }));
        return;
      }
      setAccount((prev) => ({
        ...prev,
        orders: prev.orders.map((ord) =>
          ord.order_id === orderId && ord.status === "working"
            ? { ...ord, status: "canceled" }
            : ord,
        ),
      }));
      const key = orderBracketKey(orderId);
      setLiveOrderBrackets((prev) => {
        if (!(key in prev)) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    },
    [replayOpen],
  );

  const handleReplayDatasetChange = useCallback(
    (bars: readonly HistoricalOhlcBar[], sourceLabel: string, startingReplay: boolean) => {
      const previous = replayDatasetRef.current;
      replayDatasetRef.current = bars;
      setReplayBars(bars);
      setReplaySourceLabel(sourceLabel);
      if (startingReplay && replayStartTimeRef.current === null) {
        replayStartTimeRef.current = bars[replayCursorIndex(bars, null)]?.time ?? null;
        setReplayCursorTime(replayStartTimeRef.current);
      }
      if (previous.length > 0 && bars.length > 0 && previous[0].time !== bars[0].time) {
        setBacktestState((state) => {
          if (!state.position && state.equityCurve.length === 0) return state;
          return {
            ...state,
            position: state.position && {
              ...state.position,
              entryBarIndex: findBarIndexAtOrBefore(bars, state.position.entryTime),
            },
            equityCurve: state.equityCurve.map((point) => ({
              ...point,
              barIndex: findBarIndexAtOrBefore(bars, point.time),
            })),
          };
        });
      }
    },
    [replayOpen],
  );

  const advanceReplayCursor = useCallback(
    (nextIndex: number) => {
      if (replayBars.length === 0) return;
      const clamped = Math.max(0, Math.min(replayBars.length - 1, nextIndex));
      const bar = replayBars[clamped];
      setReplayCursorTime(bar.time);
      if (bar) {
        setBacktestState((prev) => evaluateReplayBar(prev, bar, clamped));
      }
      if (clamped >= replayBars.length - 1) {
        setReplayStatus((prev) => ({ ...prev, playing: false, cursor: clamped, bars_sealed: clamped + 1 }));
      } else {
        setReplayStatus((prev) => ({ ...prev, cursor: clamped, bars_sealed: clamped + 1 }));
      }
    },
    [replayBars],
  );

  const handleReplayControl = useCallback(
    (action: ReplayControlAction) => {
      if (replayBars.length > 0) {
        if (action.action === "play") {
          setReplayCutMode(false);
          setReplayStatus((prev) => ({ ...prev, playing: true }));
          return;
        }
        if (action.action === "pause") {
          setReplayStatus((prev) => ({ ...prev, playing: false }));
          return;
        }
        if (action.action === "step") {
          setReplayCutMode(false);
          advanceReplayCursor(replayCursor + 1);
          return;
        }
        if (action.action === "reset") {
          setReplayCutMode(false);
          const resetIdx = replayCursorIndex(replayBars, replayStartTimeRef.current);
          setReplayCursorTime(replayBars[resetIdx].time);
          setReplayStatus((prev) => ({ ...prev, playing: false, cursor: resetIdx, bars_sealed: resetIdx + 1 }));
          setBacktestState((prev) => createBacktestState(prev.config));
          return;
        }
        if (action.action === "set_speed" && action.speed) {
          setReplayStatus((prev) => ({ ...prev, speed: action.speed! }));
          return;
        }
        if (action.action === "seek" && typeof action.cursor === "number") {
          setReplayCutMode(false);
          const target = Math.max(0, Math.min(replayBars.length - 1, action.cursor));
          if (target > replayCursor) {
            let nextBt = backtestState;
            for (let i = replayCursor + 1; i <= target; i++) {
              nextBt = evaluateReplayBar(nextBt, replayBars[i], i);
            }
            setBacktestState(nextBt);
          }
          setReplayCursorTime(replayBars[target].time);
          setReplayStatus((prev) => ({ ...prev, playing: false, cursor: target, bars_sealed: target + 1 }));
          return;
        }
      }
      void transport
        .invokeJson<ReplayControlAction, ReplayStatusSnapshot>("control_replay", action)
        .then(setReplayStatus)
        .catch(() => {});
    },
    [advanceReplayCursor, backtestState, replayBars, replayCursor, transport],
  );

  const handleReplayStepBack = useCallback(() => {
    if (replayBars.length === 0) return;
    setReplayStatus((prev) => ({ ...prev, playing: false }));
    setReplayCursorTime(replayBars[Math.max(0, replayCursor - 1)].time);
  }, [replayBars, replayCursor]);

  const handleReplayPickBarIndex = useCallback(
    (barIndex: number) => {
      if (replayBars.length === 0) return;
      const clamped = Math.max(0, Math.min(replayBars.length - 1, barIndex));
      replayStartTimeRef.current = replayBars[clamped].time;
      setReplayCursorTime(replayStartTimeRef.current);
      setReplayCutMode(false);
      setReplayStatus((prev) => ({ ...prev, playing: false, cursor: clamped, bars_sealed: clamped + 1 }));
      setBacktestState((prev) => createBacktestState(prev.config));
    },
    [replayBars],
  );

  const handleReplayJumpToDate = useCallback(
    (isoDate: string) => {
      if (replayBars.length === 0) return;
      const targetSec = Math.floor(Date.parse(`${isoDate}T23:59:59Z`) / 1000);
      if (!Number.isFinite(targetSec)) return;
      const idx = findBarIndexAtOrBefore(replayBars, targetSec);
      handleReplayPickBarIndex(idx);
    },
    [handleReplayPickBarIndex, replayBars],
  );

  const handleReplayMarketOrder = useCallback(
    (side: "long" | "short") => {
      const bar = replayBars[replayCursor];
      if (!bar) return;
      setBacktestState((prev) =>
        executeMarketOrder(prev, {
          side,
          qty: replayQty,
          bar,
          barIndex: replayCursor,
        }),
      );
    },
    [replayBars, replayCursor, replayQty],
  );

  const handleReplayPanelOrder = useCallback(
    (params: {
      side: "buy" | "sell";
      orderType: "market" | "limit" | "stop";
      price?: number;
      qty: number;
      stopLoss?: number;
      takeProfit?: number;
    }) => {
      const bar = replayBars[replayCursor];
      if (!bar) return;
      const replaySide = params.side === "buy" ? "long" : "short";
      if (params.orderType === "market") {
        setBacktestState((prev) =>
          executeMarketOrder(prev, {
            side: replaySide,
            qty: params.qty,
            bar,
            barIndex: replayCursor,
            stopLoss: params.stopLoss,
            takeProfit: params.takeProfit,
          }),
        );
      } else {
        const orderPrice = params.price && Number.isFinite(params.price) && params.price > 0 ? params.price : bar.close;
        setBacktestState((prev) =>
          placePendingOrder(prev, {
            side: replaySide,
            kind: params.orderType === "stop" ? "stop" : "limit",
            qty: params.qty,
            price: orderPrice,
            stopLoss: params.stopLoss,
            takeProfit: params.takeProfit,
            createdTime: bar.time,
          }),
        );
      }
    },
    [replayBars, replayCursor],
  );

  const handleReplayCancelAllOrders = useCallback(() => {
    setBacktestState((prev) => ({ ...prev, pendingOrders: [] }));
  }, []);

  const handleReplayFlatten = useCallback(() => {
    const bar = replayBars[replayCursor];
    if (!bar) return;
    setBacktestState((prev) => closeOpenPosition(prev, bar, replayCursor, "manual"));
  }, [replayBars, replayCursor]);

  const handleReplayResetAccount = useCallback((cfg?: Partial<BacktestConfig>) => {
    setBacktestState((prev) => createBacktestState({ ...prev.config, ...cfg }));
  }, []);

  const handleReplayUpdateBracket = useCallback((sl?: number, tp?: number) => {
    setBacktestState((prev) => updatePositionBracket(prev, sl, tp));
  }, []);

  const handleRunAutoBacktest = useCallback(
    (params: BuiltinStrategyParams, cfg: Partial<BacktestConfig>) => {
      if (replayBars.length < 3) return;
      const { state } = runStrategyBacktest(replayBars, params, cfg);
      setBacktestState(state);
      const endIdx = replayBars.length - 1;
      setReplayCursorTime(replayBars[endIdx].time);
      setReplayStatus((prev) => ({ ...prev, playing: false, cursor: endIdx, bars_sealed: replayBars.length }));
    },
    [replayBars],
  );

  const handleRunScriptBacktest = useCallback(
    (script: string, cfg: Partial<BacktestConfig>): { ok: true } | { ok: false; error: string } => {
      const outcome = runCustomStrategyScript(replayBars, script, cfg);
      if (!outcome.ok) {
        return { ok: false, error: outcome.error };
      }
      setBacktestState(outcome.state);
      const endIdx = replayBars.length - 1;
      setReplayCursorTime(replayBars[endIdx].time);
      setReplayStatus((prev) => ({ ...prev, playing: false, cursor: endIdx, bars_sealed: replayBars.length }));
      return { ok: true };
    },
    [replayBars],
  );

  useEffect(() => {
    if (!replayOpen || !replayStatus.playing || replayBars.length === 0) return;
    const intervalMs =
      replayStatus.speed === "1x"
        ? 900
        : replayStatus.speed === "5x"
          ? 220
          : replayStatus.speed === "50x"
            ? 55
            : 16;
    const id = window.setTimeout(() => {
      if (replayCursor + 1 >= replayBars.length) {
        setReplayStatus((prev) => ({ ...prev, playing: false }));
      } else {
        advanceReplayCursor(replayCursor + 1);
      }
    }, intervalMs);
    return () => window.clearTimeout(id);
  }, [replayOpen, replayStatus.playing, replayStatus.speed, replayBars.length, replayCursor, advanceReplayCursor]);

  const activeReplayBar = replayBars[replayCursor] ?? null;
  const effectiveReplayStatus: ReplayStatusSnapshot = useMemo(
    () =>
      replayBars.length > 0
        ? {
            ...replayStatus,
            cursor: replayCursor,
            total_ticks: replayBars.length,
            bars_sealed: replayCursor + 1,
          }
        : replayStatus,
    [replayBars.length, replayCursor, replayStatus],
  );
  const backtestSummary = useMemo(
    () => summarizeBacktest(backtestState, activeReplayBar?.close ?? 0),
    [backtestState, activeReplayBar?.close],
  );

  const replayAccountSnapshot: PaperAccountSnapshot = useMemo(() => {
    const pos = backtestState.position;
    const netQty = pos ? (pos.side === "long" ? pos.qty : -pos.qty) : 0;
    const netPosE9 = BigInt(Math.round(netQty * 1e9)).toString();
    const pendingOrders = backtestState.pendingOrders.map((ord) => ({
      order_id: ord.id,
      symbol,
      side: (ord.side === "long" ? "buy" : "sell") as "buy" | "sell",
      order_type: "limit" as const,
      qty_e9: BigInt(Math.round(ord.qty * 1e9)).toString(),
      filled_e9: "0",
      limit_price_e9: BigInt(Math.round(ord.price * 1e9)).toString(),
      fill_price_e9: null,
      created_ms: ord.createdTime * 1000,
      status: "working" as const,
    }));
    const filledOrders = [...backtestState.trades]
      .reverse()
      .slice(0, 15)
      .map((t) => ({
        order_id: t.id,
        symbol,
        side: (t.side === "long" ? "buy" : "sell") as "buy" | "sell",
        order_type: "market" as const,
        qty_e9: BigInt(Math.round(t.qty * 1e9)).toString(),
        filled_e9: BigInt(Math.round(t.qty * 1e9)).toString(),
        limit_price_e9: BigInt(Math.round(t.entryPrice * 1e9)).toString(),
        fill_price_e9: BigInt(Math.round(t.exitPrice * 1e9)).toString(),
        created_ms: t.exitTime * 1000,
        status: "filled" as const,
      }));
    return {
      ...account,
      net_position_e9: { [symbol]: netPosE9 },
      orders: [...pendingOrders, ...filledOrders],
    };
  }, [account, backtestState.pendingOrders, backtestState.position, backtestState.trades, symbol]);

  const handleRunBuiltinStudy = useCallback(
    (kind: BuiltinStudyKind, period: number) => {
      setStudyError(null);
      const snap = seriesSnapshotRef.current;
      const id = `${kind}-${period}`;
      const latest = loadLatestStudySettings(`builtin:${kind}`);
      const isMultiMa = kind === "ema" || kind === "sma";
      const existingSameKindCount = activeStudiesRef.current.filter((s) =>
        s.id.startsWith(`${kind}-`),
      ).length;
      const maPalette = ["#f59e0b", "#38bdf8", "#a78bfa", "#ec4899", "#34d399"];
      const resolvedPeriod = isMultiMa ? period : (latest?.period ?? period);
      const req: StudyRunRequest = {
        id,
        builtin: kind,
        period: resolvedPeriod,
        bar_times: snap.times,
        inputs: { source: latest?.source ?? (kind === "vwap" ? "hlc3" : "close") },
        closes: sanitizeFiniteSeries(extractPriceSource(snap, latest?.source ?? (kind === "vwap" ? "hlc3" : "close"))),
        volumes: sanitizeFiniteSeries(snap.volumes),
        buy_volumes: sanitizeFiniteSeries(snap.buyVolumes),
        sell_volumes: sanitizeFiniteSeries(snap.sellVolumes),
      };
      void transport
        .invokeJson<StudyRunRequest, StudyRunResponse>("run_study", req)
        .then((res) => {
          const study = !isMultiMa && latest?.label ? { ...res, label: latest.label } : res;
          setActiveStudies((prev) => [...prev.filter((s) => s.id !== res.id), study]);
          setStudyConfigs((prev) => {
            const autoColor = isMultiMa
              ? maPalette[existingSameKindCount % maPalette.length]
              : (STUDY_COLORS[kind] ?? "#38bdf8");
            return {
              ...prev,
              [res.id]: {
                ...(isMultiMa ? {} : latest),
                label: res.label,
                period: resolvedPeriod,
                source: latest?.source ?? (kind === "vwap" ? "hlc3" : "close"),
                color: isMultiMa ? autoColor : (latest?.color ?? autoColor),
                lineWidth: latest?.lineWidth ?? 2,
                lineStyle: latest?.lineStyle ?? "solid",
                opacity: latest?.opacity ?? 1,
                showPriceLabel: latest?.showPriceLabel ?? true,
                showPriceLine: latest?.showPriceLine ?? false,
                visibility: latest?.visibility ?? { ...DEFAULT_TIMEFRAME_VISIBILITY },
                id: res.id,
                builtin: kind,
                luauScript: null,
              },
            };
          });
        })
        .catch((err: unknown) => {
          setStudyError(err instanceof Error ? err.message : String(err));
        });
    },
    [transport],
  );

  const handleRunLuauStudy = useCallback(
    (script: string, id = "luau-custom", customLabel?: string) => {
      setStudyError(null);
      const snap = seriesSnapshotRef.current;
      const latest = loadLatestStudySettings(`custom:${id}`);
      const req: StudyRunRequest = {
        id,
        luau_script: script,
        bar_times: snap.times,
        inputs: latest?.inputValues,
        closes: sanitizeFiniteSeries(extractPriceSource(snap, latest?.source ?? "close")),
        volumes: sanitizeFiniteSeries(snap.volumes),
        buy_volumes: sanitizeFiniteSeries(snap.buyVolumes),
        sell_volumes: sanitizeFiniteSeries(snap.sellVolumes),
      };
      void transport
        .invokeJson<StudyRunRequest, StudyRunResponse>("run_study", req)
        .then((res) => {
          const label = customLabel ?? latest?.label;
          const labeled: StudyRunResponse = label ? { ...res, label } : res;
          setActiveStudies((prev) => [...prev.filter((s) => s.id !== labeled.id), labeled]);
          setStudyConfigs((prev) => ({
            ...prev,
            [labeled.id]: {
              period: 14,
              source: "close",
              color: labeled.artifact?.plots[0]?.color ?? STUDY_COLORS.luau,
              lineWidth: 2,
              lineStyle: "solid",
              opacity: 1,
              showPriceLabel: true,
              showPriceLine: false,
              visibility: { ...DEFAULT_TIMEFRAME_VISIBILITY },
              ...latest,
              id: labeled.id,
              label: customLabel ?? latest?.label ?? labeled.label,
              builtin: null,
              luauScript: script,
            },
          }));
        })
        .catch((err: unknown) => {
          setStudyError(err instanceof Error ? err.message : String(err));
        });
    },
    [transport],
  );

  const lastStudyInputs = useRef(new Map<string, IndicatorConfig>());
  const studyRevision = useRef(new Map<string, number>());
  const studySnapshotRef = useRef<{
    id: string;
    config?: IndicatorConfig;
    study?: StudyRunResponse;
  } | null>(null);

  const pineScope = `${dataSource}/${symbol}/${timeframe}`;
  const pineScopeRef = useRef(pineScope);
  pineScopeRef.current = pineScope;

  const runPine = useCallback((script: string, id: string, label: string, inputs?: IndicatorConfig["inputValues"]) =>
    evaluatePine(transport, script, id, label, symbol, timeframe, seriesSnapshotRef.current,
      Number(getSymbolMeta(symbol).tickSizeE9) / 1e9, inputs), [transport, symbol, timeframe]);

  const handleRunPineStudy = useCallback(async ({ name, source }: SavedPineScript) => {
    const id = `pine:${name}`;
    const latest = loadLatestStudySettings(`custom:${id}`);
    const artifact = await runPine(source, id, latest?.label ?? name, latest?.inputValues);
    if (pineScopeRef.current !== pineScope) throw new Error("The chart changed during the Pine run.");
    const result = pineStudyResponse(artifact);
    const config: IndicatorConfig = {
      period: 14, source: "close", color: artifact.plots[0]?.color ?? STUDY_COLORS.luau,
      lineWidth: 2, lineStyle: "solid", opacity: 1, showPriceLabel: true, showPriceLine: false,
      visibility: { ...DEFAULT_TIMEFRAME_VISIBILITY },
      ...latest,
      id, builtin: null, label: artifact.meta.title, pineScript: source, pineScope,
    };
    lastStudyInputs.current.set(id, config);
    setActiveStudies(prev => [...prev.filter(study => study.id !== id), result]);
    setStudyConfigs(prev => ({ ...prev, [id]: config }));
  }, [runPine, pineScope]);

  const applyStudyConfig = useCallback(
    (nextCfg: IndicatorConfig, mode: "preview" | "commit") => {
      if (mode === "commit") {
        const { inputDescriptors: _inputs, artifactPlots: _plots, ...persisted } = nextCfg;
        saveLatestStudySettings(persisted);
        setStudyPreview(null);
        setStudyConfigs((prev) => ({ ...prev, [nextCfg.id]: nextCfg }));
        studySnapshotRef.current = null;
      } else {
        setStudyPreview(nextCfg);
      }
      // Pine applies calculation changes on OK so fast input edits never queue subprocesses.
      if (nextCfg.pineScript && mode === "preview") return;
      const last = lastStudyInputs.current.get(nextCfg.id);
      lastStudyInputs.current.set(nextCfg.id, nextCfg);
      if (
        last &&
        last.period === nextCfg.period &&
        last.source === nextCfg.source &&
        last.builtin === nextCfg.builtin &&
        last.luauScript === nextCfg.luauScript &&
        last.pineScript === nextCfg.pineScript &&
        last.inputValues === nextCfg.inputValues
      ) {
        if (last.label !== nextCfg.label) {
          setActiveStudies((prev) =>
            prev.map((st) => (st.id === nextCfg.id ? { ...st, label: nextCfg.label } : st)),
          );
        }
        return;
      }
      const revision = (studyRevision.current.get(nextCfg.id) ?? 0) + 1;
      studyRevision.current.set(nextCfg.id, revision);
      setStudyError(null);
      if (nextCfg.pineScript) {
        void runPine(nextCfg.pineScript, nextCfg.id, nextCfg.label, nextCfg.inputValues)
          .then(artifact => {
            if (studyRevision.current.get(nextCfg.id) !== revision || pineScopeRef.current !== pineScope) return;
            setActiveStudies(prev => prev.map(study => study.id === nextCfg.id ? pineStudyResponse(artifact) : study));
            setStudyConfigs(prev => ({ ...prev, [nextCfg.id]: { ...nextCfg, pineScope } }));
          }).catch(err => {
            if (studyRevision.current.get(nextCfg.id) === revision) {
              lastStudyInputs.current.delete(nextCfg.id);
              setStudyError(err instanceof Error ? err.message : String(err));
            }
          });
        return;
      }
      const snap = seriesSnapshotRef.current;
      const sourceSeries = sanitizeFiniteSeries(extractPriceSource(snap, nextCfg.source));
      const safeVolumes = sanitizeFiniteSeries(snap.volumes);
      const safeBuyVolumes = sanitizeFiniteSeries(snap.buyVolumes);
      const safeSellVolumes = sanitizeFiniteSeries(snap.sellVolumes);
      const req: StudyRunRequest = nextCfg.luauScript
        ? {
            id: nextCfg.id,
            luau_script: nextCfg.luauScript,
            inputs: nextCfg.inputValues,
            closes: sourceSeries,
            bar_times: snap.times,
            volumes: safeVolumes,
            buy_volumes: safeBuyVolumes,
            sell_volumes: safeSellVolumes,
          }
        : {
            id: nextCfg.id,
            builtin: nextCfg.builtin ?? "sma",
            inputs: { source: nextCfg.source },
            period: nextCfg.period,
            closes: sourceSeries,
            bar_times: snap.times,
            volumes: safeVolumes,
            buy_volumes: safeBuyVolumes,
            sell_volumes: safeSellVolumes,
          };
      void transport
        .invokeJson<StudyRunRequest, StudyRunResponse>("run_study", req)
        .then((res) => {
          if (studyRevision.current.get(nextCfg.id) !== revision) return;
          const updated: StudyRunResponse = {
            ...res,
            label: lastStudyInputs.current.get(nextCfg.id)?.label ?? nextCfg.label,
          };
          setActiveStudies((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        })
        .catch((err: unknown) => {
          if (studyRevision.current.get(nextCfg.id) === revision) {
            setStudyError(err instanceof Error ? err.message : String(err));
          }
        });
    },
    [transport, runPine, pineScope],
  );

  const handlePreviewStudyConfig = useCallback(
    (nextCfg: IndicatorConfig) => applyStudyConfig(nextCfg, "preview"),
    [applyStudyConfig],
  );

  const handleCancelStudyPreview = useCallback(() => {
    setStudyPreview(null);
    const snap = studySnapshotRef.current;
    studySnapshotRef.current = null;
    if (!snap) return;
    studyRevision.current.set(snap.id, (studyRevision.current.get(snap.id) ?? 0) + 1);
    if (snap.config) {
      lastStudyInputs.current.set(snap.id, snap.config);
    } else {
      lastStudyInputs.current.delete(snap.id);
    }
    if (snap.study) {
      const originalStudy = snap.study;
      setActiveStudies((prev) =>
        prev.map((s) => (s.id === snap.id ? originalStudy : s)),
      );
    }
  }, []);

  const handleSaveStudyConfig = useCallback(
    (nextCfg: IndicatorConfig) => applyStudyConfig(nextCfg, "commit"),
    [applyStudyConfig],
  );

  const handleToggleOverlayLayer = useCallback((layer: keyof IndicatorLayerState) => {
    if (layer === "volume") {
      setShowVolume((prev) => !prev);
      return;
    }
    setOverlayVisibility((prev) => ({ ...prev, [layer]: !prev[layer] }));
  }, []);

  const handleClearStudies = useCallback(() => {
    setActiveStudies([]);
    setStudyError(null);
  }, []);

  const handleRemoveStudy = useCallback((id: string) => {
    setActiveStudies((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const effectiveStudyConfigs = useMemo(
    () => (studyPreview ? { ...studyConfigs, [studyPreview.id]: studyPreview } : studyConfigs),
    [studyConfigs, studyPreview],
  );

  const editingStudyConfig = useMemo<IndicatorConfig | null>(() => {
    if (!editingStudyId) return null;
    const st = activeStudies.find((s) => s.id === editingStudyId);
    const configured = studyConfigs[editingStudyId];
    if (configured) return { ...configured, inputDescriptors: st?.artifact?.inputs, artifactPlots: st?.artifact?.plots.map(({ id, title, color }) => ({ id, title, color })) };
    if (!st) return null;
    const kindPrefix = st.id.split("-")[0] as BuiltinStudyKind;
    const parsedPeriod = Number.parseInt(st.id.split("-")[1] ?? "14", 10);
    return {
      id: st.id,
      label: st.label,
      builtin: st.id.startsWith("luau") ? null : kindPrefix,
      period: Number.isFinite(parsedPeriod) ? parsedPeriod : 14,
      source: "close" as const,
      luauScript: null,
      color: STUDY_COLORS[kindPrefix] ?? STUDY_COLORS.luau,
      lineWidth: 2 as const,
      lineStyle: "solid" as const,
      opacity: 1,
      showPriceLabel: true,
      showPriceLine: false,
      visibility: { ...DEFAULT_TIMEFRAME_VISIBILITY },
    };
  }, [editingStudyId, studyConfigs, activeStudies]);

  useEffect(() => {
    if (!editingStudyId) return;
    const st = activeStudiesRef.current.find((s) => s.id === editingStudyId);
    const cfg = studyConfigsRef.current[editingStudyId] ?? editingStudyConfig ?? undefined;
    studySnapshotRef.current = {
      id: editingStudyId,
      config: studyConfigsRef.current[editingStudyId],
      study: st ? { ...st, values: [...st.values] } : undefined,
    };
    if (cfg) lastStudyInputs.current.set(editingStudyId, cfg);
  }, [editingStudyId]);

  const activeStudiesRef = useRef(activeStudies);
  activeStudiesRef.current = activeStudies;
  const studyConfigsRef = useRef(effectiveStudyConfigs);
  studyConfigsRef.current = effectiveStudyConfigs;
  const studiesRestoredRef = useRef(false);

  // Persist active built-in and Luau studies so they survive reloads and app updates
  useEffect(() => {
    if (!studiesRestoredRef.current) return;
    if (typeof window === "undefined") return;
    try {
      const entries: PersistedStudyEntry[] = activeStudies.map((st) => {
        const cfg = studyConfigs[st.id];
        const kindPrefix = st.id.split("-")[0] as BuiltinStudyKind;
        const parsedPeriod = Number.parseInt(st.id.split("-")[1] ?? "14", 10);
        return {
          id: st.id,
          label: cfg?.label ?? st.label,
          builtin: cfg?.luauScript ? null : (cfg?.builtin ?? (st.id.startsWith("luau") ? null : kindPrefix)),
          period: cfg?.period ?? (Number.isFinite(parsedPeriod) ? parsedPeriod : 14),
          luauScript: cfg?.luauScript ?? null,
          config: cfg,
        };
      });
      window.localStorage.setItem(ACTIVE_STUDIES_STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // ignore storage quota errors
    }
  }, [activeStudies, studyConfigs]);

  // Restore persisted studies on startup
  useEffect(() => {
    if (studiesRestoredRef.current) return;
    studiesRestoredRef.current = true;
    const saved = loadPersistedStudies();
    if (saved.length === 0) return;
    for (const entry of saved) {
      if (entry.config) {
        setStudyConfigs((prev) => ({ ...prev, [entry.id]: entry.config! }));
      }
      if (entry.luauScript) {
        handleRunLuauStudy(entry.luauScript, entry.id, entry.label);
      } else if (entry.builtin) {
        handleRunBuiltinStudy(entry.builtin, entry.period);
      }
    }
  }, [handleRunBuiltinStudy, handleRunLuauStudy]);

  const handleSeriesUpdated = useCallback(() => {
    const studies = activeStudiesRef.current;
    if (studies.length === 0) return;
    const snap = seriesSnapshotRef.current;
    if (snap.closes.length === 0) return;
    const configs = studyConfigsRef.current;
    for (const st of studies) {
      const cfg = configs[st.id];
      if (cfg?.pineScript) continue;
      const revision = studyRevision.current.get(st.id);
      const sourceSeries = sanitizeFiniteSeries(extractPriceSource(snap, cfg?.source ?? "close"));
      const safeVolumes = sanitizeFiniteSeries(snap.volumes);
      const safeBuyVolumes = sanitizeFiniteSeries(snap.buyVolumes);
      const safeSellVolumes = sanitizeFiniteSeries(snap.sellVolumes);
      const kindPrefix = st.id.split("-")[0] as BuiltinStudyKind;
      const parsedPeriod = Number.parseInt(st.id.split("-")[1] ?? "14", 10);
      const req: StudyRunRequest = cfg?.luauScript
        ? {
            id: st.id,
            luau_script: cfg.luauScript,
            inputs: cfg.inputValues,
            closes: sourceSeries,
            bar_times: snap.times,
            volumes: safeVolumes,
            buy_volumes: safeBuyVolumes,
            sell_volumes: safeSellVolumes,
          }
        : {
            id: st.id,
            builtin: cfg?.builtin ?? kindPrefix,
            inputs: { source: cfg?.source ?? "close" },
            period: cfg?.period ?? (Number.isFinite(parsedPeriod) ? parsedPeriod : 14),
            closes: sourceSeries,
            bar_times: snap.times,
            volumes: safeVolumes,
            buy_volumes: safeBuyVolumes,
            sell_volumes: safeSellVolumes,
          };
      void transport
        .invokeJson<StudyRunRequest, StudyRunResponse>("run_study", req)
        .then((res) => {
          if (studyRevision.current.get(st.id) !== revision) return;
          const updated: StudyRunResponse = cfg?.label ? { ...res, label: cfg.label } : res;
          setActiveStudies((prev) =>
            prev.some((x) => x.id === updated.id)
              ? prev.map((x) => (x.id === updated.id ? updated : x))
              : prev,
          );
        })
        .catch(() => {
          // Non-fatal during rapid live bar updates
        });
    }
  }, [transport]);

  const handleUpdateSetting = useCallback(
    (key: string, value: string) => {
      void transport
        .invokeJson<{ key: string; value: string }, ResolvedSetting[]>(
          "update_setting_override",
          { key, value },
        )
        .then(setSettings)
        .catch(() => {});
    },
    [transport],
  );

  const handleResetSetting = useCallback(
    (key: string) => {
      void transport
        .invokeJson<{ key: string }, ResolvedSetting[]>("reset_setting_override", { key })
        .then(setSettings)
        .catch(() => {});
    },
    [transport],
  );

  const handleExportWorkspaceToml = useCallback(() => {
    void transport
      .invokeJson<{ name: string; symbol: string; timeframe: string }, string>(
        "export_workspace_toml",
        { name: "Default Desk", symbol, timeframe },
      )
      .then((toml) => {
        setExportedToml(toml);
        setRightTab("provenance");
      })
      .catch(() => {});
  }, [transport, symbol, timeframe]);

  const handleResetLayout = useCallback(() => {
    selectLayout("single");
    setLayoutMode("focus");
    setRightTab("watchlist");
    setReplayOpen(false);
    setLayoutEpoch((e) => e + 1);
  }, []);

  // TradingView-style type-anywhere symbol search: typing any letter or digit on the chart
  // immediately opens the Symbol Search popup pre-filled with what you started typing.
  useEffect(() => {
    if (!deskActive) return;
    const onGlobalType = (e: KeyboardEvent) => {
      if (layoutMode === "focus" && activePane !== 1) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (symbolSearchOpen || settingsOpen || indicatorsOpen || editingStudyId !== null) return;
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement &&
          (target.isContentEditable || target.closest('[role="dialog"], [role="alertdialog"]')))
      ) {
        return;
      }
      if (e.key.length === 1 && /^[a-zA-Z0-9]$/.test(e.key)) {
        e.preventDefault();
        setSymbolSearchMode("switch");
        setSymbolSearchQuery(e.key.toUpperCase());
        setSymbolSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onGlobalType);
    return () => window.removeEventListener("keydown", onGlobalType);
  }, [symbolSearchOpen, settingsOpen, indicatorsOpen, editingStudyId, layoutMode, activePane, deskActive]);

  const handleSelectSymbolWithProvider = useCallback(
    (nextSym: string, providerId: MarketProviderId) => {
      if (layoutMode === "focus" && activePane !== 1) {
        setComparisonSelections((prev) => ({ ...prev, [activePane]: { ...prev[activePane], symbol: nextSym } }));
        return;
      }
      setActiveProviderId(providerId);
      setSymbol(nextSym);
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTabId ? { ...t, symbol: nextSym } : t)),
      );
      void transport
        .invokeJson<unknown, WorkspacePatchResult>("apply_workspace_patch", {
          observed_rev: stateRev,
          set_link_symbol: ["A", nextSym],
        })
        .then((res) => {
          setStateRev(res.current_rev);
        })
        .catch(() => {});

      const meta = getMarketProviderMeta(providerId);
      const isLiveSupportedForFeed =
        meta.nativeFeedId === "vest_ws"
          ? isVestSymbolSupported(nextSym)
          : meta.nativeFeedId === "kraken_ws_v2" || meta.nativeFeedId === "coinbase_ws"
            ? (LIVE_MARKET_DATA_SYMBOLS as readonly string[]).includes(nextSym)
            : false;

      if (meta.nativeFeedId && (meta.nativeFeedId === "paper_sim" || isLiveSupportedForFeed)) {
        applyMarketDataSource(meta.nativeFeedId, nextSym);
      } else if (providerId === "paper_sim" || !isProviderConfigured(providerId, providerConfigs)) {
        // Stay on offline paper sim until user enters subscription API key
        applyMarketDataSource("paper_sim", nextSym);
      } else {
        applyMarketDataSource("paper_sim", nextSym);
      }
    },
    [applyMarketDataSource, activeTabId, transport, stateRev, providerConfigs, layoutMode, activePane],
  );

  const handleToggleWatchlistSymbol = useCallback(
    (sym: string, providerId: MarketProviderId) => {
      setWatchlistItems((prev) => {
        const exists = prev.some((it) => it.symbol === sym);
        if (exists) {
          return prev.length > 1 ? prev.filter((it) => it.symbol !== sym) : prev;
        }
        return [...prev, { symbol: sym, providerId, flag: null }];
      });
    },
    [replayOpen],
  );

  const handleRemoveWatchlistSymbol = useCallback((sym: string) => {
    setWatchlistItems((prev) => (prev.length > 1 ? prev.filter((it) => it.symbol !== sym) : prev));
  }, []);

  const handleCycleWatchlistFlag = useCallback((sym: string) => {
    const order: (WatchlistItemEntry["flag"])[] = [null, "red", "blue", "green", "orange"];
    setWatchlistItems((prev) =>
      prev.map((it) => {
        if (it.symbol !== sym) return it;
        const idx = order.indexOf(it.flag ?? null);
        return { ...it, flag: order[(idx + 1) % order.length] };
      }),
    );
  }, []);

  const handleToggleRightTab = useCallback((tab: Exclude<RightDrawerTab, null>) => {
    setRightTab((curr) => (curr === tab ? null : tab));
  }, []);

  const handleToggleFavoriteTool = useCallback((tool: PlacedDrawingKind) => {
    setFavoriteTools((prev) => {
      const exists = prev.includes(tool);
      const next = exists ? prev.filter((k) => k !== tool) : [...prev, tool];
      saveStoredFavorites(next);
      return next;
    });
  }, []);

  const studyOverlays = useMemo<StudyOverlaySeries[]>(
    () =>
      activeStudies.filter(st => !effectiveStudyConfigs[st.id]?.pineScript || effectiveStudyConfigs[st.id]?.pineScope === pineScope).map((s) => {
        const cfg = effectiveStudyConfigs[s.id];
        return {
          id: s.id,
          label: cfg?.label ?? s.label,
          overlay: s.overlay,
          color:
            cfg?.color ??
            STUDY_COLORS[s.id.split("-")[0]] ??
            (s.id.startsWith("luau") ? STUDY_COLORS.luau : "#38bdf8"),
          values: s.values,
          artifact: s.artifact,
          plotStyles: cfg?.plotStyles,
          lineWidth: cfg?.lineWidth ?? 2,
          lineStyle: cfg?.lineStyle ?? "solid",
          opacity: cfg?.opacity ?? 1,
          showPriceLabel: cfg?.showPriceLabel ?? true,
          showPriceLine: cfg?.showPriceLine ?? false,
          visibility: cfg?.visibility,
          vwap: s.id.startsWith("vwap-") || cfg?.builtin === "vwap" ? cfg?.vwap ?? DEFAULT_VWAP : undefined,
          source: cfg?.source,
          precision: cfg?.precision ?? s.artifact?.meta.precision ?? undefined,
          showStatusValue: cfg?.showStatusValue,
          showStatusInputs: cfg?.showStatusInputs,
        };
      }),
    [activeStudies, effectiveStudyConfigs, pineScope],
  );

  const resolvedChartTabs = useMemo<ChartTabItem[]>(
    () =>
      tabs.map((t) => {
        const meta = getSymbolMeta(t.symbol);
        const live = livePrices[t.symbol];
        const last = live?.last ?? meta.basePrice;
        const changePct = live?.changePct ?? meta.seedChangePct;
        return {
          id: t.id,
          symbol: formatDisplaySymbol(t.symbol),
          timeframe: t.timeframe,
          shortLabel: meta.shortLabel,
          badgeColor: meta.badgeColor,
          badgeText: meta.badgeText,
          priceText: last.toLocaleString("en-US", {
            minimumFractionDigits: meta.decimals,
            maximumFractionDigits: meta.decimals,
          }),
          changePct: Number.isFinite(changePct) ? changePct : undefined,
        };
      }),
    [tabs, livePrices],
  );

  const symbolMeta = getSymbolMeta(symbol);
  const tickSizeE9 = symbolMeta.tickSizeE9;

  // Push live desktop workspace state (settings, theme, indicators, drawings, alerts, watchlist)
  // to the local Mobile Companion server whenever it is running.
  useEffect(() => {
    if (!mobileServerStatus?.running) return;
    const timer = window.setTimeout(() => {
      const tickNum = Number(tickSizeE9) / 1e9;
      const serializedDrawings = drawingsSnapshot.map((d) => {
        const dMeta = getSymbolMeta(d.symbol);
        const dTick = Number(dMeta.tickSizeE9) / 1e9;
        return {
          id: d.id,
          kind: d.kind,
          symbol: d.symbol,
          color: d.color,
          label: d.label,
          lineWidth: d.lineWidth ?? 2,
          lineStyle: d.lineStyle ?? "solid",
          fillColor: d.fillColor,
          fillOpacity: d.fillOpacity,
          fillEnabled: d.fillEnabled,
          extendLeft: d.extendLeft,
          extendRight: d.extendRight,
          locked: Boolean(d.locked),
          hidden: Boolean(d.hidden),
          anchors: d.anchors.map((a) => ({
            timeSec: a.timeSec,
            price: Number(a.priceTick) * dTick,
          })),
        };
      });

      const serializedStudies = activeStudies.map((st) => {
        const cfg = effectiveStudyConfigs[st.id];
        const title = cfg?.label ?? st.label;
        const studyType = cfg?.builtin ?? st.id.split("-")[0] ?? "ema";
        const periodMatch = /\d+/.exec(title);
        const period = cfg?.period ?? (periodMatch ? Number(periodMatch[0]) : 20);
        return {
          id: st.id,
          studyType,
          title,
          color: cfg?.color ?? STUDY_COLORS[st.id.split("-")[0]] ?? "#2962ff",
          hidden: false,
          params: { period },
        };
      });

      const payload = {
        symbol,
        timeframe,
        tickSize: tickNum,
        theme: appAppearance.mode,
        chartSettings: {
          symbol: chartSettings.symbol,
          canvas: chartSettings.canvas,
          statusLine: chartSettings.statusLine,
          scales: chartSettings.scales,
        },
        overlayVisibility,
        studies: serializedStudies,
        drawings: serializedDrawings,
        alerts: alerts.map((a) => ({
          id: a.id,
          symbol: a.symbol,
          price: a.conditions[0]?.value ?? 0,
          label: a.name || a.conditions[0]?.operator || "Alert",
          active: a.status === "active",
          color: a.color,
        })),
        watchlist: watchlistItems.map((w) => ({
          symbol: w.symbol,
          name: getSymbolMeta(w.symbol).name,
        })),
        updatedAt: Date.now(),
      };

      void transport
        .invokeJson<{ payload_json: string }, void>("sync_mobile_workspace", {
          payload_json: JSON.stringify(payload),
        })
        .catch(() => {});
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    mobileServerStatus?.running,
    symbol,
    timeframe,
    tickSizeE9,
    appAppearance.mode,
    chartSettings,
    overlayVisibility,
    activeStudies,
    effectiveStudyConfigs,
    drawingsSnapshot,
    alerts,
    watchlistItems,
    transport,
  ]);

  // Apply drawing additions/deletions initiated from the Mobile Companion PWA live on desktop.
  useEffect(() => {
    if (!mobileServerStatus?.running) return;
    interface MobileDrawingAction {
      action?: string;
      id?: string;
      symbol?: string;
      drawing?: {
        kind?: string;
        symbol?: string;
        color?: string;
        label?: string;
        lineStyle?: "solid" | "dashed" | "dotted";
        anchors?: Array<{ timeSec: number; price: number }>;
      };
    }
    const interval = window.setInterval(() => {
      void transport
        .invokeJson<Record<string, never>, MobileDrawingAction[]>(
          "poll_mobile_drawing_actions",
          {},
        )
        .then((actions) => {
          if (!Array.isArray(actions) || actions.length === 0) return;
          for (const p of actions) {
            if (p.action === "delete" && p.id) {
              chartHistoryActionsRef.current?.deleteDrawing?.(p.id);
            } else if (p.action === "undo") {
              chartHistoryActionsRef.current?.undo?.();
            } else if (
              p.action === "add" &&
              p.drawing?.kind &&
              Array.isArray(p.drawing.anchors)
            ) {
              const sym = p.drawing.symbol || symbol;
              const dMeta = getSymbolMeta(sym);
              const dTick = Number(dMeta.tickSizeE9) / 1e9;
              const anchors = p.drawing.anchors.map((a) => ({
                timeSec: Math.round(Number(a.timeSec) || 0),
                priceTick: BigInt(Math.round((Number(a.price) || 0) / (dTick || 0.01))),
              }));
              chartHistoryActionsRef.current?.addDrawing?.(
                p.drawing.kind as import("./drawings/drawing-engine").PlacedDrawingKind,
                sym,
                anchors,
                p.drawing.color,
                p.drawing.label,
                p.drawing.lineStyle,
              );
            }
          }
        })
        .catch(() => {});
    }, 600);
    return () => window.clearInterval(interval);
  }, [mobileServerStatus?.running, transport, symbol]);

  const handleRequestCreateAlert = useCallback(
    (explicitPrice?: number) => {
      const fallbackPrice =
        explicitPrice ??
        chartHistoryActionsRef.current?.getCurrentPrice?.() ??
        livePrices[symbol]?.last ??
        symbolMeta.basePrice;
      const draft = createDefaultAlertDraft({
        symbol,
        timeframe,
        price: fallbackPrice,
        decimals: symbolMeta.decimals,
        color: chartSettings.alerts.alertLineColor,
      });
      setAlertDialogState({ open: true, mode: "create", alert: draft });
    },
    [symbol, symbolMeta.basePrice, symbolMeta.decimals, livePrices, chartSettings.alerts.alertLineColor],
  );

  const handleOpenEditAlert = useCallback((al: ChartAlert) => {
    setAlertDialogState({ open: true, mode: "edit", alert: al });
  }, []);

  const handleSaveAlert = useCallback((saved: ChartAlert) => {
    setAlerts((prev) => {
      const idx = prev.findIndex((a) => a.id === saved.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [saved, ...prev];
    });
    setAlertDialogState({ open: false, mode: "create", alert: null });
    chartHistoryActionsRef.current?.showToast?.(
      `Alert saved: ${saved.message || saved.symbol}`,
    );
  }, []);

  const handleMoveAlert = useCallback((alertId: string, price: number) => {
    setAlerts((previous) => previous.map((alert) => {
      if (alert.id !== alertId) return alert;
      const index = alert.conditions.findIndex((condition) => condition.valueType === "value" && Number.isFinite(condition.value));
      if (index < 0) return alert;
      const decimals = getSymbolMeta(alert.symbol).decimals;
      const roundedPrice = Number(price.toFixed(decimals));
      const oldSummary = formatAlertConditionSummary(alert.symbol, alert.conditions, decimals);
      const nextConditions = alert.conditions.map((condition, i) =>
        i === index ? { ...condition, value: roundedPrice } : condition,
      );
      const nextSummary = formatAlertConditionSummary(alert.symbol, nextConditions, decimals);
      const isAutoText = (txt: string) => {
        const t = txt.trim();
        return !t || t === oldSummary || t.startsWith(`${alert.symbol} Crossing`) || t.startsWith(`${alert.symbol} Greater`) || t.startsWith(`${alert.symbol} Less`);
      };
      return {
        ...alert,
        name: isAutoText(alert.name) ? nextSummary : alert.name,
        message: isAutoText(alert.message) ? nextSummary : alert.message,
        conditions: nextConditions,
      };
    }));
  }, []);

  const handleDeleteAlert = useCallback((alertId: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== alertId));
    setAlertDialogState((curr) =>
      curr.alert?.id === alertId ? { open: false, mode: "create", alert: null } : curr,
    );
    chartHistoryActionsRef.current?.showToast?.("Alert deleted");
  }, []);

  const handleTogglePauseAlert = useCallback((alertId: string) => {
    setAlerts((prev) =>
      prev.map((a) => {
        if (a.id !== alertId) return a;
        const nextStatus = a.status === "active" ? "paused" : "active";
        return { ...a, status: nextStatus };
      }),
    );
  }, []);

  const handleDrawingsSnapshotChange = useCallback(
    (drawings: readonly DrawingObject[], selId: string | null) => {
      setDrawingsSnapshot(drawings);
      setSelectedDrawingId(selId);
    },
    [],
  );

  const handleCreateDrawingGroup = useCallback(() => {
    setDrawingGroups((prev) => [
      ...prev,
      {
        id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `Group ${prev.length + 1}`,
        hidden: false,
        locked: false,
        collapsed: false,
      },
    ]);
  }, []);

  const handleRenameDrawingGroup = useCallback((groupId: string, name: string) => {
    setDrawingGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, name } : g)),
    );
  }, []);

  const handleToggleGroupCollapsed = useCallback((groupId: string) => {
    setDrawingGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, collapsed: !g.collapsed } : g)),
    );
  }, []);

  const handleToggleGroupHidden = useCallback(
    (groupId: string) => {
      const target = drawingGroups.find((g) => g.id === groupId);
      if (!target) return;
      const nextHidden = !target.hidden;
      setDrawingGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, hidden: nextHidden } : g)),
      );
      for (const d of drawingsSnapshot) {
        if (d.groupId === groupId) {
          chartHistoryActionsRef.current?.updateDrawing?.(d.id, { hidden: nextHidden });
        }
      }
    },
    [drawingGroups, drawingsSnapshot],
  );

  const handleToggleGroupLocked = useCallback(
    (groupId: string) => {
      const target = drawingGroups.find((g) => g.id === groupId);
      if (!target) return;
      const nextLocked = !target.locked;
      setDrawingGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, locked: nextLocked } : g)),
      );
      for (const d of drawingsSnapshot) {
        if (d.groupId === groupId) {
          chartHistoryActionsRef.current?.updateDrawing?.(d.id, { locked: nextLocked });
        }
      }
    },
    [drawingGroups, drawingsSnapshot],
  );

  const handleDeleteDrawingGroup = useCallback(
    (groupId: string) => {
      for (const d of drawingsSnapshot) {
        if (d.groupId === groupId) {
          chartHistoryActionsRef.current?.updateDrawing?.(d.id, { groupId: null });
        }
      }
      setDrawingGroups((prev) => prev.filter((g) => g.id !== groupId));
    },
    [drawingsSnapshot],
  );

  const handleReorderDrawingGroup = useCallback(
    (groupId: string, targetGroupId: string, position: "before" | "after") => {
      if (groupId === targetGroupId) return;
      setDrawingGroups((prev) => {
        const fromIdx = prev.findIndex((g) => g.id === groupId);
        const toIdx = prev.findIndex((g) => g.id === targetGroupId);
        if (fromIdx === -1 || toIdx === -1) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIdx, 1);
        const adjustedTo = next.findIndex((g) => g.id === targetGroupId);
        if (adjustedTo === -1) return prev;
        const insertAt = position === "after" ? adjustedTo + 1 : adjustedTo;
        next.splice(insertAt, 0, moved);
        return next;
      });
    },
    [replayOpen],
  );

  const objectTreeIndicators: ObjectTreeIndicatorItem[] = useMemo(() => {
    const items: ObjectTreeIndicatorItem[] = [];
    if (overlayVisibility.vwapKeyLevels) {
      items.push({
        id: "vwapKeyLevels",
        label: "VWAP Key Levels",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("vwapKeyLevels"),
        color: "#f59e0b",
      });
    }
    if (showVolume) {
      items.push({
        id: "volume",
        label: "Vol",
        kind: "volume",
        hidden: indicatorHiddenState.volumeHidden,
        color: "#26a69a",
      });
    }
    if (overlayVisibility.vrvp) {
      items.push({
        id: "vrvp",
        label: "Session Volume Profile",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("vrvp"),
        color: "#38bdf8",
      });
    }
    if (overlayVisibility.footprint) {
      items.push({
        id: "footprint",
        label: "Footprint Bid/Ask",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("footprint"),
        color: "#34d399",
      });
    }
    if (overlayVisibility.tpo) {
      items.push({
        id: "tpo",
        label: "TPO Market Profile",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("tpo"),
        color: "#f59e0b",
      });
    }
    if (overlayVisibility.heatmap) {
      items.push({
        id: "heatmap",
        label: "Order Book Heatmap",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("heatmap"),
        color: "#fb923c",
      });
    }
    if (overlayVisibility.tradeBubbles) {
      items.push({
        id: "tradeBubbles",
        label: "Large Trade Bubbles",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("tradeBubbles"),
        color: "#26a69a",
      });
    }
    if (overlayVisibility.marketStructure) {
      items.push({
        id: "marketStructure",
        label: "Market Structure",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("marketStructure"),
        color: "#089981",
      });
    }
    if (overlayVisibility.tradingSessions) {
      items.push({
        id: "tradingSessions",
        label: "Trading Sessions",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("tradingSessions"),
        color: "#60a5fa",
      });
    }
    if (overlayVisibility.deltaBubblesPro) {
      items.push({
        id: "deltaBubblesPro",
        label: "Delta Bubbles Pro",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("deltaBubblesPro"),
        color: "#ec4899",
      });
    }
    if (overlayVisibility.sessionVp) {
      items.push({
        id: "sessionVp",
        label: "Session Volume Profile (SVP)",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("sessionVp"),
        color: "#38bdf8",
      });
    }
    if (overlayVisibility.deltaProfile) {
      items.push({
        id: "deltaProfile",
        label: "Delta Profile",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("deltaProfile"),
        color: "#10b981",
      });
    }
    if (overlayVisibility.cvdPane) {
      items.push({
        id: "cvdPane",
        label: "CVD & Volume Delta Pane",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("cvdPane"),
        color: "#22d3ee",
      });
    }
    if (overlayVisibility.gexProfile) {
      items.push({
        id: "gexProfile",
        label: "Deribit GEX Profile",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("gexProfile"),
        color: "#34d399",
      });
    }
    if (overlayVisibility.expectedMove) {
      items.push({
        id: "expectedMove",
        label: "Deribit Expected Move",
        kind: "orderflow",
        hidden: indicatorHiddenState.hiddenOrderflowLayers.has("expectedMove"),
        color: "#818cf8",
      });
    }
    for (const st of activeStudies) {
      items.push({
        id: st.id,
        label: st.label,
        kind: "study",
        hidden: indicatorHiddenState.hiddenStudyIds.has(st.id),
        color: effectiveStudyConfigs[st.id]?.color ?? "#2962ff",
      });
    }
    if (objectTreeIndicatorOrder.length === 0) return items;
    const rank = new Map(objectTreeIndicatorOrder.map((id, idx) => [id, idx]));
    return [...items].sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }, [
    overlayVisibility,
    showVolume,
    activeStudies,
    effectiveStudyConfigs,
    indicatorHiddenState,
    objectTreeIndicatorOrder,
  ]);

  const handleReorderObjectTreeIndicator = useCallback(
    (indicatorId: string, targetIndicatorId: string, position: "before" | "after") => {
      if (indicatorId === targetIndicatorId) return;
      const currentIds = objectTreeIndicators.map((it) => it.id);
      const fromIdx = currentIds.indexOf(indicatorId);
      const toIdx = currentIds.indexOf(targetIndicatorId);
      if (fromIdx === -1 || toIdx === -1) return;
      const next = [...currentIds];
      const [moved] = next.splice(fromIdx, 1);
      const adjustedTo = next.indexOf(targetIndicatorId);
      if (adjustedTo === -1) return;
      const insertAt = position === "after" ? adjustedTo + 1 : adjustedTo;
      next.splice(insertAt, 0, moved);
      setObjectTreeIndicatorOrder(next);
    },
    [objectTreeIndicators],
  );

  useEffect(()=>{
    function show(e:Event){
      const data=(e as CustomEvent<Snapshot[]|{paper:{symbol:string}}>).detail;
      setWorkspaceView("chart-desk");
      if(Array.isArray(data))inspect(data);else{inspect(undefined);handleSymbolChange(chartSymbol(data.paper.symbol))}
    }
    window.addEventListener("inspect-chart",show);
    return ()=>window.removeEventListener("inspect-chart",show)
  },[handleSymbolChange]);
  const activeAlertSourceLabels = useMemo(
    () => objectTreeIndicators.map((it) => it.label),
    [objectTreeIndicators],
  );

  const statusBarNode = (
    <StatusBar
      transportKind={transport.kind}
      bootConfig={bootConfig}
      bookState={bookState}
      provenanceTier={provenanceTier}
      stateRev={stateRev}
      droppedTotal={droppedTotal}
      showProvenance={showProvenanceOverlay}
      activeRange={activeRange}
      onSelectRange={setActiveRange}
      autoScale={autoScale}
      onToggleAutoScale={() => setAutoScale((v) => !v)}
      logScale={logScale}
      onToggleLogScale={() => setLogScale((v) => !v)}
    />
  );

  const hasActivePaperForCurrentSymbol =
    Boolean(account.net_position_e9[symbol] && account.net_position_e9[symbol] !== "0") ||
    account.orders.some((o) => o.symbol === symbol && o.status === "working");
  const showPaperOnChart =
    dataSource === "paper_sim" ||
    liveFeedPaperTradingActive.has(dataSource) ||
    hasActivePaperForCurrentSymbol;
  const emptyOrdersRef = useRef<typeof account.orders>([]);
  const chartActiveOrders = showPaperOnChart ? account.orders : emptyOrdersRef.current;
  const currentSymbolLastPrice = livePrices[symbol]?.last;
  const chartLiveBracketTargets = useMemo(() => {
    if (replayOpen) {
      const targets: import("./trading/live-order-brackets").LiveChartBracketTarget[] = [];
      const pos = backtestState.position;
      if (pos) {
        targets.push({
          key: `replay:pos:${symbol}`,
          kind: "position",
          symbol,
          side: pos.side === "long" ? "buy" : "sell",
          qty: pos.qty,
          entryPrice: pos.entryPrice,
          label: pos.side === "long" ? "LONG" : "SHORT",
          takeProfit: pos.takeProfit,
          stopLoss: pos.stopLoss,
        });
      }
      for (const ord of backtestState.pendingOrders) {
        targets.push({
          key: orderBracketKey(ord.id),
          kind: "order",
          symbol,
          side: ord.side === "long" ? "buy" : "sell",
          qty: ord.qty,
          entryPrice: ord.price,
          label: `${ord.side === "long" ? "BUY" : "SELL"} ${ord.kind.toUpperCase()}`,
          takeProfit: ord.takeProfit,
          stopLoss: ord.stopLoss,
        });
      }
      return targets;
    }
    return showPaperOnChart
      ? deriveLiveChartBracketTargets(
          account,
          symbol,
          liveOrderBrackets,
          currentSymbolLastPrice,
        )
      : [];
  }, [
    replayOpen,
    backtestState.position,
    backtestState.pendingOrders,
    showPaperOnChart,
    account,
    symbol,
    liveOrderBrackets,
    currentSymbolLastPrice,
  ]);

  return (
    <StudiesSlot.Provider value={studiesSlot}>
    <Tabs
      value={workspaceView}
      onValueChange={value => { if (value) setWorkspaceView(value); }}
      className={`avalon-workspace-tabs flex h-screen w-screen flex-col overflow-hidden bg-[var(--app-chrome-bg,#131722)] text-[#d1d4dc] ${isResizingRightDrawer ? "select-none cursor-col-resize" : ""}`}
    >
      <ChromeToolbar
        studiesControl={<div className="shrink-0" ref={setStudiesSlot} />}
        workspaceSwitcher={<TabsList aria-label="Workspace" className="avalon-workspace-switcher">
          <TabsTab value="chart-desk">Chart Desk</TabsTab>
          <TabsTab value="quant-lab">Quant Lab</TabsTab>
          <TabsTab value="live-desk">Live Desk</TabsTab>
        </TabsList>}
        chartControlsHidden={!deskActive}
        workspaceStatus={quantActive ? <McptStatusPill cores={mcptCores} /> : liveActive
          ? <CompaqStatusPill count={liveCount} connection={liveConnection} onConnect={connectLive} /> : undefined}
        layoutControl={
          <div className="flex items-center gap-1">
            <WorkspaceSwitcher
              workspaces={workspacesState.workspaces}
              activeId={workspacesState.activeId}
              onSelect={(id) => {
                const target = workspacesState.workspaces.find((w) => w.id === id);
                if (!target) return;
                setWorkspacesState((prev) => {
                  const next = { ...prev, activeId: id };
                  saveWorkspacesState(next);
                  return next;
                });
                selectLayout(target.chartLayout);
                handleGridSyncChange(target.gridSync);
                setTimeframe(target.timeframe);
                if (target.symbol !== symbol) handleSymbolChange(target.symbol);
                if (target.dataSource !== dataSource) handleDataSourceChange(target.dataSource);
              }}
              onCreate={(name) => {
                const created = createDefaultWorkspace({
                  name,
                  symbol,
                  timeframe,
                  dataSource,
                  chartLayout,
                  gridSync,
                });
                setWorkspacesState((prev) => {
                  const next = {
                    activeId: created.id,
                    workspaces: [...prev.workspaces, created],
                  };
                  saveWorkspacesState(next);
                  return next;
                });
              }}
              onRename={(id, name) => {
                setWorkspacesState((prev) => {
                  const next = {
                    ...prev,
                    workspaces: prev.workspaces.map((w) => (w.id === id ? { ...w, name } : w)),
                  };
                  saveWorkspacesState(next);
                  return next;
                });
              }}
              onDuplicate={(id) => {
                const src = workspacesState.workspaces.find((w) => w.id === id);
                if (!src) return;
                const copy = createDefaultWorkspace({
                  ...src,
                  id: undefined,
                  name: `${src.name} Copy`,
                });
                setWorkspacesState((prev) => {
                  const next = {
                    activeId: copy.id,
                    workspaces: [...prev.workspaces, copy],
                  };
                  saveWorkspacesState(next);
                  return next;
                });
              }}
              onDelete={(id) => {
                setWorkspacesState((prev) => {
                  if (prev.workspaces.length <= 1) return prev;
                  const remaining = prev.workspaces.filter((w) => w.id !== id);
                  const nextActive = prev.activeId === id ? remaining[0].id : prev.activeId;
                  const next = { activeId: nextActive, workspaces: remaining };
                  saveWorkspacesState(next);
                  return next;
                });
              }}
              onImport={(imported: AvalonWorkspace) => {
                setWorkspacesState((prev) => {
                  const next = {
                    activeId: imported.id,
                    workspaces: [...prev.workspaces, imported],
                  };
                  saveWorkspacesState(next);
                  return next;
                });
                selectLayout(imported.chartLayout);
                handleGridSyncChange(imported.gridSync);
                setTimeframe(imported.timeframe);
                if (imported.symbol !== symbol) handleSymbolChange(imported.symbol);
              }}
            />
            <LayoutPicker
              value={layoutMode === "focus" ? chartLayout : "single"}
              onChange={selectLayout}
              gridSync={gridSync}
              onGridSyncChange={handleGridSyncChange}
            />
          </div>
        }
        symbol={formatDisplaySymbol(focusedSelection.symbol)}
        timeframe={focusedSelection.timeframe}
        bootConfig={bootConfig}
        stateRev={stateRev}
        workspaceName="DESK"
        chartTabs={resolvedChartTabs}
        activeTabId={activeTabId}
        onSelectTab={handleSelectTab}
        onAddTab={handleAddTab}
        onCloseTab={handleCloseTab}
        alertsCount={alertsCount}
        onAddAlert={() => handleRequestCreateAlert()}
        onTakeSnapshot={() => focusedActions?.current?.takeSnapshot?.()}
        onOpenProvenance={() => {
          setLayoutMode("focus");
          setRightTab((curr) => (curr === "provenance" ? null : "provenance"));
        }}
        onSymbolChange={(next) => focusedPane === 1 ? handleSymbolChange(next) : updateFocusedSelection({ symbol: next })}
        onTimeframeChange={(next) => focusedPane === 1 ? handleTimeframeChange(next) : updateFocusedSelection({ timeframe: next })}
        onKillSwitch={handleKillSwitch}
        onResetLayout={handleResetLayout}
        compactDensity={compactDensity}
        onCompactDensityChange={setCompactDensity}
        showProvenanceOverlay={showProvenanceOverlay}
        onShowProvenanceOverlayChange={setShowProvenanceOverlay}
        candleStyle={candleStyle}
        onCandleStyleChange={handleCandleStyleChange}
        barType={barType}
        onBarTypeChange={handleBarTypeChange}
        chartSettings={chartSettings}
        onChartSettingsChange={setChartSettings}
        chartTemplates={chartTemplates}
        onApplyChartTemplate={handleApplyChartTemplate}
        onSaveChartTemplate={handleSaveChartTemplate}
        onDeleteChartTemplate={handleDeleteChartTemplate}
        onApplyChartDefaults={handleApplyChartDefaults}
        settingsOpen={deskActive && settingsOpen}
        onSettingsOpenChange={(open) => {
          setSettingsOpen(open);
          if (!open) {
            setSettingsInitialTab("symbol");
            setHighlightProviderId(null);
          }
        }}
        replayOpen={replayOpen}
        onToggleReplay={() => {
          if (!replayOpen) {
            replayStartTimeRef.current = null;
            setReplayCursorTime(null);
          }
          setReplayCutMode(false);
          setReplayStatus((status) => ({ ...status, playing: false }));
          setReplayOpen(!replayOpen);
        }}
        studiesActiveCount={
          activeStudies.length +
          Number(overlayVisibility.vrvp) +
          Number(overlayVisibility.footprint) +
          Number(overlayVisibility.tpo) +
          Number(Boolean(overlayVisibility.heatmap)) +
          Number(Boolean(overlayVisibility.tradeBubbles)) +
          Number(Boolean(overlayVisibility.deltaBubblesPro)) +
          Number(Boolean(overlayVisibility.sessionVp)) +
          Number(Boolean(overlayVisibility.deltaProfile)) +
          Number(Boolean(overlayVisibility.cvdPane)) +
          Number(Boolean(overlayVisibility.gexProfile)) +
          Number(Boolean(overlayVisibility.expectedMove)) +
          Number(Boolean(overlayVisibility.marketStructure)) +
          Number(Boolean(overlayVisibility.vwapKeyLevels)) +
          Number(Boolean(overlayVisibility.tradingSessions))
        }
        onOpenStudies={() => setIndicatorsOpen(true)}
        tradeOpen={rightTab === "trade"}
        onToggleTrade={() => {
          setLayoutMode("focus");
          setRightTab((curr) => (curr === "trade" ? null : "trade"));
        }}
        layoutMode={layoutMode}
        onToggleLayoutMode={() =>
          setLayoutMode((curr) => (curr === "focus" ? "dockview" : "focus"))
        }
        canUndo={focusedHistory?.canUndo ?? false}
        canRedo={focusedHistory?.canRedo ?? false}
        onUndo={() => focusedActions?.current?.undo()}
        onRedo={() => focusedActions?.current?.redo()}
        onExportWorkspace={handleExportWorkspaceToml}
        dataSource={dataSource}
        dataSourceConnected={dataSourceConnected}
        dataSourceError={dataSourceError}
        onDataSourceChange={(src) => {
          setActiveProviderId(src);
          handleDataSourceChange(src);
        }}
        onOpenSymbolSearch={() => {
          setSymbolSearchMode("switch");
          setSymbolSearchQuery("");
          setSymbolSearchOpen(true);
        }}
        appAppearance={appAppearance}
        onAppAppearanceChange={handleAppAppearanceChange}
        providerConfigs={providerConfigs}
        onProviderConfigsChange={handleProviderConfigsChange}
        settingsInitialTab={settingsInitialTab}
        highlightProviderId={highlightProviderId}
        onOpenProviderSettings={(pid) => openSettingsAtTab("providers", pid)}
        appUpdates={appUpdates}
        mobileServerStatus={mobileServerStatus}
        mobileServerBusy={mobileServerBusy}
        mobileServerError={mobileServerError}
        onStartMobileServer={handleStartMobileServer}
        onStopMobileServer={handleStopMobileServer}
        remoteNodeUrl={remoteNodeUrl}
        remoteNodeStatus={remoteNodeStatus}
        onSaveRemoteNodeUrl={handleSaveRemoteNodeUrl}
        onSaveRemoteDiscordWebhook={handleSaveRemoteDiscordWebhook}
        onTestRemoteDiscord={handleTestRemoteDiscord}
        activeProviderTag={getMarketProviderMeta(activeProviderId).shortTag}
      />

      <TabsPanel value="chart-desk" keepMounted className="avalon-workspace-panel relative">
        {deskActive&&inspection&&<Inspector charts={inspection} close={()=>inspect(undefined)}/>}
      <main className={`flex flex-1 overflow-hidden ${replayOpen && backtestDrawerOpen ? "min-h-[min(12rem,35dvh)]" : "min-h-0"}`}>
        {layoutMode === "focus" ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <LeftDrawingRail
              activeTool={focusedPane === 1 ? activeTool : comparisonTools[focusedPane] ?? "cursor"}
              cursorStyle={cursorStyle}
              onSelectCursorStyle={handleSelectCursorStyle}
              magnetEnabled={magnetEnabled !== cmdHeld}
              showFloatingBar={showFloatingBar}
              stayInDrawingMode={stayInDrawingMode}
              drawingsLocked={drawingsLocked}
              drawingsHidden={drawingsHidden}
              favoriteTools={favoriteTools}
              activeIconStamp={activeIconStamp}
              drawingCount={focusedHistory?.count ?? 0}
              onSelectTool={selectFocusedTool}
              onToggleMagnet={() => setMagnetEnabled((v) => !v)}
              onToggleFloatingBar={() => setShowFloatingBar((v) => !v)}
              onToggleStayInDrawingMode={() => setStayInDrawingMode((v) => !v)}
              onToggleDrawingsLocked={() => setDrawingsLocked((v) => !v)}
              onToggleDrawingsHidden={() => setDrawingsHidden((v) => !v)}
              onToggleFavoriteTool={handleToggleFavoriteTool}
              onSelectIconStamp={setActiveIconStamp}
              onResetZoom={() => focusedActions?.current?.resetZoom?.()}
              onClearDrawings={() => focusedActions?.current?.clear()}
            />

            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <div ref={setChartGridHost} className="relative grid min-h-0 flex-1 gap-px bg-[var(--app-border,#32343b)]"
                style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
              <div aria-label="Primary chart" role="region" onPointerDownCapture={(e) => { if (e.currentTarget.contains(e.target as Node)) setActivePane(1); }} onFocusCapture={(e) => { if (e.currentTarget.contains(e.target as Node)) setActivePane(1); }}
                style={{ backgroundColor: chartSettings.canvas.backgroundColor }}
                className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
              >
                {rows * columns > 1 && activePane === 1 && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 border-2 border-[var(--app-accent,#58667e)]" />}
                <ChartPanel
                keyboardActive={deskActive && activePane === 1}
                transport={transport}
                remoteNodeUrl={remoteNodeUrl}
                symbol={symbol}
                timeframe={timeframe}
                tickSizeE9={tickSizeE9}
                studyOverlays={studyOverlays}
                seriesSnapshotRef={seriesSnapshotRef}
                activeTool={activeTool}
                cursorStyle={cursorStyle}
                onSelectTool={setActiveTool}
                magnetEnabled={magnetEnabled}
                onToggleMagnet={() => setMagnetEnabled((v) => !v)}
                showFloatingBar={showFloatingBar && chartGridHost !== null}
                floatingBarHost={chartGridHost}
                floatingBarTool={focusedPane === 1 ? activeTool : comparisonTools[focusedPane] ?? "cursor"}
                onFloatingBarSelectTool={selectFocusedTool}
                stayInDrawingMode={stayInDrawingMode}
                drawingsLocked={drawingsLocked}
                drawingsHidden={drawingsHidden}
                favoriteTools={favoriteTools}
                activeIconStamp={activeIconStamp}
                candleStyle={candleStyle}
                barType={barType}
                autoScale={autoScale}
                onAutoScaleChange={setAutoScale}
                logScale={logScale}
                onLogScaleChange={setLogScale}
                rangePreset={activeRange}
                historyActionsRef={chartHistoryActionsRef}
                onHistoryMetaChange={setHistoryMeta}
                onRemoveStudy={handleRemoveStudy}
                onOpenStudySettings={setEditingStudyId}
                onLivePriceSample={handleLivePriceSample}
                chartSettings={chartSettings}
                replayOpen={replayOpen}
                replayCutoffTime={replayCursorTime}
                replayCutMode={replayOpen && replayCutMode}
                onReplayPickBarIndex={handleReplayPickBarIndex}
                onReplayDatasetChange={handleReplayDatasetChange}
                replayMarkers={replayOpen ? backtestState.markers : []}
                replayPosition={replayOpen ? backtestState.position : null}
                chartTemplates={chartTemplates}
                onApplyChartTemplate={handleApplyChartTemplate}
                onDeleteChartTemplate={handleDeleteChartTemplate}
                onApplyChartDefaults={handleApplyChartDefaults}
                onOpenSettings={() => setSettingsOpen(true)}
                onSubmitOrderAtPrice={(side, orderType, explicitPrice) => {
                  if (replayOpen) {
                    handleReplayPanelOrder({
                      side,
                      orderType,
                      price: explicitPrice,
                      qty: replayQty,
                    });
                  } else {
                    handleSubmitOrder(side, orderType, explicitPrice);
                  }
                }}
                onOpenOrderTicket={() => {
                  setLayoutMode("focus");
                  setRightTab("trade");
                }}
                onClearAllStudies={handleClearStudies}
                onOpenObjectTree={() => {
                  setLayoutMode("focus");
                  setRightTab("object_tree");
                  setObjectTreeSubTab("tree");
                }}
                activeOrders={chartActiveOrders}
                liveBracketTargets={chartLiveBracketTargets}
                externalLiveTick={externalLiveTick}
                onUpdateOrderBracket={handleUpdateOrderBracket}
                draftLimitOrder={draftLimitOrder}
                onDraftLimitOrderChange={setDraftLimitOrder}
                onConfirmDraftLimitOrder={handleConfirmDraftLimitOrder}
                onMoveWorkingOrder={handleMoveWorkingOrder}
                onCancelWorkingOrder={handleCancelWorkingOrder}
                alerts={alerts}
                onRequestCreateAlert={handleRequestCreateAlert}
                onEditAlert={handleOpenEditAlert}
                onDeleteAlert={handleDeleteAlert}
                onMoveAlert={handleMoveAlert}
                onAlertsCountChange={setAlertsCount}
                onDrawingsSnapshotChange={handleDrawingsSnapshotChange}
                onIndicatorHiddenStateChange={setIndicatorHiddenState}
                dataWindowActive={rightTab === "object_tree" && objectTreeSubTab === "data"}
                onDataWindowSnapshot={setDataWindowSnapshot}
                overlayVisibility={overlayVisibility}
                onToggleOverlayVisibility={(key) =>
                  setOverlayVisibility((prev) => ({ ...prev, [key]: !prev[key] }))
                }
                showVolume={showVolume}
                onShowVolumeChange={setShowVolume}
                dataSource={dataSource}
                marketStreamReady={marketStreamReady}
                onSeriesUpdated={handleSeriesUpdated}
              />
              </div>

              {Array.from({ length: rows * columns - 1 }, (_, index) => index + 2).map((pane) =>
                <section key={pane} aria-label={`Comparison chart ${pane}`}
                  onFocusCapture={() => setActivePane(pane)} onPointerDownCapture={() => setActivePane(pane)}
                  className="relative min-h-0 min-w-0 overflow-hidden">
                  {activePane === pane && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 border-2 border-[var(--app-accent,#58667e)]" />}
                  <ComparisonChart pane={pane} active={deskActive && pane === activePane} settings={chartSettings}
                    drawingProps={{
                      activeTool: comparisonTools[pane] ?? "cursor",
                      onSelectTool: (tool) => setComparisonTools((prev) => ({ ...prev, [pane]: tool })),
                      historyActionsRef: comparisonActions[pane],
                      onHistoryMetaChange: (meta) => setComparisonHistory((prev) => ({ ...prev, [pane]: meta })),
                      magnetEnabled, drawingsLocked, drawingsHidden, favoriteTools, stayInDrawingMode, activeIconStamp,
                      showFloatingBar: false,
                    }}
                    primarySymbol={symbol}
                    selection={{
                      symbol: gridSync.symbol ? symbol : (comparisonSelections[pane]?.symbol ?? symbol),
                      timeframe: gridSync.interval ? timeframe : (comparisonSelections[pane]?.timeframe ?? timeframe),
                    }}
                    primaryTransport={transport}
                    primarySource={dataSource} primaryReady={marketStreamReady} />
                </section>)}
              </div>
              {statusBarNode}
            </div>

            {!zenMode && rightTab !== null && (
              <div
                style={{
                  width: `${rightTab === "watchlist" && watchlistVariantParam === "compact" ? 296 : activeDrawerWidth}px`,
                  maxWidth: "42vw",
                }}
                className="relative flex shrink-0 flex-col border-l border-[var(--app-border,#2a2e39)] bg-[var(--app-chrome-bg,#131722)]"
              >
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize side panel"
                  aria-valuemin={rightTab === "watchlist" ? MIN_WATCHLIST_WIDTH : MIN_RIGHT_DRAWER_WIDTH}
                  aria-valuemax={MAX_RIGHT_DRAWER_WIDTH}
                  aria-valuenow={activeDrawerWidth}
                  tabIndex={0}
                  title="Drag to resize panel (double-click to reset)"
                  onPointerDown={handleRightResizePointerDown}
                  onPointerMove={handleRightResizePointerMove}
                  onPointerUp={handleRightResizePointerUp}
                  onPointerCancel={handleRightResizePointerUp}
                  onDoubleClick={() => rightTab === "watchlist" ? setWatchlistWidth(DEFAULT_WATCHLIST_WIDTH) : setRightDrawerWidth(DEFAULT_RIGHT_DRAWER_WIDTH)}
                  onKeyDown={handleRightResizeKeyDown}
                  className="group/resize absolute inset-y-0 -left-[3px] z-30 flex w-[6px] cursor-col-resize items-stretch justify-center focus:outline-none"
                >
                  <span
                    aria-hidden="true"
                    className={`h-full w-[2px] transition-colors ${
                      isResizingRightDrawer
                        ? "bg-[#2962ff]"
                        : "bg-transparent group-hover/resize:bg-[#2962ff]/80 group-focus-visible/resize:bg-[#2962ff]"
                    }`}
                  />
                </div>
                {rightTab === "watchlist" && (
                  <WatchlistPanel
                    variant={watchlistVariant}
                    items={watchlistItems}
                    activeSymbol={symbol}
                    activeProviderId={activeProviderId}
                    livePrices={livePrices}
                    providerConfigs={providerConfigs}
                    onSelectSymbol={handleSelectSymbolWithProvider}
                    onAddSymbolClick={() => {
                      setSymbolSearchMode("watchlist");
                      setSymbolSearchQuery("");
                      setSymbolSearchOpen(true);
                    }}
                    onRemoveSymbol={handleRemoveWatchlistSymbol}
                    onCycleFlag={handleCycleWatchlistFlag}
                    onConfigureProvider={(pid) => openSettingsAtTab("providers", pid)}
                    onCollapse={() => setRightTab(null)}
                  />
                )}
                {rightTab === "alerts" && (
                  <AlertsPanel
                    activeSymbol={symbol}
                    alerts={alerts}
                    logs={alertLogs}
                    emailConfig={emailConfig}
                    phoneConfig={phoneConfig}
                    soundSettings={soundSettings}
                    initialSubTab={alertsSubTab}
                    onSaveEmailConfig={async (nextCfg) => {
                      await saveAlertEmailConfig(nextCfg);
                      setEmailConfig(nextCfg);
                    }}
                    onSendTestEmail={async (draftCfg) => {
                      const curPrice = livePrices[symbol]?.last ?? symbolMeta.basePrice;
                      return await dispatchAlertEmailNotification(draftCfg, {
                        symbol,
                        condition: "Crossing",
                        target_price: curPrice.toFixed(symbolMeta.decimals),
                        trigger_price: curPrice.toFixed(symbolMeta.decimals),
                        timestamp_iso: new Date().toISOString(),
                        custom_message: "Test alert email from Avalon settings.",
                        is_test: true,
                      });
                    }}
                    onSavePhoneConfig={async (nextCfg) => {
                      await saveAlertPhoneConfig(nextCfg);
                      setPhoneConfig(nextCfg);
                    }}
                    onSendTestPhone={async (draftCfg) => {
                      const curPrice = livePrices[symbol]?.last ?? symbolMeta.basePrice;
                      const formatted = formatAlertPrice(curPrice, symbolMeta.decimals);
                      return await dispatchAlertPhoneNotification(draftCfg, {
                        symbol,
                        condition: "Crossing Up",
                        target_price: formatted,
                        trigger_price: formatted,
                        timestamp_iso: new Date().toISOString(),
                        custom_message: "Test phone push notification from Avalon.",
                        is_test: true,
                      });
                    }}
                    onChangeSoundSettings={(nextSound) => {
                      setSoundSettings(nextSound);
                      saveAlertSoundSettings(nextSound);
                    }}
                    onTestSoundAndToast={(draftSound) => {
                      const played = playAlertSound(draftSound, { force: true });
                      const curPrice = livePrices[symbol]?.last ?? symbolMeta.basePrice;
                      const formatted = formatAlertPrice(curPrice, symbolMeta.decimals);
                      pushAlertToast({
                        id: `toast-test-${Date.now()}`,
                        symbol,
                        conditionLabel: "Crossing Up",
                        targetPrice: formatted,
                        triggerPrice: formatted,
                        triggeredAt: Date.now(),
                        customMessage: `Preview: ${ALERT_SOUND_PRESET_LABELS[draftSound.preset]} (${Math.round(draftSound.volume * 100)}%)`,
                        isTest: true,
                        soundPlayed: played,
                        autoDismissMs: 8000,
                      });
                    }}
                    onCreateAlert={() => handleRequestCreateAlert()}
                    onEditAlert={handleOpenEditAlert}
                    onTogglePauseAlert={handleTogglePauseAlert}
                    onDeleteAlert={handleDeleteAlert}
                    onClearLogs={() => setAlertLogs([])}
                    onSelectSymbol={(sym) =>
                      handleSelectSymbolWithProvider(sym, activeProviderId)
                    }
                    onCollapse={() => setRightTab(null)}
                  />
                )}
                {rightTab === "object_tree" && (
                  <ObjectTreePanel
                    symbol={symbol}
                    providerTag={getMarketProviderMeta(activeProviderId).shortTag}
                    timeframe={timeframe}
                    activeSubTab={objectTreeSubTab}
                    onSubTabChange={setObjectTreeSubTab}
                    indicators={objectTreeIndicators}
                    drawings={drawingsSnapshot}
                    groups={drawingGroups}
                    selectedDrawingId={selectedDrawingId}
                    allDrawingsHidden={drawingsHidden}
                    dataWindow={dataWindowSnapshot}
                    onToggleAllDrawingsHidden={() => setDrawingsHidden((v) => !v)}
                    onCreateGroup={handleCreateDrawingGroup}
                    onRenameGroup={handleRenameDrawingGroup}
                    onToggleGroupCollapsed={handleToggleGroupCollapsed}
                    onToggleGroupHidden={handleToggleGroupHidden}
                    onToggleGroupLocked={handleToggleGroupLocked}
                    onDeleteGroup={handleDeleteDrawingGroup}
                    onToggleIndicatorHidden={(item) => {
                      if (item.kind === "volume") {
                        chartHistoryActionsRef.current?.toggleVolumeHidden?.();
                      } else if (item.kind === "orderflow") {
                        chartHistoryActionsRef.current?.toggleOrderflowHidden?.(
                          item.id as keyof OverlayVisibility,
                        );
                      } else {
                        chartHistoryActionsRef.current?.toggleStudyHidden?.(item.id);
                      }
                    }}
                    onOpenIndicatorSettings={(item) => {
                      if (item.kind === "volume") {
                        chartHistoryActionsRef.current?.openVolumeSettings?.();
                      } else if (item.kind === "orderflow") {
                        chartHistoryActionsRef.current?.openOrderflowSettings?.(
                          item.id as keyof OverlayVisibility,
                        );
                      } else {
                        setEditingStudyId(item.id);
                      }
                    }}
                    onRemoveIndicator={(item) => {
                      if (item.kind === "volume") {
                        setShowVolume(false);
                      } else if (item.kind === "orderflow") {
                        const key = item.id as keyof OverlayVisibility;
                        setOverlayVisibility((prev) => ({ ...prev, [key]: false }));
                      } else {
                        handleRemoveStudy(item.id);
                      }
                    }}
                    onSelectDrawing={(id) =>
                      chartHistoryActionsRef.current?.selectDrawing?.(id)
                    }
                    onToggleDrawingHidden={(id) => {
                      const d = drawingsSnapshot.find((item) => item.id === id);
                      if (d) {
                        chartHistoryActionsRef.current?.updateDrawing?.(id, {
                          hidden: !d.hidden,
                        });
                      }
                    }}
                    onToggleDrawingLocked={(id) => {
                      const d = drawingsSnapshot.find((item) => item.id === id);
                      if (d) {
                        chartHistoryActionsRef.current?.updateDrawing?.(id, {
                          locked: !d.locked,
                        });
                      }
                    }}
                    onOpenDrawingSettings={(id) =>
                      chartHistoryActionsRef.current?.openDrawingSettings?.(id)
                    }
                    onRemoveDrawing={(id) =>
                      chartHistoryActionsRef.current?.deleteDrawing?.(id)
                    }
                    onAssignDrawingGroup={(drawingId, groupId) =>
                      chartHistoryActionsRef.current?.updateDrawing?.(drawingId, { groupId })
                    }
                    onReorderDrawing={(drawingId, targetId, position) =>
                      chartHistoryActionsRef.current?.reorderDrawing?.(drawingId, targetId, position)
                    }
                    onReorderGroup={handleReorderDrawingGroup}
                    onReorderIndicator={handleReorderObjectTreeIndicator}
                    onCollapse={() => setRightTab(null)}
                  />
                )}
                {rightTab === "dom" && (
                  <div data-order-book-panel className="flex h-full flex-col">
                    <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/[0.06] px-3">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-[#f0f3fa]">{symbol}</span>
                        <span className="rounded bg-white/[0.10] px-1.5 py-0.5 text-[10px] font-semibold text-[#9598a1]">
                          {domSubTab === "tape" ? "TAPE" : "DOM"}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Close right drawer"
                        onClick={() => setRightTab(null)}
                        className="flex h-6 w-6 items-center justify-center rounded text-[#9ca3af] hover:bg-white/[0.06] hover:text-[#f0f3fa]"
                      >
                        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
                          <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
                        </svg>
                      </button>
                    </div>
                    <div className="shrink-0 px-3 pt-2.5 pb-2">
                      <div className="grid grid-cols-3 rounded-lg bg-white/[0.04] p-0.5">
                        <button
                          type="button"
                          onClick={() => setRightTab("trade")}
                          className="h-7 rounded-md text-[12px] font-medium text-[#9ca3af] transition-colors hover:bg-white/[0.06] hover:text-[#f4f4f5] focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/50"
                        >
                          Order
                        </button>
                        <button
                          type="button"
                          onClick={() => setDomSubTab("dom")}
                          className={`h-7 rounded-md text-[12px] font-medium transition-colors ${
                            domSubTab === "dom"
                              ? "bg-white/[0.10] text-[#f4f4f5] shadow-sm"
                              : "text-[#9ca3af] hover:bg-white/[0.06] hover:text-[#f4f4f5]"
                          }`}
                        >
                          DOM
                        </button>
                        <button
                          type="button"
                          onClick={() => setDomSubTab("tape")}
                          className={`h-7 rounded-md text-[12px] font-medium transition-colors ${
                            domSubTab === "tape"
                              ? "bg-white/[0.10] text-[#f4f4f5] shadow-sm"
                              : "text-[#9ca3af] hover:bg-white/[0.06] hover:text-[#f4f4f5]"
                          }`}
                        >
                          Tape
                        </button>
                      </div>
                    </div>
                    <div className="min-h-0 flex-1">
                      {domSubTab === "tape" ? (
                        <TimeAndSalesPanel
                          transport={transport}
                          symbol={symbol}
                          dataSource={dataSource}
                          compactDensity={compactDensity}
                        />
                      ) : (
                        <DomLadderPanel
                          key={`${dataSource}/${symbol}`}
                          transport={transport}
                          symbol={symbol}
                          tickSizeE9={tickSizeE9}
                          compactDensity={compactDensity}
                        />
                      )}
                    </div>
                  </div>
                )}
                {rightTab === "widgets" && (
                  <WidgetsPanel
                    symbol={symbol}
                    transport={transport}
                    widgets={activeWorkspace?.widgets ?? []}
                    onWidgetsChange={handleUpdateWorkspaceWidgets}
                    onCollapse={() => setRightTab(null)}
                  />
                )}
                {rightTab === "chat" && (
                  <ChartChatPanel
                    transport={transport}
                    symbol={symbol}
                    timeframe={timeframe}
                    dataSource={dataSource}
                    seriesSnapshotRef={seriesSnapshotRef}
                    overlayVisibility={overlayVisibility}
                    activeStudies={activeStudies}
                  />
                )}
                {(rightTab === "trade" ||
                  rightTab === "studies" ||
                  rightTab === "provenance") && (
                  <PaperOmsPanel
                    key={rightTab}
                    panelMode={rightTab === "trade" ? "trade" : "system"}
                    defaultTab={
                      rightTab === "studies"
                        ? "studies"
                        : rightTab === "provenance"
                          ? exportedToml
                            ? "settings"
                            : "provenance"
                          : "ticket"
                    }
                    symbol={symbol}
                    livePrice={
                      replayOpen && activeReplayBar
                        ? activeReplayBar.close
                        : (livePrices[symbol]?.last ?? symbolMeta.basePrice)
                    }
                    tickSize={Number(tickSizeE9) / 1e9}
                    account={replayOpen ? replayAccountSnapshot : account}
                    bookState={bookState}
                    provenanceTier={provenanceTier}
                    activeStudies={activeStudies}
                    studyError={studyError}
                    settings={settings}
                    exportedToml={exportedToml}
                    replayMode={replayOpen}
                    isLiveMarketData={dataSource !== "paper_sim"}
                    replayAvailableMargin={replayOpen ? Math.max(0, backtestSummary.equity) : undefined}
                    draftLimitOrder={draftLimitOrder}
                    onDraftLimitOrderChange={setDraftLimitOrder}
                    onSubmitReplayOrder={handleReplayPanelOrder}
                    onSubmitOrder={handleSubmitOrder}
                    onKillSwitch={replayOpen ? handleReplayCancelAllOrders : handleKillSwitch}
                    onSwitchToDom={() => setRightTab("dom")}
                    onCollapse={() => setRightTab(null)}
                    onRunBuiltinStudy={handleRunBuiltinStudy}
                    onRunLuauStudy={handleRunLuauStudy}
                    onClearStudies={handleClearStudies}
                    onUpdateSetting={handleUpdateSetting}
                    onResetSetting={handleResetSetting}
                    onExportWorkspaceToml={handleExportWorkspaceToml}
                  />
                )}
              </div>
            )}

            <RightIconRail
              activeTab={rightTab}
              onSelectTab={handleToggleRightTab}
              studiesCount={activeStudies.length}
              openOrdersCount={account.orders.length}
              alertsCount={alertsCount}
            />
          </div>
        ) : (
          <WorkspaceHost
            key={layoutEpoch}
            chartPanel={{
              id: "chart-main",
              title: `${symbol} · ${timeframe} Chart`,
              render: () => (
                <ChartPanel
                  keyboardActive={deskActive}
                  transport={transport}
                  remoteNodeUrl={remoteNodeUrl}
                  symbol={symbol}
                  timeframe={timeframe}
                  tickSizeE9={tickSizeE9}
                  studyOverlays={studyOverlays}
                  seriesSnapshotRef={seriesSnapshotRef}
                  activeTool={activeTool}
                  onSelectTool={setActiveTool}
                  magnetEnabled={magnetEnabled}
                  onToggleMagnet={() => setMagnetEnabled((v) => !v)}
                  showFloatingBar={showFloatingBar}
                  stayInDrawingMode={stayInDrawingMode}
                  drawingsLocked={drawingsLocked}
                  drawingsHidden={drawingsHidden}
                  favoriteTools={favoriteTools}
                  activeIconStamp={activeIconStamp}
                  candleStyle={candleStyle}
                  barType={barType}
                  autoScale={autoScale}
                  onAutoScaleChange={setAutoScale}
                  logScale={logScale}
                  onLogScaleChange={setLogScale}
                  rangePreset={activeRange}
                  historyActionsRef={chartHistoryActionsRef}
                  onHistoryMetaChange={setHistoryMeta}
                  onRemoveStudy={handleRemoveStudy}
                  onOpenStudySettings={setEditingStudyId}
                  onLivePriceSample={handleLivePriceSample}
                  chartSettings={chartSettings}
                  replayOpen={replayOpen}
                  replayCutoffTime={replayCursorTime}
                  replayCutMode={replayOpen && replayCutMode}
                  onReplayPickBarIndex={handleReplayPickBarIndex}
                  onReplayDatasetChange={handleReplayDatasetChange}
                  replayMarkers={replayOpen ? backtestState.markers : []}
                  replayPosition={replayOpen ? backtestState.position : null}
                  chartTemplates={chartTemplates}
                  onApplyChartTemplate={handleApplyChartTemplate}
                  onDeleteChartTemplate={handleDeleteChartTemplate}
                  onApplyChartDefaults={handleApplyChartDefaults}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onSubmitOrderAtPrice={(side, orderType, explicitPrice) => {
                  if (replayOpen) {
                    handleReplayPanelOrder({
                      side,
                      orderType,
                      price: explicitPrice,
                      qty: replayQty,
                    });
                  } else {
                    handleSubmitOrder(side, orderType, explicitPrice);
                  }
                }}
                  onOpenOrderTicket={() => {
                    setLayoutMode("focus");
                    setRightTab("trade");
                  }}
                  onClearAllStudies={handleClearStudies}
                  onOpenObjectTree={() => {
                    setLayoutMode("focus");
                    setRightTab("object_tree");
                    setObjectTreeSubTab("tree");
                  }}
                  activeOrders={chartActiveOrders}
                  liveBracketTargets={chartLiveBracketTargets}
                  externalLiveTick={externalLiveTick}
                  onUpdateOrderBracket={handleUpdateOrderBracket}
                  draftLimitOrder={draftLimitOrder}
                  onDraftLimitOrderChange={setDraftLimitOrder}
                  onConfirmDraftLimitOrder={handleConfirmDraftLimitOrder}
                  onMoveWorkingOrder={handleMoveWorkingOrder}
                  onCancelWorkingOrder={handleCancelWorkingOrder}
                  alerts={alerts}
                  onRequestCreateAlert={handleRequestCreateAlert}
                  onEditAlert={handleOpenEditAlert}
                  onDeleteAlert={handleDeleteAlert}
                  onMoveAlert={handleMoveAlert}
                  onAlertsCountChange={setAlertsCount}
                  onDrawingsSnapshotChange={handleDrawingsSnapshotChange}
                  onIndicatorHiddenStateChange={setIndicatorHiddenState}
                  dataWindowActive={false}
                  onDataWindowSnapshot={setDataWindowSnapshot}
                  overlayVisibility={overlayVisibility}
                  onToggleOverlayVisibility={(key) =>
                    setOverlayVisibility((prev) => ({ ...prev, [key]: !prev[key] }))
                  }
                  showVolume={showVolume}
                  onShowVolumeChange={setShowVolume}
                  dataSource={dataSource}
                  marketStreamReady={marketStreamReady}
                  onSeriesUpdated={handleSeriesUpdated}
                />
              ),
            }}
            domPanel={{
              id: "dom-ladder",
              title: "DOM Ladder & Tape",
              render: () => (
                <DomLadderPanel
                  key={`${dataSource}/${symbol}`}
                  transport={transport}
                  symbol={symbol}
                  tickSizeE9={tickSizeE9}
                  compactDensity={compactDensity}
                />
              ),
            }}
            executionPanel={{
              id: "paper-oms",
              title: "Paper OMS · Studies · Provenance",
              render: () => (
                <PaperOmsPanel
                  symbol={symbol}
                  livePrice={
                    replayOpen && activeReplayBar
                      ? activeReplayBar.close
                      : (livePrices[symbol]?.last ?? symbolMeta.basePrice)
                  }
                  tickSize={Number(tickSizeE9) / 1e9}
                  account={replayOpen ? replayAccountSnapshot : account}
                  bookState={bookState}
                  provenanceTier={provenanceTier}
                  activeStudies={activeStudies}
                  studyError={studyError}
                  settings={settings}
                  exportedToml={exportedToml}
                  replayMode={replayOpen}
                  replayAvailableMargin={replayOpen ? Math.max(0, backtestSummary.equity) : undefined}
                  draftLimitOrder={draftLimitOrder}
                  onDraftLimitOrderChange={setDraftLimitOrder}
                  onSubmitReplayOrder={handleReplayPanelOrder}
                  onSubmitOrder={handleSubmitOrder}
                  onKillSwitch={replayOpen ? handleReplayCancelAllOrders : handleKillSwitch}
                  onRunBuiltinStudy={handleRunBuiltinStudy}
                  onRunLuauStudy={handleRunLuauStudy}
                  onClearStudies={handleClearStudies}
                  onUpdateSetting={handleUpdateSetting}
                  onResetSetting={handleResetSetting}
                  onExportWorkspaceToml={handleExportWorkspaceToml}
                />
              ),
            }}
          />
        )}
      </main>

      {replayOpen && backtestDrawerOpen && (
        <BacktestPanel
          tickSizeE9={tickSizeE9}
          symbol={symbol}
          timeframe={timeframe}
          sourceLabel={replaySourceLabel}
          barCount={replayBars.length}
          bars={replayBars}
          state={backtestState}
          summary={backtestSummary}
          onResetAccount={handleReplayResetAccount}
          onUpdateBracket={handleReplayUpdateBracket}
          onRunStrategy={handleRunAutoBacktest}
          onRunScript={handleRunScriptBacktest}
          onClose={() => setBacktestDrawerOpen(false)}
        />
      )}

      {replayOpen && (
        <ReplayBar
          status={effectiveReplayStatus}
          onControl={handleReplayControl}
          onClose={() => {
            setReplayOpen(false);
            setReplayCutMode(false);
            setReplayStatus((s) => ({ ...s, playing: false }));
          }}
          sourceLabel={replaySourceLabel}
          currentBarTimeSec={activeReplayBar?.time ?? null}
          currentBarClose={activeReplayBar?.close ?? null}
          cutMode={replayCutMode}
          onToggleCutMode={() => setReplayCutMode((v) => !v)}
          onStepBack={handleReplayStepBack}
          onJumpToDate={handleReplayJumpToDate}
          qty={replayQty}
          onQtyChange={setReplayQty}
          onBuy={() => handleReplayMarketOrder("long")}
          onSell={() => handleReplayMarketOrder("short")}
          onFlatten={handleReplayFlatten}
          position={backtestState.position}
          summary={backtestSummary}
          backtestDrawerOpen={backtestDrawerOpen}
          onToggleBacktestDrawer={() => setBacktestDrawerOpen((v) => !v)}
        />
      )}

      <IndicatorsDialog
        open={deskActive && indicatorsOpen}
        onOpenChange={setIndicatorsOpen}
        activeStudies={activeStudies}
        studyError={studyError}
        layerState={{
          volume: showVolume,
          vrvp: overlayVisibility.vrvp,
          footprint: overlayVisibility.footprint,
          tpo: overlayVisibility.tpo,
          heatmap: Boolean(overlayVisibility.heatmap),
          tradeBubbles: Boolean(overlayVisibility.tradeBubbles),
          deltaBubblesPro: Boolean(overlayVisibility.deltaBubblesPro),
          sessionVp: Boolean(overlayVisibility.sessionVp),
          deltaProfile: Boolean(overlayVisibility.deltaProfile),
          cvdPane: Boolean(overlayVisibility.cvdPane),
          gexProfile: Boolean(overlayVisibility.gexProfile),
          expectedMove: Boolean(overlayVisibility.expectedMove),
          marketStructure: Boolean(overlayVisibility.marketStructure),
          vwapKeyLevels: Boolean(overlayVisibility.vwapKeyLevels),
          tradingSessions: Boolean(overlayVisibility.tradingSessions),
        }}
        onRunBuiltinStudy={handleRunBuiltinStudy}
        onRemoveStudy={handleRemoveStudy}
        onRunLuauStudy={handleRunLuauStudy}
        pine={isTauriRuntime() ? { transport, onRun: handleRunPineStudy } : undefined}
        onClearStudies={handleClearStudies}
        onToggleLayer={handleToggleOverlayLayer}
      />

      <IndicatorSettingsDialog
        open={deskActive && editingStudyId !== null}
        config={editingStudyConfig}
        onOpenChange={(open) => {
          if (!open) {
            setStudyPreview(null);
            setEditingStudyId(null);
          }
        }}
        onPreview={handlePreviewStudyConfig}
        onCancel={handleCancelStudyPreview}
        onSave={handleSaveStudyConfig}
      />

      <SymbolSearchDialog
        open={deskActive && symbolSearchOpen}
        initialQuery={symbolSearchQuery}
        mode={symbolSearchMode}
        watchlistSymbols={watchlistItems.map((it) => it.symbol)}
        providerConfigs={providerConfigs}
        onOpenChange={setSymbolSearchOpen}
        onSelectSymbol={handleSelectSymbolWithProvider}
        onToggleWatchlist={handleToggleWatchlistSymbol}
        onConfigureProvider={(pid) => openSettingsAtTab("providers", pid)}
      />

      <AlertDialog
        open={deskActive && alertDialogState.open}
        mode={alertDialogState.mode}
        initialAlert={alertDialogState.alert}
        availableSymbols={watchlistItems.map((it) => it.symbol)}
        availableSources={activeAlertSourceLabels}
        decimals={symbolMeta.decimals}
        emailConfigured={isAlertEmailConfigured(emailConfig)}
        emailRecipient={emailConfig.to_email}
        onOpenEmailSettings={() => {
          setAlertsSubTab("email");
          setRightTab("alerts");
        }}
        phoneConfigured={isAlertPhoneConfigured(phoneConfig)}
        phoneDestination={getPhoneDestinationLabel(phoneConfig)}
        onOpenPhoneSettings={() => {
          setAlertsSubTab("phone");
          setRightTab("alerts");
        }}
        soundSummary={
          soundSettings.enabled
            ? `${ALERT_SOUND_PRESET_LABELS[soundSettings.preset]} · ${Math.round(soundSettings.volume * 100)}%`
            : "Global sound muted"
        }
        onOpenSoundSettings={() => {
          setAlertsSubTab("sound");
          setRightTab("alerts");
        }}
        onOpenChange={(open) => {
          if (!open) setAlertDialogState((curr) => ({ ...curr, open: false }));
        }}
        onSave={handleSaveAlert}
        onDelete={handleDeleteAlert}
      />

      <UpdatePromptDialog updates={appUpdates} />

      <AlertToastStack
        toasts={alertToasts}
        onDismiss={dismissAlertToast}
        onFocusSymbol={(sym) => handleSelectSymbolWithProvider(sym, activeProviderId)}
      />

      {layoutMode !== "focus" && statusBarNode}
      </TabsPanel>
      <TabsPanel value="quant-lab" keepMounted className="avalon-workspace-panel">
        <QuantLabView active={quantActive} transport={transport} onStatus={setMcptCores} live={liveConnection}
          onOpenLiveDesk={openLiveStrategy} />
      </TabsPanel>
      <TabsPanel value="live-desk" keepMounted className="avalon-workspace-panel">
        <LiveDeskView active={liveActive} connection={liveConnection} transport={transport}
          onConnect={connectLive} onStatus={setLiveCount} focusStrategy={liveStrategy} />
      </TabsPanel>
      <Terminal day={appAppearance.mode==="light"} theme={day=>handleAppAppearanceChange(getAppAppearanceForMode(day?"light":"dark"))} switchDesk={setWorkspaceView} symbols={[...new Set([...terminalCatalog.map(item=>item.symbol),...watchlistItems.map(item=>item.symbol)])]} jump={handleSymbolChange} studies={()=>setIndicatorsOpen(true)} connection={liveConnection} transport={transport}/>
    </Tabs>
    </StudiesSlot.Provider>
  );
}
