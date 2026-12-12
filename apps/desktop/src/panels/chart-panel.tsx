import {PaperOverlay} from "../desks/chart/PaperOverlay";
import {Studies} from "../desks/chart/Studies";
import { finiteStudySample, type StudyVisualArtifact } from "@avalon/ipc-client";
import { StudyArtifactLayer, studyPlotPoints } from "../render/study-artifact-renderer";
import {
  fetchNodeHeatmap,
  fetchNodeTrades,
  heatmapStepSecForTimeframe,
} from "../data/avalon-node-client";
import { futureGridOffsets } from "../render/future-grid";
import type { CursorStyle } from "../components/left-drawing-rail";
import { replayCursorIndex, type BacktestMarker, type BacktestPosition } from "../replay/backtest-engine";
import { calculateVwap, type VwapSettings } from "../indicators/vwap-settings";
import {
  createDefaultAlertDraft,
  formatAlertConditionSummary,
  getAlertPrimaryPrice,
  type ChartAlert,
} from "../alerts/alert-engine";
import type {
  DataWindowIndicatorValue,
  DataWindowSnapshot,
} from "../components/object-tree-panel";
import { DEFAULT_VOLUME } from "../indicators/volume-settings";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  MismatchDirection,
  PriceScaleMode,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type IPaneApi,
  type IPriceLine,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesPrimitive,
  type LineData,
  type Logical,
  type PrimitivePaneViewZOrder,
  type SeriesAttachedParameter,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  colorWithOpacity,
  DEFAULT_CHART_SETTINGS,
  getColorLuminance,
  SettingsCogIcon,
  UiButton,
  DEFAULT_CHART_TEMPLATES,
  type ChartBarType,
  type ChartSettings,
  type ChartSettingsTemplate,
} from "@avalon/ui-chrome";
import {
  buildVolumeWeightedCandles,
  transformHeikinAshi,
  transformHighLow,
  transformKagi,
  transformLineBreak,
  transformPointAndFigure,
  transformRangeBars,
  transformRenko,
  type PointAndFigureColumn,
} from "../data/chart-types";
import { Button } from "@ui-sdk/react/button";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar } from "@ui-sdk/react/toolbar";
import {
  decodeLiveTradeBatch,
  decodeFrameHeader,
  decodeLiveBarUpdateBatch,
  type HistoricalOhlcBar,
  decodeLiveL2BookBatch,
  decodeVolumeProfile,
  canStitchCoinbaseBehindVest,
  fetchHistoricalOhlc,
  fetchHistoricalOhlcWithStitch,
  fetchVestDepth,
  fetchVestTrades,
  packTradeFlags,
  ProvenanceTier,
  alignTimeSecToTimeframe,
  timeframeBucketCloseSec,
  timeframeToSeconds,
  FrameType,

  type HistoricalOhlcStitchInfo,
  type LiveTradeRecord,
  type MarketDataSourceId,
  type TransportAdapter,
  type VolumeProfileBin,
  type VolumeProfileSummary,
} from "@avalon/ipc-client";
import { applyLiveTickToFormingCandle } from "../data/live-candle";
import {
  computeHistoryTriggerThreshold,
  prependOlderHistoryBars,
  shiftVisibleLogicalRange,
  shouldFetchOlderHistory,
} from "../data/candle-history";
import {
  mergeCachedAndFreshBars,
  readCachedCandleHistoryOrResample,
  writeCachedCandleHistory,
  type CachedCandleBar,
} from "../data/candle-history-cache";
import {
  calculateProjectedPnl,
  calculateRiskReward,
  formatSignedPnl,
  type DraftLimitOrder,
  type LiveChartBracketTarget,
} from "../trading/live-order-brackets";
import {
  DEFAULT_FAVORITE_TOOLS,
  DRAWING_TOOL_META,
  DrawingEngine,
  getInitialDrawingSettings,
  getDrawingToolMeta,
  hitTestDrawing,
  resizeRectangle,
  resizePosition,
  createDefaultPositionAnchors,
  isTradePosition,
  type PositionHandle,
  type RectangleHandle,
  snapPriceToCandleZone,
  snapTickToMagnet,
  type AnchorPoint,
  type DrawingObject,
  type DrawingToolKind,
  type MagnetTarget,
  type PlacedDrawingKind,
} from "../drawings/drawing-engine";
import { DEFAULT_POSITION_SETTINGS } from "../drawings/position-settings";
import {
  drawDrawingHandles,
  drawMarketStructureOverlay,
  drawRulerOverlay,
  drawVectorDrawing,
  drawVolumeHistogram,
} from "../drawings/render-drawings";
import {
  coordinateToTimeSec,
  timeSecToCoordinate,
} from "../drawings/time-coordinate";
import {
  cloneAvpConfig,
  cloneVpConfig,
  computeFixedRangeVolumeProfile,
  loadStoredVpDefaults,
  type VolumeProfileConfig,
  type VpCandleInput,
} from "../drawings/volume-profile";
import { DrawingToolIcon } from "../components/drawing-tool-icons";
import {
  TradingSessionsSettingsDialog,
  VwapKeyLevelsSettingsDialog,
} from "../components/custom-indicator-settings-dialogs";
import {
  drawVwapKeyLevelsOverlay,
  loadStoredVwapKeyLevelsConfig,
  saveStoredVwapKeyLevelsConfig,
  type VwapKeyLevelsConfig,
} from "../indicators/vwap-key-levels";
import {
  drawTradingSessionsOverlay,
  loadStoredTradingSessionsConfig,
  saveStoredTradingSessionsConfig,
  type TradingSessionsConfig,
} from "../indicators/trading-sessions";
import {
  DrawingQuickStyleBar,
  DrawingSettingsDialog,
  VolumeProfileSettingsDialog,
} from "../components/drawing-settings-dialog";
import {
  DEFAULT_TIMEFRAME_VISIBILITY,
  IndicatorSettingsDialog,
  type IndicatorConfig,
  type IndicatorPriceSource,
  hexWithOpacity,
  isTimeframeVisible,
  type IndicatorLineStyle,
  type TimeframeVisibility,
} from "../components/indicator-settings-dialog";
import { formatDisplaySymbol, getSymbolMeta } from "../data/symbols";
import {
  ChartContextMenu,
  type ChartContextMenuState,
} from "../components/chart-context-menu";
import { drawSessionTpo, hitTestTpoProfile, SessionTpo, unmergeTpoDays } from "../render/session-tpo";
import { loadTpoMerges, loadTpoSettings, saveTpoPreference, type TpoSettings } from "../render/tpo-settings";
import { TpoSettingsDialog } from "../components/tpo-settings-dialog";
import { HeatmapSettingsDialog } from "../components/heatmap-settings-dialog";
import { TradeBubblesSettingsDialog } from "../components/trade-bubbles-settings-dialog";
import { FootprintSettingsDialog } from "../components/footprint-settings-dialog";
import { DeltaBubblesProSettingsDialog } from "../components/delta-bubbles-pro-settings-dialog";
import { DeltaProfileSettingsDialog } from "../components/delta-profile-settings-dialog";
import {
  drawDeltaBubblesProOverlay,
  loadDeltaBubblesProSettings,
  saveDeltaBubblesProSettings,
  type DeltaBubblesProSettings,
} from "../render/delta-bubbles-pro";
import { drawSessionVolumeProfileOverlay } from "../render/session-volume-profile";
import {
  drawDeltaProfile,
  loadDeltaProfileSettings,
  saveDeltaProfileSettings,
  type DeltaProfileSettings,
} from "../render/delta-profile";
import { drawCvdPaneOverlay } from "../render/cvd-pane";
import { drawExpectedMoveOverlay, drawGexProfileOverlay } from "../render/gex-profile";
import {
  fetchDeribitOptionsSnapshot,
  resolveDeribitCurrency,
  type DeribitOptionsSnapshot,
} from "../data/deribit-options";
import {
  drawFootprintProOverlay,
  loadFootprintProSettings,
  saveFootprintProSettings,
  type FootprintProSettings,
} from "../render/footprint-pro";
import {
  drawOrderbookHeatmap,
  loadHeatmapSettings,
  OrderbookHeatmapStore,
  readCachedHeatmap,
  saveHeatmapSettings,
  writeCachedHeatmap,
  type HeatmapLevel,
  type HeatmapSettings,
} from "../render/orderbook-heatmap";
import {
  clearCachedTradeBubbles,
  drawTradeBubbles,
  loadTradeBubblesSettings,
  readCachedTradeBubbles,
  saveTradeBubblesSettings,
  TradeBubblesStore,
  writeCachedTradeBubbles,
  type RawTradeBubbleInput,
  type TradeBubblesSettings,
} from "../render/trade-bubbles";
import { TradeFootprints } from "../render/trade-footprints";
import { applyBarHysteresis } from "../render/hysteresis";
import {
  WebGl2OrderflowOverlay,
  type CoordinateBridge,
  type OverlayRenderData,
  type OverlayVisibility,
} from "../render/webgl2-orderflow-overlay";

export interface StudyOverlaySeries {
  id: string;
  label: string;
  color: string;
  overlay?: boolean;
  vwap?: VwapSettings;
  source?: IndicatorPriceSource;
  precision?: number;
  showStatusValue?: boolean;
  showStatusInputs?: boolean;
  values: Array<number | null>;
  artifact?: StudyVisualArtifact;
  plotStyles?: IndicatorConfig["plotStyles"];
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: IndicatorLineStyle;
  opacity?: number;
  showPriceLabel?: boolean;
  showPriceLine?: boolean;
  visibility?: TimeframeVisibility;
}

interface VwapFill {
  color: string;
  opacity: number;
  points: Array<{ time: number; lower: number; upper: number; anchor: number } | null>;
}

export interface ChartSeriesSnapshot {
  times: UTCTimestamp[];
  opens?: number[];
  highs?: number[];
  lows?: number[];
  closes: number[];
  volumes: number[];
  buyVolumes: number[];
  sellVolumes: number[];
}

export interface ChartHistoryActions {
  undo: () => void;
  redo: () => void;
  clear: () => void;
  addAlert?: (explicitPrice?: number) => void;
  takeSnapshot?: () => void;
  resetZoom?: () => void;
  getCurrentPrice?: () => number | undefined;
  showToast?: (msg: string) => void;
  selectDrawing?: (id: string | null) => void;
  addDrawing?: (
    kind: PlacedDrawingKind,
    symbol: string,
    anchors: AnchorPoint[],
    color?: string,
    label?: string,
    lineStyle?: "solid" | "dashed" | "dotted",
  ) => DrawingObject | null;
  updateDrawing?: (id: string, patch: Partial<DrawingObject>) => void;
  deleteDrawing?: (id: string) => void;
  openDrawingSettings?: (id: string) => void;
  reorderDrawing?: (id: string, targetId: string, position?: "before" | "after") => void;
  toggleStudyHidden?: (id: string) => void;
  toggleOrderflowHidden?: (key: keyof OverlayVisibility) => void;
  openOrderflowSettings?: (key: keyof OverlayVisibility) => void;
  toggleVolumeHidden?: () => void;
  openVolumeSettings?: () => void;
}

export interface ChartOrderOverlay {
  order_id: string;
  symbol: string;
  side: string;
  order_type: string;
  qty_e9: string;
  limit_price_e9?: string | null;
  status: string;
}

export interface ChartPanelProps {
  paneId?: number;
  keyboardActive?: boolean;
  transport: TransportAdapter;
  symbol: string;
  timeframe: string;
  tickSizeE9: bigint;
  studyOverlays?: readonly StudyOverlaySeries[];
  seriesSnapshotRef?: { current: ChartSeriesSnapshot };
  /** Controlled chrome state from institutional shell */
  activeTool?: DrawingToolKind;
  cursorStyle?: CursorStyle;
  onSelectTool?: (tool: DrawingToolKind) => void;
  magnetEnabled?: boolean;
  onToggleMagnet?: () => void;
  showFloatingBar?: boolean;
  floatingBarHost?: HTMLElement | null;
  floatingBarTool?: DrawingToolKind;
  onFloatingBarSelectTool?: (tool: DrawingToolKind) => void;
  stayInDrawingMode?: boolean;
  drawingsLocked?: boolean;
  drawingsHidden?: boolean;
  favoriteTools?: readonly PlacedDrawingKind[];
  activeIconStamp?: string;
  candleStyle?: "monochrome" | "classic";
  barType?: ChartBarType;
  autoScale?: boolean;
  onAutoScaleChange?: (auto: boolean) => void;
  logScale?: boolean;
  onLogScaleChange?: (log: boolean) => void;
  rangePreset?: "1D" | "5D" | "1M" | "3M" | "6M" | "YTD" | "1Y" | "All";
  historyActionsRef?: { current: ChartHistoryActions | null };
  onHistoryMetaChange?: (meta: { canUndo: boolean; canRedo: boolean; count: number }) => void;
  onRemoveStudy?: (id: string) => void;
  onOpenStudySettings?: (id: string) => void;
  onLivePriceSample?: (symbol: string, last: number, previousClose?: number | null) => void;
  /** Live Chart Settings + Templates + Context Menu actions */
  chartSettings?: ChartSettings;
  replayOpen?: boolean;
  replayCutoffTime?: number | null;
  replayCutMode?: boolean;
  onReplayPickBarIndex?: (barIndex: number) => void;
  onReplayDatasetChange?: (bars: readonly HistoricalOhlcBar[], sourceLabel: string, startingReplay: boolean) => void;
  replayMarkers?: readonly BacktestMarker[];
  replayPosition?: BacktestPosition | null;
  chartTemplates?: readonly ChartSettingsTemplate[];
  onApplyChartTemplate?: (template: ChartSettingsTemplate) => void;
  onDeleteChartTemplate?: (templateId: string) => void;
  onApplyChartDefaults?: () => void;
  onOpenSettings?: () => void;
  onSubmitOrderAtPrice?: (
    side: "buy" | "sell",
    orderType: "market" | "limit",
    explicitPrice?: number,
  ) => void;
  onOpenOrderTicket?: () => void;
  onClearAllStudies?: () => void;
  onOpenObjectTree?: () => void;
  activeOrders?: readonly ChartOrderOverlay[];
  liveBracketTargets?: readonly LiveChartBracketTarget[];
  onUpdateOrderBracket?: (
    key: string,
    patch: { takeProfit?: number | null; stopLoss?: number | null },
  ) => void;
  draftLimitOrder?: DraftLimitOrder | null;
  onDraftLimitOrderChange?: (next: DraftLimitOrder | null) => void;
  onConfirmDraftLimitOrder?: (draft: DraftLimitOrder) => void;
  onMoveWorkingOrder?: (orderId: string, nextPrice: number) => void;
  onCancelWorkingOrder?: (orderId: string) => void;
  alerts?: readonly ChartAlert[];
  onRequestCreateAlert?: (price?: number) => void;
  onEditAlert?: (alert: ChartAlert) => void;
  onDeleteAlert?: (alertId: string) => void;
  onMoveAlert?: (alertId: string, price: number) => void;
  onAlertsCountChange?: (count: number) => void;
  onDrawingsSnapshotChange?: (drawings: readonly DrawingObject[], selectedId: string | null) => void;
  onIndicatorHiddenStateChange?: (state: {
    hiddenStudyIds: ReadonlySet<string>;
    hiddenOrderflowLayers: ReadonlySet<keyof OverlayVisibility>;
    volumeHidden: boolean;
  }) => void;
  dataWindowActive?: boolean;
  onDataWindowSnapshot?: (snap: DataWindowSnapshot) => void;
  /** Controlled orderflow & volume layer visibility synced with Indicators modal */
  overlayVisibility?: OverlayVisibility;
  onToggleOverlayVisibility?: (key: keyof OverlayVisibility) => void;
  showVolume?: boolean;
  onShowVolumeChange?: (next: boolean) => void;
  /** Render legacy inline toolbar when used standalone */
  /** Active market data source (`paper_sim` stays 100% offline per SV-01) */
  dataSource?: MarketDataSourceId;
  remoteNodeUrl?: string;
  marketStreamReady?: boolean;
  externalLiveTick?: { symbol: string; price: number; tsMs: number } | null;
  /** Called after historical OHLC backfill or throttled live updates so active studies recompute */
  onSeriesUpdated?: () => void;
  showInlineToolbar?: boolean;
}

function formatCompactVolume(val: number): string {
  if (!Number.isFinite(val)) return "—";
  const abs = Math.abs(val);
  if (abs >= 1e9) return `${(val / 1e9).toFixed(2)} B`;
  if (abs >= 1e6) return `${(val / 1e6).toFixed(2)} M`;
  if (abs >= 1e3) return `${(val / 1e3).toFixed(2)} K`;
  return Math.round(val).toLocaleString("en-US");
}

function LegendEyeIcon({ hidden }: { hidden: boolean }) {
  return hidden ? (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
    >
      <path
        d="M2.2 8c1.5-2.6 3.5-3.9 5.8-3.9 2.3 0 4.3 1.3 5.8 3.9-1.5 2.6-3.5 3.9-5.8 3.9-2.3 0-4.3-1.3-5.8-3.9Z"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8" r="1.6" />
      <path d="M3 13 13 3" strokeLinecap="round" />
    </svg>
  ) : (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
    >
      <path
        d="M2.2 8c1.5-2.6 3.5-3.9 5.8-3.9 2.3 0 4.3 1.3 5.8 3.9-1.5 2.6-3.5 3.9-5.8 3.9-2.3 0-4.3-1.3-5.8-3.9Z"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8" r="1.6" />
    </svg>
  );
}

function getPrecisionDigits(cfg: ChartSettings, defaultDecimals: number): number {
  switch (cfg.symbol.precision) {
    case "1/100":
      return 2;
    case "1/1000":
      return 3;
    case "1/10000":
      return 4;
    default:
      return defaultDecimals;
  }
}

function formatChartTimestamp(time: Time, cfg: ChartSettings): string {
  const sec = typeof time === "number" ? time : 0;
  if (!Number.isFinite(sec) || sec <= 0) return String(time);
  const date = new Date(sec * 1000);
  const tz = cfg.symbol.timezone || "America/Los_Angeles";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const weekday = get("weekday");
    const day = get("day");
    const month = get("month");
    const year2 = get("year");
    const year4 = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
    }).format(date);
    const monthNum = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      month: "2-digit",
    }).format(date);

    const dowPrefix = cfg.scales.dayOfWeekOnLabels ? `${weekday} ` : "";
    switch (cfg.scales.dateFormat) {
      case "yyyy-MM-dd":
        return `${dowPrefix}${year4}-${monthNum}-${day}`;
      case "MM/dd/yyyy":
        return `${dowPrefix}${monthNum}/${day}/${year4}`;
      case "dd MMM 'yy":
        return `${dowPrefix}${day} ${month} '${year2}`;
      case "ddd dd MMM 'yy":
      default:
        return `${dowPrefix}${day} ${month} '${year2}`;
    }
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getTimeframeDurationSec(tf: string): number {
  switch (tf) {
    case "1m":
      return 60;
    case "5m":
      return 300;
    case "15m":
      return 900;
    case "30m":
      return 1800;
    case "1h":
      return 3600;
    case "4h":
      return 14400;
    case "W":
      return 7 * 86400;
    case "D":
    default:
      return 86400;
  }
}

function formatCountdownClock(remainingSec: number): string {
  const s = Math.max(0, Math.floor(remainingSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function toLwcLineStyle(
  style: "solid" | "dashed" | "dotted" | undefined,
  fallback: LineStyle,
): LineStyle {
  if (style === "solid") return LineStyle.Solid;
  if (style === "dashed") return LineStyle.Dashed;
  if (style === "dotted") return LineStyle.Dotted;
  return fallback;
}

function hexToRgba(hex: string, opacity = 1): string {
  return colorWithOpacity(hex, opacity);
}

export interface ChartOverlayToolbarProps {
  visibility: OverlayVisibility;
  activeTool: DrawingToolKind;
  magnetEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  drawingCount: number;
  rendererLabel: string;
  onToggleVisibility: (key: keyof OverlayVisibility) => void;
  onSelectTool: (tool: DrawingToolKind) => void;
  onToggleMagnet: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onClearDrawings: () => void;
}

export interface ActiveOrderflowLegendRow {
  key: keyof OverlayVisibility;
  label: string;
  badge: string;
  color: string;
}

export interface ActiveIndicatorsLegendProps {
  studyOverlays: readonly StudyOverlaySeries[];
  hiddenStudyIds: ReadonlySet<string>;
  showVolumeRow: boolean;
  volumeHidden: boolean;
  volLegendRef?: { current: HTMLSpanElement | null };
  studyValRefs?: { current: Map<string, HTMLSpanElement> };
  activeOrderflowRows: readonly ActiveOrderflowLegendRow[];
  hiddenOrderflowLayers: ReadonlySet<keyof OverlayVisibility>;
  expanded: boolean;
  indicatorInputs: boolean;
  indicatorValues: boolean;
  formatPriceValue: (v: number) => string;
  onToggleExpanded: () => void;
  onToggleVolumeHidden: () => void;
  onRemoveVolume: () => void;
  onOpenVolumeSettings?: () => void;
  volumeLabel?: string;
  volumeValues?: boolean;
  onToggleStudyHidden: (id: string) => void;
  onRemoveStudy?: (id: string) => void;
  onOpenStudySettings?: (id: string) => void;
  onToggleOrderflowHidden: (key: keyof OverlayVisibility) => void;
  onOpenOrderflowSettings?: (key: keyof OverlayVisibility) => void;
  onRemoveOrderflow: (key: keyof OverlayVisibility) => void;
  textColor?: string;
}

export function ActiveIndicatorsLegend({
  studyOverlays,
  hiddenStudyIds,
  showVolumeRow,
  volumeHidden,
  volLegendRef,
  studyValRefs,
  activeOrderflowRows,
  hiddenOrderflowLayers,
  expanded,
  indicatorInputs,
  indicatorValues,
  formatPriceValue,
  onToggleExpanded,
  onToggleVolumeHidden,
  onRemoveVolume,
  onOpenVolumeSettings,
  volumeLabel = "Vol",
  volumeValues = true,
  onToggleStudyHidden,
  onRemoveStudy,
  onOpenStudySettings,
  onToggleOrderflowHidden,
  onOpenOrderflowSettings,
  onRemoveOrderflow,
  textColor,
}: ActiveIndicatorsLegendProps) {
  const totalLegendItems =
    (showVolumeRow ? 1 : 0) + studyOverlays.length + activeOrderflowRows.length;
  if (totalLegendItems === 0) return null;

  return (
    <div
      data-testid="active-indicators-legend"
      style={textColor ? { color: textColor } : undefined}
      className="pointer-events-none mt-1 flex flex-col items-start gap-0.5 text-[12px]"
    >
      {expanded && (
        <div className="flex flex-col items-start gap-0.5">
          {showVolumeRow && (
            <div onDoubleClick={onOpenVolumeSettings} className="pointer-events-auto group/ind flex items-center gap-2 rounded px-1 py-0.5 leading-tight transition-colors hover:bg-[#1a1d26]/85">
              <span className={volumeHidden ? "opacity-50" : undefined}>{volumeLabel}</span>
              {!volumeHidden && volumeValues && (
                <span
                  ref={(el) => {
                    if (volLegendRef) volLegendRef.current = el;
                  }}
                  className="font-mono text-[12px] tabular-nums text-[#ef5350]"
                >
                  —
                </span>
              )}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={volumeHidden ? "Show Volume" : "Hide Volume"}
                  onClick={onToggleVolumeHidden}
                  className={
                    volumeHidden
                      ? "rounded p-0.5 text-[#9aa1b2] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                      : "rounded p-0.5 text-[#868c9b] opacity-0 transition-opacity hover:text-white group-hover/ind:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                  }
                >
                  <LegendEyeIcon hidden={volumeHidden} />
                </button>
                {onOpenVolumeSettings && <button type="button" aria-label="Settings for Volume" onClick={onOpenVolumeSettings}
                  className="rounded p-0.5 text-[#868c9b] opacity-0 hover:text-white group-hover/ind:opacity-100 focus-visible:opacity-100">
                  <SettingsCogIcon />
                </button>}
                <button
                  type="button"
                  aria-label="Remove Volume"
                  onClick={onRemoveVolume}
                  className="rounded px-0.5 text-[13px] leading-none text-[#787e8d] opacity-0 transition-opacity hover:text-rose-300 group-hover/ind:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  ×
                </button>
              </div>
            </div>
          )}

          {studyOverlays.map((st) => {
            const hidden = hiddenStudyIds.has(st.id);
            const lastVal = [...st.values]
              .reverse()
              .find((v): v is number => typeof v === "number" && Number.isFinite(v));
            const titleText = indicatorInputs && st.showStatusInputs !== false
              ? st.label
              : st.label.replace(/\s*\([^)]*\)/g, "");
            return (
              <div
                key={st.id}
                onDoubleClick={() => onOpenStudySettings?.(st.id)}
                className="pointer-events-auto group/ind flex items-center gap-2 rounded px-1 py-0.5 leading-tight transition-colors hover:bg-[#1a1d26]/85"
              >
                <span className={hidden ? "opacity-50" : undefined}>
                  {titleText}
                </span>
                {!hidden && indicatorValues && st.showStatusValue !== false && lastVal !== undefined && (
                  <span
                    ref={(el) => {
                      if (!studyValRefs) return;
                      if (el) studyValRefs.current.set(st.id, el);
                      else studyValRefs.current.delete(st.id);
                    }}
                    style={{ color: st.color }}
                    className="font-mono text-[12px] tabular-nums"
                  >
                    {st.precision === undefined ? formatPriceValue(lastVal) : lastVal.toFixed(st.precision)}
                  </span>
                )}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={hidden ? `Show ${st.label}` : `Hide ${st.label}`}
                    onClick={() => onToggleStudyHidden(st.id)}
                    className={
                      hidden
                        ? "rounded p-0.5 text-[#9aa1b2] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                        : "rounded p-0.5 text-[#868c9b] opacity-0 transition-opacity hover:text-white group-hover/ind:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                    }
                  >
                    <LegendEyeIcon hidden={hidden} />
                  </button>
                  {onOpenStudySettings && (
                    <button
                      type="button"
                      title={`Settings for ${st.label}`}
                      aria-label={`Settings for ${st.label}`}
                      onClick={() => onOpenStudySettings(st.id)}
                      className="rounded p-0.5 text-[#868c9b] opacity-0 transition-opacity hover:text-white group-hover/ind:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <SettingsCogIcon className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {onRemoveStudy && (
                    <button
                      type="button"
                      aria-label={`Remove ${st.label}`}
                      onClick={() => onRemoveStudy(st.id)}
                      className="rounded px-0.5 text-[13px] leading-none text-[#787e8d] opacity-0 transition-opacity hover:text-rose-300 group-hover/ind:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {activeOrderflowRows.map((layer) => {
            const hidden = hiddenOrderflowLayers.has(layer.key);
            const hasSettings = Boolean(onOpenOrderflowSettings && (layer.key === "tpo" || layer.key === "vrvp" || layer.key === "vwapKeyLevels" || layer.key === "tradingSessions" || layer.key === "heatmap" || layer.key === "tradeBubbles" || layer.key === "footprint" || layer.key === "deltaBubblesPro" || layer.key === "deltaProfile"));
            return (
              <div
                key={layer.key}
                onDoubleClick={() => {
                  if (hasSettings) onOpenOrderflowSettings?.(layer.key);
                }}
                className="pointer-events-auto group/ind flex items-center gap-2 rounded px-1 py-0.5 leading-tight transition-colors hover:bg-[#1a1d26]/85"
              >
                <span className={hidden ? "opacity-50" : undefined}>
                  {layer.label}
                </span>
                {!hidden && (
                  <span
                    style={{ color: layer.color }}
                    className="font-mono text-[11px] tabular-nums"
                  >
                    {layer.badge}
                  </span>
                )}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={hidden ? `Show ${layer.label}` : `Hide ${layer.label}`}
                    onClick={() => onToggleOrderflowHidden(layer.key)}
                    className={
                      hidden
                        ? "rounded p-0.5 text-[#9aa1b2] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                        : "rounded p-0.5 text-[#868c9b] opacity-0 transition-opacity hover:text-white group-hover/ind:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                    }
                  >
                    <LegendEyeIcon hidden={hidden} />
                  </button>
                  {hasSettings && (
                    <button
                      type="button"
                      title={`Settings for ${layer.label}`}
                      aria-label={`Settings for ${layer.label}`}
                      onClick={() => onOpenOrderflowSettings?.(layer.key)}
                      className="rounded p-0.5 text-[#868c9b] opacity-0 transition-opacity hover:text-white group-hover/ind:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <SettingsCogIcon className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${layer.label}`}
                    onClick={() => onRemoveOrderflow(layer.key)}
                    className="rounded px-0.5 text-[13px] leading-none text-[#787e8d] opacity-0 transition-opacity hover:text-rose-300 group-hover/ind:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        aria-label={
          expanded ? "Collapse active indicators" : "Expand active indicators"
        }
        aria-expanded={expanded}
        onClick={onToggleExpanded}
        className="pointer-events-auto mt-0.5 inline-flex h-5 items-center gap-1 rounded border border-[#2c3140] bg-[#16181f]/90 px-1.5 text-[10px] text-[#9aa1b2] hover:bg-[#232733] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 12 12"
          className="h-3 w-3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          {expanded ? (
            <path d="M2.5 7.5 6 4l3.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M2.5 4.5 6 8l3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
        {!expanded && (
          <span className="font-mono text-[10px] tabular-nums text-[#cfd4e0]">
            {totalLegendItems}
          </span>
        )}
      </button>
    </div>
  );
}

export function ChartOverlayToolbar({
  visibility,
  activeTool,
  magnetEnabled,
  canUndo,
  canRedo,
  drawingCount,
  rendererLabel,
  onToggleVisibility,
  onSelectTool,
  onToggleMagnet,
  onUndo,
  onRedo,
  onClearDrawings,
}: ChartOverlayToolbarProps) {
  return (
    <Toolbar
      aria-label="Chart orderflow overlays and drawing tools"
      className="flex flex-wrap items-center justify-between gap-1.5 border-b border-zinc-800 bg-zinc-950/95 px-2 py-1 text-[11px]"
    >
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
          Layers
        </span>
        <Toggle
          pressed={visibility.footprint}
          onPressedChange={() => onToggleVisibility("footprint")}
          aria-label="Toggle Footprint overlay"
          className="h-6 rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-[10px] text-zinc-300 data-pressed:border-emerald-500/60 data-pressed:bg-emerald-950/70 data-pressed:text-emerald-200 focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          Footprint
        </Toggle>
        <Toggle
          pressed={visibility.vrvp}
          onPressedChange={() => onToggleVisibility("vrvp")}
          aria-label="Toggle VRVP overlay"
          className="h-6 rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-[10px] text-zinc-300 data-pressed:border-sky-500/60 data-pressed:bg-sky-950/70 data-pressed:text-sky-200 focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          VRVP
        </Toggle>
        <Toggle
          pressed={visibility.tpo}
          onPressedChange={() => onToggleVisibility("tpo")}
          aria-label="Toggle TPO Market Profile overlay"
          className="h-6 rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-[10px] text-zinc-300 data-pressed:border-amber-500/60 data-pressed:bg-amber-950/70 data-pressed:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          TPO 128
        </Toggle>

        <span className="mx-1 h-4 w-px bg-zinc-800" aria-hidden="true" />
        <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
          Draw
        </span>
        {DRAWING_TOOL_META.filter((t) =>
          [
            "cursor",
            "trendline",
            "horizontal_ray",
            "fib_retracement",
            "box_zone",
            "price_range",
            "anchored_vwap",
          ].includes(t.kind),
        ).map((tool) => (
          <Toggle
            key={tool.kind}
            pressed={activeTool === tool.kind}
            onPressedChange={() => onSelectTool(tool.kind)}
            aria-label={`Select ${tool.label} tool`}
            className="h-6 rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-[10px] text-zinc-300 data-pressed:border-amber-500/70 data-pressed:bg-amber-950/70 data-pressed:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {tool.label}
          </Toggle>
        ))}
      </div>

      <div className="flex items-center gap-1">
        <Toggle
          pressed={magnetEnabled}
          onPressedChange={onToggleMagnet}
          aria-label="Toggle SV-17 integer magnet snap"
          className="h-6 rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-[10px] text-zinc-300 data-pressed:border-violet-500/60 data-pressed:bg-violet-950/70 data-pressed:text-violet-200 focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          Magnet
        </Toggle>
        <Button
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo drawing action"
          className="h-6 rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          Undo
        </Button>
        <Button
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo drawing action"
          className="h-6 rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          Redo
        </Button>
        <Button
          onClick={onClearDrawings}
          disabled={drawingCount === 0}
          aria-label="Clear all drawings"
          className="h-6 rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          Clear ({drawingCount})
        </Button>
        <span
          data-testid="renderer-badge"
          className="ml-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
        >
          {rendererLabel}
        </span>
      </div>
    </Toolbar>
  );
}

function hashSymbolSeed(symbol: string): number {
  let h = 0x9e3779b9;
  for (let i = 0; i < symbol.length; i++) {
    h = (Math.imul(h, 31) + symbol.charCodeAt(i)) >>> 0;
  }
  return h;
}

/**
 * Deterministic multi-scale continuous price path for Paper/Sim mode.
 * Evaluating the exact same function at any timestamp `tSec` guarantees that
 * switching between 1m, 5m, 15m, 1h, 4h, D, W, M shows true open-to-close
 * timeframe aggregation of the exact same underlying market history.
 */
function simHashNoise(seed: number, idx: number): number {
  let x = (seed ^ Math.imul(idx | 0, 0x27d4eb2d)) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 0xffffffff;
}

/**
 * Smooth non-repeating 1D value-noise octave with hashed integer knots.
 * Never repeats periodically regardless of zoom level or history span.
 */
function simValueNoise1D(seed: number, coord: number): number {
  const i0 = Math.floor(coord);
  const f = coord - i0;
  // Quintic smoothstep for C2 continuity without periodic ringing
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const v0 = simHashNoise(seed, i0) * 2 - 1;
  const v1 = simHashNoise(seed, i0 + 1) * 2 - 1;
  return v0 + (v1 - v0) * u;
}

/**
 * Non-repeating multi-scale 1D Fractal Brownian Motion (fBm) log-price path.
 * Evaluates in O(1) at any Unix timestamp `tSec` across 10 independent dyadic
 * time scales (from 2 minutes up to ~8 years), guaranteeing:
 *  - Organic, non-repeating bull/bear trends, ranges, breakouts, and pullbacks
 *  - Exact multi-timeframe consistency across 1m, 5m, 15m, 1h, 4h, D, W, M
 *  - Seamless infinite left scroll-back
 */
function simRawSignal(seed: number, tSec: number): number {
  // Dyadic scales (seconds) with realistic Hurst-like amplitude falloff (H ~ 0.58)
  const octaves: readonly [number, number][] = [
    [250_000_000, 0.55], // ~8 yr macro cycle
    [62_000_000, 0.34],  // ~2 yr trend regime
    [15_552_000, 0.21],  // ~6 mo swing
    [3_888_000, 0.125],  // ~45 d leg
    [972_000, 0.072],    // ~11 d swing
    [243_000, 0.041],    // ~2.8 d move
    [60_750, 0.023],     // ~17 h session
    [15_180, 0.013],     // ~4.2 h intraday
    [3_600, 0.0072],     // 1 h wave
    [900, 0.0040],       // 15 m structure
    [180, 0.0021],       // 3 m micro
  ];
  let acc = 0;
  for (let i = 0; i < octaves.length; i++) {
    const [periodSec, amp] = octaves[i];
    const octSeed = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
    acc += simValueNoise1D(octSeed, tSec / periodSec) * amp;
  }
  return acc;
}

function buildSimCandleWindow(
  symbol: string,
  timeframe: string,
  bucketOpens: number[],
  nowSec: number,
): {
  candles: CandlestickData<UTCTimestamp>[];
  volumes: HistogramData<UTCTimestamp>[];
  buyVolumes: number[];
  sellVolumes: number[];
} {
  const meta = getSymbolMeta(symbol);
  const base = meta.basePrice;
  const seed = hashSymbolSeed(symbol);
  const anchorSignal = simRawSignal(seed, nowSec);
  const priceAt = (tSec: number) =>
    Math.max(base * 0.08, base * Math.exp(simRawSignal(seed, tSec) - anchorSignal));

  const barSec = Math.max(60, timeframeToSeconds(timeframe));
  const candles: CandlestickData<UTCTimestamp>[] = [];
  const volumes: HistogramData<UTCTimestamp>[] = [];
  const buyVolumes: number[] = [];
  const sellVolumes: number[] = [];

  for (const openSec of bucketOpens) {
    const rawCloseSec = timeframeBucketCloseSec(openSec, timeframe);
    const effectiveEndSec = Math.min(rawCloseSec, nowSec);
    const span = Math.max(1, effectiveEndSec - openSec);
    // Sample sub-intervals inside [openSec, effectiveEndSec] so each candle's OHLC
    // genuinely reflects the price path over its exact live duration.
    const samples = Math.min(16, Math.max(4, Math.round(Math.log2(barSec / 60 + 2) * 3)));
    const open = priceAt(openSec);
    const close = priceAt(effectiveEndSec);
    let high = Math.max(open, close);
    let low = Math.min(open, close);
    for (let k = 1; k < samples; k++) {
      const p = priceAt(openSec + (span * k) / samples);
      if (p > high) high = p;
      if (p < low) low = p;
    }

    // Add realistic proportional intra-bar wick energy scaled by sqrt(elapsedMinutes)
    const elapsedMin = Math.max(0.25, span / 60);
    const wickScale = base * 0.00055 * Math.sqrt(elapsedMin);
    const n1 = simHashNoise(seed, Math.floor(openSec / 60));
    const n2 = simHashNoise(seed ^ 0x517cc1b7, Math.floor(openSec / 60));
    high += (0.12 + n1 * 0.65) * wickScale;
    low = Math.max(base * 0.1, low - (0.12 + n2 * 0.65) * wickScale);

    // Volume scales linearly with candle duration (15m ~= 15x a 1m bar's volume)
    const volNoise = 0.55 + simHashNoise(seed ^ 0x9e3779b9, Math.floor(openSec / 60)) * 1.15;
    const vol = Math.max(1, Math.round(elapsedMin * 42 * volNoise));
    const buyShare = close >= open ? 0.55 + n1 * 0.14 : 0.31 + n2 * 0.14;
    const buyVol = vol * buyShare;
    const sellVol = Math.max(0, vol - buyVol);

    const t = openSec as UTCTimestamp;
    candles.push({ time: t, open, high, low, close });
    volumes.push({
      time: t,
      value: vol,
      color: close >= open ? "rgba(130, 142, 165, 0.22)" : "rgba(95, 103, 122, 0.18)",
    });
    buyVolumes.push(buyVol);
    sellVolumes.push(sellVol);
  }

  return { candles, volumes, buyVolumes, sellVolumes };
}

function stepBucketOpenBack(openSec: number, tf: string): number {
  if (tf === "M" || tf === "1M") {
    const d = new Date(openSec * 1000);
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1) / 1000);
  }
  return openSec - Math.max(60, timeframeToSeconds(tf));
}

function seedInitialCandles(
  symbol: string,
  timeframe = "D",
  count = 1500,
): {
  candles: CandlestickData<UTCTimestamp>[];
  volumes: HistogramData<UTCTimestamp>[];
  buyVolumes: number[];
  sellVolumes: number[];
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const currentBucket = alignTimeSecToTimeframe(nowSec, timeframe);
  const opens: number[] = new Array(count);
  let cur = currentBucket;
  for (let i = count - 1; i >= 0; i--) {
    opens[i] = cur;
    cur = stepBucketOpenBack(cur, timeframe);
  }
  return buildSimCandleWindow(symbol, timeframe, opens, nowSec);
}

function generateOlderSimCandles(
  symbol: string,
  timeframe: string,
  oldestBar: CandlestickData<UTCTimestamp>,
  count = 500,
): {
  candles: CandlestickData<UTCTimestamp>[];
  volumes: HistogramData<UTCTimestamp>[];
  buyVolumes: number[];
  sellVolumes: number[];
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const opens: number[] = new Array(count);
  let cur = stepBucketOpenBack(Number(oldestBar.time), timeframe);
  for (let i = count - 1; i >= 0; i--) {
    opens[i] = cur;
    cur = stepBucketOpenBack(cur, timeframe);
  }
  return buildSimCandleWindow(symbol, timeframe, opens, nowSec);
}

/**
 * Genuine Lightweight Charts v5 ISeriesPrimitive (ADR-0004 / S01).
 * Executes orderflow (WebGL2 offscreen instanced pass composited synchronously) and
 * vector drawings INSIDE Lightweight Charts' own pane render callback, guaranteeing
 * 0.000 CSS px coordinate drift during pan, zoom, and resize.
 */
/**
 * Converts a timestamp (including future timestamps past the last bar, historical
 * timestamps before the first bar, or timestamps between bars across timeframes)
 * to a chart X pixel coordinate via sub-bar linear interpolation & barSpacing extrapolation.
 */
function timeSecToCoordinateExt(
  chart: IChartApi,
  candles: readonly CandlestickData<UTCTimestamp>[],
  timeSec: number,
  fallbackBarStepSec: number,
): number | null {
  return timeSecToCoordinate(chart.timeScale(), candles, timeSec, fallbackBarStepSec);
}

/**
 * Converts any chart X pixel coordinate — including sub-bar positions, future whitespace
 * past the last bar, or historical space before the first bar — into a Unix timestamp in seconds.
 */
function coordinateToTimeSecExt(
  chart: IChartApi,
  candles: readonly CandlestickData<UTCTimestamp>[],
  x: number,
  fallbackBarStepSec: number,
  fallbackTimeSec: number,
): number {
  return coordinateToTimeSec(chart.timeScale(), candles, x, fallbackBarStepSec, fallbackTimeSec);
}

interface PrimitiveDrawContext {
  getCanvas: () => ChartSettings["canvas"];
  drawHistoryFade: (w: number, h: number) => void;
  getOverlayData: () => OverlayRenderData;
  getTpo: () => SessionTpo;
  getVwapFills: () => VwapFill[];
  getTpoSettings: () => { settings: TpoSettings; merges: number[] };
  getDrawings: () => readonly DrawingObject[];
  getDrawingsHidden: () => boolean;
  getDrawingsLocked: () => boolean;
  getSelectedDrawingId: () => string | null;
  getTimeframe: () => string;
  getDraftPreview: () => {
    tool: DrawingToolKind;
    anchors: readonly AnchorPoint[];
    hover: AnchorPoint | null;
    settings: Partial<DrawingObject> | null;
  };
  getRulerPreview: () => { start: AnchorPoint; end: AnchorPoint } | null;
  getZoomBox: () => { x1: number; y1: number; x2: number; y2: number } | null;
  getTickSizeE9: () => bigint;
  getPrecisionDigits: () => number;
  getCandles: () => readonly CandlestickData<UTCTimestamp>[];
  getVolumes: () => readonly HistogramData<UTCTimestamp>[];
  getSessionVpConfig: () => VolumeProfileConfig;
  getVwapKeyLevelsConfig: () => VwapKeyLevelsConfig;
  getTradingSessionsConfig: () => TradingSessionsConfig;
  getBarType: () => ChartBarType;
  getPnfColumns: () => readonly PointAndFigureColumn[];
  getBarStepSec: () => number;
  getCountdownText: () => string;
  getPriceScaleBadgeMeta: () => {
    showIntegratedCountdown: boolean;
    upColor: string;
    downColor: string;
  };
  getDrawingCrosshair: () => {
    x: number;
    y: number;
    color: string;
    labelBg: string;
  } | null;
  getHistoryStitch: () => HistoricalOhlcStitchInfo | null;
  getReplayOverlay: () => {
    markers: readonly BacktestMarker[];
    position: BacktestPosition | null;
  };
  getHeatmap: () => OrderbookHeatmapStore;
  getHeatmapSettings: () => HeatmapSettings;
  getTradeBubbles: () => TradeBubblesStore;
  getTradeBubblesSettings: () => TradeBubblesSettings;
  getFootprintProSettings: () => FootprintProSettings;
  getDeltaBubblesProSettings: () => DeltaBubblesProSettings;
  getDeltaProfileSettings: () => DeltaProfileSettings;
  getDeribitOptionsSnapshot: () => DeribitOptionsSnapshot | null;
  getHiddenOrderflowLayers: () => ReadonlySet<keyof OverlayVisibility>;
  /** Synchronously aligns DOM alert & order/TP/SL pills on every LWC frame (pan, zoom, price-scale drag). */
  onFrameSync?: () => void;
}

class OrderflowAndDrawingsPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdateCb: (() => void) | null = null;
  private readonly backgroundPaneView: IPrimitivePaneView;
  private readonly paneView: IPrimitivePaneView;
  private readonly priceAxisPaneView: IPrimitivePaneView;
  private readonly vpLabelCache = new Map<string, { vah: number; val: number; poc: number } | null>();

  constructor(
    private readonly overlay: WebGl2OrderflowOverlay,
    private readonly source: PrimitiveDrawContext,
  ) {
    const bgRenderer: IPrimitivePaneRenderer = {
      draw: (target) => {
        const chart = this.chart;
        const series = this.series;
        if (!chart || !series) return;
        const data = this.source.getOverlayData();
        if (!data.visibility.heatmap || this.source.getHiddenOrderflowLayers().has("heatmap")) {
          return;
        }
        const bridge: CoordinateBridge = {
          timeToX: (timeSec: number): number | null =>
            timeSecToCoordinateExt(
              chart,
              this.source.getCandles(),
              timeSec,
              this.source.getBarStepSec(),
            ),
          barSpacing: chart.timeScale().options().barSpacing,
          visibleTimeRange: chart.timeScale().getVisibleRange(),
          priceToY: (price: number): number | null => {
            const coord = series.priceToCoordinate(price);
            return coord === null ? null : Number(coord);
          },
        };
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          drawOrderbookHeatmap(
            context,
            mediaSize.width,
            mediaSize.height,
            this.source.getHeatmap(),
            bridge,
            this.source.getHeatmapSettings(),
            data.tickSizeFloat,
            this.source.getBarStepSec(),
          );
        });
      },
    };
    this.backgroundPaneView = {
      zOrder: (): PrimitivePaneViewZOrder => "bottom",
      renderer: () => bgRenderer,
    };

    const renderer: IPrimitivePaneRenderer = {
      draw: (target) => {
        const chart = this.chart;
        const series = this.series;
        if (!chart || !series) return;

        const bridge: CoordinateBridge = {
          timeToX: (timeSec: number): number | null =>
            timeSecToCoordinateExt(
              chart,
              this.source.getCandles(),
              timeSec,
              this.source.getBarStepSec(),
            ),
          barSpacing: chart.timeScale().options().barSpacing,
          visibleTimeRange: chart.timeScale().getVisibleRange(),
          priceToY: (price: number): number | null => {
            const coord = series.priceToCoordinate(price);
            return coord === null ? null : Number(coord);
          },
        };

        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          const w = mediaSize.width;
          const h = mediaSize.height;
          if (w <= 0 || h <= 0) return;

          const data = this.source.getOverlayData();
          const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;

          const candles = this.source.getCandles();
          const volumes = this.source.getVolumes();
          const activeBarType = this.source.getBarType();

          const scale = chart.timeScale();
          const canvas = this.source.getCanvas();
          const last = candles[candles.length - 1];
          if (canvas.vertGridLines && last) {
            const x = scale.timeToCoordinate(last.time);
            if (x !== null && x < w) {
              const spacing = bridge.barSpacing;
              context.save();
              context.strokeStyle = hexToRgba(canvas.vertGridColor, canvas.vertGridOpacity);
              context.setLineDash(canvas.vertGridStyle === "dotted" ? [1, 1] : canvas.vertGridStyle === "dashed" ? [2, 2] : []);
              context.beginPath();
              for (const offset of futureGridOffsets(Number(last.time), this.source.getBarStepSec(), spacing, -x / spacing, (w - x) / spacing)) {
                const px = Math.round(x + offset * spacing) + 0.5;
                context.moveTo(px, 0);
                context.lineTo(px, h);
              }
              context.stroke();
              context.restore();
            }
          }

          this.source.drawHistoryFade(w, h);

          // Low-profile vertical divider where stitched Coinbase history transitions to Vest perp data
          const historyStitch = this.source.getHistoryStitch();
          if (historyStitch && candles.length > 0) {
            const rawX = scale.timeToCoordinate(historyStitch.boundaryTimeSec as UTCTimestamp);
            const boundaryX = rawX !== null ? Number(rawX) : null;
            if (boundaryX !== null && Number.isFinite(boundaryX)) {
              const dividerX = Math.round(boundaryX - bridge.barSpacing * 0.5) + 0.5;
              if (dividerX >= -2 && dividerX <= w + 2) {
                context.save();
                context.strokeStyle = "rgba(148, 163, 184, 0.24)";
                context.lineWidth = 1;
                context.setLineDash([3, 4]);
                context.beginPath();
                context.moveTo(dividerX, 0);
                context.lineTo(dividerX, h);
                context.stroke();
                context.setLineDash([]);

                const leftPart = `← ${historyStitch.fallbackLabel}`;
                const sepPart = " · ";
                const rightPart = `${historyStitch.primaryLabel} →`;
                context.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
                const leftW = context.measureText(leftPart).width;
                const sepW = context.measureText(sepPart).width;
                const rightW = context.measureText(rightPart).width;
                const padX = 7;
                const pillW = Math.ceil(leftW + sepW + rightW + padX * 2);
                const pillH = 18;
                const pillX = Math.max(8, Math.min(w - pillW - 8, Math.round(dividerX - pillW / 2)));
                const pillY = Math.max(8, h - pillH - 8);
                const r = 3;

                context.fillStyle = "rgba(20, 23, 31, 0.84)";
                context.strokeStyle = "rgba(148, 163, 184, 0.24)";
                context.lineWidth = 1;
                context.beginPath();
                context.moveTo(pillX + r, pillY);
                context.lineTo(pillX + pillW - r, pillY);
                context.quadraticCurveTo(pillX + pillW, pillY, pillX + pillW, pillY + r);
                context.lineTo(pillX + pillW, pillY + pillH - r);
                context.quadraticCurveTo(pillX + pillW, pillY + pillH, pillX + pillW - r, pillY + pillH);
                context.lineTo(pillX + r, pillY + pillH);
                context.quadraticCurveTo(pillX, pillY + pillH, pillX, pillY + pillH - r);
                context.lineTo(pillX, pillY + r);
                context.quadraticCurveTo(pillX, pillY, pillX + r, pillY);
                context.closePath();
                context.fill();
                context.stroke();

                context.textAlign = "left";
                context.textBaseline = "middle";
                const textY = pillY + pillH / 2 + 0.5;
                let tx = pillX + padX;
                context.fillStyle = "#93b4f5";
                context.fillText(leftPart, tx, textY);
                tx += leftW;
                context.fillStyle = "#64748b";
                context.fillText(sepPart, tx, textY);
                tx += sepW;
                context.fillStyle = "#9aa1b2";
                context.fillText(rightPart, tx, textY);
                context.restore();
              }
            }
          }

          // Replay & Backtest trade markers and active position lines
          const replayOverlay = this.source.getReplayOverlay();
          if (replayOverlay.position && candles.length > 0) {
            const pos = replayOverlay.position;
            const entryY = bridge.priceToY(pos.entryPrice);
            context.save();
            context.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
            const drawLevel = (price: number | undefined, color: string, label: string, dash: number[]) => {
              if (price === undefined || !Number.isFinite(price)) return;
              const ly = bridge.priceToY(price);
              if (ly === null || ly < 0 || ly > h) return;
              context.strokeStyle = color;
              context.lineWidth = 1.25;
              context.setLineDash(dash);
              context.beginPath();
              context.moveTo(0, Math.round(ly) + 0.5);
              context.lineTo(w, Math.round(ly) + 0.5);
              context.stroke();
              context.setLineDash([]);
              const tw = context.measureText(label).width + 12;
              const px = Math.max(8, w - tw - 8);
              const py = Math.round(ly) - 9;
              context.fillStyle = color;
              context.fillRect(px, py, tw, 18);
              context.fillStyle = "#ffffff";
              context.textAlign = "left";
              context.textBaseline = "middle";
              context.fillText(label, px + 6, Math.round(ly) + 0.5);
            };
            const sideColor = pos.side === "long" ? "#089981" : "#f23645";
            drawLevel(
              pos.entryPrice,
              sideColor,
              `REPLAY ${pos.side.toUpperCase()} ${pos.qty} @ ${pos.entryPrice.toFixed(2)}`,
              [4, 3],
            );
            drawLevel(pos.stopLoss, "#f23645", `SL ${pos.stopLoss?.toFixed(2) ?? ""}`, [2, 3]);
            drawLevel(pos.takeProfit, "#089981", `TP ${pos.takeProfit?.toFixed(2) ?? ""}`, [2, 3]);
            if (entryY !== null) {
              const ex = bridge.timeToX(pos.entryTime);
              if (ex !== null && ex >= 0 && ex <= w) {
                context.fillStyle = sideColor;
                context.beginPath();
                context.arc(ex, entryY, 3.5, 0, Math.PI * 2);
                context.fill();
              }
            }
            context.restore();
          }

          if (replayOverlay.markers.length > 0 && candles.length > 0) {
            const lastVisibleTime = Number(candles[candles.length - 1]?.time ?? Infinity);
            context.save();
            context.font = "600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
            context.textAlign = "center";
            for (const m of replayOverlay.markers) {
              if (m.time > lastVisibleTime) continue;
              const mx = bridge.timeToX(m.time);
              const my = bridge.priceToY(m.price);
              if (mx === null || my === null || mx < -10 || mx > w + 10 || my < -10 || my > h + 10) continue;
              const isBuyArrow = m.side === "long";
              const fill =
                m.action === "exit"
                  ? (m.pnl ?? 0) >= 0
                    ? "#10b981"
                    : "#f43f5e"
                  : isBuyArrow
                    ? "#089981"
                    : "#f23645";
              const offsetY = isBuyArrow ? 12 : -12;
              const tipY = my + (isBuyArrow ? 4 : -4);
              context.fillStyle = fill;
              context.beginPath();
              if (isBuyArrow) {
                context.moveTo(mx, tipY);
                context.lineTo(mx - 5, tipY + 8);
                context.lineTo(mx + 5, tipY + 8);
              } else {
                context.moveTo(mx, tipY);
                context.lineTo(mx - 5, tipY - 8);
                context.lineTo(mx + 5, tipY - 8);
              }
              context.closePath();
              context.fill();
              if (bridge.barSpacing >= 5) {
                context.fillStyle = fill;
                context.textBaseline = isBuyArrow ? "top" : "bottom";
                context.fillText(m.label, mx, my + offsetY + (isBuyArrow ? 3 : -3));
              }
            }
            context.restore();
          }

          // 0. Special Bar Type visual layers (HLC Area ribbon, Point & Figure X/O columns)
          if (activeBarType === "hlc_area" && candles.length >= 2) {
            context.save();
            const upperPts: Array<{ x: number; y: number }> = [];
            const lowerPts: Array<{ x: number; y: number }> = [];
            for (const c of candles) {
              const x = bridge.timeToX(Number(c.time));
              const hy = bridge.priceToY(c.high);
              const ly = bridge.priceToY(c.low);
              if (x === null || hy === null || ly === null) continue;
              upperPts.push({ x, y: hy });
              lowerPts.push({ x, y: ly });
            }
            if (upperPts.length >= 2) {
              context.beginPath();
              context.moveTo(upperPts[0].x, upperPts[0].y);
              for (let i = 1; i < upperPts.length; i++) context.lineTo(upperPts[i].x, upperPts[i].y);
              for (let i = lowerPts.length - 1; i >= 0; i--) context.lineTo(lowerPts[i].x, lowerPts[i].y);
              context.closePath();
              context.fillStyle = "rgba(41, 98, 255, 0.16)";
              context.fill();

              context.strokeStyle = "rgba(8, 153, 129, 0.65)";
              context.lineWidth = 1;
              context.beginPath();
              context.moveTo(upperPts[0].x, upperPts[0].y);
              for (let i = 1; i < upperPts.length; i++) context.lineTo(upperPts[i].x, upperPts[i].y);
              context.stroke();

              context.strokeStyle = "rgba(242, 54, 69, 0.65)";
              context.beginPath();
              context.moveTo(lowerPts[0].x, lowerPts[0].y);
              for (let i = 1; i < lowerPts.length; i++) context.lineTo(lowerPts[i].x, lowerPts[i].y);
              context.stroke();
            }
            context.restore();
          } else if (activeBarType === "point_and_figure") {
            const cols = this.source.getPnfColumns();
            if (cols.length > 0) {
              context.save();
              context.lineWidth = 1.4;
              for (const col of cols) {
                const x = bridge.timeToX(Number(col.time));
                if (x === null || x < -20 || x > w + 20) continue;
                const lo = Math.min(col.open, col.close);
                const hi = Math.max(col.open, col.close);
                const step = Math.max(1e-6, col.boxSize);
                const count = Math.min(48, Math.max(1, Math.round((hi - lo) / step)));
                context.strokeStyle = col.isX ? "#089981" : "#f23645";
                for (let k = 0; k <= count; k++) {
                  const p = lo + k * step;
                  const y = bridge.priceToY(p);
                  if (y === null || y < -12 || y > h + 12) continue;
                  const r = 3.5;
                  if (col.isX) {
                    context.beginPath();
                    context.moveTo(x - r, y - r);
                    context.lineTo(x + r, y + r);
                    context.moveTo(x + r, y - r);
                    context.lineTo(x - r, y + r);
                    context.stroke();
                  } else {
                    context.beginPath();
                    context.arc(x, y, r, 0, Math.PI * 2);
                    context.stroke();
                  }
                }
              }
              context.restore();
            }
          }

          for (const fill of this.source.getVwapFills()) {
            context.save();
            context.fillStyle = hexToRgba(fill.color, fill.opacity);
            let previous: { x: number; high: number; low: number; anchor: number } | undefined;
            for (const point of fill.points) {
              const x = point ? bridge.timeToX(point.time) : null;
              const hi = point ? bridge.priceToY(point.upper) : null;
              const lo = point ? bridge.priceToY(point.lower) : null;
              if (!point || x === null || hi === null || lo === null) {
                previous = undefined;
                continue;
              }
              if (previous?.anchor === point.anchor && x >= 0 && previous.x <= w) {
                context.beginPath();
                context.moveTo(previous.x, previous.high);
                context.lineTo(x, hi);
                context.lineTo(x, lo);
                context.lineTo(previous.x, previous.low);
                context.fill();
              }
              previous = { x, high: hi, low: lo, anchor: point.anchor };
            }
            context.restore();
          }
          const range = bridge.visibleTimeRange;
          if (data.visibility.tpo && typeof range?.from === "number" && typeof range.to === "number") {
            const { settings, merges } = this.source.getTpoSettings();
            if (!settings.intradayOnly || timeframeToSeconds(this.source.getTimeframe()) < 86_400) {
              const profiles = this.source.getTpo().visible(range.from, range.to, merges, settings.valueArea, settings.blockMinutes);
              drawSessionTpo(context, profiles, bridge, data.tickSizeFloat, w, h, settings);
            }
          }
          if (
            data.visibility.footprint &&
            !this.source.getHiddenOrderflowLayers().has("footprint")
          ) {
            drawFootprintProOverlay(
              context,
              w,
              h,
              data.footprints,
              data.tickSizeFloat,
              bridge,
              this.source.getFootprintProSettings(),
              canvas.backgroundColor,
            );
          }
          if (
            data.visibility.tradeBubbles &&
            !this.source.getHiddenOrderflowLayers().has("tradeBubbles")
          ) {
            const visRange =
              typeof range?.from === "number" && typeof range.to === "number"
                ? { from: range.from, to: range.to }
                : null;
            drawTradeBubbles(
              context,
              this.source.getTradeBubbles().getPrints(),
              this.source.getTradeBubblesSettings(),
              {
                timeframe: this.source.getTimeframe(),
                barSpacing: bridge.barSpacing,
                visibleTimeRange: visRange,
                timeToX: bridge.timeToX,
                priceToY: bridge.priceToY,
              },
            );
          }
          if (
            data.visibility.sessionVp &&
            !this.source.getHiddenOrderflowLayers().has("sessionVp")
          ) {
            drawSessionVolumeProfileOverlay(context, w, h, candles, bridge);
          }
          if (
            data.visibility.deltaProfile &&
            !this.source.getHiddenOrderflowLayers().has("deltaProfile") &&
            candles.length > 0
          ) {
            const volumes = this.source.getVolumes();
            const volByTime = new Map<number, number>();
            for (let vi = 0; vi < volumes.length; vi++) {
              volByTime.set(Number(volumes[vi].time), volumes[vi].value);
            }
            const dpCandles = candles.map((c) => ({
              time: Number(c.time),
              open: c.open,
              high: c.high,
              low: c.low,
              close: c.close,
              volume: volByTime.get(Number(c.time)) ?? 0,
            }));
            const fromSec =
              typeof range?.from === "number" ? range.from : dpCandles[0].time;
            const toSec =
              typeof range?.to === "number" ? range.to : dpCandles[dpCandles.length - 1].time;
            drawDeltaProfile(
              context,
              w,
              h,
              bridge,
              dpCandles,
              data.footprints,
              data.tickSizeFloat,
              fromSec,
              toSec,
              this.source.getDeltaProfileSettings(),
            );
          }
          if (
            data.visibility.gexProfile &&
            !this.source.getHiddenOrderflowLayers().has("gexProfile")
          ) {
            drawGexProfileOverlay(context, w, h, this.source.getDeribitOptionsSnapshot(), bridge);
          }
          if (
            data.visibility.expectedMove &&
            !this.source.getHiddenOrderflowLayers().has("expectedMove")
          ) {
            drawExpectedMoveOverlay(context, w, h, this.source.getDeribitOptionsSnapshot(), bridge);
          }
          if (
            data.visibility.cvdPane &&
            !this.source.getHiddenOrderflowLayers().has("cvdPane")
          ) {
            drawCvdPaneOverlay(context, w, h, data.footprints, bridge);
          }
          if (
            data.visibility.deltaBubblesPro &&
            !this.source.getHiddenOrderflowLayers().has("deltaBubblesPro")
          ) {
            drawDeltaBubblesProOverlay(
              context,
              w,
              h,
              data.footprints,
              candles,
              data.tickSizeFloat,
              bridge,
              this.source.getDeltaBubblesProSettings(),
            );
          }
          this.overlay.compositeIntoContext(
            context,
            w,
            h,
            dpr,
            { ...data, visibility: { ...data.visibility, vrvp: false } },
            bridge,
          );

          if (data.visibility.vrvp && candles.length >= 2) {
            const visRange = chart.timeScale().getVisibleRange();
            const startSec =
              visRange && typeof visRange.from === "number"
                ? visRange.from
                : Number(candles[0].time);
            const endSec =
              visRange && typeof visRange.to === "number"
                ? visRange.to
                : Number(candles[candles.length - 1].time);
            context.save();
            drawVolumeHistogram(
              context,
              w,
              0,
              w,
              candles,
              volumes,
              startSec,
              endSec,
              bridge,
              data.tickSizeFloat,
              this.source.getSessionVpConfig(),
              false,
            );
            context.restore();
          }

          if (data.visibility.tradingSessions && candles.length >= 2) {
            context.save();
            drawTradingSessionsOverlay(
              context,
              w,
              h,
              candles,
              bridge,
              this.source.getTradingSessionsConfig(),
              this.source.getTimeframe(),
            );
            context.restore();
          }

          if (data.visibility.vwapKeyLevels && candles.length >= 2) {
            context.save();
            drawVwapKeyLevelsOverlay(
              context,
              w,
              h,
              candles,
              volumes,
              bridge,
              this.source.getVwapKeyLevelsConfig(),
            );
            context.restore();
          }

          if (data.visibility.marketStructure && candles.length >= 7) {
            context.save();
            drawMarketStructureOverlay(context, w, h, candles, bridge);
            context.restore();
          }

          // 2. Clean-room vector drawings + active draft preview + ruler + zoom box
          const hidden = this.source.getDrawingsHidden();
          const locked = this.source.getDrawingsLocked();
          context.save();
          const selectedId = this.source.getSelectedDrawingId();
          const currentTf = this.source.getTimeframe();
          if (!hidden) {
            for (const d of this.source.getDrawings()) {
              if (d.hidden) continue;
              if (!isTimeframeVisible(currentTf, d.visibility, activeBarType)) continue;
              const isSelected = d.id === selectedId;
              drawVectorDrawing(
                context,
                w,
                h,
                d.kind,
                d.anchors,
                d.color,
                data.tickSizeFloat,
                bridge,
                candles,
                volumes,
                d.label,
                false,
                d,
                isSelected,
              );
            }
            const draft = this.source.getDraftPreview();
            if (
              draft.tool !== "cursor" &&
              draft.tool !== "ruler" &&
              draft.tool !== "zoom_in" &&
              draft.anchors.length > 0
            ) {
              const preview = draft.hover ? [...draft.anchors, draft.hover] : [...draft.anchors];
              drawVectorDrawing(
                context,
                w,
                h,
                draft.tool as PlacedDrawingKind,
                preview,
                draft.settings?.color ?? "#38bdf8",
                data.tickSizeFloat,
                bridge,
                candles,
                volumes,
                draft.settings?.label,
                true,
                draft.settings ?? undefined,
              );
            }
          }

          const ruler = this.source.getRulerPreview();
          if (ruler) {
            drawRulerOverlay({
              ctx: context,
              w,
              h,
              start: ruler.start,
              end: ruler.end,
              tickSizeE9: this.source.getTickSizeE9(),
              bridge,
              candles,
              volumes,
              decimals: this.source.getPrecisionDigits(),
            });
          }

          const zBox = this.source.getZoomBox();
          if (zBox) {
            const zx = Math.min(zBox.x1, zBox.x2);
            const zy = Math.min(zBox.y1, zBox.y2);
            const zw = Math.abs(zBox.x2 - zBox.x1);
            const zh = Math.abs(zBox.y2 - zBox.y1);
            context.fillStyle = "rgba(56, 189, 248, 0.14)";
            context.fillRect(zx, zy, zw, zh);
            context.strokeStyle = "#38bdf8";
            context.lineWidth = 1.25;
            context.setLineDash([4, 3]);
            context.strokeRect(zx, zy, zw, zh);
          }

          // Living NESW dotted crosshair lines while a drawing tool (or Shift measure) is active
          const drawingCrosshair = this.source.getDrawingCrosshair();
          if (drawingCrosshair) {
            context.save();
            context.strokeStyle = drawingCrosshair.color;
            context.lineWidth = 1;
            context.setLineDash([4, 4]);
            const cx = Math.round(drawingCrosshair.x) + 0.5;
            const cy = Math.round(drawingCrosshair.y) + 0.5;
            context.beginPath();
            if (cx >= 0 && cx <= w) {
              context.moveTo(cx, 0);
              context.lineTo(cx, h);
            }
            if (cy >= 0 && cy <= h) {
              context.moveTo(0, cy);
              context.lineTo(w, cy);
            }
            context.stroke();
            context.restore();
          }
          if (!hidden && !locked && selectedId) {
            const selected = this.source.getDrawings().find((drawing) => drawing.id === selectedId);
            if (selected && !selected.hidden && !selected.locked && isTimeframeVisible(currentTf, selected.visibility, activeBarType)) {
              drawDrawingHandles(context, selected.kind, selected.anchors, selected.color, data.tickSizeFloat, bridge, true, selected);
            }
          }
          context.restore();
        });
      },
    };

    const hexLuminance = (hex: string): number | null => getColorLuminance(hex);

    const fillRightRoundedRect = (
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      width: number,
      height: number,
      radius: number,
    ) => {
      const r = Math.min(radius, height / 2, width / 2);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + width - r, y);
      ctx.quadraticCurveTo(x + width, y, x + width, y + r);
      ctx.lineTo(x + width, y + height - r);
      ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
      ctx.lineTo(x, y + height);
      ctx.closePath();
      ctx.fill();
    };

    const formatScalePrice = (price: number, digits: number): string =>
      price.toLocaleString("en-US", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });

    const priceAxisRenderer: IPrimitivePaneRenderer = {
      draw: (target) => {
        const series = this.series;
        if (!series) return;

        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          const pw = mediaSize.width;
          const ph = mediaSize.height;
          if (pw <= 0 || ph <= 0) return;

          const candles = this.source.getCandles();
          const volumes = this.source.getVolumes();
          const digits = this.source.getPrecisionDigits();
          const tickFloat = this.source.getOverlayData().tickSizeFloat;
          const hidden = this.source.getDrawingsHidden();
          const currentTf = this.source.getTimeframe();
          const activeBarType = this.source.getBarType();

          context.save();

          // 1. AVP / FRVP VAH, VAL, POC labels on the right price scale
          if (!hidden && candles.length > 0 && tickFloat > 0) {
            const lastCandle = candles[candles.length - 1];
            const lastSec = Number(lastCandle.time);
            const activeKeys = new Set<string>();
            for (const d of this.source.getDrawings()) {
              if (d.hidden) continue;
              if (d.kind !== "anchored_vp" && d.kind !== "fixed_range_vp") continue;
              if (d.anchors.length < 1) continue;
              if (!isTimeframeVisible(currentTf, d.visibility, activeBarType)) continue;
              const vpCfg =
                d.kind === "anchored_vp"
                  ? cloneAvpConfig(d.vpConfig)
                  : cloneVpConfig(d.vpConfig);
              if (!vpCfg.showPriceScaleLabels) continue;

              const t1 = d.anchors[0].timeSec;
              const t2 = d.kind === "anchored_vp" ? lastSec : (d.anchors[1]?.timeSec ?? t1);
              const cacheKey = `${d.id}:${candles.length}:${lastSec}:${lastCandle.close}:${t1}:${t2}:${vpCfg.rowsLayout}:${vpCfg.rowSize}:${vpCfg.valueAreaPercent}`;
              activeKeys.add(cacheKey);
              let levels = this.vpLabelCache.get(cacheKey);
              if (levels === undefined) {
                const minSec = Math.min(t1, t2);
                const maxSec = Math.max(t1, t2);
                const subset: VpCandleInput[] = [];
                for (let i = 0; i < candles.length; i++) {
                  const c = candles[i];
                  const ct = Number(c.time);
                  if (ct >= minSec && ct <= maxSec) {
                    subset.push({
                      time: ct,
                      open: c.open,
                      high: c.high,
                      low: c.low,
                      close: c.close,
                      volume: volumes[i]?.value ?? 1,
                    });
                  }
                }
                const prof = computeFixedRangeVolumeProfile(subset, tickFloat, vpCfg);
                levels = prof
                  ? { vah: prof.vahPrice, val: prof.valPrice, poc: prof.pocPrice }
                  : null;
                this.vpLabelCache.set(cacheKey, levels);
              }
              if (!levels) continue;

              const badgeLevels: Array<{ price: number; bg: string }> = [];
              if (vpCfg.showVah) badgeLevels.push({ price: levels.vah, bg: vpCfg.vahColor });
              if (vpCfg.showVal) badgeLevels.push({ price: levels.val, bg: vpCfg.valColor });
              if (vpCfg.showPoc) badgeLevels.push({ price: levels.poc, bg: vpCfg.pocColor });

              const badgeW = Math.max(60, pw - 3);
              const badgeH = 19;
              context.font = '500 11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", sans-serif';
              context.textAlign = "left";
              context.textBaseline = "middle";
              for (const lvl of badgeLevels) {
                const coord = series.priceToCoordinate(lvl.price);
                if (coord === null) continue;
                const ly = Number(coord);
                if (ly < 8 || ly > ph - 8) continue;
                const lum = hexLuminance(lvl.bg);
                context.fillStyle = hexToRgba(lvl.bg);
                fillRightRoundedRect(context, 0, ly - badgeH / 2, badgeW, badgeH, 2);
                context.fillStyle = lum !== null && lum > 0.62 ? "#131722" : "#ffffff";
                context.fillText(formatScalePrice(lvl.price, digits), 6, ly + 0.5);
              }
            }
            if (this.vpLabelCache.size > activeKeys.size + 16) {
              for (const k of this.vpLabelCache.keys()) {
                if (!activeKeys.has(k)) this.vpLabelCache.delete(k);
              }
            }
          }

          // 2. Integrated 2-line Price + Candle Countdown badge (TradingView style)
          const badgeMeta = this.source.getPriceScaleBadgeMeta();
          if (badgeMeta.showIntegratedCountdown && candles.length > 0) {
            const lastBar = candles[candles.length - 1];
            const rawY = series.priceToCoordinate(lastBar.close);
            if (rawY !== null) {
              const badgeH = 34;
              const halfH = badgeH / 2;
              const cy = Math.max(halfH + 1, Math.min(ph - halfH - 1, Number(rawY)));
              const badgeW = Math.max(68, pw - 3);

              const rawBg =
                lastBar.close > lastBar.open
                  ? badgeMeta.upColor
                  : lastBar.close < lastBar.open
                    ? badgeMeta.downColor
                    : "#787b86";
              const lum = hexLuminance(rawBg);
              const bg =
                !rawBg || rawBg === "transparent" || (lum !== null && lum > 0.52)
                  ? "#727683"
                  : rawBg;

              context.fillStyle = hexToRgba(bg);
              fillRightRoundedRect(context, 0, cy - halfH, badgeW, badgeH, 3);

              context.textAlign = "left";
              context.textBaseline = "middle";
              context.fillStyle = "#ffffff";
              context.font = '600 12px -apple-system, BlinkMacSystemFont, "Trebuchet MS", sans-serif';
              context.fillText(formatScalePrice(lastBar.close, digits), 6, cy - 6.5);

              const countdown = this.source.getCountdownText();
              if (countdown) {
                context.fillStyle = "rgba(255, 255, 255, 0.88)";
                context.font = "500 11px ui-monospace, SFMono-Regular, Menlo, monospace";
                context.fillText(countdown, 6, cy + 8.5);
              }
            }
          }

          // 3. Living drawing-tool crosshair price label on right price scale
          const xhair = this.source.getDrawingCrosshair();
          if (xhair && xhair.y >= 0 && xhair.y <= ph) {
            const hoverPrice = series.coordinateToPrice(xhair.y);
            if (hoverPrice !== null && Number.isFinite(Number(hoverPrice))) {
              const badgeH = 20;
              const halfH = badgeH / 2;
              const cy = Math.max(halfH + 1, Math.min(ph - halfH - 1, xhair.y));
              const badgeW = Math.max(66, pw - 3);
              context.fillStyle = xhair.labelBg;
              fillRightRoundedRect(context, 0, cy - halfH, badgeW, badgeH, 3);
              context.textAlign = "left";
              context.textBaseline = "middle";
              context.fillStyle = "#ffffff";
              context.font = '500 11.5px -apple-system, BlinkMacSystemFont, "IBM Plex Sans", sans-serif';
              context.fillText(formatScalePrice(Number(hoverPrice), digits), 6, cy + 0.5);
            }
          }

          context.restore();
        });
      },
    };

    this.paneView = {
      zOrder: (): PrimitivePaneViewZOrder => "top",
      renderer: () => renderer,
    };

    this.priceAxisPaneView = {
      zOrder: (): PrimitivePaneViewZOrder => "top",
      renderer: () => priceAxisRenderer,
    };
  }

  public attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi;
    this.series = param.series as ISeriesApi<SeriesType>;
    this.requestUpdateCb = param.requestUpdate;
  }

  public detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdateCb = null;
  }

  public updateAllViews(): void {
    // Sync DOM alert/order/TP/SL pills in the exact same frame as LWC pan, zoom, and price-scale drag.
    this.source.onFrameSync?.();
  }

  public paneViews(): readonly IPrimitivePaneView[] {
    return [this.backgroundPaneView, this.paneView];
  }

  public priceAxisPaneViews(): readonly IPrimitivePaneView[] {
    return [this.priceAxisPaneView];
  }

  public requestUpdate(): void {
    this.requestUpdateCb?.();
  }
}

/**
 * 60 fps Chart Panel (Lightweight Charts v5.3.0 + Synchronous ISeriesPrimitive WebGL2 Orderflow
 * Overlay + Clean-Room Drawing Engine).
 * Strictly imperative ref + rAF pipeline — zero React state updates on binary ticks (AGENTS.md #5).
 */
export function ChartPanel({
  paneId = 1,
  keyboardActive = true,
  transport,
  symbol,
  timeframe,
  tickSizeE9,
  studyOverlays = [],
  seriesSnapshotRef,
  activeTool: controlledTool,
  cursorStyle = "cross",
  onSelectTool,
  magnetEnabled: controlledMagnet,
  onToggleMagnet,
  showFloatingBar = true,
  floatingBarHost,
  floatingBarTool,
  onFloatingBarSelectTool,
  stayInDrawingMode = false,
  drawingsLocked = false,
  drawingsHidden = false,
  favoriteTools,
  activeIconStamp = "★",
  candleStyle = "classic",
  barType = "candles",
  autoScale: controlledAutoScale,
  onAutoScaleChange,
  logScale: controlledLogScale,
  onLogScaleChange,
  rangePreset = "All",
  historyActionsRef,
  onHistoryMetaChange,
  onRemoveStudy,
  onOpenStudySettings,
  onLivePriceSample,
  chartSettings,
  replayOpen = false,
  replayCutoffTime = null,
  replayCutMode = false,
  onReplayPickBarIndex,
  onReplayDatasetChange,
  replayMarkers = [],
  replayPosition = null,
  chartTemplates = DEFAULT_CHART_TEMPLATES,
  onApplyChartTemplate,
  onDeleteChartTemplate,
  onApplyChartDefaults,
  onOpenSettings,
  onSubmitOrderAtPrice,
  onOpenOrderTicket,
  onClearAllStudies,
  onOpenObjectTree,
  activeOrders = [],
  liveBracketTargets = [],
  onUpdateOrderBracket,
  draftLimitOrder = null,
  onDraftLimitOrderChange,
  onConfirmDraftLimitOrder,
  onMoveWorkingOrder,
  onCancelWorkingOrder,
  alerts: controlledAlerts,
  onRequestCreateAlert,
  onEditAlert,
  onDeleteAlert,
  onMoveAlert,
  onAlertsCountChange,
  onDrawingsSnapshotChange,
  onIndicatorHiddenStateChange,
  dataWindowActive = false,
  onDataWindowSnapshot,
  overlayVisibility: controlledOverlayVisibility,
  onToggleOverlayVisibility,
  showVolume: controlledShowVolume,
  onShowVolumeChange,
  dataSource = "paper_sim",
  remoteNodeUrl = "",
  marketStreamReady = true,
  externalLiveTick = null,
  onSeriesUpdated,
  showInlineToolbar = false,
}: ChartPanelProps) {
  const keyboardActiveRef = useRef(keyboardActive);
  keyboardActiveRef.current = keyboardActive;
  const cursorStyleRef = useRef<CursorStyle>(cursorStyle);
  cursorStyleRef.current = cursorStyle;
  const replayOpenRef = useRef(replayOpen);
  replayOpenRef.current = replayOpen;
  const replayCutoffTimeRef = useRef(replayCutoffTime);
  replayCutoffTimeRef.current = replayCutoffTime;
  const replayCutModeRef = useRef(replayCutMode);
  replayCutModeRef.current = replayCutMode;
  const onReplayPickBarIndexRef = useRef(onReplayPickBarIndex);
  onReplayPickBarIndexRef.current = onReplayPickBarIndex;
  const onReplayDatasetChangeRef = useRef(onReplayDatasetChange);
  onReplayDatasetChangeRef.current = onReplayDatasetChange;
  const replayMarkersRef = useRef(replayMarkers);
  replayMarkersRef.current = replayMarkers;
  const replayPositionRef = useRef(replayPosition);
  replayPositionRef.current = replayPosition;
  const applyReplayCutoffRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const chart = chartApiRef.current;
    if (!chart) return;
    const showLines = cursorStyle === "cross";
    const showAxisLabels = cursorStyle !== "eraser";
    chart.applyOptions({
      crosshair: {
        vertLine: { visible: showLines, labelVisible: showAxisLabels },
        horzLine: { visible: showLines, labelVisible: showAxisLabels },
      },
    });
  }, [cursorStyle]);

  useEffect(() => {
    applyReplayCutoffRef.current?.();
  }, [replayOpen, replayCutoffTime]);

  useEffect(() => {
    requestOverlayRedrawRef.current?.();
  }, [replayMarkers, replayPosition]);
  const drawingStorageKey = paneId === 1 ? "avalon.drawings.toml.v1" : `avalon.drawings.pane.${paneId}.v1`;
  const effectiveSettings = chartSettings ?? DEFAULT_CHART_SETTINGS;
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const floatingBarRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pointerSurfaceRef = useRef<HTMLDivElement | null>(null);
  const ohlcRef = useRef<HTMLSpanElement | null>(null);
  const volLegendRef = useRef<HTMLSpanElement | null>(null);
  const lastVolSampleRef = useRef<{ vol: number; isUp: boolean } | null>(null);
  const studyValRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const studyLatestRef = useRef<Map<string, number>>(new Map());

  const [floatingBarPos, setFloatingBarPos] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window === "undefined" || !window.localStorage) return null;
    try {
      const raw = window.localStorage.getItem("avalon.floating_bar_pos.v2");
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
      if (typeof parsed.x === "number" && typeof parsed.y === "number") {
        return { x: parsed.x, y: parsed.y };
      }
    } catch {
      // ignore storage errors
    }
    return null;
  });
  const [isDraggingBar, setIsDraggingBar] = useState<boolean>(false);
  const [loadingOlderHistoryUi, setLoadingOlderHistoryUi] = useState<boolean>(false);
  const stitchedPillRef = useRef<HTMLDivElement | null>(null);
  const stitchedPillLabelRef = useRef<HTMLSpanElement | null>(null);
  const historyExhaustedPillRef = useRef<HTMLDivElement | null>(null);
  const historyGenRef = useRef<number>(0);
  const barDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  const [pendingTextAnnotation, setPendingTextAnnotation] = useState<{
    kind: PlacedDrawingKind;
    anchors: AnchorPoint[];
    x: number;
    y: number;
    value: string;
  } | null>(null);
  const pendingTextInputRef = useRef<HTMLInputElement | null>(null);

  const [localVisibility, setLocalVisibility] = useState<OverlayVisibility>({
    footprint: false,
    vrvp: false,
    tpo: false,
    marketStructure: false,
    vwapKeyLevels: false,
    tradingSessions: false,
  });
  const visibility = controlledOverlayVisibility ?? localVisibility;
  const [localShowVolume, setLocalShowVolume] = useState<boolean>(effectiveSettings.statusLine.volume);
  const showVolume = controlledShowVolume ?? localShowVolume;
  const setShowVolume = (updater: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof updater === "function" ? updater(showVolume) : updater;
    setLocalShowVolume(next);
    onShowVolumeChange?.(next);
  };
  const hiddenStorageKey =
    paneId > 1 ? `avalon.hiddenIndicators.v1.pane${paneId}` : "avalon.hiddenIndicators.v1";
  const initialHiddenState = useMemo(() => {
    try {
      const raw = localStorage.getItem(hiddenStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          volumeHidden?: boolean;
          hiddenOrderflowLayers?: string[];
          hiddenStudyIds?: string[];
          legendExpanded?: boolean;
        };
        return {
          volumeHidden: Boolean(parsed.volumeHidden),
          hiddenOrderflowLayers: new Set(
            Array.isArray(parsed.hiddenOrderflowLayers)
              ? (parsed.hiddenOrderflowLayers as Array<keyof OverlayVisibility>)
              : [],
          ),
          hiddenStudyIds: new Set(
            Array.isArray(parsed.hiddenStudyIds) ? parsed.hiddenStudyIds.map(String) : [],
          ),
          legendExpanded:
            typeof parsed.legendExpanded === "boolean" ? parsed.legendExpanded : true,
        };
      }
    } catch {
      // ignore corrupt storage
    }
    return {
      volumeHidden: false,
      hiddenOrderflowLayers: new Set<keyof OverlayVisibility>(),
      hiddenStudyIds: new Set<string>(),
      legendExpanded: true,
    };
  }, [hiddenStorageKey]);

  const [volumeHidden, setVolumeHidden] = useState<boolean>(
    () => initialHiddenState.volumeHidden,
  );
  const [volumeSettingsOpen, setVolumeSettingsOpen] = useState(false);
  const [savedVolumeConfig, setVolumeConfig] = useState<IndicatorConfig>(() => {
    const defaults: IndicatorConfig = { id: "volume", label: "Volume", period: 20, source: "close",
      color: "#2962ff", lineWidth: 2, lineStyle: "solid", opacity: 1, showPriceLabel: true,
      showPriceLine: false, visibility: DEFAULT_TIMEFRAME_VISIBILITY, volume: DEFAULT_VOLUME };
    try {
      const saved = JSON.parse(localStorage.getItem("avalon.volume.settings") ?? "{}");
      return { ...defaults, ...saved, volume: {
        ...DEFAULT_VOLUME,
        upOpacity: saved.volume?.barOpacity ?? DEFAULT_VOLUME.upOpacity,
        downOpacity: saved.volume?.barOpacity ?? DEFAULT_VOLUME.downOpacity,
        ...saved.volume,
      } };
    } catch {
      return defaults;
    }
  });
  const [volumePreview, setVolumePreview] = useState<IndicatorConfig | null>(null);
  const volumeConfig = volumePreview ?? savedVolumeConfig;
  const volumeConfigRef = useRef(volumeConfig);
  volumeConfigRef.current = volumeConfig;
  const volumeRefreshRef = useRef<(() => void) | null>(null);
  const volumeActive = showVolume && !volumeHidden && isTimeframeVisible(timeframe, volumeConfig.visibility, barType);
  const volumeActiveRef = useRef(volumeActive);
  volumeActiveRef.current = volumeActive;

  const [hiddenOrderflowLayers, setHiddenOrderflowLayers] = useState<Set<keyof OverlayVisibility>>(
    () => new Set(initialHiddenState.hiddenOrderflowLayers),
  );
  const hiddenOrderflowRef = useRef<ReadonlySet<keyof OverlayVisibility>>(hiddenOrderflowLayers);
  hiddenOrderflowRef.current = hiddenOrderflowLayers;
  const [indicatorsLegendExpanded, setIndicatorsLegendExpanded] = useState<boolean>(
    () => initialHiddenState.legendExpanded,
  );
  const [contextMenu, setContextMenu] = useState<ChartContextMenuState | null>(null);
  const [lockCursorByTime, setLockCursorByTime] = useState<boolean>(false);
  const [tableViewOpen, setTableViewOpen] = useState<boolean>(false);
  const [localAlerts, setLocalAlerts] = useState<ChartAlert[]>([]);
  const alerts: readonly ChartAlert[] = controlledAlerts ?? localAlerts;
  const alertsRef = useRef<readonly ChartAlert[]>(alerts);
  alertsRef.current = alerts;
  const alertDragRef = useRef<{ id: string; startY: number; moved: boolean; price: number | null } | null>(null);
  const suppressAlertClickRef = useRef(false);
  const alertBadgeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const syncAlertBadgePositionsRef = useRef<() => void>(() => {});
  const liveBracketTargetsRef = useRef<readonly LiveChartBracketTarget[]>(liveBracketTargets);
  liveBracketTargetsRef.current = liveBracketTargets;
  const draftLimitOrderRef = useRef<DraftLimitOrder | null>(draftLimitOrder);
  draftLimitOrderRef.current = draftLimitOrder;
  const bracketBadgeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const entryDragRef = useRef<{
    kind: "draft" | "order";
    orderId?: string;
    badgeKey: string;
    startY: number;
    moved: boolean;
    price: number | null;
  } | null>(null);
  const bracketDragRef = useRef<{
    targetKey: string;
    leg: "tp" | "sl";
    side: "buy" | "sell";
    qty: number;
    entryPrice: number;
    startY: number;
    moved: boolean;
    price: number | null;
    isNewFromEntry: boolean;
    isDraft: boolean;
    tempLine: IPriceLine | null;
  } | null>(null);
  const bracketPreviewBadgeRef = useRef<HTMLDivElement | null>(null);
  const dataWindowActiveRef = useRef<boolean>(dataWindowActive);
  dataWindowActiveRef.current = dataWindowActive;
  const onDataWindowSnapshotRef = useRef(onDataWindowSnapshot);
  onDataWindowSnapshotRef.current = onDataWindowSnapshot;
  const studyOverlaysRef = useRef(studyOverlays);
  studyOverlaysRef.current = studyOverlays;
  const hiddenStudyIdsRef = useRef<ReadonlySet<string>>(new Set());
  const emitDataWindowRef = useRef<() => void>(() => {});
  const onDrawingsSnapshotChangeRef = useRef(onDrawingsSnapshotChange);
  onDrawingsSnapshotChangeRef.current = onDrawingsSnapshotChange;
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const countdownTextRef = useRef<string>("");
  const [scaleMenuOpen, setScaleMenuOpen] = useState<boolean>(false);
  const [priceScaleMode, setPriceScaleMode] = useState<PriceScaleMode>(PriceScaleMode.Normal);
  const [invertScale, setInvertScale] = useState<boolean>(false);
  const [localAutoScale, setLocalAutoScale] = useState<boolean>(true);
  const [hiddenStudyIds, setHiddenStudyIds] = useState<Set<string>>(
    () => new Set(initialHiddenState.hiddenStudyIds),
  );

  // Persist eye-toggle visibility state for studies, orderflow layers, volume, and legend across reloads
  useEffect(() => {
    try {
      localStorage.setItem(
        hiddenStorageKey,
        JSON.stringify({
          volumeHidden,
          hiddenOrderflowLayers: Array.from(hiddenOrderflowLayers),
          hiddenStudyIds: Array.from(hiddenStudyIds),
          legendExpanded: indicatorsLegendExpanded,
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [hiddenStorageKey, volumeHidden, hiddenOrderflowLayers, hiddenStudyIds, indicatorsLegendExpanded]);
  hiddenStudyIdsRef.current = hiddenStudyIds;

  const [localTool, setLocalTool] = useState<DrawingToolKind>("cursor");
  const [localMagnet, setLocalMagnet] = useState<boolean>(false);
  const [cmdHeld, setCmdHeld] = useState<boolean>(false);
  const [shiftHeld, setShiftHeld] = useState<boolean>(false);
  const [rulerActive, setRulerActive] = useState<boolean>(false);
  const [rendererLabel, setRendererLabel] = useState<string>("WebGL2");
  const [historyMeta, setHistoryMeta] = useState<{
    canUndo: boolean;
    canRedo: boolean;
    count: number;
  }>({ canUndo: false, canRedo: false, count: 0 });

  const activeTool = controlledTool ?? localTool;
  const setActiveTool = (next: DrawingToolKind) => {
    setLocalTool(next);
    onSelectTool?.(next);
  };

  const magnetEnabled = controlledMagnet ?? localMagnet;
  const toggleMagnet = () => {
    setLocalMagnet((m) => !m);
    onToggleMagnet?.();
  };

  const autoScale = controlledAutoScale ?? localAutoScale;
  const setAutoScale = (next: boolean) => {
    setLocalAutoScale(next);
    onAutoScaleChange?.(next);
  };

  const effectiveLogScale = controlledLogScale ?? priceScaleMode === PriceScaleMode.Logarithmic;

  const effectiveOverlayVisibility: OverlayVisibility = {
    footprint: (visibility.footprint || barType === "volume_footprint") && !hiddenOrderflowLayers.has("footprint"),
    vrvp: visibility.vrvp && !hiddenOrderflowLayers.has("vrvp"),
    tpo: (visibility.tpo || barType === "tpo") && !hiddenOrderflowLayers.has("tpo"),
    heatmap: Boolean(visibility.heatmap) && !hiddenOrderflowLayers.has("heatmap"),
    tradeBubbles: Boolean(visibility.tradeBubbles) && !hiddenOrderflowLayers.has("tradeBubbles"),
    deltaBubblesPro: Boolean(visibility.deltaBubblesPro) && !hiddenOrderflowLayers.has("deltaBubblesPro"),
    sessionVp: Boolean(visibility.sessionVp) && !hiddenOrderflowLayers.has("sessionVp"),
    deltaProfile: Boolean(visibility.deltaProfile) && !hiddenOrderflowLayers.has("deltaProfile"),
    cvdPane: Boolean(visibility.cvdPane) && !hiddenOrderflowLayers.has("cvdPane"),
    gexProfile: Boolean(visibility.gexProfile) && !hiddenOrderflowLayers.has("gexProfile"),
    expectedMove: Boolean(visibility.expectedMove) && !hiddenOrderflowLayers.has("expectedMove"),
    marketStructure:
      Boolean(visibility.marketStructure) && !hiddenOrderflowLayers.has("marketStructure"),
    vwapKeyLevels:
      Boolean(visibility.vwapKeyLevels) && !hiddenOrderflowLayers.has("vwapKeyLevels"),
    tradingSessions:
      Boolean(visibility.tradingSessions) && !hiddenOrderflowLayers.has("tradingSessions"),
  };
  const visibilityRef = useRef<OverlayVisibility>(effectiveOverlayVisibility);
  visibilityRef.current = effectiveOverlayVisibility;

  const activeToolRef = useRef<DrawingToolKind>(activeTool);
  activeToolRef.current = activeTool;

  const baseMagnetRef = useRef<boolean>(magnetEnabled);
  baseMagnetRef.current = magnetEnabled;
  const effectiveMagnet = magnetEnabled !== cmdHeld;
  const magnetRef = useRef<boolean>(effectiveMagnet);
  magnetRef.current = effectiveMagnet;
  const cmdHeldRef = useRef<boolean>(cmdHeld);
  cmdHeldRef.current = cmdHeld;
  const shiftHeldRef = useRef<boolean>(shiftHeld);
  shiftHeldRef.current = shiftHeld;
  // Live Cmd/Ctrl (temporary magnet toggle) & Shift (quick measure + 0°/45°/90° angle snap) tracking
  useEffect(() => {
    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.key === "Meta" || e.key === "Control") {
        setCmdHeld(true);
      } else if (e.key === "Shift") {
        setShiftHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Meta" || e.key === "Control") {
        setCmdHeld(false);
      } else if (e.key === "Shift") {
        setShiftHeld(false);
      }
    };
    const onBlur = () => {
      setCmdHeld(false);
      setShiftHeld(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Sync Lightweight Charts / drawing crosshair magnet snap live whenever magnet or Cmd/Ctrl state changes
  useEffect(() => {
    syncCrosshairMagnetRef.current?.();
  }, [effectiveMagnet]);

  useEffect(() => {
    requestOverlayRedrawRef.current?.();
  }, [activeTool]);


  const stayInDrawingModeRef = useRef<boolean>(stayInDrawingMode);
  stayInDrawingModeRef.current = stayInDrawingMode;

  const drawingsLockedRef = useRef<boolean>(drawingsLocked);
  drawingsLockedRef.current = drawingsLocked;

  const drawingsHiddenRef = useRef<boolean>(drawingsHidden);
  drawingsHiddenRef.current = drawingsHidden;

  const activeIconStampRef = useRef<string>(activeIconStamp);
  activeIconStampRef.current = activeIconStamp;

  const shiftPressedRef = useRef<boolean>(false);

  const candleStyleRef = useRef<"monochrome" | "classic">(candleStyle);
  candleStyleRef.current = candleStyle;

  const chartSettingsRef = useRef<ChartSettings>(effectiveSettings);
  chartSettingsRef.current = effectiveSettings;

  const marketStreamReadyRef = useRef(marketStreamReady);
  marketStreamReadyRef.current = marketStreamReady;
  const onLivePriceSampleRef = useRef(onLivePriceSample);
  onLivePriceSampleRef.current = onLivePriceSample;

  const onSeriesUpdatedRef = useRef(onSeriesUpdated);
  onSeriesUpdatedRef.current = onSeriesUpdated;

  const [sessionVpConfig, setSessionVpConfig] = useState<VolumeProfileConfig>(() => {
    try {
      const saved = localStorage.getItem("avalon.session-vp.settings");
      return saved ? cloneVpConfig(JSON.parse(saved)) : loadStoredVpDefaults();
    } catch {
      return loadStoredVpDefaults();
    }
  });
  const [vpSettingsOpen, setVpSettingsOpen] = useState(false);
  const [vwapKeyLevelsConfig, setVwapKeyLevelsConfig] = useState<VwapKeyLevelsConfig>(
    loadStoredVwapKeyLevelsConfig,
  );
  const vwapKeyLevelsConfigRef = useRef<VwapKeyLevelsConfig>(vwapKeyLevelsConfig);
  vwapKeyLevelsConfigRef.current = vwapKeyLevelsConfig;
  const [vwapKeyLevelsSettingsOpen, setVwapKeyLevelsSettingsOpen] = useState(false);

  const [tradingSessionsConfig, setTradingSessionsConfig] = useState<TradingSessionsConfig>(
    loadStoredTradingSessionsConfig,
  );
  const tradingSessionsConfigRef = useRef<TradingSessionsConfig>(tradingSessionsConfig);
  tradingSessionsConfigRef.current = tradingSessionsConfig;
  const [tradingSessionsSettingsOpen, setTradingSessionsSettingsOpen] = useState(false);
  const [tpoSettings, setTpoSettings] = useState(loadTpoSettings);
  const [tpoSettingsOpen, setTpoSettingsOpen] = useState(false);
  const [heatmapSettingsOpen, setHeatmapSettingsOpen] = useState(false);
  const [heatmapSettings, setHeatmapSettings] = useState<HeatmapSettings>(() => loadHeatmapSettings());
  const heatmapSettingsRef = useRef<HeatmapSettings>(heatmapSettings);
  heatmapSettingsRef.current = heatmapSettings;
  const heatmapStoreRef = useRef<OrderbookHeatmapStore>(new OrderbookHeatmapStore());
  const heatmapKeyRef = useRef<string>("");
  const heatmapSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tradeBubblesSettingsOpen, setTradeBubblesSettingsOpen] = useState(false);
  const [footprintSettingsOpen, setFootprintSettingsOpen] = useState(false);
  const [deltaBubblesProSettingsOpen, setDeltaBubblesProSettingsOpen] = useState(false);
  const [deltaBubblesProSettings, setDeltaBubblesProSettings] = useState<DeltaBubblesProSettings>(
    () => loadDeltaBubblesProSettings(),
  );
  const [deltaProfileSettingsOpen, setDeltaProfileSettingsOpen] = useState(false);
  const [deltaProfileSettings, setDeltaProfileSettings] = useState<DeltaProfileSettings>(
    () => loadDeltaProfileSettings(),
  );
  const deltaProfileSettingsRef = useRef<DeltaProfileSettings>(deltaProfileSettings);
  deltaProfileSettingsRef.current = deltaProfileSettings;
  const deltaBubblesProSettingsRef = useRef<DeltaBubblesProSettings>(deltaBubblesProSettings);
  deltaBubblesProSettingsRef.current = deltaBubblesProSettings;
  const deribitOptionsRef = useRef<DeribitOptionsSnapshot | null>(null);

  // Poll free public Deribit options chain (BTC / ETH) when GEX Profile or Expected Move is enabled
  useEffect(() => {
    const wantsOptions = Boolean(visibility.gexProfile || visibility.expectedMove);
    if (!wantsOptions) return;
    const ccy = resolveDeribitCurrency(symbol);
    if (!ccy) {
      deribitOptionsRef.current = null;
      return;
    }
    const abort = new AbortController();
    const pull = () => {
      void fetchDeribitOptionsSnapshot(ccy, abort.signal).then((snap) => {
        if (!abort.signal.aborted && snap) {
          deribitOptionsRef.current = snap;
          requestOverlayRedrawRef.current?.();
        }
      });
    };
    pull();
    const timer = window.setInterval(pull, 60_000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [symbol, visibility.gexProfile, visibility.expectedMove]);
  const [footprintProSettings, setFootprintProSettings] = useState<FootprintProSettings>(() =>
    loadFootprintProSettings(),
  );
  const footprintProSettingsRef = useRef<FootprintProSettings>(footprintProSettings);
  footprintProSettingsRef.current = footprintProSettings;
  const [tradeBubblesSettings, setTradeBubblesSettings] = useState<TradeBubblesSettings>(() =>
    loadTradeBubblesSettings(),
  );
  const tradeBubblesSettingsRef = useRef<TradeBubblesSettings>(tradeBubblesSettings);
  tradeBubblesSettingsRef.current = tradeBubblesSettings;
  const tradeBubblesStoreRef = useRef<TradeBubblesStore>(new TradeBubblesStore());
  const tradeBubblesKeyRef = useRef<string>("");
  const tradeBubblesSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const footprintsRef = useRef<TradeFootprints | null>(null);
  const applyExternalPriceRef = useRef<((price: number, tsMs: number) => void) | null>(null);

  useEffect(() => {
    if (!externalLiveTick || externalLiveTick.symbol !== symbol) return;
    applyExternalPriceRef.current?.(externalLiveTick.price, externalLiveTick.tsMs);
  }, [externalLiveTick, symbol]);

  // Seed Order Book Heatmap immediately via Vest REST `/v2/depth` when enabled on Vest Markets
  // (skipped when Remote Server is connected so deep Kraken orderbook bands are not overwritten)
  useEffect(() => {
    if (dataSource !== "vest_ws" || !visibility.heatmap || Boolean(remoteNodeUrl)) return;
    const abort = new AbortController();
    const pull = () => {
      void fetchVestDepth(symbol, { signal: abort.signal })
        .then((snap) => {
          if (abort.signal.aborted) return;
          const levels: HeatmapLevel[] = [
            ...snap.bids.map(([price, size]) => ({ price, size, side: "bid" as const })),
            ...snap.asks.map(([price, size]) => ({ price, size, side: "ask" as const })),
          ];
          if (levels.length > 0) {
            heatmapStoreRef.current.recordSnapshot(Math.floor(Date.now() / 1000), levels, 1);
            requestOverlayRedrawRef.current?.();
          }
        })
        .catch(() => {});
    };
    pull();
    const timer = window.setInterval(pull, 4_000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [dataSource, symbol, visibility.heatmap, remoteNodeUrl]);

  // Hydrate & continuously update recorded 24/7 Order Book Heatmap history from the user's remote Avalon Node (LAN/Tailscale)
  useEffect(() => {
    if (!remoteNodeUrl || !visibility.heatmap) return;
    let cancelled = false;
    let firstLoad = true;
    const stepSec = heatmapStepSecForTimeframe(timeframe);
    const syncFromNode = () => {
      void fetchNodeHeatmap(remoteNodeUrl, symbol, firstLoad ? 1200 : 12, stepSec)
        .then((cols) => {
          if (cancelled || cols.length === 0) return;
          if (firstLoad) {
            heatmapStoreRef.current.clear();
            firstLoad = false;
          }
          heatmapStoreRef.current.hydrate(cols);
          requestOverlayRedrawRef.current?.();
        })
        .catch(() => {});
    };
    syncFromNode();
    const timer = window.setInterval(syncFromNode, 5_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [remoteNodeUrl, symbol, timeframe, dataSource, visibility.heatmap]);

  // Backfill recent real Vest trades via `/v2/trades` so Large Trade Bubbles & Footprint Pro
  // populate immediately on Vest Markets even when live `@trades` WS prints are sparse.
  useEffect(() => {
    const footprintActive =
      visibility.footprint || barType === "volume_footprint" || Boolean(visibility.deltaBubblesPro);
    if (dataSource !== "vest_ws" || (!visibility.tradeBubbles && !footprintActive)) return;
    const abort = new AbortController();
    void fetchVestTrades(symbol, { signal: abort.signal })
      .then((vestTrades) => {
        if (abort.signal.aborted || vestTrades.length === 0) return;
        const sorted = [...vestTrades].sort((a, b) => a.timeMs - b.timeMs);
        const bubbleInputs: RawTradeBubbleInput[] = [];
        const fpRecords: LiveTradeRecord[] = [];
        for (let i = 0; i < sorted.length; i++) {
          const t = sorted[i];
          if (!Number.isFinite(t.price) || t.price <= 0 || !Number.isFinite(t.qty) || t.qty <= 0) continue;
          const side: "buy" | "sell" = t.isBuyerMaker ? "sell" : "buy";
          bubbleInputs.push({ tsMs: t.timeMs, price: t.price, qty: t.qty, side });
          fpRecords.push({
            seq: BigInt(i + 1),
            tsNs: BigInt(Math.max(1, Math.round(t.timeMs))) * 1_000_000n,
            priceE9: BigInt(Math.round(t.price * 1e9)),
            qtyE9: BigInt(Math.round(t.qty * 1e9)),
            flags: packTradeFlags(side === "buy" ? 1 : 2, ProvenanceTier.ExactTickAggr, 0, false),
          });
        }
        if (bubbleInputs.length > 0) {
          tradeBubblesStoreRef.current.recordTrades(
            bubbleInputs,
            tradeBubblesSettingsRef.current.aggregateWindowMs,
          );
        }
        if (fpRecords.length > 0 && footprintsRef.current) {
          footprintsRef.current.add(fpRecords);
        }
        requestOverlayRedrawRef.current?.();
      })
      .catch(() => {});
    return () => abort.abort();
  }, [dataSource, symbol, timeframe, barType, visibility.tradeBubbles, visibility.footprint, visibility.deltaBubblesPro]);

  // Hydrate recorded 24/7 executed trades from the user's remote Avalon Node so Footprint Bid/Ask,
  // Delta Profile, and Large Trade / Delta Bubbles Pro populate immediately with overnight tick history.
  useEffect(() => {
    const footprintActive =
      visibility.footprint ||
      barType === "volume_footprint" ||
      Boolean(visibility.deltaBubblesPro) ||
      Boolean(visibility.deltaProfile);
    if (!remoteNodeUrl || (!visibility.tradeBubbles && !footprintActive)) return;
    let cancelled = false;
    void fetchNodeTrades(remoteNodeUrl, symbol, 4000)
      .then((nodeTrades) => {
        if (cancelled || nodeTrades.length === 0) return;
        const bubbleInputs: RawTradeBubbleInput[] = [];
        const fpRecords: LiveTradeRecord[] = [];
        for (let i = 0; i < nodeTrades.length; i++) {
          const t = nodeTrades[i];
          if (!Number.isFinite(t.price) || t.price <= 0 || !Number.isFinite(t.size) || t.size <= 0) continue;
          const side: "buy" | "sell" = t.side === "sell" ? "sell" : "buy";
          bubbleInputs.push({ tsMs: t.timeMs, price: t.price, qty: t.size, side });
          fpRecords.push({
            seq: BigInt(i + 1),
            tsNs: BigInt(Math.max(1, Math.round(t.timeMs))) * 1_000_000n,
            priceE9: BigInt(Math.round(t.price * 1e9)),
            qtyE9: BigInt(Math.round(t.size * 1e9)),
            flags: packTradeFlags(side === "buy" ? 1 : 2, ProvenanceTier.ExactTickAggr, 0, false),
          });
        }
        if (bubbleInputs.length > 0) {
          tradeBubblesStoreRef.current.recordTrades(
            bubbleInputs,
            tradeBubblesSettingsRef.current.aggregateWindowMs,
          );
        }
        if (fpRecords.length > 0 && footprintsRef.current) {
          footprintsRef.current.add(fpRecords);
        }
        requestOverlayRedrawRef.current?.();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [remoteNodeUrl, symbol, timeframe, dataSource, barType, visibility.tradeBubbles, visibility.footprint, visibility.deltaBubblesPro, visibility.deltaProfile]);

  // Seed historical footprint bars on demand when Footprint, Delta Bubbles Pro, or CVD Pane is enabled
  useEffect(() => {
    const needsSeed =
      visibility.footprint ||
      barType === "volume_footprint" ||
      Boolean(visibility.deltaBubblesPro) ||
      Boolean(visibility.cvdPane);
    if (!needsSeed || !footprintsRef.current) return;
    const candles = latestCandlesRef.current;
    const vols = volumeHistoryRef.current;
    if (candles.length === 0) return;
    footprintsRef.current.seedFromCandles(
      candles.map((c, idx) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: vols[idx]?.value ?? 0,
      })),
    );
    requestOverlayRedrawRef.current?.();
  }, [visibility.footprint, visibility.deltaBubblesPro, visibility.cvdPane, barType, symbol, timeframe]);

  useEffect(() => {
    const key = `${dataSource}:${symbol}`;
    const hmKey = remoteNodeUrl ? `remote:${symbol}` : key;
    if (heatmapKeyRef.current !== hmKey) {
      heatmapKeyRef.current = hmKey;
      heatmapStoreRef.current.clear();
      if (!remoteNodeUrl && dataSource !== "paper_sim") {
        void readCachedHeatmap(dataSource, symbol).then((cols) => {
          if (heatmapKeyRef.current === hmKey && cols.length > 0) {
            heatmapStoreRef.current.hydrate(cols);
            requestOverlayRedrawRef.current?.();
          }
        });
      }
    }
    if (tradeBubblesKeyRef.current !== key) {
      tradeBubblesKeyRef.current = key;
      tradeBubblesStoreRef.current.clear();
      if (dataSource !== "paper_sim") {
        void readCachedTradeBubbles(dataSource, symbol).then((prints) => {
          if (tradeBubblesKeyRef.current === key && prints.length > 0) {
            tradeBubblesStoreRef.current.hydrate(prints);
            requestOverlayRedrawRef.current?.();
          }
        });
      }
    }
    return () => {
      if (heatmapSaveTimerRef.current !== null) {
        clearTimeout(heatmapSaveTimerRef.current);
        heatmapSaveTimerRef.current = null;
      }
      if (tradeBubblesSaveTimerRef.current !== null) {
        clearTimeout(tradeBubblesSaveTimerRef.current);
        tradeBubblesSaveTimerRef.current = null;
      }
    };
  }, [dataSource, symbol]);
  const [tpoDays, setTpoDays] = useState<number[]>([]);
  const [tpoMergesBySymbol, setTpoMergesBySymbol] = useState<Record<string, number[]>>({});
  const tpoMerges = useMemo(() => tpoMergesBySymbol[symbol] ?? loadTpoMerges(symbol), [symbol, tpoMergesBySymbol]);
  const tpoOptionsRef = useRef({ settings: tpoSettings, merges: tpoMerges });
  tpoOptionsRef.current = { settings: tpoSettings, merges: tpoMerges };
  const tpoRef = useRef<SessionTpo | null>(null);

  const [vpPreview, setVpPreview] = useState<VolumeProfileConfig | null>(null);
  const sessionVpConfigRef = useRef<VolumeProfileConfig>(sessionVpConfig);
  sessionVpConfigRef.current = vpPreview ?? sessionVpConfig;

  const drawingEngineRef = useRef<DrawingEngine | null>(null);
  if (!drawingEngineRef.current) {
    const engine = new DrawingEngine();
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        const savedToml = window.localStorage.getItem(drawingStorageKey);
        if (savedToml) engine.loadFromAtAnalysisToml(savedToml);
      } catch {
        // Ignore corrupt persisted drawings
      }
    }
    drawingEngineRef.current = engine;
  }
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [drawingSettingsOpen, setDrawingSettingsOpen] = useState(false);
  const [drawingVersion, setDrawingVersion] = useState(0);
  const lastHistoryDataset = useRef("");
  const previewDrawingRef = useRef<DrawingObject | null>(null);
  const selectedDrawingIdRef = useRef<string | null>(null);
  selectedDrawingIdRef.current = selectedDrawingId;
  const requestOverlayRedrawRef = useRef<(() => void) | null>(null);
  const syncCrosshairMagnetRef = useRef<(() => void) | null>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const vwapBandSeriesRef = useRef(new Map<string, ISeriesApi<"Line">>());
  const vwapFillsRef = useRef<VwapFill[]>([]);
  const volumeHistoryRef = useRef<readonly HistogramData<UTCTimestamp>[]>([]);
  const studyLayersRef = useRef(new Map<string, StudyArtifactLayer>());
  const studyCandleColorsRef = useRef(new Map<number, string>());
  const refreshStudyCandleColorsRef = useRef<(() => void) | null>(null);
  const studyLineSeriesRef = useRef<Map<string, ISeriesApi<"Line">>>(new Map());
  const studyPanesRef = useRef<Map<string, IPaneApi<Time>>>(new Map());
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const alertPriceLinesRef = useRef<Map<string, IPriceLine>>(new Map());
  const bracketPriceLinesRef = useRef<Map<string, IPriceLine>>(new Map());
  const latestTimesRef = useRef<UTCTimestamp[]>([]);
  const latestCandlesRef = useRef<CandlestickData<UTCTimestamp>[]>([]);
  const lastCrosshairPriceRef = useRef<number | null>(null);
  const redrawTriggerRef = useRef<() => void>(() => {});
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (chartSettingsRef.current.alerts.autoHideToasts) {
      toastTimerRef.current = window.setTimeout(() => {
        setToastMsg(null);
        toastTimerRef.current = null;
      }, 2800);
    }
  };

  const syncHistoryMeta = () => {
    const engine = drawingEngineRef.current!;
    const list = engine.list(symbol);
    const nextMeta = {
      canUndo: engine.canUndo(),
      canRedo: engine.canRedo(),
      count: list.length,
    };
    setHistoryMeta(nextMeta);
    onHistoryMetaChange?.(nextMeta);
    onDrawingsSnapshotChangeRef.current?.([...list], selectedDrawingIdRef.current);
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        window.localStorage.setItem(drawingStorageKey, engine.toAtAnalysisToml());
      } catch {
        // Ignore storage quota errors
      }
    }
    redrawTriggerRef.current();
  };

  const handleUndo = () => {
    drawingEngineRef.current!.undo();
    syncHistoryMeta();
  };

  const handleRedo = () => {
    drawingEngineRef.current!.redo();
    syncHistoryMeta();
  };

  const handleClear = () => {
    if (drawingsLockedRef.current) {
      showToast("Drawings are locked — unlock to remove");
      return;
    }
    drawingEngineRef.current!.clear(symbol);
    setSelectedDrawingId(null);
    setDrawingSettingsOpen(false);
    syncHistoryMeta();
  };

  const handleAddAlert = (explicitPrice?: number) => {
    const fallback = latestCandlesRef.current[latestCandlesRef.current.length - 1]?.close;
    const price = explicitPrice ?? lastCrosshairPriceRef.current ?? fallback;
    if (onRequestCreateAlert) {
      onRequestCreateAlert(price !== undefined && Number.isFinite(price) ? price : undefined);
      return;
    }
    if (price !== undefined && Number.isFinite(price)) {
      const decimals = getSymbolMeta(symbol).decimals;
      setLocalAlerts((prev) => [
        ...prev,
        createDefaultAlertDraft({
          symbol,
          timeframe,
          price,
          decimals,
          color: effectiveSettings.alerts.alertLineColor,
        }),
      ]);
      showToast(`Alert added on ${symbol} at ${price.toFixed(decimals)}`);
    }
  };

  const handleTakeSnapshot = () => {
    const chart = chartApiRef.current;
    if (!chart) return;
    try {
      const canvas = chart.takeScreenshot(true, false);
      const dataUrl = canvas.toDataURL("image/png");
      const safeSym = symbol.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filename = `avalon-${safeSym}-${timeframe}.png`;
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(`Snapshot saved: ${filename}`);
    } catch {
      showToast("Chart snapshot unavailable in current renderer");
    }
  };

  const openOrderflowSettingsByKey = (key: keyof OverlayVisibility) => {
    if (key === "tpo") {
      setTpoDays(tpoRef.current?.days() ?? []);
      setTpoSettingsOpen(true);
    }
    if (key === "vrvp") setVpSettingsOpen(true);
    if (key === "vwapKeyLevels") setVwapKeyLevelsSettingsOpen(true);
    if (key === "tradingSessions") setTradingSessionsSettingsOpen(true);
    if (key === "heatmap") setHeatmapSettingsOpen(true);
    if (key === "tradeBubbles") setTradeBubblesSettingsOpen(true);
    if (key === "footprint") setFootprintSettingsOpen(true);
    if (key === "deltaBubblesPro") setDeltaBubblesProSettingsOpen(true);
    if (key === "deltaProfile") setDeltaProfileSettingsOpen(true);
  };

  if (historyActionsRef) {
    historyActionsRef.current = {
      undo: handleUndo,
      redo: handleRedo,
      clear: handleClear,
      addAlert: handleAddAlert,
      takeSnapshot: handleTakeSnapshot,
      resetZoom: () => handleResetView(),
      getCurrentPrice: () =>
        latestCandlesRef.current[latestCandlesRef.current.length - 1]?.close ??
        lastCrosshairPriceRef.current ??
        undefined,
      showToast,
      selectDrawing: (id) => {
        setSelectedDrawingId(id);
        setDrawingVersion((v) => v + 1);
        redrawTriggerRef.current();
      },
      addDrawing: (kind, sym, anchors, color, label, lineStyle) => {
        if (!drawingEngineRef.current) return null;
        const created = drawingEngineRef.current.add(kind, sym, anchors, color, label);
        if (lineStyle && created.lineStyle !== lineStyle) {
          drawingEngineRef.current.update(created.id, { lineStyle });
        }
        setDrawingVersion((v) => v + 1);
        syncHistoryMeta();
        return created;
      },
      updateDrawing: (id, patch) => {
        const updated = drawingEngineRef.current!.update(id, patch);
        if (updated) {
          setDrawingVersion((v) => v + 1);
          syncHistoryMeta();
        }
      },
      deleteDrawing: (id) => {
        if (drawingsLockedRef.current) {
          showToast("Drawings are locked — unlock to remove");
          return;
        }
        if (drawingEngineRef.current!.remove(id)) {
          if (selectedDrawingIdRef.current === id) {
            setSelectedDrawingId(null);
            setDrawingSettingsOpen(false);
          }
          setDrawingVersion((v) => v + 1);
          syncHistoryMeta();
        }
      },
      openDrawingSettings: (id) => {
        setSelectedDrawingId(id);
        setDrawingSettingsOpen(true);
        redrawTriggerRef.current();
      },
      reorderDrawing: (id, targetId, position = "before") => {
        if (drawingEngineRef.current!.reorder(id, targetId, position)) {
          setDrawingVersion((v) => v + 1);
          syncHistoryMeta();
          redrawTriggerRef.current();
        }
      },
      toggleStudyHidden: (id) => toggleStudyVisibility(id),
      toggleOrderflowHidden: (key) => toggleOrderflowLayerHidden(key),
      openOrderflowSettings: openOrderflowSettingsByKey,
      toggleVolumeHidden: () => setVolumeHidden((v) => !v),
      openVolumeSettings: () => setVolumeSettingsOpen(true),
    };
  }

  useEffect(() => {
    const activeCount = alerts.filter((a) => a.status === "active").length;
    onAlertsCountChange?.(activeCount);
  }, [alerts, onAlertsCountChange]);

  useEffect(() => {
    onDrawingsSnapshotChangeRef.current?.([...drawingEngineRef.current!.list(symbol)], selectedDrawingId);
  }, [symbol, selectedDrawingId, drawingVersion]);

  useEffect(() => {
    onIndicatorHiddenStateChange?.({
      hiddenStudyIds,
      hiddenOrderflowLayers,
      volumeHidden,
    });
  }, [hiddenStudyIds, hiddenOrderflowLayers, volumeHidden, onIndicatorHiddenStateChange]);

  useEffect(() => {
    if (dataWindowActive) {
      emitDataWindowRef.current();
    }
  }, [dataWindowActive, symbol, timeframe, studyOverlays, hiddenStudyIds, visibility, hiddenOrderflowLayers, showVolume, volumeHidden]);

  useEffect(() => {
    syncHistoryMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  useEffect(() => {
    redrawTriggerRef.current();
  }, [visibility, hiddenOrderflowLayers, drawingsHidden, drawingsLocked, vpPreview, sessionVpConfig, vwapKeyLevelsConfig, tradingSessionsConfig, tpoSettings, tpoMerges]);

  // Sync volume histogram visibility with Status line Volume checkbox
  useEffect(() => {
    setLocalShowVolume(effectiveSettings.statusLine.volume);
    onShowVolumeChange?.(effectiveSettings.statusLine.volume);
    if (effectiveSettings.statusLine.volume) {
      setVolumeHidden(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveSettings.statusLine.volume]);

  // Apply all live ChartSettings (Symbol, Canvas, Scales, Date format) to Lightweight Charts
  useEffect(() => {
    const chart = chartApiRef.current;
    const cs = candleSeriesRef.current;
    if (!chart || !cs) return;

    const cfg = effectiveSettings;
    const symMetaLocal = getSymbolMeta(symbol);
    const digits = getPrecisionDigits(cfg, symMetaLocal.decimals);
    const targetMode = effectiveLogScale
      ? PriceScaleMode.Logarithmic
      : priceScaleMode === PriceScaleMode.Logarithmic
        ? PriceScaleMode.Normal
        : priceScaleMode;

    const topMargin = Math.max(0, Math.min(0.45, cfg.canvas.marginTopPct / 100));
    const bottomMargin = Math.max(0, Math.min(0.45, cfg.canvas.marginBottomPct / 100));
    const isLeftScale = cfg.scales.scalesPlacement === "left";

    chart.applyOptions({
      layout: {
        background:
          cfg.canvas.backgroundType === "gradient"
            ? {
                type: ColorType.VerticalGradient,
                topColor: hexToRgba(cfg.canvas.backgroundColor, cfg.canvas.backgroundOpacity),
                bottomColor: hexToRgba(cfg.canvas.backgroundColorBottom, cfg.canvas.backgroundOpacityBottom),
              }
            : {
                type: ColorType.Solid,
                color: hexToRgba(cfg.canvas.backgroundColor, cfg.canvas.backgroundOpacity),
              },
        textColor: hexToRgba(cfg.canvas.scalesTextColor, cfg.canvas.scalesTextOpacity),
        fontSize: cfg.canvas.scalesFontSize,
        attributionLogo: false,
      },
      grid: {
        vertLines: {
          visible: cfg.canvas.vertGridLines,
          color: hexToRgba(cfg.canvas.vertGridColor, cfg.canvas.vertGridOpacity),
          style: toLwcLineStyle(cfg.canvas.vertGridStyle, LineStyle.Solid),
        },
        horzLines: {
          visible: cfg.canvas.horzGridLines,
          color: hexToRgba(cfg.canvas.horzGridColor, cfg.canvas.horzGridOpacity),
          style: toLwcLineStyle(cfg.canvas.horzGridStyle, LineStyle.Solid),
        },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          visible: cursorStyleRef.current === "cross",
          labelVisible: cursorStyleRef.current !== "eraser",
          color: hexToRgba(cfg.canvas.crosshairColor, cfg.canvas.crosshairOpacity),
          style: toLwcLineStyle(cfg.canvas.crosshairStyle, LineStyle.Dashed),
          labelBackgroundColor: "#2b3040",
        },
        horzLine: {
          visible: cursorStyleRef.current === "cross",
          labelVisible: cursorStyleRef.current !== "eraser",
          color: hexToRgba(cfg.canvas.crosshairColor, cfg.canvas.crosshairOpacity),
          style: toLwcLineStyle(cfg.canvas.crosshairStyle, LineStyle.Dashed),
          labelBackgroundColor: "#2b3040",
        },
      },
      leftPriceScale: {
        visible: isLeftScale,
        borderVisible: cfg.canvas.scalesLinesVisible,
        borderColor: hexToRgba(cfg.canvas.scalesLineColor),
        minimumWidth: 82,
        autoScale,
        invertScale,
        mode: targetMode,
        scaleMargins: { top: topMargin, bottom: bottomMargin },
      },
      rightPriceScale: {
        visible: !isLeftScale,
        borderVisible: cfg.canvas.scalesLinesVisible,
        borderColor: hexToRgba(cfg.canvas.scalesLineColor),
        minimumWidth: 82,
        autoScale,
        invertScale,
        mode: targetMode,
        scaleMargins: { top: topMargin, bottom: bottomMargin },
      },
      timeScale: {
        borderVisible: cfg.canvas.scalesLinesVisible,
        borderColor: hexToRgba(cfg.canvas.scalesLineColor),
        rightOffset: cfg.canvas.marginRightBars,
        timeVisible: true,
        secondsVisible: false,
      },
      localization: {
        timeFormatter: (time: Time) => formatChartTimestamp(time, cfg),
      },
    });

    const showIntegratedCountdown =
      cfg.scales.countdownToBarClose && cfg.scales.symbolPriceLabel !== "hidden";
    const commonPriceOpts = {
      lastValueVisible: cfg.scales.symbolPriceLabel !== "hidden" && !showIntegratedCountdown,
      priceLineVisible: cfg.scales.symbolPriceLabel === "value_line",
      priceFormat: {
        type: "price" as const,
        precision: digits,
        minMove: Math.pow(10, -digits),
      },
    };
    if (
      barType === "candles" ||
      barType === "hollow_candles" ||
      barType === "volume_candles" ||
      barType === "high_low" ||
      barType === "volume_footprint" ||
      barType === "tpo" ||
      barType === "session_vp" ||
      barType === "heikin_ashi" ||
      barType === "renko" ||
      barType === "line_break" ||
      barType === "range"
    ) {
      (cs as ISeriesApi<"Candlestick">).applyOptions({
        ...commonPriceOpts,
        upColor:
          barType === "hollow_candles"
            ? "transparent"
            : cfg.symbol.bodyEnabled
              ? hexToRgba(cfg.symbol.bodyUpColor)
              : "transparent",
        downColor: cfg.symbol.bodyEnabled ? hexToRgba(cfg.symbol.bodyDownColor) : "transparent",
        borderVisible: barType === "hollow_candles" ? true : cfg.symbol.borderEnabled,
        borderUpColor: hexToRgba(cfg.symbol.borderUpColor),
        borderDownColor: hexToRgba(cfg.symbol.borderDownColor),
        wickVisible:
          barType === "high_low" || barType === "renko" || barType === "line_break"
            ? false
            : cfg.symbol.wickEnabled,
        wickUpColor: hexToRgba(cfg.symbol.wickUpColor),
        wickDownColor: hexToRgba(cfg.symbol.wickDownColor),
      });
    } else if (barType === "bars") {
      (cs as ISeriesApi<"Bar">).applyOptions({
        ...commonPriceOpts,
        upColor: hexToRgba(cfg.symbol.bodyUpColor),
        downColor: hexToRgba(cfg.symbol.bodyDownColor),
      });
    } else if (barType === "line" || barType === "line_markers" || barType === "step_line" || barType === "hlc_area" || barType === "kagi") {
      (cs as ISeriesApi<"Line">).applyOptions({ ...commonPriceOpts, color: hexToRgba(cfg.symbol.bodyUpColor) });
    } else if (barType === "area") {
      (cs as ISeriesApi<"Area">).applyOptions({ ...commonPriceOpts, lineColor: hexToRgba(cfg.symbol.bodyUpColor), topColor: hexToRgba(cfg.symbol.bodyUpColor, 0.3), bottomColor: hexToRgba(cfg.symbol.bodyUpColor, 0.02) });
    } else if (barType === "baseline") {
      (cs as ISeriesApi<"Baseline">).applyOptions({ ...commonPriceOpts, topLineColor: hexToRgba(cfg.symbol.bodyUpColor), topFillColor1: hexToRgba(cfg.symbol.bodyUpColor, 0.28), topFillColor2: hexToRgba(cfg.symbol.bodyUpColor, 0.02), bottomLineColor: hexToRgba(cfg.symbol.bodyDownColor), bottomFillColor1: hexToRgba(cfg.symbol.bodyDownColor, 0.02), bottomFillColor2: hexToRgba(cfg.symbol.bodyDownColor, 0.28) });
    } else {
      cs.applyOptions(commonPriceOpts);
    }
    requestOverlayRedrawRef.current?.();
  }, [effectiveSettings, autoScale, invertScale, priceScaleMode, effectiveLogScale, symbol, barType]);

  // Dynamic price lines for alerts, working orders, High/Low, and Bid/Ask
  useEffect(() => {
    const cs = candleSeriesRef.current;
    if (!cs) return;

    for (const line of priceLinesRef.current) {
      try {
        cs.removePriceLine(line);
      } catch {
        // Ignore stale price line
      }
    }
    priceLinesRef.current = [];
    alertPriceLinesRef.current.clear();
    bracketPriceLinesRef.current.clear();

    const cfg = effectiveSettings;
    const candles = latestCandlesRef.current;
    const lastBar = candles[candles.length - 1];
    const added: IPriceLine[] = [];

    if (cfg.alerts.alertLines) {
      for (const al of alerts) {
        if (al.symbol !== symbol) continue;
        const alertPrice = getAlertPrimaryPrice(al);
        if (alertPrice === null) continue;
        const lineColor =
          al.status === "active"
            ? hexToRgba(al.color || cfg.alerts.alertLineColor)
            : "#6b7280";
        const drag = alertDragRef.current;
        const line = cs.createPriceLine({
          price: drag?.id === al.id && drag.price !== null ? drag.price : alertPrice,
          color: lineColor,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "",
        });
        alertPriceLinesRef.current.set(al.id, line);
        added.push(line);
      }
    }

    if (cfg.trading.positionsAndOrders) {
      {
        const bDrag = bracketDragRef.current;
        const eDrag = entryDragRef.current;

        // 1) Draft Limit Order (when user is on the Limit tab staging an order outside replay)
        if (!replayOpen && draftLimitOrder && draftLimitOrder.symbol === symbol && draftLimitOrder.price > 0) {
          const draftPx =
            eDrag?.kind === "draft" && eDrag.price !== null ? eDrag.price : draftLimitOrder.price;
          const draftColor = draftLimitOrder.side === "buy" ? "#38bdf8" : "#fb7185";
          const draftLine = cs.createPriceLine({
            price: draftPx,
            color: draftColor,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: "",
          });
          bracketPriceLinesRef.current.set("draft:entry", draftLine);
          added.push(draftLine);

          if (typeof draftLimitOrder.takeProfit === "number" && draftLimitOrder.takeProfit > 0) {
            const tpPx =
              bDrag?.isDraft && bDrag.leg === "tp" && bDrag.price !== null
                ? bDrag.price
                : draftLimitOrder.takeProfit;
            const tpLine = cs.createPriceLine({
              price: tpPx,
              color: "rgba(8, 153, 129, 0.58)",
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: true,
              title: "",
            });
            bracketPriceLinesRef.current.set("draft:tp", tpLine);
            added.push(tpLine);
          }
          if (typeof draftLimitOrder.stopLoss === "number" && draftLimitOrder.stopLoss > 0) {
            const slPx =
              bDrag?.isDraft && bDrag.leg === "sl" && bDrag.price !== null
                ? bDrag.price
                : draftLimitOrder.stopLoss;
            const slLine = cs.createPriceLine({
              price: slPx,
              color: "rgba(242, 54, 69, 0.58)",
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: true,
              title: "",
            });
            bracketPriceLinesRef.current.set("draft:sl", slLine);
            added.push(slLine);
          }
        }

        // 2) Live Open Positions & Confirmed Working Limit Orders
        for (const target of liveBracketTargets) {
          if (target.symbol !== symbol) continue;
          const isLong = target.side === "buy";
          const isPosition = target.kind === "position";
          const entryKey = `${target.key}:entry`;
          const entryPx =
            eDrag?.kind === "order" && eDrag.badgeKey === entryKey && eDrag.price !== null
              ? eDrag.price
              : target.entryPrice;

          const entryLine = cs.createPriceLine({
            price: entryPx,
            color: isLong ? "#089981" : "#f23645",
            lineWidth: 1,
            lineStyle: isPosition ? LineStyle.Solid : LineStyle.Dashed,
            axisLabelVisible: true,
            title: "",
          });
          bracketPriceLinesRef.current.set(entryKey, entryLine);
          added.push(entryLine);

          if (typeof target.takeProfit === "number" && Number.isFinite(target.takeProfit) && target.takeProfit > 0) {
            const tpPrice =
              bDrag && !bDrag.isDraft && bDrag.targetKey === target.key && bDrag.leg === "tp" && bDrag.price !== null
                ? bDrag.price
                : target.takeProfit;
            const tpLine = cs.createPriceLine({
              price: tpPrice,
              color: isPosition ? "#089981" : "rgba(8, 153, 129, 0.58)",
              lineWidth: 1,
              lineStyle: isPosition ? LineStyle.Dashed : LineStyle.Dotted,
              axisLabelVisible: true,
              title: "",
            });
            bracketPriceLinesRef.current.set(`${target.key}:tp`, tpLine);
            added.push(tpLine);
          }
          if (typeof target.stopLoss === "number" && Number.isFinite(target.stopLoss) && target.stopLoss > 0) {
            const slPrice =
              bDrag && !bDrag.isDraft && bDrag.targetKey === target.key && bDrag.leg === "sl" && bDrag.price !== null
                ? bDrag.price
                : target.stopLoss;
            const slLine = cs.createPriceLine({
              price: slPrice,
              color: isPosition ? "#f23645" : "rgba(242, 54, 69, 0.58)",
              lineWidth: 1,
              lineStyle: isPosition ? LineStyle.Dashed : LineStyle.Dotted,
              axisLabelVisible: true,
              title: "",
            });
            bracketPriceLinesRef.current.set(`${target.key}:sl`, slLine);
            added.push(slLine);
          }
        }
      }
    }

    if (cfg.scales.highAndLow !== "hidden" && candles.length > 0) {
      let hi = -Infinity;
      let lo = Infinity;
      for (const c of candles) {
        if (c.high > hi) hi = c.high;
        if (c.low < lo) lo = c.low;
      }
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const showLine = cfg.scales.highAndLow === "value_line";
        added.push(
          cs.createPriceLine({
            price: hi,
            color: "#26a69a",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            lineVisible: showLine,
            axisLabelVisible: true,
            title: "High",
          }),
          cs.createPriceLine({
            price: lo,
            color: "#ef5350",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            lineVisible: showLine,
            axisLabelVisible: true,
            title: "Low",
          }),
        );
      }
    }

    if (cfg.scales.bidAndAsk !== "hidden" && lastBar) {
      const tickFloat = Number(tickSizeE9) / 1e9 || 0.25;
      const showLine = cfg.scales.bidAndAsk === "lines_and_labels";
      added.push(
        cs.createPriceLine({
          price: lastBar.close - tickFloat,
          color: hexToRgba(cfg.scales.bidColor),
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          lineVisible: showLine,
          axisLabelVisible: true,
          title: "Bid",
        }),
        cs.createPriceLine({
          price: lastBar.close + tickFloat,
          color: hexToRgba(cfg.scales.askColor),
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          lineVisible: showLine,
          axisLabelVisible: true,
          title: "Ask",
        }),
      );
    }

    priceLinesRef.current = added;
    syncAlertBadgePositionsRef.current();
  }, [effectiveSettings, alerts, activeOrders, liveBracketTargets, draftLimitOrder, replayOpen, symbol, tickSizeE9]);

  // Countdown to bar close clock (rendered inside price-scale badge via primitive, zero React re-renders)
  useEffect(() => {
    if (!effectiveSettings.scales.countdownToBarClose) {
      countdownTextRef.current = "";
      requestOverlayRedrawRef.current?.();
      return;
    }
    const updateClock = () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const openSec = alignTimeSecToTimeframe(nowSec, timeframe);
      const closeSec = timeframeBucketCloseSec(openSec, timeframe);
      const rem = Math.max(1, closeSec - nowSec);
      countdownTextRef.current = formatCountdownClock(rem);
      requestOverlayRedrawRef.current?.();
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, [effectiveSettings.scales.countdownToBarClose, timeframe]);

  // Chart keyboard shortcuts (⌥R reset, ⌥A alert, ⌥⇧S sell limit, ⇧T order ticket)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!keyboardActiveRef.current) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && key === "r") {
        e.preventDefault();
        setAutoScale(true);
        setInvertScale(false);
        setPriceScaleMode(PriceScaleMode.Normal);
        onLogScaleChange?.(false);
        chartApiRef.current?.timeScale().fitContent();
        showToast("Chart view reset");
      } else if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && key === "a") {
        e.preventDefault();
        handleAddAlert();
      } else if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && key === "s") {
        e.preventDefault();
        const fallback = latestCandlesRef.current[latestCandlesRef.current.length - 1]?.close;
        const price = lastCrosshairPriceRef.current ?? fallback;
        if (price !== undefined && Number.isFinite(price)) {
          onSubmitOrderAtPrice?.("sell", "limit", price);
          showToast(`Sell 1 ${symbol} @ ${price.toFixed(getSymbolMeta(symbol).decimals)} limit submitted`);
        }
      } else if (!e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && key === "t") {
        e.preventDefault();
        onOpenOrderTicket?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, onSubmitOrderAtPrice, onOpenOrderTicket]);

  useEffect(() => {
    volumeRefreshRef.current?.();
    if (showVolume && !volumeHidden && volLegendRef.current && lastVolSampleRef.current) {
      const { vol, isUp } = lastVolSampleRef.current;
      volLegendRef.current.textContent = volumeConfig.precision === undefined ? formatCompactVolume(vol) : vol.toFixed(volumeConfig.precision);
      volLegendRef.current.style.color = hexToRgba(isUp ? volumeConfig.volume?.upColor ?? "#26a69a" : volumeConfig.volume?.downColor ?? "#ef5350");
    }
  }, [showVolume, volumeHidden, volumeConfig, volumeActive]);

  useEffect(() => {
    const chart = chartApiRef.current;
    const count = latestTimesRef.current.length;
    if (!chart || count === 0) return;
    if (rangePreset === "All") {
      chart.timeScale().fitContent();
      return;
    }
    const barSec = Math.max(60, timeframeToSeconds(timeframe));
    const presetSec: Record<string, number> = {
      "1D": 86_400,
      "5D": 5 * 86_400,
      "1M": 30 * 86_400,
      "3M": 90 * 86_400,
      "6M": 180 * 86_400,
      YTD: 270 * 86_400,
      "1Y": 365 * 86_400,
    };
    const targetSec = presetSec[rangePreset];
    const desired = targetSec ? Math.max(30, Math.round(targetSec / barSec)) : count;
    const visible = Math.min(count, desired);
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, count - visible),
      to: count + 8,
    });
  }, [rangePreset, timeframe]);

  useEffect(() => {
    const el = hostRef.current;
    const pointerSurface = pointerSurfaceRef.current;
    if (!el || !pointerSurface) return;

    const initCfg = chartSettingsRef.current;
    const initSymMeta = getSymbolMeta(symbol);
    const initDigits = getPrecisionDigits(initCfg, initSymMeta.decimals);
    const initTopMargin = Math.max(0, Math.min(0.45, initCfg.canvas.marginTopPct / 100));
    const initBottomMargin = Math.max(0, Math.min(0.45, initCfg.canvas.marginBottomPct / 100));
    const initLeftScale = initCfg.scales.scalesPlacement === "left";

    const chart = createChart(el, {
      layout: {
        background:
          initCfg.canvas.backgroundType === "gradient"
            ? {
                type: ColorType.VerticalGradient,
                topColor: hexToRgba(initCfg.canvas.backgroundColor, initCfg.canvas.backgroundOpacity),
                bottomColor: hexToRgba(initCfg.canvas.backgroundColorBottom, initCfg.canvas.backgroundOpacityBottom),
              }
            : { type: ColorType.Solid, color: hexToRgba(initCfg.canvas.backgroundColor, initCfg.canvas.backgroundOpacity) },
        textColor: hexToRgba(initCfg.canvas.scalesTextColor, initCfg.canvas.scalesTextOpacity),
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Inter", "SF Pro Text", "Segoe UI", sans-serif',
        fontSize: initCfg.canvas.scalesFontSize,
        attributionLogo: false,
        panes: {
          enableResize: true,
          separatorColor: "#2a2e39",
          separatorHoverColor: "rgba(41, 98, 255, 0.35)",
        },
      },
      grid: {
        vertLines: {
          visible: initCfg.canvas.vertGridLines,
          color: hexToRgba(initCfg.canvas.vertGridColor, initCfg.canvas.vertGridOpacity),
          style: toLwcLineStyle(initCfg.canvas.vertGridStyle, LineStyle.Solid),
        },
        horzLines: {
          visible: initCfg.canvas.horzGridLines,
          color: hexToRgba(initCfg.canvas.horzGridColor, initCfg.canvas.horzGridOpacity),
          style: toLwcLineStyle(initCfg.canvas.horzGridStyle, LineStyle.Solid),
        },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: hexToRgba(initCfg.canvas.crosshairColor, initCfg.canvas.crosshairOpacity),
          style: toLwcLineStyle(initCfg.canvas.crosshairStyle, LineStyle.Dashed),
          labelBackgroundColor: "#2b3040",
        },
        horzLine: {
          color: hexToRgba(initCfg.canvas.crosshairColor, initCfg.canvas.crosshairOpacity),
          style: toLwcLineStyle(initCfg.canvas.crosshairStyle, LineStyle.Dashed),
          labelBackgroundColor: "#2b3040",
        },
      },
      leftPriceScale: {
        visible: initLeftScale,
        borderVisible: initCfg.canvas.scalesLinesVisible,
        borderColor: hexToRgba(initCfg.canvas.scalesLineColor),
        minimumWidth: 82,
        scaleMargins: { top: initTopMargin, bottom: initBottomMargin },
      },
      rightPriceScale: {
        visible: !initLeftScale,
        borderVisible: initCfg.canvas.scalesLinesVisible,
        borderColor: hexToRgba(initCfg.canvas.scalesLineColor),
        minimumWidth: 82,
        scaleMargins: { top: initTopMargin, bottom: initBottomMargin },
      },
      timeScale: {
        borderVisible: initCfg.canvas.scalesLinesVisible,
        borderColor: hexToRgba(initCfg.canvas.scalesLineColor),
        timeVisible: true,
        secondsVisible: false,
        rightOffset: initCfg.canvas.marginRightBars,
      },
      localization: {
        timeFormatter: (time: Time) => formatChartTimestamp(time, chartSettingsRef.current),
      },
      width: Math.max(300, el.clientWidth),
      height: Math.max(200, el.clientHeight),
    });

    const initIntegratedCountdown =
      initCfg.scales.countdownToBarClose && initCfg.scales.symbolPriceLabel !== "hidden";
    const commonInitOpts = {
      lastValueVisible: initCfg.scales.symbolPriceLabel !== "hidden" && !initIntegratedCountdown,
      priceLineVisible: initCfg.scales.symbolPriceLabel === "value_line",
      priceFormat: {
        type: "price" as const,
        precision: initDigits,
        minMove: Math.pow(10, -initDigits),
      },
    };
    const isHollow = barType === "hollow_candles";
    const isPnf = barType === "point_and_figure";
    const hideWicks = barType === "high_low" || barType === "renko" || barType === "line_break";

    let candleSeries: ISeriesApi<SeriesType>;
    if (barType === "bars") {
      candleSeries = chart.addSeries(BarSeries, {
        ...commonInitOpts,
        upColor: hexToRgba(initCfg.symbol.bodyUpColor),
        downColor: hexToRgba(initCfg.symbol.bodyDownColor),
        openVisible: true,
        thinBars: false,
      });
    } else if (barType === "line" || barType === "line_markers" || barType === "step_line" || barType === "hlc_area" || barType === "kagi") {
      candleSeries = chart.addSeries(LineSeries, {
        ...commonInitOpts,
        color: hexToRgba(initCfg.symbol.bodyUpColor),
        lineWidth: 2,
        lineType:
          barType === "step_line" || barType === "kagi" ? LineType.WithSteps : LineType.Simple,
        pointMarkersVisible: barType === "line_markers",
        pointMarkersRadius: 3,
      });
    } else if (barType === "area") {
      candleSeries = chart.addSeries(AreaSeries, {
        ...commonInitOpts,
        lineColor: hexToRgba(initCfg.symbol.bodyUpColor),
        topColor: hexToRgba(initCfg.symbol.bodyUpColor, 0.3),
        bottomColor: hexToRgba(initCfg.symbol.bodyUpColor, 0.02),
        lineWidth: 2,
      });
    } else if (barType === "baseline") {
      candleSeries = chart.addSeries(BaselineSeries, {
        ...commonInitOpts,
        baseValue: { type: "price", price: initSymMeta.basePrice },
        topLineColor: hexToRgba(initCfg.symbol.bodyUpColor),
        topFillColor1: hexToRgba(initCfg.symbol.bodyUpColor, 0.28),
        topFillColor2: hexToRgba(initCfg.symbol.bodyUpColor, 0.02),
        bottomLineColor: hexToRgba(initCfg.symbol.bodyDownColor),
        bottomFillColor1: hexToRgba(initCfg.symbol.bodyDownColor, 0.02),
        bottomFillColor2: hexToRgba(initCfg.symbol.bodyDownColor, 0.28),
        lineWidth: 2,
      });
    } else if (barType === "columns") {
      candleSeries = chart.addSeries(HistogramSeries, {
        ...commonInitOpts,
        priceScaleId: "right",
      });
    } else {
      candleSeries = chart.addSeries(CandlestickSeries, {
        ...commonInitOpts,
        upColor: isPnf || isHollow ? "transparent" : initCfg.symbol.bodyEnabled ? hexToRgba(initCfg.symbol.bodyUpColor) : "transparent",
        downColor: isPnf ? "transparent" : initCfg.symbol.bodyEnabled ? hexToRgba(initCfg.symbol.bodyDownColor) : "transparent",
        borderVisible: isPnf ? false : isHollow ? true : initCfg.symbol.borderEnabled,
        borderUpColor: hexToRgba(initCfg.symbol.borderUpColor),
        borderDownColor: hexToRgba(initCfg.symbol.borderDownColor),
        wickVisible: isPnf || hideWicks ? false : initCfg.symbol.wickEnabled,
        wickUpColor: hexToRgba(initCfg.symbol.wickUpColor),
        wickDownColor: hexToRgba(initCfg.symbol.wickDownColor),
      });
    }
    candleSeriesRef.current = candleSeries;

    const volumeSeries: ISeriesApi<"Histogram"> = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      visible: volumeActiveRef.current,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.85, bottom: 0 },
    });
    volumeSeriesRef.current = volumeSeries;
    const volumeAverage = chart.addSeries(LineSeries, {
      priceScaleId: "volume", priceFormat: { type: "volume" }, visible: false,
      priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
    });

    chartApiRef.current = chart;
    const seeded = dataSource === "paper_sim"
      ? seedInitialCandles(symbol, timeframe)
      : { candles: [], volumes: [], buyVolumes: [], sellVolumes: [] };
    let activeCandles: CandlestickData<UTCTimestamp>[] = [...seeded.candles];
    let activeVolumes: HistogramData<UTCTimestamp>[] = [...seeded.volumes];
    let activeBuyVolumes: number[] = [...seeded.buyVolumes];
    let activeSellVolumes: number[] = [...seeded.sellVolumes];
    let fullCandles: CandlestickData<UTCTimestamp>[] = [...seeded.candles];
    let fullVolumes: HistogramData<UTCTimestamp>[] = [...seeded.volumes];
    let fullBuyVolumes: number[] = [...seeded.buyVolumes];
    let fullSellVolumes: number[] = [...seeded.sellVolumes];

    const getSourceLabel = () => {
      if (dataSource === "vest_ws") {
        return historyStitch ? "Vest + Coinbase" : "Vest Markets";
      }
      if (dataSource === "coinbase_ws") return "Coinbase";
      if (dataSource === "kraken_ws_v2") return "Kraken";
      return "Paper Sim";
    };

    const fullHistory = (): HistoricalOhlcBar[] => fullCandles.map((c, idx) => ({
      time: Number(c.time),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: fullVolumes[idx]?.value ?? 0,
    }));

    const notifyReplayDataset = (startingReplay = false) => {
      const notify = onReplayDatasetChangeRef.current;
      if (notify) notify(fullHistory(), getSourceLabel(), startingReplay);
    };

    const volumeColor = (bar: CandlestickData<UTCTimestamp>, previous?: CandlestickData<UTCTimestamp>) => {
      const cfg = volumeConfigRef.current.volume ?? DEFAULT_VOLUME;
      const growing = bar.close >= (cfg.previousClose ? previous?.close ?? bar.open : bar.open);
      return hexWithOpacity(growing ? cfg.upColor : cfg.downColor, growing ? cfg.upOpacity : cfg.downOpacity);
    };
    const refreshVolume = () => {
      const cfg = volumeConfigRef.current;
      const style = cfg.volume ?? DEFAULT_VOLUME;
      const priceFormat = cfg.precision === undefined ? { type: "volume" as const }
        : { type: "price" as const, precision: cfg.precision, minMove: 10 ** -cfg.precision };
      volumeSeries.applyOptions({ visible: volumeActiveRef.current && style.showBars, lastValueVisible: cfg.showPriceLabel,
        priceLineVisible: cfg.showPriceLine, priceFormat });
      volumeSeries.setData(activeVolumes.map((vol, i) => ({ ...vol, color: volumeColor(activeCandles[i], activeCandles[i - 1]) })));
      volumeAverage.applyOptions({
        visible: volumeActiveRef.current && style.showAverage,
        color: hexWithOpacity(cfg.color, cfg.opacity), lineWidth: cfg.lineWidth,
        lineStyle: cfg.lineStyle === "dashed" ? LineStyle.Dashed : cfg.lineStyle === "dotted" ? LineStyle.Dotted : LineStyle.Solid,
      });
      let sum = 0;
      volumeAverage.setData(style.showAverage ? activeVolumes.flatMap((bar, i) => {
        sum += bar.value - (activeVolumes[i - cfg.period]?.value ?? 0);
        return i + 1 >= cfg.period ? [{ time: bar.time, value: sum / cfg.period }] : [];
      }) : []);
    };
    volumeRefreshRef.current = refreshVolume;

    const symMeta = getSymbolMeta(symbol);
    const formatOhlc = (c: CandlestickData<UTCTimestamp>, vol?: number) => {
      const cfg = chartSettingsRef.current;
      const digits = getPrecisionDigits(cfg, symMeta.decimals);
      const f = (n: number) =>
        n.toLocaleString("en-US", {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        });
      const segments: string[] = [];
      if (cfg.statusLine.chartValues) {
        segments.push(`O ${f(c.open)}  H ${f(c.high)}  L ${f(c.low)}  C ${f(c.close)}`);
      }
      if (cfg.statusLine.barChangeValues) {
        const diff = c.close - c.open;
        const pct = c.open !== 0 ? (diff / c.open) * 100 : 0;
        const sign = diff >= 0 ? "+" : "";
        segments.push(`${sign}${f(diff)} (${sign}${pct.toFixed(2)}%)`);
      }
      void vol;
      return segments.join("   ");
    };

    const updateVolLegend = (bar?: CandlestickData<UTCTimestamp>, vol?: number) => {
      if (typeof vol === "number" && Number.isFinite(vol)) {
        const cfg = volumeConfigRef.current;
        let prior = -1;
        if (bar && cfg.volume?.previousClose) {
          let low = 0;
          let high = activeCandles.length;
          while (low < high) {
            const middle = (low + high) >>> 1;
            if (activeCandles[middle].time < bar.time) low = middle + 1;
            else high = middle;
          }
          prior = low;
        }
        const reference = cfg.volume?.previousClose && prior > 0 ? activeCandles[prior - 1].close : bar?.open;
        const isUp = !bar || bar.close >= (reference ?? bar.open);
        lastVolSampleRef.current = { vol, isUp };
        if (volLegendRef.current) {
          volLegendRef.current.textContent = cfg.precision === undefined ? formatCompactVolume(vol) : vol.toFixed(cfg.precision);
          volLegendRef.current.style.color = hexToRgba(isUp ? cfg.volume?.upColor ?? "#26a69a" : cfg.volume?.downColor ?? "#ef5350");
        }
      } else if (volLegendRef.current) {
        volLegendRef.current.textContent = "—";
      }
    };

    const publishSeriesSnapshot = (incrementalLastBar = false) => {
      latestCandlesRef.current = activeCandles;
      volumeHistoryRef.current = activeVolumes;
      const lastIdx = activeCandles.length - 1;
      const lastBar = lastIdx >= 0 ? activeCandles[lastIdx] : undefined;
      const lastVol = lastIdx >= 0 ? activeVolumes[lastIdx]?.value : undefined;
      if (lastBar && ohlcRef.current) {
        ohlcRef.current.textContent = formatOhlc(lastBar, lastVol);
      }
      updateVolLegend(lastBar, lastVol);

      const needFootprintSeed =
        Boolean(visibilityRef.current.footprint) ||
        barType === "volume_footprint" ||
        Boolean(visibilityRef.current.deltaBubblesPro) ||
        Boolean(visibilityRef.current.cvdPane);

      if (incrementalLastBar && lastBar && latestTimesRef.current.length > 0) {
        const times = latestTimesRef.current;
        const snap = seriesSnapshotRef?.current;
        const sameLast = times[times.length - 1] === lastBar.time;
        if (sameLast && snap && snap.closes.length === activeCandles.length) {
          const i = snap.closes.length - 1;
          snap.times[i] = lastBar.time;
          if (snap.opens) snap.opens[i] = lastBar.open;
          if (snap.highs) snap.highs[i] = lastBar.high;
          if (snap.lows) snap.lows[i] = lastBar.low;
          snap.closes[i] = lastBar.close;
          snap.volumes[i] = lastVol ?? 0;
          snap.buyVolumes[i] = activeBuyVolumes[lastIdx] ?? 0;
          snap.sellVolumes[i] = activeSellVolumes[lastIdx] ?? 0;
        } else if (!sameLast && snap && snap.closes.length + 1 === activeCandles.length) {
          times.push(lastBar.time);
          snap.times = times;
          snap.opens?.push(lastBar.open);
          snap.highs?.push(lastBar.high);
          snap.lows?.push(lastBar.low);
          snap.closes.push(lastBar.close);
          snap.volumes.push(lastVol ?? 0);
          snap.buyVolumes.push(activeBuyVolumes[lastIdx] ?? 0);
          snap.sellVolumes.push(activeSellVolumes[lastIdx] ?? 0);
        } else {
          // Length diverged (e.g. hysteresis trim): rebuild once
          const rebuiltTimes = activeCandles.map((c) => c.time);
          latestTimesRef.current = rebuiltTimes;
          if (seriesSnapshotRef) {
            seriesSnapshotRef.current = {
              times: rebuiltTimes,
              opens: activeCandles.map((c) => c.open),
              highs: activeCandles.map((c) => c.high),
              lows: activeCandles.map((c) => c.low),
              closes: activeCandles.map((c) => c.close),
              volumes: activeVolumes.map((v) => v.value),
              buyVolumes: [...activeBuyVolumes],
              sellVolumes: [...activeSellVolumes],
            };
          }
        }
        if (needFootprintSeed && footprintsRef.current) {
          footprintsRef.current.seedFromCandles([
            {
              time: lastBar.time,
              open: lastBar.open,
              high: lastBar.high,
              low: lastBar.low,
              close: lastBar.close,
              volume: lastVol ?? 0,
              buyVolume: activeBuyVolumes[lastIdx],
              sellVolume: activeSellVolumes[lastIdx],
            },
          ]);
        }
        return;
      }

      const times = activeCandles.map((c) => c.time);
      latestTimesRef.current = times;
      if (seriesSnapshotRef) {
        seriesSnapshotRef.current = {
          times,
          opens: activeCandles.map((c) => c.open),
          highs: activeCandles.map((c) => c.high),
          lows: activeCandles.map((c) => c.low),
          closes: activeCandles.map((c) => c.close),
          volumes: activeVolumes.map((v) => v.value),
          buyVolumes: [...activeBuyVolumes],
          sellVolumes: [...activeSellVolumes],
        };
      }
      if (needFootprintSeed && footprintsRef.current && activeCandles.length > 0) {
        footprintsRef.current.seedFromCandles(
          activeCandles.map((c, idx) => ({
            time: c.time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: activeVolumes[idx]?.value ?? 0,
            buyVolume: activeBuyVolumes[idx],
            sellVolume: activeSellVolumes[idx],
          })),
        );
      }
    };
    let activePnfColumns: PointAndFigureColumn[] = [];
    const withStudyColor = (bar: CandlestickData<UTCTimestamp>) => {
      const color = studyCandleColorsRef.current.get(Number(bar.time));
      return color ? { ...bar, color, borderColor: color, wickColor: color } : bar;
    };
    const studyTint = (bars: readonly CandlestickData<UTCTimestamp>[]) =>
      studyCandleColorsRef.current.size ? bars.map(withStudyColor) : [...bars];
    const applyMainSeriesData = (
      bars: readonly CandlestickData<UTCTimestamp>[],
      vols: readonly HistogramData<UTCTimestamp>[],
    ) => {
      const cfg = chartSettingsRef.current;
      if (barType === "line" || barType === "line_markers" || barType === "step_line" || barType === "hlc_area" || barType === "area") {
        (candleSeries as ISeriesApi<"Line">).setData(
          bars.map((b) => ({ time: b.time, value: b.close })),
        );
      } else if (barType === "baseline") {
        const mid =
          bars.length > 0
            ? (Math.max(...bars.map((b) => b.high)) + Math.min(...bars.map((b) => b.low))) / 2
            : symMeta.basePrice;
        (candleSeries as ISeriesApi<"Baseline">).applyOptions({
          baseValue: { type: "price", price: mid },
        });
        (candleSeries as ISeriesApi<"Baseline">).setData(
          bars.map((b) => ({ time: b.time, value: b.close })),
        );
      } else if (barType === "columns") {
        (candleSeries as ISeriesApi<"Histogram">).setData(
          bars.map((b) => ({
            time: b.time,
            value: b.close,
            color: hexToRgba(b.close >= b.open ? cfg.symbol.bodyUpColor : cfg.symbol.bodyDownColor),
          })),
        );
      } else if (barType === "kagi") {
        const kagiPts = transformKagi(bars);
        (candleSeries as ISeriesApi<"Line">).setData(
          kagiPts.map((pt) => ({
            time: pt.time,
            value: pt.value,
            color: pt.yang ? "#089981" : "#f23645",
          })),
        );
      } else if (barType === "bars") {
        (candleSeries as ISeriesApi<"Bar">).setData(studyTint(bars));
      } else if (barType === "heikin_ashi") {
        (candleSeries as ISeriesApi<"Candlestick">).setData(studyTint(transformHeikinAshi(bars)));
      } else if (barType === "renko") {
        (candleSeries as ISeriesApi<"Candlestick">).setData(studyTint(transformRenko(bars)));
      } else if (barType === "line_break") {
        (candleSeries as ISeriesApi<"Candlestick">).setData(studyTint(transformLineBreak(bars)));
      } else if (barType === "range") {
        (candleSeries as ISeriesApi<"Candlestick">).setData(studyTint(transformRangeBars(bars)));
      } else if (barType === "high_low") {
        (candleSeries as ISeriesApi<"Candlestick">).setData(studyTint(transformHighLow(bars)));
      } else if (barType === "volume_candles") {
        (candleSeries as ISeriesApi<"Candlestick">).setData(
          studyTint(buildVolumeWeightedCandles(bars, vols, cfg.symbol.bodyUpColor, cfg.symbol.bodyDownColor)),
        );
      } else if (barType === "point_and_figure") {
        activePnfColumns = transformPointAndFigure(bars);
        (candleSeries as ISeriesApi<"Candlestick">).setData(
          activePnfColumns.map((col) => ({
            time: col.time,
            open: col.open,
            high: col.high,
            low: col.low,
            close: col.close,
          })),
        );
      } else {
        (candleSeries as ISeriesApi<"Candlestick">).setData(studyTint(bars));
      }
    };

    refreshStudyCandleColorsRef.current = () => applyMainSeriesData(activeCandles, activeVolumes);
    applyMainSeriesData(activeCandles, activeVolumes);
    refreshVolume();
    publishSeriesSnapshot();
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, activeCandles.length - 150),
      to: activeCandles.length + 24,
    });

    const overlay = new WebGl2OrderflowOverlay();
    setRendererLabel(overlay.isWebGl2() ? "WebGL2" : "Canvas2D");

    const tickFloat = Number(tickSizeE9) / 1e9;
    let activeBarTimeSec = Number(activeCandles[activeCandles.length - 1]?.time ?? 0);
    const footprints = new TradeFootprints(tickSizeE9, timeframe);
    footprintsRef.current = footprints;
    let vpSummary: VolumeProfileSummary | null = null;
    let vpBins: VolumeProfileBin[] = [];
    const tpo = new SessionTpo(tickFloat);
    tpoRef.current = tpo;
    if (dataSource === "paper_sim") {
      for (const bar of seedInitialCandles(symbol, "30m", 1500).candles) {
        tpo.add(Number(bar.time), bar.low, bar.high);
      }
    }

    let pendingBar: CandlestickData<UTCTimestamp> | null = null;
    let liveBucketSec = -1;
    let liveBucketBar: CandlestickData<UTCTimestamp> | null = null;
    let liveBucketBaseVol = 0;
    let liveBucketBaseBuyVol = 0;
    const liveBucketSubVols = new Map<number, { total: number; buy: number }>();
    let pendingVol: HistogramData<UTCTimestamp> | null = null;
    let pendingBuyVol = 0;
    let pendingSellVol = 0;
    let pendingPrimitiveDirty = true;
    let draftAnchors: AnchorPoint[] = [];
    let draftSettings: Partial<DrawingObject> | null = null;
    let hoverAnchor: AnchorPoint | null = null;
    let isFreehandDrawing = false;
    let lastFreehandPx: { x: number; y: number } | null = null;
    let rulerStart: AnchorPoint | null = null;
    let rulerEnd: AnchorPoint | null = null;
    let rulerPinned = false;
    let rulerDragOrigin: { x: number; y: number } | null = null;
    let zoomBox: { x1: number; y1: number; x2: number; y2: number } | null = null;
    let drawingCrosshairPx: { x: number; y: number } | null = null;
    let lastCrosshairHover: {
      rawY: number;
      time: UTCTimestamp;
      bar: CandlestickData<UTCTimestamp> | LineData<UTCTimestamp>;
    } | null = null;
    let lastDrawingPointerClient: {
      clientX: number;
      clientY: number;
      shiftKey: boolean;
    } | null = null;
    let rafId = 0;
    let lastLiveTickBucketSec = -1;
    let lastRealTradeMs = 0;
    let lastWsPriceMs = 0;
    let liveBucketTotalVol = 0;
    let liveBucketTotalBuyVol = 0;
    let lastStudyRecomputeMs = 0;
    let historicalLoaded = false;
    const backfillAbort = new AbortController();
    let previousClose: number | null | undefined = dataSource === "paper_sim" ? undefined : null;
    if (dataSource !== "paper_sim") {
      void fetchHistoricalOhlc({
        source: dataSource, symbol, timeframe: "D", limit: 3, signal: backfillAbort.signal,
      }).then((bars) => {
        if (backfillAbort.signal.aborted) return;
        const startOfDay = alignTimeSecToTimeframe(Math.floor(Date.now() / 1000), "D");
        previousClose = bars.filter((bar) => bar.time < startOfDay).at(-1)?.close ?? null;
        const current = activeCandles.at(-1);
        if (current) onLivePriceSampleRef.current?.(symbol, current.close, previousClose);
      }).catch(() => {});
    }

    let historyStitch: HistoricalOhlcStitchInfo | null = null;
    let fade: { canvas: HTMLCanvasElement; times: Set<number>; animation?: Animation } | null = null;
    const clearHistoryFade = () => {
      fade?.animation?.cancel();
      fade?.canvas.remove();
      fade = null;
    };
    const primitive = new OrderflowAndDrawingsPrimitive(overlay, {
      getOverlayData: (): OverlayRenderData => ({
        tickSizeFloat: tickFloat,
        footprints,
        vpSummary,
        vpBins,
        visibility: visibilityRef.current,
      }),
      getTpo: () => tpo,
      getVwapFills: () => vwapFillsRef.current,
      getTpoSettings: () => tpoOptionsRef.current,
      getCanvas: () => chartSettingsRef.current.canvas,
      drawHistoryFade: (w, h) => {
        if (!fade) return;
        const { canvas, times } = fade;
        const scale = chart.timeScale();
        const range = scale.getVisibleLogicalRange();
        if (!range) return;
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
        if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
        canvas.style.width = w + "px";
        canvas.style.height = h + "px";
        canvas.style.left = chart.priceScale("left").width() + "px";
        const ctx = canvas.getContext("2d");
        if (!ctx) { clearHistoryFade(); return; }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const cfg = chartSettingsRef.current.canvas;
        ctx.fillStyle = hexToRgba(cfg.backgroundColor, cfg.backgroundOpacity);
        if (cfg.backgroundType === "gradient") {
          const gradient = ctx.createLinearGradient(0, 0, 0, h);
          gradient.addColorStop(0, hexToRgba(cfg.backgroundColor, cfg.backgroundOpacity));
          gradient.addColorStop(1, hexToRgba(cfg.backgroundColorBottom, cfg.backgroundOpacityBottom));
          ctx.fillStyle = gradient;
        }
        ctx.beginPath();
        const width = Math.max(1, scale.options().barSpacing);
        for (let i = Math.max(0, Math.floor(range.from)); i <= Math.min(activeCandles.length - 1, Math.ceil(range.to)); i++) {
          const bar = candleSeries.dataByIndex(i) as CandlestickData | null;
          if (!bar || !times.has(Number(bar.time)) || !Number.isFinite(bar.high)) continue;
          const x = scale.logicalToCoordinate(i as Logical);
          const high = candleSeries.priceToCoordinate(bar.high), low = candleSeries.priceToCoordinate(bar.low);
          const open = candleSeries.priceToCoordinate(bar.open), close = candleSeries.priceToCoordinate(bar.close);
          if (x === null || high === null || low === null || open === null || close === null) continue;
          ctx.rect(x - 1, Math.min(high, low) - 1, 2, Math.abs(low - high) + 2);
          ctx.rect(x - width / 2, Math.min(open, close) - 1, width, Math.abs(close - open) + 2);
        }
        ctx.fill();
        if (!fade.animation) {
          // Let the compositor animate opacity without repainting indicators on every frame.
          const animation = canvas.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 240,
            easing: "ease-out",
            fill: "forwards",
          });
          fade.animation = animation;
          animation.onfinish = () => { if (fade?.canvas === canvas) clearHistoryFade(); };
        }
      },
      getDrawings: () => {
        const drawings = drawingEngineRef.current!.list(symbol);
        const preview = previewDrawingRef.current;
        return preview ? drawings.map(d => d.id === preview.id ? preview : d) : drawings;
      },
      getDrawingsHidden: () => drawingsHiddenRef.current,
      getDrawingsLocked: () => drawingsLockedRef.current,
      onFrameSync: () => syncAlertBadgePositionsRef.current(),
      getSelectedDrawingId: () => selectedDrawingIdRef.current,
      getTimeframe: () => timeframe,
      getDraftPreview: () => {
        const tool = activeToolRef.current;
        if (isTradePosition(tool) && hoverAnchor && draftAnchors.length) {
          const placed = positionPlacement(tool as PlacedDrawingKind, [...draftAnchors, hoverAnchor]);
          return { tool: placed.kind, anchors: placed.anchors, hover: null, settings: placed.settings ?? null };
        }
        return { tool, anchors: draftAnchors, hover: hoverAnchor, settings: draftSettings };
      },
      getRulerPreview: () => (rulerStart && rulerEnd ? { start: rulerStart, end: rulerEnd } : null),
      getZoomBox: () => zoomBox,
      getTickSizeE9: () => tickSizeE9,
      getPrecisionDigits: () => getPrecisionDigits(chartSettingsRef.current, symMeta.decimals),
      getCandles: () => activeCandles,
      getVolumes: () => activeVolumes,
      getSessionVpConfig: () => sessionVpConfigRef.current,
      getVwapKeyLevelsConfig: () => vwapKeyLevelsConfigRef.current,
      getTradingSessionsConfig: () => tradingSessionsConfigRef.current,
      getBarType: () => barType,
      getPnfColumns: () => activePnfColumns,
      getBarStepSec: () => Math.max(60, timeframeToSeconds(timeframe)),
      getCountdownText: () => countdownTextRef.current,
      getPriceScaleBadgeMeta: () => {
        const s = chartSettingsRef.current;
        return {
          showIntegratedCountdown:
            s.scales.countdownToBarClose && s.scales.symbolPriceLabel !== "hidden",
          upColor: hexToRgba(s.symbol.bodyUpColor),
          downColor: hexToRgba(s.symbol.bodyDownColor),
        };
      },
      getDrawingCrosshair: () => {
        if (!drawingCrosshairPx) return null;
        if (activeToolRef.current === "cursor" && !shiftPressedRef.current) return null;
        return {
          x: drawingCrosshairPx.x,
          y: drawingCrosshairPx.y,
          color: hexToRgba(chartSettingsRef.current.canvas.crosshairColor, chartSettingsRef.current.canvas.crosshairOpacity),
          labelBg: "#2b3040",
        };
      },
      getHistoryStitch: () => historyStitch,
      getReplayOverlay: () => ({
        markers: replayMarkersRef.current,
        position: replayPositionRef.current,
      }),
      getHeatmap: () => heatmapStoreRef.current,
      getHeatmapSettings: () => heatmapSettingsRef.current,
      getTradeBubbles: () => tradeBubblesStoreRef.current,
      getTradeBubblesSettings: () => tradeBubblesSettingsRef.current,
      getFootprintProSettings: () => footprintProSettingsRef.current,
      getDeltaBubblesProSettings: () => deltaBubblesProSettingsRef.current,
      getDeltaProfileSettings: () => deltaProfileSettingsRef.current,
      getDeribitOptionsSnapshot: () => deribitOptionsRef.current,
      getHiddenOrderflowLayers: () => hiddenOrderflowRef.current,
    });
    candleSeries.attachPrimitive(primitive);

    let wasReplaying = false;
    const showCandlesThrough = (count: number) => {
      activeCandles = fullCandles.slice(0, count);
      activeVolumes = fullVolumes.slice(0, count);
      activeBuyVolumes = fullBuyVolumes.slice(0, count);
      activeSellVolumes = fullSellVolumes.slice(0, count);
    };

    const rebuildOrderflowFromActiveCandles = () => {
      tpo.clear();
      for (const bar of activeCandles) {
        tpo.add(Number(bar.time), bar.low, bar.high);
      }
      footprints.clear();
    };
    const applyReplayCutoff = () => {
      if (fullCandles.length === 0) return;
      if (replayOpenRef.current) {
        const startingReplay = !wasReplaying;
        wasReplaying = true;
        showCandlesThrough(replayCursorIndex(fullCandles, replayCutoffTimeRef.current) + 1);
        if (startingReplay) notifyReplayDataset(true);
        const lastBar = activeCandles[activeCandles.length - 1];
        const lastVol = activeVolumes[activeVolumes.length - 1]?.value;
        if (lastBar) {
          activeBarTimeSec = Number(lastBar.time);
          if (ohlcRef.current) ohlcRef.current.textContent = formatOhlc(lastBar, lastVol);
          updateVolLegend(lastBar, lastVol);
        }
        rebuildOrderflowFromActiveCandles();
        applyMainSeriesData(activeCandles, activeVolumes);
        refreshVolume();
        publishSeriesSnapshot();
        const range = chart.timeScale().getVisibleLogicalRange();
        const cursor = activeCandles.length - 1;
        if (range && (cursor < range.from || cursor > range.to)) {
          const width = Math.max(1, range.to - range.from);
          const right = cursor + Math.min(12, width / 8);
          chart.timeScale().setVisibleLogicalRange({ from: right - width, to: right });
        }
        primitive.requestUpdate();
        onSeriesUpdatedRef.current?.();
        return;
      }

      // Exiting replay (or non-replay refresh): restore full dataset and cleanly reset live accumulators
      const exitedReplay = wasReplaying;
      wasReplaying = false;
      activeCandles = [...fullCandles];
      activeVolumes = [...fullVolumes];
      activeBuyVolumes = [...fullBuyVolumes];
      activeSellVolumes = [...fullSellVolumes];
      if (exitedReplay) {
        pendingBar = null;
        pendingVol = null;
        liveBucketSec = -1;
        liveBucketBar = null;
        liveBucketBaseVol = 0;
        liveBucketBaseBuyVol = 0;
        liveBucketTotalVol = 0;
        liveBucketTotalBuyVol = 0;
        lastLiveTickBucketSec = -1;
        lastRealTradeMs = 0;
        liveBucketSubVols.clear();
        rebuildOrderflowFromActiveCandles();
      }
      const lastBar = activeCandles[activeCandles.length - 1];
      const lastVol = activeVolumes[activeVolumes.length - 1]?.value;
      if (lastBar) {
        activeBarTimeSec = Number(lastBar.time);
        if (ohlcRef.current) ohlcRef.current.textContent = formatOhlc(lastBar, lastVol);
        updateVolLegend(lastBar, lastVol);
        if (exitedReplay) {
          onLivePriceSampleRef.current?.(symbol, lastBar.close, previousClose);
        }
      }
      applyMainSeriesData(activeCandles, activeVolumes);
      refreshVolume();
      publishSeriesSnapshot();
      if (exitedReplay) {
        chart.timeScale().scrollToRealTime();
      }
      primitive.requestUpdate();
      onSeriesUpdatedRef.current?.();

      // Catch up any bars that closed on Vest/Coinbase/Kraken while replay was active
      if (exitedReplay && dataSource !== "paper_sim") {
        void fetchHistoricalOhlc({
          source: dataSource,
          symbol,
          timeframe,
          limit: 12,
          signal: backfillAbort.signal,
        })
          .then((recentBars) => {
            if (
              !recentBars ||
              recentBars.length === 0 ||
              backfillAbort.signal.aborted ||
              replayOpenRef.current ||
              historyGenRef.current !== historyGen
            ) {
              return;
            }
            const byTime = new Map<number, { c: CandlestickData<UTCTimestamp>; v: HistogramData<UTCTimestamp>; b: number; s: number }>();
            for (let i = 0; i < fullCandles.length; i++) {
              const c = fullCandles[i];
              byTime.set(Number(c.time), {
                c,
                v: fullVolumes[i] ?? { time: c.time, value: 0, color: "rgba(130, 142, 165, 0.24)" },
                b: fullBuyVolumes[i] ?? 0,
                s: fullSellVolumes[i] ?? 0,
              });
            }
            for (const bar of recentBars) {
              const t = bar.time as UTCTimestamp;
              const buyV = bar.volume * (bar.close >= bar.open ? 0.62 : 0.38);
              byTime.set(bar.time, {
                c: { time: t, open: bar.open, high: bar.high, low: bar.low, close: bar.close },
                v: {
                  time: t,
                  value: bar.volume,
                  color: bar.close >= bar.open ? "rgba(130, 142, 165, 0.24)" : "rgba(95, 103, 122, 0.2)",
                },
                b: buyV,
                s: Math.max(0, bar.volume - buyV),
              });
            }
            const sorted = [...byTime.entries()].sort((a, b) => a[0] - b[0]);
            fullCandles = sorted.map(([, item]) => item.c);
            fullVolumes = sorted.map(([, item]) => item.v);
            fullBuyVolumes = sorted.map(([, item]) => item.b);
            fullSellVolumes = sorted.map(([, item]) => item.s);
            activeCandles = [...fullCandles];
            activeVolumes = [...fullVolumes];
            activeBuyVolumes = [...fullBuyVolumes];
            activeSellVolumes = [...fullSellVolumes];
            liveBucketSec = -1;
            liveBucketBar = null;
            lastLiveTickBucketSec = -1;
            const latest = activeCandles[activeCandles.length - 1];
            const latestVol = activeVolumes[activeVolumes.length - 1]?.value;
            if (latest) {
              activeBarTimeSec = Number(latest.time);
              if (ohlcRef.current) ohlcRef.current.textContent = formatOhlc(latest, latestVol);
              updateVolLegend(latest, latestVol);
              onLivePriceSampleRef.current?.(symbol, latest.close, previousClose);
            }
            applyMainSeriesData(activeCandles, activeVolumes);
            refreshVolume();
            publishSeriesSnapshot();
            notifyReplayDataset();
            primitive.requestUpdate();
            onSeriesUpdatedRef.current?.();
          })
          .catch(() => {
            // Live WS stream continues even if REST catch-up fails.
          });
      }
    };
    applyReplayCutoffRef.current = applyReplayCutoff;

    // Real historical OHLCV backfill when the user has explicitly opted into a live exchange feed.
    // Strictly skipped in `paper_sim` mode (SV-01 zero network calls at boot).
    const historyGen = ++historyGenRef.current;
    let loadingOlderHistory = false;
    let olderHistoryExhausted = false;
    let vestHistoryExhausted = false;
    let lastStitchedPill: string | null = null;
    if (stitchedPillRef.current) {
      stitchedPillRef.current.style.display = "none";
    }
    if (historyExhaustedPillRef.current) {
      historyExhaustedPillRef.current.style.display = "none";
    }
    let hasPagedHistory = false;
    let olderHistoryUiTimer: ReturnType<typeof setTimeout> | null = null;
    let historyAutoContinueTimer: ReturnType<typeof setTimeout> | null = null;
    let historyPrewarmTimer: ReturnType<typeof setTimeout> | null = null;
    let cachePersistTimer: ReturnType<typeof setTimeout> | null = null;
    let prewarmPagesRemaining = 2;
    let lastExhaustedPillVisible = false;
    const historyLimit = 25_000;
    const barSecStep = Math.max(60, timeframeToSeconds(timeframe));

    const scheduleCachePersist = () => {
      if (dataSource === "paper_sim" || fullCandles.length < 2) return;
      if (cachePersistTimer !== null) {
        clearTimeout(cachePersistTimer);
      }
      cachePersistTimer = setTimeout(() => {
        cachePersistTimer = null;
        if (backfillAbort.signal.aborted || historyGenRef.current !== historyGen) return;
        void writeCachedCandleHistory(dataSource, symbol, timeframe, fullHistory());
      }, 600);
    };

    const updateExhaustedHistoryPill = (range: { from: number; to: number } | null) => {
      const shouldShow = Boolean(
        olderHistoryExhausted &&
          !loadingOlderHistory &&
          range &&
          Number.isFinite(range.from) &&
          range.from <= 12,
      );
      if (shouldShow !== lastExhaustedPillVisible) {
        lastExhaustedPillVisible = shouldShow;
        if (historyExhaustedPillRef.current) {
          historyExhaustedPillRef.current.style.display = shouldShow ? "flex" : "none";
        }
      }
    };

    const updateStitchedHistoryPill = (range: { from: number; to: number } | null) => {
      let nextPill: string | null = null;
      if (historyStitch && activeCandles.length > 0 && range && Number.isFinite(range.to)) {
        const rightIdx = Math.max(0, Math.min(activeCandles.length - 1, Math.ceil(range.to)));
        const rightmostVisibleTime = Number(activeCandles[rightIdx]?.time ?? 0);
        // Only show the quiet corner pill once scrolled past the boundary divider into pure Coinbase history.
        if (rightmostVisibleTime > 0 && rightmostVisibleTime < historyStitch.boundaryTimeSec) {
          nextPill = historyStitch.fallbackLabel;
        }
      }
      if (nextPill !== lastStitchedPill) {
        lastStitchedPill = nextPill;
        const elPill = stitchedPillRef.current;
        if (elPill) {
          elPill.style.display = nextPill ? "flex" : "none";
          if (nextPill && stitchedPillLabelRef.current) {
            stitchedPillLabelRef.current.textContent = `${nextPill} history`;
          }
        }
      }
    };

    const setOlderHistoryLoadingState = (loading: boolean) => {
      loadingOlderHistory = loading;
      if (olderHistoryUiTimer !== null) {
        clearTimeout(olderHistoryUiTimer);
        olderHistoryUiTimer = null;
      }
      if (!loading) {
        setLoadingOlderHistoryUi(false);
        return;
      }
      olderHistoryUiTimer = setTimeout(() => {
        olderHistoryUiTimer = null;
        if (!backfillAbort.signal.aborted && historyGenRef.current === historyGen && loadingOlderHistory) {
          setLoadingOlderHistoryUi(true);
        }
      }, 150);
    };

    const fadeHistory = (times: number[]) => {
      if (!times.length || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      clearHistoryFade();
      if (candleSeries.seriesType() !== "Candlestick" && candleSeries.seriesType() !== "Bar") return;
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.cssText = "position:absolute;top:0;pointer-events:none";
      chart.chartElement().appendChild(canvas);
      fade = { times: new Set(times), canvas };
      primitive.requestUpdate();
    };

    const dataset = JSON.stringify([symbol, timeframe, dataSource]);
    if (lastHistoryDataset.current !== dataset) fadeHistory(activeCandles.map(bar => Number(bar.time)));
    lastHistoryDataset.current = dataset;

    const prependOlderBars = (
      olderCandles: CandlestickData<UTCTimestamp>[],
      olderVolumes: HistogramData<UTCTimestamp>[],
      olderBuy: number[],
      olderSell: number[],
    ) => {
      const visibleCount = activeCandles.length;
      const merged = prependOlderHistoryBars({
        existingCandles: fullCandles,
        existingVolumes: fullVolumes,
        existingBuyVolumes: fullBuyVolumes,
        existingSellVolumes: fullSellVolumes,
        incomingCandles: olderCandles,
        incomingVolumes: olderVolumes,
        incomingBuyVolumes: olderBuy,
        incomingSellVolumes: olderSell,
        maxBars: historyLimit,
      });
      if (merged.addedCount === 0) return 0;
      if (timeframe === "30m") {
        for (let i = 0; i < merged.addedCount; i++) {
          const bar = merged.candles[i];
          tpo.add(Number(bar.time), bar.low, bar.high);
        }
      }
      hasPagedHistory = true;
      const prevRange = chart.timeScale().getVisibleLogicalRange();
      const addedTimes = merged.candles
        .slice(0, merged.addedCount)
        .map((bar) => Number(bar.time));
      fadeHistory(addedTimes);
      fullCandles = merged.candles;
      fullVolumes = merged.volumes;
      fullBuyVolumes = merged.buyVolumes;
      fullSellVolumes = merged.sellVolumes;
      // Backfill extends the timeline while preserving the replay boundary.
      showCandlesThrough(replayOpenRef.current ? visibleCount + merged.addedCount : fullCandles.length);
      notifyReplayDataset();
      applyMainSeriesData(activeCandles, activeVolumes);
      refreshVolume();
      publishSeriesSnapshot();
      const nextRange = shiftVisibleLogicalRange(prevRange, merged.addedCount);
      if (nextRange) {
        chart.timeScale().setVisibleLogicalRange(nextRange);
      }
      onSeriesUpdatedRef.current?.();
      pendingPrimitiveDirty = true;
      scheduleFlush();
      scheduleCachePersist();
      return merged.addedCount;
    };

    const requestOlderHistoryPage = (
      range: { from: number; to: number } | null,
      options: { silent?: boolean; force?: boolean } = {},
    ) => {
      const { silent = false, force = false } = options;
      const triggerThreshold = computeHistoryTriggerThreshold(range);
      if (!force) {
        if (
          !shouldFetchOlderHistory({
            logicalRange: range,
            loading: loadingOlderHistory,
            exhausted: olderHistoryExhausted,
            activeBarCount: fullCandles.length,
            maxBars: historyLimit,
            triggerThreshold,
          })
        ) {
          return;
        }
      } else if (
        loadingOlderHistory ||
        olderHistoryExhausted ||
        fullCandles.length <= 0 ||
        fullCandles.length >= historyLimit
      ) {
        return;
      }

      const remaining = historyLimit - fullCandles.length;

      if (dataSource === "paper_sim") {
        loadingOlderHistory = true;
        const older = generateOlderSimCandles(symbol, timeframe, fullCandles[0], Math.min(500, remaining));
        const added = prependOlderBars(older.candles, older.volumes, older.buyVolumes, older.sellVolumes);
        loadingOlderHistory = false;
        if (added > 0 && !backfillAbort.signal.aborted && historyGenRef.current === historyGen) {
          const updatedRange = chart.timeScale().getVisibleLogicalRange();
          if (
            shouldFetchOlderHistory({
              logicalRange: updatedRange,
              loading: false,
              exhausted: olderHistoryExhausted,
              activeBarCount: fullCandles.length,
              maxBars: historyLimit,
              triggerThreshold: computeHistoryTriggerThreshold(updatedRange),
            })
          ) {
            if (historyAutoContinueTimer !== null) clearTimeout(historyAutoContinueTimer);
            historyAutoContinueTimer = setTimeout(() => {
              historyAutoContinueTimer = null;
              if (!backfillAbort.signal.aborted && historyGenRef.current === historyGen) {
                requestOlderHistoryPage(chart.timeScale().getVisibleLogicalRange());
              }
            }, 40);
          }
        }
        return;
      }

      if ((dataSource === "vest_ws" || dataSource === "coinbase_ws") && historicalLoaded && navigator.onLine) {
        if (silent) {
          loadingOlderHistory = true;
        } else {
          setOlderHistoryLoadingState(true);
        }
        const oldestTime = Number(fullCandles[0].time);
        let addedThisPage = 0;

        const applyOlderPage = (bars: { time: number; open: number; high: number; low: number; close: number; volume: number }[]) => {
          const oCandles = bars.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }));
          const oVolumes = bars.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.volume,
            color: c.close >= c.open ? "rgba(130, 142, 165, 0.24)" : "rgba(95, 103, 122, 0.2)",
          }));
          const oBuy = bars.map((c) => c.volume * (c.close >= c.open ? 0.62 : 0.38));
          const oSell = bars.map((c, idx) => Math.max(0, c.volume - oBuy[idx]));
          return prependOlderBars(oCandles, oVolumes, oBuy, oSell);
        };

        const fetchOlderPage = async () => {
          if (dataSource === "vest_ws") {
            if (!vestHistoryExhausted) {
              const vestBars = await fetchHistoricalOhlc({
                source: "vest_ws",
                symbol,
                timeframe,
                limit: 500,
                endTimeSec: oldestTime,
                signal: backfillAbort.signal,
              });
              if (backfillAbort.signal.aborted || historyGenRef.current !== historyGen) return;
              const addedVest = vestBars.length > 0 ? applyOlderPage(vestBars) : 0;
              if (addedVest > 0) {
                addedThisPage = addedVest;
                return;
              }
              vestHistoryExhausted = true;
              if (!canStitchCoinbaseBehindVest(symbol)) {
                olderHistoryExhausted = true;
                return;
              }
            }

            if (!canStitchCoinbaseBehindVest(symbol)) {
              olderHistoryExhausted = true;
              return;
            }

            const boundarySec = historyStitch?.boundaryTimeSec ?? oldestTime;
            const cbBars = await fetchHistoricalOhlc({
              source: "coinbase_ws",
              symbol,
              timeframe,
              limit: 300,
              endTimeSec: oldestTime,
              signal: backfillAbort.signal,
            });
            if (backfillAbort.signal.aborted || historyGenRef.current !== historyGen) return;
            const addedCb = cbBars.length > 0 ? applyOlderPage(cbBars) : 0;
            if (addedCb > 0) {
              addedThisPage = addedCb;
              if (!historyStitch) {
                historyStitch = {
                  primarySource: "vest_ws",
                  fallbackSource: "coinbase_ws",
                  primaryLabel: "Vest",
                  fallbackLabel: "Coinbase",
                  boundaryTimeSec: boundarySec,
                };
              }
              updateStitchedHistoryPill(chart.timeScale().getVisibleLogicalRange());
              primitive.requestUpdate();
            } else {
              olderHistoryExhausted = true;
            }
            return;
          }

          const bars = await fetchHistoricalOhlc({
            source: "coinbase_ws",
            symbol,
            timeframe,
            limit: 300,
            endTimeSec: oldestTime,
            signal: backfillAbort.signal,
          });
          if (backfillAbort.signal.aborted || historyGenRef.current !== historyGen) return;
          if (!bars || bars.length === 0) {
            olderHistoryExhausted = true;
            return;
          }
          const added = applyOlderPage(bars);
          addedThisPage = added;
          if (added === 0) olderHistoryExhausted = true;
        };

        void fetchOlderPage()
          .catch(() => {
            // Ignore transient scroll-back network errors
          })
          .finally(() => {
            if (historyGenRef.current !== historyGen || backfillAbort.signal.aborted) return;
            setOlderHistoryLoadingState(false);
            const currentRange = chart.timeScale().getVisibleLogicalRange();
            updateExhaustedHistoryPill(currentRange);

            if (addedThisPage > 0 && !olderHistoryExhausted) {
              // Auto-fill loop: if the user's viewport is still inside the lookahead
              // zone (e.g. fast scroll or zoomed out), chain the next page cleanly.
              const needsMoreForViewport = shouldFetchOlderHistory({
                logicalRange: currentRange,
                loading: false,
                exhausted: olderHistoryExhausted,
                activeBarCount: fullCandles.length,
                maxBars: historyLimit,
                triggerThreshold: computeHistoryTriggerThreshold(currentRange),
              });
              if (needsMoreForViewport) {
                if (historyAutoContinueTimer !== null) clearTimeout(historyAutoContinueTimer);
                historyAutoContinueTimer = setTimeout(() => {
                  historyAutoContinueTimer = null;
                  if (!backfillAbort.signal.aborted && historyGenRef.current === historyGen) {
                    requestOlderHistoryPage(chart.timeScale().getVisibleLogicalRange());
                  }
                }, 180);
              } else if (silent && prewarmPagesRemaining > 0 && fullCandles.length < 3_000) {
                prewarmPagesRemaining -= 1;
                if (historyPrewarmTimer !== null) clearTimeout(historyPrewarmTimer);
                historyPrewarmTimer = setTimeout(() => {
                  historyPrewarmTimer = null;
                  if (!backfillAbort.signal.aborted && historyGenRef.current === historyGen) {
                    requestOlderHistoryPage(chart.timeScale().getVisibleLogicalRange(), {
                      silent: true,
                      force: true,
                    });
                  }
                }, 450);
              }
            }
          });
      }
    };

    const handleVisibleLogicalRangeChange = (range: { from: number; to: number } | null) => {
      updateStitchedHistoryPill(range);
      updateExhaustedHistoryPill(range);
      requestOlderHistoryPage(range);
    };
    const syncAlertBadgePositions = () => {
      const containerH = el.clientHeight || 0;
      const rightScaleW = chart.priceScale("right").width();
      const badgeRightPx = `${Math.max(56, Math.round(rightScaleW) + 10)}px`;
      const currentAlerts = alertsRef.current;
      for (const al of currentAlerts) {
        if (al.symbol !== symbol) continue;
        const badgeEl = alertBadgeRefs.current.get(al.id);
        if (!badgeEl) continue;
        const drag = alertDragRef.current;
        const price = drag?.id === al.id && drag.price !== null ? drag.price : getAlertPrimaryPrice(al);
        if (price === null || !chartSettingsRef.current.alerts.alertLines) {
          badgeEl.style.display = "none";
          continue;
        }
        const y = candleSeries.priceToCoordinate(price);
        if (y === null || !Number.isFinite(y) || y < 8 || y > Math.max(24, containerH - 28)) {
          badgeEl.style.display = "none";
          continue;
        }
        badgeEl.style.display = "flex";
        badgeEl.style.right = badgeRightPx;
        badgeEl.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
      }

      const showTrading = chartSettingsRef.current.trading.positionsAndOrders;
      const bDrag = bracketDragRef.current;
      const eDrag = entryDragRef.current;

      const placeBadge = (badgeKey: string, price: number | undefined) => {
        const badgeEl = bracketBadgeRefs.current.get(badgeKey);
        if (!badgeEl) return;
        if (!showTrading || price === undefined || !Number.isFinite(price) || price <= 0) {
          badgeEl.style.display = "none";
          return;
        }
        const y = candleSeries.priceToCoordinate(price);
        if (y === null || !Number.isFinite(y) || y < 8 || y > Math.max(24, containerH - 28)) {
          badgeEl.style.display = "none";
          return;
        }
        badgeEl.style.display = "flex";
        badgeEl.style.right = badgeRightPx;
        badgeEl.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
      };

      const draft = draftLimitOrderRef.current;
      if (draft && draft.symbol === symbol) {
        const draftPx = eDrag?.kind === "draft" && eDrag.price !== null ? eDrag.price : draft.price;
        const draftTp =
          bDrag && !bDrag.isNewFromEntry && bDrag.isDraft && bDrag.leg === "tp" && bDrag.price !== null
            ? bDrag.price
            : draft.takeProfit;
        const draftSl =
          bDrag && !bDrag.isNewFromEntry && bDrag.isDraft && bDrag.leg === "sl" && bDrag.price !== null
            ? bDrag.price
            : draft.stopLoss;
        placeBadge("draft:entry", draftPx);
        placeBadge("draft:tp", draftTp);
        placeBadge("draft:sl", draftSl);
      }

      for (const target of liveBracketTargetsRef.current) {
        if (target.symbol !== symbol) continue;
        const entryKey = `${target.key}:entry`;
        const entryPx =
          eDrag?.kind === "order" && eDrag.badgeKey === entryKey && eDrag.price !== null
            ? eDrag.price
            : target.entryPrice;
        placeBadge(entryKey, entryPx);
        const tpPrice =
          bDrag && !bDrag.isNewFromEntry && !bDrag.isDraft && bDrag.targetKey === target.key && bDrag.leg === "tp" && bDrag.price !== null
            ? bDrag.price
            : target.takeProfit;
        const slPrice =
          bDrag && !bDrag.isNewFromEntry && !bDrag.isDraft && bDrag.targetKey === target.key && bDrag.leg === "sl" && bDrag.price !== null
            ? bDrag.price
            : target.stopLoss;
        placeBadge(`${target.key}:tp`, tpPrice);
        placeBadge(`${target.key}:sl`, slPrice);
      }
    };
    syncAlertBadgePositionsRef.current = syncAlertBadgePositions;

    let lastDataWindowSig = "";
    const emitDataWindow = (
      bar?: CandlestickData<UTCTimestamp>,
      vol?: number,
      seriesData?: ReadonlyMap<unknown, unknown>,
    ) => {
      if (!dataWindowActiveRef.current || !onDataWindowSnapshotRef.current) return;
      const targetBar = bar ?? activeCandles[activeCandles.length - 1];
      if (!targetBar || typeof targetBar.open !== "number") return;
      const barIdx = activeCandles.findIndex((c) => c.time === targetBar.time);
      const prevBar = barIdx > 0 ? activeCandles[barIdx - 1] : undefined;
      const resolvedVol =
        vol ??
        (barIdx >= 0 ? activeVolumes[barIdx]?.value : activeVolumes[activeVolumes.length - 1]?.value) ??
        0;
      const digits = getPrecisionDigits(chartSettingsRef.current, symMeta.decimals);
      const change = targetBar.close - targetBar.open;
      const changePct = targetBar.open !== 0 ? (change / targetBar.open) * 100 : 0;
      const lastDayChange =
        previousClose !== null && previousClose !== undefined
          ? targetBar.close - previousClose
          : prevBar
            ? targetBar.close - prevBar.close
            : null;
      const lastDayChangePct =
        lastDayChange !== null
          ? (() => {
              const ref =
                previousClose !== null && previousClose !== undefined
                  ? previousClose
                  : prevBar?.close ?? 0;
              return ref !== 0 ? (lastDayChange / ref) * 100 : null;
            })()
          : null;
      const fmtVal = (v: number) =>
        v.toLocaleString("en-US", {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        });
      const indicators: DataWindowIndicatorValue[] = [];
      if (volumeActiveRef.current) {
        const volStr =
          resolvedVol >= 1_000_000
            ? `${(resolvedVol / 1_000_000).toFixed(2)}M`
            : resolvedVol >= 1_000
              ? `${(resolvedVol / 1_000).toFixed(2)}K`
              : resolvedVol.toFixed(0);
        indicators.push({
          id: "volume",
          label: "Vol",
          value: volStr,
          color: targetBar.close >= targetBar.open ? "#26a69a" : "#ef5350",
        });
      }
      for (const st of studyOverlaysRef.current) {
        if (hiddenStudyIdsRef.current.has(st.id)) continue;
        const series = studyLineSeriesRef.current.get(st.id);
        const pt =
          series && seriesData
            ? (seriesData.get(series) as LineData<UTCTimestamp> | undefined)
            : undefined;
        const val =
          pt && typeof pt.value === "number" && Number.isFinite(pt.value)
            ? pt.value
            : studyLatestRef.current.get(st.id);
        indicators.push({
          id: st.id,
          label: st.label,
          value: typeof val === "number" && Number.isFinite(val) ? fmtVal(val) : "∅",
          color: st.color,
        });
      }
      const vis = visibilityRef.current;
      const hiddenOf = hiddenOrderflowRef.current;
      if (vis.vwapKeyLevels && !hiddenOf.has("vwapKeyLevels")) {
        indicators.push({
          id: "of:vwapKeyLevels",
          label: "VWAP Key Levels",
          value: fmtVal(targetBar.close),
          color: vwapKeyLevelsConfigRef.current.monthVwapColor,
        });
      }
      if (vis.vrvp && !hiddenOf.has("vrvp")) {
        indicators.push({
          id: "of:vrvp",
          label: "Session Volume Profile",
          value: "Active",
          color: "#38bdf8",
        });
      }
      if (vis.footprint && !hiddenOf.has("footprint")) {
        indicators.push({
          id: "of:footprint",
          label: "Footprint Bid/Ask",
          value: "Active",
          color: "#34d399",
        });
      }
      if (vis.tpo && !hiddenOf.has("tpo")) {
        indicators.push({
          id: "of:tpo",
          label: "TPO Market Profile",
          value: "Active",
          color: "#f59e0b",
        });
      }
      if (vis.marketStructure && !hiddenOf.has("marketStructure")) {
        indicators.push({
          id: "of:marketStructure",
          label: "Market Structure",
          value: "Active",
          color: "#089981",
        });
      }
      if (vis.tradingSessions && !hiddenOf.has("tradingSessions")) {
        indicators.push({
          id: "of:tradingSessions",
          label: "Trading Sessions",
          value: "Active",
          color: tradingSessionsConfigRef.current.newYorkColor,
        });
      }
      const sig = `${targetBar.time}:${targetBar.close}:${resolvedVol}:${indicators.map((i) => `${i.id}=${i.value}`).join("|")}`;
      if (sig === lastDataWindowSig) return;
      lastDataWindowSig = sig;
      onDataWindowSnapshotRef.current({
        timeSec: Number(targetBar.time),
        open: targetBar.open,
        high: targetBar.high,
        low: targetBar.low,
        close: targetBar.close,
        change,
        changePct,
        volume: resolvedVol,
        lastDayChange,
        lastDayChangePct,
        decimals: digits,
        indicators,
      });
    };
    emitDataWindowRef.current = () => {
      lastDataWindowSig = "";
      emitDataWindow();
    };

    const handleVisibleRangeWithAlerts = (range: { from: number; to: number } | null) => {
      handleVisibleLogicalRangeChange(range);
      syncAlertBadgePositions();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleRangeWithAlerts);

    if (dataSource !== "paper_sim") {
      let cachedBarsResolved: CachedCandleBar[] = [];
      let liveBackfillApplied = false;

      const applyInitialHistoryBars = (
        bars: readonly CachedCandleBar[],
        options: { markHistoricalLoaded: boolean },
      ) => {
        if (!bars || bars.length < 2) return;
        const existingTimes = new Set(fullCandles.map((bar) => Number(bar.time)));
        const replaying = replayOpenRef.current;
        const startingReplay = replaying && !wasReplaying;
        const cutoffTime = replaying && wasReplaying
          ? activeCandles.at(-1)?.time ?? replayCutoffTimeRef.current
          : replayCutoffTimeRef.current;
        fadeHistory(bars.map((bar) => Number(bar.time)).filter((time) => !existingTimes.has(time)));
        fullCandles = bars.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));
        fullVolumes = bars.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? "rgba(130, 142, 165, 0.24)" : "rgba(95, 103, 122, 0.2)",
        }));
        fullBuyVolumes = bars.map((c) => c.volume * (c.close >= c.open ? 0.62 : 0.38));
        fullSellVolumes = bars.map((c, idx) => Math.max(0, c.volume - fullBuyVolumes[idx]));
        showCandlesThrough(replaying ? replayCursorIndex(fullCandles, cutoffTime) + 1 : fullCandles.length);
        wasReplaying = replaying;
        notifyReplayDataset(startingReplay);
        if (options.markHistoricalLoaded) {
          historicalLoaded = true;
        }
        pendingBar = null;
        pendingVol = null;
        liveBucketSec = -1;
        liveBucketBar = null;
        liveBucketBaseVol = 0;
        liveBucketBaseBuyVol = 0;
        liveBucketTotalVol = 0;
        liveBucketTotalBuyVol = 0;
        lastLiveTickBucketSec = -1;
        lastRealTradeMs = 0;
        liveBucketSubVols.clear();
        const lastBar = activeCandles[activeCandles.length - 1];
        activeBarTimeSec = Number(lastBar.time);
        applyMainSeriesData(activeCandles, activeVolumes);
        refreshVolume();
        publishSeriesSnapshot();
        const initialRange = {
          from: Math.max(0, activeCandles.length - 150),
          to: activeCandles.length + 24,
        };
        chart.timeScale().setVisibleLogicalRange(initialRange);
        updateStitchedHistoryPill(initialRange);
        updateExhaustedHistoryPill(initialRange);
        primitive.requestUpdate();
        onLivePriceSampleRef.current?.(symbol, lastBar.close, previousClose);
        onSeriesUpdatedRef.current?.();
        pendingPrimitiveDirty = true;
        scheduleFlush();
      };

      // 1) Read local IndexedDB history cache in parallel for instant deep history on reopen/switch
      const cachePromise = readCachedCandleHistoryOrResample(dataSource, symbol, timeframe)
        .then(({ bars: cached }) => {
          cachedBarsResolved = cached;
          if (
            !liveBackfillApplied &&
            cached.length >= 2 &&
            !backfillAbort.signal.aborted &&
            historyGenRef.current === historyGen
          ) {
            applyInitialHistoryBars(cached, { markHistoricalLoaded: false });
          }
          return cached;
        })
        .catch(() => [] as CachedCandleBar[]);

      // 2) Fetch fresh live history and merge behind any deeper cached bars
      void Promise.all([
        fetchHistoricalOhlcWithStitch({
          source: dataSource,
          symbol,
          timeframe,
          // Fast single-page initial fetch (~300–500 bars) so timeframe switches render immediately;
          // older history pages pre-warm quietly in the background 450ms later.
          limit: dataSource === "vest_ws" ? 500 : 1500,
          signal: backfillAbort.signal,
        }),
        cachePromise,
      ])
        .then(([{ bars, primaryExhausted, stitch }, cached]) => {
          if (backfillAbort.signal.aborted || historyGenRef.current !== historyGen) return;
          if (bars.length < 2) {
            historicalLoaded = cached.length >= 2;
            return;
          }
          liveBackfillApplied = true;
          vestHistoryExhausted = dataSource === "vest_ws" && primaryExhausted;
          historyStitch = stitch;

          const cachedToMerge = mergeCachedAndFreshBars(cached, fullHistory(), historyLimit);
          const mergedBars =
            cachedToMerge.length > 0
              ? mergeCachedAndFreshBars(cachedToMerge, bars, historyLimit)
              : bars;

          applyInitialHistoryBars(mergedBars, { markHistoricalLoaded: true });
          scheduleCachePersist();

          // Quietly pre-warm up to 2 extra pages off-screen so panning left feels instant
          if (!olderHistoryExhausted && activeCandles.length < 3_000 && prewarmPagesRemaining > 0) {
            prewarmPagesRemaining -= 1;
            if (historyPrewarmTimer !== null) clearTimeout(historyPrewarmTimer);
            historyPrewarmTimer = setTimeout(() => {
              historyPrewarmTimer = null;
              if (!backfillAbort.signal.aborted && historyGenRef.current === historyGen) {
                requestOlderHistoryPage(chart.timeScale().getVisibleLogicalRange(), {
                  silent: true,
                  force: true,
                });
              }
            }, 450);
          }
        })
        .catch(() => {
          // Continue displaying cached or live-stream candles if initial fetch fails.
          if (cachedBarsResolved.length >= 2 && !backfillAbort.signal.aborted && historyGenRef.current === historyGen) {
            historicalLoaded = true;
          }
        });
    }

    let lastFlushMs = 0;
    const flushPendingFrame = () => {
      lastFlushMs = performance.now();
        if (pendingBar && pendingVol && !replayOpenRef.current) {
          const res = applyBarHysteresis(activeCandles, pendingBar, hasPagedHistory);
          activeCandles = res.bars;
          activeBarTimeSec = Number(pendingBar.time);
          if (!res.trimmed) {
            if (
              barType === "candles" ||
              barType === "hollow_candles" ||
              barType === "volume_footprint" ||
              barType === "tpo" ||
              barType === "session_vp" ||
              barType === "bars"
            ) {
              (candleSeries as ISeriesApi<"Candlestick">).update(withStudyColor(pendingBar));
            } else if (
              barType === "line" ||
              barType === "line_markers" ||
              barType === "step_line" ||
              barType === "area" ||
              barType === "baseline" ||
              barType === "hlc_area"
            ) {
              (candleSeries as ISeriesApi<"Line">).update({
                time: pendingBar.time,
                value: pendingBar.close,
              });
            } else {
              applyMainSeriesData(activeCandles, activeVolumes);
            }
            const previous = activeCandles.at(-2);
            volumeSeries.update({ ...pendingVol, color: volumeColor(pendingBar, previous) });
            if (
              activeVolumes.length > 0 &&
              activeVolumes[activeVolumes.length - 1].time === pendingVol.time
            ) {
              activeVolumes[activeVolumes.length - 1] = pendingVol;
              activeBuyVolumes[activeBuyVolumes.length - 1] = pendingBuyVol;
              activeSellVolumes[activeSellVolumes.length - 1] = pendingSellVol;
            } else {
              activeVolumes.push(pendingVol);
              activeBuyVolumes.push(pendingBuyVol);
              activeSellVolumes.push(pendingSellVol);
            }
          } else {
            applyMainSeriesData(activeCandles, activeVolumes);
            const volMap = new Map<number, HistogramData<UTCTimestamp>>();
            for (const v of activeVolumes) volMap.set(Number(v.time), v);
            volMap.set(Number(pendingVol.time), pendingVol);
            activeVolumes = activeCandles.map(
              (c) =>
                volMap.get(Number(c.time)) ?? {
                  time: c.time,
                  value: 0,
                  color: "rgba(130, 142, 165, 0.24)",
                },
            );
            activeBuyVolumes = activeVolumes.map((v, idx) => {
              const c = activeCandles[idx];
              return v.value * (c && c.close >= c.open ? 0.62 : 0.38);
            });
            activeSellVolumes = activeVolumes.map((v, idx) =>
              Math.max(0, v.value - activeBuyVolumes[idx]),
            );
            refreshVolume();
          }

          fullCandles = activeCandles;
          fullVolumes = activeVolumes;
          fullBuyVolumes = activeBuyVolumes;
          fullSellVolumes = activeSellVolumes;

          const volumeCfg = volumeConfigRef.current;
          if (volumeCfg.volume?.showAverage && activeVolumes.length >= volumeCfg.period) {
            const sum = activeVolumes.slice(-volumeCfg.period).reduce((total, bar) => total + bar.value, 0);
            volumeAverage.update({ time: pendingVol.time, value: sum / volumeCfg.period });
          }
          // Imperatively update OHLC header & volume legend when not hovering a historical bar (0 React re-renders).
          if (!lastCrosshairHover) {
            if (ohlcRef.current) {
              ohlcRef.current.textContent = formatOhlc(pendingBar, pendingVol.value);
            }
            updateVolLegend(pendingBar, pendingVol.value);
          }
          const nowMs = performance.now();
          onLivePriceSampleRef.current?.(symbol, pendingBar.close, previousClose);
          publishSeriesSnapshot(!res.trimmed);
          if (nowMs - lastStudyRecomputeMs >= 400) {
            lastStudyRecomputeMs = nowMs;
            onSeriesUpdatedRef.current?.();
          }
          pendingBar = null;
          pendingVol = null;
          pendingPrimitiveDirty = true;
        }
        if (pendingPrimitiveDirty) {
          pendingPrimitiveDirty = false;
          primitive.requestUpdate();
        }
        if (
          alertsRef.current.length > 0 ||
          liveBracketTargetsRef.current.length > 0 ||
          draftLimitOrderRef.current !== null
        ) {
          syncAlertBadgePositions();
        }
        if (dataWindowActiveRef.current) {
          emitDataWindow();
        }
    };

    const scheduleFlush = () => {
      if (rafId !== 0) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        flushPendingFrame();
      });
    };

    // Eliminates the double-rAF hop when frames arrive from TauriTransportAdapter's
    // already-rAF-synced binary poll loop, while still coalescing rapid intra-frame bursts.
    const flushLiveCandleNow = () => {
      if (rafId === 0 && performance.now() - lastFlushMs >= 4) {
        flushPendingFrame();
      } else {
        scheduleFlush();
      }
    };

    applyExternalPriceRef.current = (extPrice: number, extTsMs: number) => {
      if (dataSource === "paper_sim" || replayOpenRef.current) return;
      if (!Number.isFinite(extPrice) || extPrice <= 0) return;
      // Only use REST ticker fallback when WebSocket ticks/depth have been quiet for >= 2s.
      if (Date.now() - lastWsPriceMs < 2000) return;
      const tsSec = Math.floor((extTsMs > 0 ? extTsMs : Date.now()) / 1000);
      const lastCandle = activeCandles[activeCandles.length - 1];
      const seedBar =
        liveBucketBar ??
        (lastCandle
          ? {
              time: lastCandle.time,
              open: lastCandle.open,
              high: lastCandle.high,
              low: lastCandle.low,
              close: lastCandle.close,
            }
          : null);
      const seedVol =
        liveBucketBar !== null
          ? liveBucketTotalVol
          : (activeVolumes[activeVolumes.length - 1]?.value ?? 0);
      const seedBuyVol =
        liveBucketBar !== null
          ? liveBucketTotalBuyVol
          : (activeBuyVolumes.at(-1) ?? 0);
      const nextForming = applyLiveTickToFormingCandle(
        seedBar
          ? {
              time: Number(seedBar.time),
              open: seedBar.open,
              high: seedBar.high,
              low: seedBar.low,
              close: seedBar.close,
              volume: seedVol,
              buyVolume: seedBuyVol,
              sellVolume: Math.max(0, seedVol - seedBuyVol),
            }
          : null,
        { price: extPrice, qty: 0, side: 0, tsSec },
        timeframe,
        tsSec,
      );
      if (nextForming && (!lastCandle || (nextForming.time as UTCTimestamp) >= lastCandle.time)) {
        const t = nextForming.time as UTCTimestamp;
        liveBucketSec = nextForming.time;
        liveBucketBar = {
          time: t,
          open: nextForming.open,
          high: nextForming.high,
          low: nextForming.low,
          close: nextForming.close,
        };
        liveBucketTotalVol = nextForming.volume;
        liveBucketTotalBuyVol = nextForming.buyVolume;
        pendingBar = liveBucketBar;
        pendingVol = {
          time: t,
          value: nextForming.volume,
          color:
            nextForming.close >= nextForming.open
              ? "rgba(130, 142, 165, 0.24)"
              : "rgba(95, 103, 122, 0.2)",
        };
        pendingBuyVol = nextForming.buyVolume;
        pendingSellVol = nextForming.sellVolume;
        flushLiveCandleNow();
      }
    };

    let tpoBackfillRequested = false;
    const backfillTpo = () => {
      if (dataSource === "paper_sim" || !visibilityRef.current.tpo || tpoBackfillRequested) return;
      tpoBackfillRequested = true;
      void fetchHistoricalOhlc({
        source: dataSource,
        symbol,
        timeframe: "30m",
        limit: 1500,
        signal: backfillAbort.signal,
      }).then((bars) => {
        if (backfillAbort.signal.aborted) return;
        for (const bar of bars) tpo.add(bar.time, bar.low, bar.high);
        pendingPrimitiveDirty = true;
        scheduleFlush();
      }).catch(() => {
        tpoBackfillRequested = false;
      });
    };

    backfillTpo();
    redrawTriggerRef.current = () => {
      backfillTpo();
      pendingPrimitiveDirty = true;
      scheduleFlush();
    };

    const resolveSnapPriceForBar = (
      rawPrice: number,
      snapBar: CandlestickData<UTCTimestamp> | LineData<UTCTimestamp>,
    ): number => {
      if ("open" in snapBar && typeof snapBar.open === "number") {
        return snapPriceToCandleZone(rawPrice, snapBar);
      }
      if ("value" in snapBar && typeof snapBar.value === "number" && Number.isFinite(snapBar.value)) {
        return snapBar.value;
      }
      return rawPrice;
    };

    let following=false;
    function followPeer(event:Event){
      const {source,time}=(event as CustomEvent).detail;
      if(source===chart||!el?.getClientRects().length)return;
      following=true;
      try{
        let left=0,right=activeCandles.length;
        while(left<right){
          const mid=(left+right)>>>1;
          if(activeCandles[mid]!.time<=time)left=mid+1;
          else right=mid;
        }
        const nearest=time&&activeCandles[left-1];
        if(nearest&&time-nearest.time<timeframeToSeconds(timeframe))chart.setCrosshairPosition(nearest.close,nearest.time,candleSeries);
        else chart.clearCrosshairPosition();
      }finally{following=false}
    }
    window.addEventListener("avalon-crosshair",followPeer);
    chart.subscribeCrosshairMove((param) => {
      if(!following&&param.sourceEvent)window.dispatchEvent(new CustomEvent("avalon-crosshair",{detail:{source:chart,time:param.time}}));
      const rawHovered = param.seriesData.get(candleSeries) as
        | CandlestickData<UTCTimestamp>
        | LineData<UTCTimestamp>
        | undefined;
      const bar: CandlestickData<UTCTimestamp> | undefined =
        rawHovered && "open" in rawHovered && typeof rawHovered.open === "number"
          ? rawHovered
          : param.time !== undefined
            ? activeCandles.find((c) => c.time === param.time)
            : undefined;
      const snapBar: CandlestickData<UTCTimestamp> | LineData<UTCTimestamp> | undefined =
        rawHovered &&
        (("open" in rawHovered && typeof rawHovered.open === "number") ||
          ("value" in rawHovered && typeof rawHovered.value === "number"))
          ? rawHovered
          : bar;

      if (param.point && (param.paneIndex ?? 0) === 0) {
        const rawPrice = candleSeries.coordinateToPrice(param.point.y);
        const magnetNow = param.sourceEvent
          ? baseMagnetRef.current !== Boolean(param.sourceEvent.metaKey || param.sourceEvent.ctrlKey)
          : magnetRef.current;
        if (param.time !== undefined && snapBar) {
          lastCrosshairHover = { rawY: param.point.y, time: snapBar.time, bar: snapBar };
          let displayPrice: number | null = rawPrice !== null ? Number(rawPrice) : null;
          if (magnetNow && displayPrice !== null && Number.isFinite(displayPrice)) {
            const snappedPrice = resolveSnapPriceForBar(displayPrice, snapBar);
            displayPrice = snappedPrice;
            try {
              chart.setCrosshairPosition(snappedPrice, snapBar.time, candleSeries);
            } catch {
              // Ignore if bar time is not currently indexed
            }
          }
          if (displayPrice !== null && Number.isFinite(displayPrice)) {
            lastCrosshairPriceRef.current = displayPrice;
          }
        } else {
          lastCrosshairHover = null;
          if (rawPrice !== null && Number.isFinite(rawPrice)) {
            lastCrosshairPriceRef.current = rawPrice;
          }
        }
      } else {
        if (!param.point) {
          lastCrosshairHover = null;
        }
      }
      const vPoint = param.seriesData.get(volumeSeries) as HistogramData<UTCTimestamp> | undefined;
      const lastBar = activeCandles[activeCandles.length - 1];
      const lastVol = activeVolumes[activeVolumes.length - 1]?.value;
      if (ohlcRef.current) {
        if (bar && typeof bar.open === "number") {
          ohlcRef.current.textContent = formatOhlc(bar, vPoint?.value);
        } else if (lastBar) {
          ohlcRef.current.textContent = formatOhlc(lastBar, lastVol);
        }
      }
      if (bar && typeof bar.open === "number") {
        updateVolLegend(bar, vPoint?.value);
      } else {
        updateVolLegend(lastBar, lastVol);
      }
      // Update active study legend values imperatively on crosshair hover (0 React re-renders)
      const digits = getPrecisionDigits(chartSettingsRef.current, symMeta.decimals);
      for (const [id, valEl] of studyValRefs.current.entries()) {
        const series = studyLineSeriesRef.current.get(id);
        const pt = series ? (param.seriesData.get(series) as LineData<UTCTimestamp> | undefined) : undefined;
        const val =
          pt && typeof pt.value === "number" && Number.isFinite(pt.value)
            ? pt.value
            : studyLatestRef.current.get(id);
        if (typeof val === "number" && Number.isFinite(val)) {
          valEl.textContent = val.toLocaleString("en-US", {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
          });
        }
      }
      if (dataWindowActiveRef.current) {
        emitDataWindow(
          bar && typeof bar.open === "number" ? bar : lastBar,
          bar && typeof bar.open === "number" ? vPoint?.value : lastVol,
          param.seriesData,
        );
      }
      syncAlertBadgePositions();
    });

    const unsub = transport.subscribeBinary(1, (buf) => {
      if (!marketStreamReadyRef.current || replayOpenRef.current) return;
      try {
        const hdr = decodeFrameHeader(buf);
        if (hdr.frameType === FrameType.LIVE_BAR_UPDATE_BATCH) {
          const { bars } = decodeLiveBarUpdateBatch(buf);
          const latest = bars[bars.length - 1];
          if (!latest) return;
          const rawSubSecRaw = Number(latest.tsOpenNs / 1_000_000_000n);
          const rawSubSec =
            Number.isFinite(rawSubSecRaw) && rawSubSecRaw > 0
              ? rawSubSecRaw
              : Math.floor(Date.now() / 1000);
          const bucketSec = alignTimeSecToTimeframe(rawSubSec, timeframe);
          const t = bucketSec as UTCTimestamp;
          const rawOpen = Number(latest.openTick) * tickFloat;
          const rawHigh = Number(latest.highTick) * tickFloat;
          const rawLow = Number(latest.lowTick) * tickFloat;
          const rawClose = Number(latest.closeTick) * tickFloat;
          const subVol = Number(latest.volumeE9) / 1e9;
          const lastCandle = activeCandles[activeCandles.length - 1];
          if (bucketSec < liveBucketSec || (lastCandle && t < lastCandle.time)) return;
          // In live mode, exact-precision LIVE_TRADE_BATCH ticks already drive the active
          // forming candle; only merge exchange klines when they advance the bucket or
          // no tick has updated this bucket yet (prevents tick-size quantization jitter).
          if (dataSource !== "paper_sim" && lastLiveTickBucketSec === bucketSec && liveBucketBar) {
            return;
          }
          const lastSeed = lastCandle?.close ?? symMeta.basePrice;
          const ratio =
            !historicalLoaded &&
            dataSource === "paper_sim" &&
            rawClose > 0 &&
            Math.abs(rawClose - lastSeed) / Math.max(1, lastSeed) > 0.35
              ? lastSeed / rawClose
              : 1;
          const inOpen = rawOpen * ratio;
          const inHigh = rawHigh * ratio;
          const inLow = rawLow * ratio;
          const inClose = rawClose * ratio;

          // Accumulate sub-bars inside the current timeframe bucket so a 15m candle
          // stays live for the full 15 minutes from open to close (5m = 5m, 1h = 1h, etc.).
          if (liveBucketSec !== bucketSec) {
            liveBucketSec = bucketSec;
            liveBucketSubVols.clear();
            const existingSameBucket =
              lastCandle && Number(lastCandle.time) === bucketSec ? lastCandle : null;
            liveBucketBaseVol =
              existingSameBucket && activeVolumes.length > 0
                ? activeVolumes[activeVolumes.length - 1].value
                : 0;
            liveBucketBaseBuyVol = existingSameBucket ? (activeBuyVolumes.at(-1) ?? 0) : 0;
            liveBucketBar = existingSameBucket
              ? {
                  time: t,
                  open: existingSameBucket.open,
                  high: Math.max(existingSameBucket.high, inHigh),
                  low: Math.min(existingSameBucket.low, inLow),
                  close: inClose,
                }
              : {
                  time: t,
                  open: inOpen,
                  high: inHigh,
                  low: inLow,
                  close: inClose,
                };
          } else if (liveBucketBar) {
            liveBucketBar = {
              time: t,
              open: liveBucketBar.open,
              high: Math.max(liveBucketBar.high, inHigh),
              low: Math.min(liveBucketBar.low, inLow),
              close: inClose,
            };
          }

          liveBucketSubVols.set(rawSubSec, { total: subVol, buy: Number(latest.buyVolE9) / 1e9 });
          let totalVol = liveBucketBaseVol;
          let totalBuyVol = liveBucketBaseBuyVol;
          for (const v of liveBucketSubVols.values()) {
            totalVol += v.total;
            totalBuyVol += v.buy;
          }
          liveBucketTotalVol = totalVol;
          liveBucketTotalBuyVol = totalBuyVol;

          const barOut = liveBucketBar ?? { time: t, open: inOpen, high: inHigh, low: inLow, close: inClose };
          pendingBar = barOut;
          pendingVol = {
            time: t,
            value: totalVol,
            color: barOut.close >= barOut.open ? "rgba(130, 142, 165, 0.24)" : "rgba(95, 103, 122, 0.2)",
          };
          pendingBuyVol = totalBuyVol;
          pendingSellVol = Math.max(0, totalVol - pendingBuyVol);
          scheduleFlush();
        } else if (hdr.frameType === FrameType.LIVE_TRADE_BATCH) {
          if (replayOpenRef.current) return;
          const { trades } = decodeLiveTradeBatch(buf);
          footprints.add(trades);
          const nowMs = Date.now();
          const nowSec = Math.floor(nowMs / 1000);
          let updatedCandle = false;
          const bubbleInputs: RawTradeBubbleInput[] = [];
          for (const trade of trades) {
            const rawPrice = Number(trade.priceE9) / 1e9;
            if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;
            const qty = Number(trade.qtyE9) / 1e9;
            const side = trade.flags & 0x03;
            const rawTsMs = trade.tsNs > 0n ? Number(trade.tsNs / 1_000_000n) : nowMs;
            const tsMs = Number.isFinite(rawTsMs) && rawTsMs > 0 ? rawTsMs : nowMs;
            const tsSec = Math.floor(tsMs / 1000);
            tpo.add(tsSec, rawPrice, rawPrice);
            if (Number.isFinite(qty) && qty > 0) {
              bubbleInputs.push({
                tsMs,
                price: rawPrice,
                qty,
                side: side === 2 ? "sell" : "buy",
              });
            }

            // In live mode, immediately update the active forming candle with exact 1e-9 precision
            // and evaluate alerts on every single incoming tick with zero delay.
            if (dataSource !== "paper_sim") {
              const lastCandle = activeCandles[activeCandles.length - 1];
              const seedBar =
                liveBucketBar ??
                (lastCandle
                  ? {
                      time: lastCandle.time,
                      open: lastCandle.open,
                      high: lastCandle.high,
                      low: lastCandle.low,
                      close: lastCandle.close,
                    }
                  : null);
              const seedVol =
                liveBucketBar !== null
                  ? liveBucketTotalVol
                  : (activeVolumes[activeVolumes.length - 1]?.value ?? 0);
              const seedBuyVol =
                liveBucketBar !== null
                  ? liveBucketTotalBuyVol
                  : (activeBuyVolumes.at(-1) ?? 0);
              const nextForming = applyLiveTickToFormingCandle(
                seedBar
                  ? {
                      time: Number(seedBar.time),
                      open: seedBar.open,
                      high: seedBar.high,
                      low: seedBar.low,
                      close: seedBar.close,
                      volume: seedVol,
                      buyVolume: seedBuyVol,
                      sellVolume: Math.max(0, seedVol - seedBuyVol),
                    }
                  : null,
                { price: rawPrice, qty, side, tsSec },
                timeframe,
                nowSec,
              );
              if (nextForming) {
                const t = nextForming.time as UTCTimestamp;
                if (!lastCandle || t >= lastCandle.time) {
                  liveBucketSec = nextForming.time;
                  lastLiveTickBucketSec = nextForming.time;
                  lastRealTradeMs = Date.now();
                  lastWsPriceMs = lastRealTradeMs;
                  liveBucketBar = {
                    time: t,
                    open: nextForming.open,
                    high: nextForming.high,
                    low: nextForming.low,
                    close: nextForming.close,
                  };
                  liveBucketTotalVol = nextForming.volume;
                  liveBucketTotalBuyVol = nextForming.buyVolume;
                  pendingBar = liveBucketBar;
                  pendingVol = {
                    time: t,
                    value: nextForming.volume,
                    color:
                      nextForming.close >= nextForming.open
                        ? "rgba(130, 142, 165, 0.24)"
                        : "rgba(95, 103, 122, 0.2)",
                  };
                  pendingBuyVol = nextForming.buyVolume;
                  pendingSellVol = nextForming.sellVolume;
                  updatedCandle = true;
                }
              }
              onLivePriceSampleRef.current?.(symbol, rawPrice, previousClose);
            }
          }
          if (bubbleInputs.length > 0) {
            if (
              tradeBubblesStoreRef.current.recordTrades(
                bubbleInputs,
                tradeBubblesSettingsRef.current.aggregateWindowMs,
              )
            ) {
              if (dataSource !== "paper_sim") {
                if (tradeBubblesSaveTimerRef.current !== null) {
                  clearTimeout(tradeBubblesSaveTimerRef.current);
                }
                const saveSource = dataSource;
                const saveSymbol = symbol;
                tradeBubblesSaveTimerRef.current = setTimeout(() => {
                  tradeBubblesSaveTimerRef.current = null;
                  void writeCachedTradeBubbles(
                    saveSource,
                    saveSymbol,
                    tradeBubblesStoreRef.current.getPrints(),
                  );
                }, 2500);
              }
            }
          }
          const bubblesActive =
            Boolean(visibilityRef.current.tradeBubbles) &&
            !hiddenOrderflowRef.current.has("tradeBubbles");
          const deltaProActive =
            (Boolean(visibilityRef.current.deltaBubblesPro) &&
              !hiddenOrderflowRef.current.has("deltaBubblesPro")) ||
            (Boolean(visibilityRef.current.cvdPane) &&
              !hiddenOrderflowRef.current.has("cvdPane"));
          if (updatedCandle || visibilityRef.current.footprint || visibilityRef.current.tpo || bubblesActive || deltaProActive) {
            if (visibilityRef.current.footprint || visibilityRef.current.tpo || bubblesActive || deltaProActive) {
              pendingPrimitiveDirty = true;
            }
            flushLiveCandleNow();
          }
        } else if (hdr.frameType === FrameType.LIVE_L2_BOOK_BATCH) {
          const { levels } = decodeLiveL2BookBatch(buf);
          const nowSec = Math.floor(Date.now() / 1000);
          const hmLevels: HeatmapLevel[] = [];
          let bestBid = 0;
          let bestAsk = Infinity;
          for (const lv of levels) {
            const p = Number(lv.priceE9) / 1e9;
            const sz = Number(lv.qtyE9) / 1e9;
            if (!Number.isFinite(p) || p <= 0) continue;
            const isBid = (lv.sideActionFlags & 0x01) === 0;
            if (Number.isFinite(sz) && sz > 0) {
              hmLevels.push({ price: p, size: sz, side: isBid ? "bid" : "ask" });
            }
            if (isBid) {
              if (p > bestBid) bestBid = p;
            } else if (p < bestAsk) {
              bestAsk = p;
            }
          }

          if (hmLevels.length > 0) {
            const sampleStepSec = Math.max(1, Math.min(15, Math.floor(barSecStep / 12) || 2));
            if (heatmapStoreRef.current.recordSnapshot(nowSec, hmLevels, sampleStepSec)) {
              if (dataSource !== "paper_sim") {
                if (heatmapSaveTimerRef.current !== null) clearTimeout(heatmapSaveTimerRef.current);
                const saveSource = dataSource;
                const saveSymbol = symbol;
                heatmapSaveTimerRef.current = setTimeout(() => {
                  heatmapSaveTimerRef.current = null;
                  void writeCachedHeatmap(saveSource, saveSymbol, heatmapStoreRef.current.getColumns());
                }, 2500);
              }
              if (visibilityRef.current.heatmap && !hiddenOrderflowRef.current.has("heatmap")) {
                pendingPrimitiveDirty = true;
                scheduleFlush();
              }
            }
          }

          // Keep the forming candle & last price live from top-of-book mid price whenever
          // no real trade has printed in the last 400ms (critical on Vest Markets where
          // `@depth` streams continuously ~3x/sec while `@trades` can be sparse).
          if (dataSource !== "paper_sim") {
            if (bestBid > 0 && Number.isFinite(bestAsk) && bestAsk > 0) {
              const mid = (bestBid + bestAsk) / 2;
              if (Date.now() - lastRealTradeMs >= 400) {
                const lastCandle = activeCandles[activeCandles.length - 1];
                const seedBar =
                  liveBucketBar ??
                  (lastCandle
                    ? {
                        time: lastCandle.time,
                        open: lastCandle.open,
                        high: lastCandle.high,
                        low: lastCandle.low,
                        close: lastCandle.close,
                      }
                    : null);
                const seedVol =
                  liveBucketBar !== null
                    ? liveBucketTotalVol
                    : (activeVolumes[activeVolumes.length - 1]?.value ?? 0);
                const seedBuyVol =
                  liveBucketBar !== null
                    ? liveBucketTotalBuyVol
                    : (activeBuyVolumes.at(-1) ?? 0);
                const nextForming = applyLiveTickToFormingCandle(
                  seedBar
                    ? {
                        time: Number(seedBar.time),
                        open: seedBar.open,
                        high: seedBar.high,
                        low: seedBar.low,
                        close: seedBar.close,
                        volume: seedVol,
                        buyVolume: seedBuyVol,
                        sellVolume: Math.max(0, seedVol - seedBuyVol),
                      }
                    : null,
                  { price: mid, qty: 0, side: 0, tsSec: nowSec },
                  timeframe,
                  nowSec,
                );
                if (nextForming && (!lastCandle || (nextForming.time as UTCTimestamp) >= lastCandle.time)) {
                  const t = nextForming.time as UTCTimestamp;
                  liveBucketSec = nextForming.time;
                  lastWsPriceMs = Date.now();
                  liveBucketBar = {
                    time: t,
                    open: nextForming.open,
                    high: nextForming.high,
                    low: nextForming.low,
                    close: nextForming.close,
                  };
                  liveBucketTotalVol = nextForming.volume;
                  liveBucketTotalBuyVol = nextForming.buyVolume;
                  pendingBar = liveBucketBar;
                  pendingVol = {
                    time: t,
                    value: nextForming.volume,
                    color:
                      nextForming.close >= nextForming.open
                        ? "rgba(130, 142, 165, 0.24)"
                        : "rgba(95, 103, 122, 0.2)",
                  };
                  pendingBuyVol = nextForming.buyVolume;
                  pendingSellVol = nextForming.sellVolume;
                  onLivePriceSampleRef.current?.(symbol, mid, previousClose);
                  flushLiveCandleNow();
                }
              }
            }
          }
        } else if (hdr.frameType === FrameType.VOLUME_PROFILE_SOA) {
          const decoded = decodeVolumeProfile(buf);
          vpSummary = decoded.summary;
          vpBins = decoded.bins;
          pendingPrimitiveDirty = true;
          scheduleFlush();
        }
      } catch {
        // Ignore unrelated or malformed frames
      }
    });

    const collectVpMagnetTargets = (): MagnetTarget[] => {
      const targets: MagnetTarget[] = [];
      if (vpSummary && visibilityRef.current.vrvp) {
        targets.push(
          { priceTick: vpSummary.pocPrice, source: "tpo_poc" },
          { priceTick: vpSummary.vahPrice, source: "tpo_vah" },
          { priceTick: vpSummary.valPrice, source: "tpo_val" },
        );
      }
      if (tickFloat > 0) {
        for (const d of drawingEngineRef.current!.list(symbol)) {
          if (
            !d.hidden &&
            (d.kind === "fixed_range_vp" || d.kind === "anchored_vp") &&
            d.anchors.length >= 1
          ) {
            const t1 = d.anchors[0].timeSec;
            const t2 =
              d.kind === "anchored_vp"
                ? Number(activeCandles[activeCandles.length - 1]?.time ?? t1)
                : (d.anchors[1]?.timeSec ?? t1);
            const minSec = Math.min(t1, t2);
            const maxSec = Math.max(t1, t2);
            const subset: VpCandleInput[] = [];
            for (let i = 0; i < activeCandles.length; i++) {
              const c = activeCandles[i];
              const ct = Number(c.time);
              if (ct >= minSec && ct <= maxSec) {
                subset.push({
                  time: ct,
                  open: c.open,
                  high: c.high,
                  low: c.low,
                  close: c.close,
                  volume: activeVolumes[i]?.value ?? 1,
                });
              }
            }
            const prof = computeFixedRangeVolumeProfile(
              subset,
              tickFloat,
              cloneVpConfig(d.vpConfig),
            );
            if (prof) {
              targets.push(
                { priceTick: BigInt(Math.round(prof.pocPrice / tickFloat)), source: "tpo_poc" },
                { priceTick: BigInt(Math.round(prof.vahPrice / tickFloat)), source: "tpo_vah" },
                { priceTick: BigInt(Math.round(prof.valPrice / tickFloat)), source: "tpo_val" },
              );
            }
          }
        }
      }
      return targets;
    };

    const ANGLE_SNAP_TOOLS = new Set<string>([
      "trendline",
      "ray",
      "extended_line",
      "arrow_line",
      "info_line",
      "parallel_channel",
      "disjoint_channel",
      "trend_angle",
    ]);

    const toAnchorFromPointer = (
      clientX: number,
      clientY: number,
      modifiers?: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; tool?: string; originAnchor?: AnchorPoint },
    ): AnchorPoint | null => {
      const rect = el.getBoundingClientRect();
      let x = clientX - rect.left - chart.priceScale("left").width();
      let y = clientY - rect.top;

      // Shift constrains line/ray/channel tools to crisp 0° / 45° / 90° angles
      if (
        modifiers?.shiftKey &&
        modifiers.originAnchor &&
        modifiers.tool &&
        ANGLE_SNAP_TOOLS.has(modifiers.tool)
      ) {
        const ax = timeSecToCoordinateExt(chart, activeCandles, modifiers.originAnchor.timeSec, barSecStep);
        const ay = candleSeries.priceToCoordinate(Number(modifiers.originAnchor.priceTick) * tickFloat);
        if (ax !== null && ay !== null) {
          const dx = x - ax;
          const dy = y - ay;
          const dist = Math.hypot(dx, dy);
          if (dist > 4) {
            const angle = Math.atan2(dy, dx);
            const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
            x = ax + Math.cos(snappedAngle) * dist;
            y = ay + Math.sin(snappedAngle) * dist;
          }
        }
      }

      const price = candleSeries.coordinateToPrice(y);
      if (price === null || !Number.isFinite(price)) return null;
      const scaled = price / tickFloat;
      if (!Number.isFinite(scaled)) return null;
      const timeSec = coordinateToTimeSecExt(
        chart,
        activeCandles,
        x,
        barSecStep,
        activeBarTimeSec || Math.floor(Date.now() / 1000),
      );
      let priceTick = BigInt(Math.round(scaled));
      const useMagnet =
        modifiers !== undefined
          ? baseMagnetRef.current !== Boolean(modifiers.metaKey || modifiers.ctrlKey)
          : magnetRef.current;
      if (useMagnet) {
        const rawLogical = chart.timeScale().coordinateToLogical(x);
        const barIdx = rawLogical !== null && Number.isFinite(rawLogical) ? Math.round(rawLogical) : null;
        const seriesBar =
          barIdx !== null
            ? (candleSeries.dataByIndex(barIdx, MismatchDirection.None) as
                | CandlestickData<UTCTimestamp>
                | LineData<UTCTimestamp>
                | null)
            : null;
        if (seriesBar) {
          const snappedPrice = resolveSnapPriceForBar(price, seriesBar);
          const snappedScaled = snappedPrice / tickFloat;
          if (Number.isFinite(snappedScaled)) {
            priceTick = BigInt(Math.round(snappedScaled));
          }
        } else {
          const snapped = snapTickToMagnet(priceTick, collectVpMagnetTargets(), 250n);
          priceTick = snapped.snappedTick;
        }
      }
      return { timeSec, priceTick };
    };

    let positionPress: { x: number; y: number; stop: boolean } | null = null;
    let positionDefaults: Partial<Record<"long_position" | "short_position", ReturnType<typeof getInitialDrawingSettings>>> = {};
    function positionPlacement(tool: PlacedDrawingKind, points: AnchorPoint[]) {
      if (!isTradePosition(tool) || points.length === 0) return { kind: tool, anchors: points, settings: undefined };
      const kind = tool as "long_position" | "short_position";
      const settings = positionDefaults[kind] ??= getInitialDrawingSettings(kind);
      if (points.length === 1) {
        let visiblePriceSpanTicks: bigint | undefined;
        const paneHeight = chart.paneSize?.().height ?? el?.getBoundingClientRect().height ?? 0;
        if (paneHeight > 0) {
          const topPrice = candleSeries.coordinateToPrice(0);
          const bottomPrice = candleSeries.coordinateToPrice(paneHeight);
          if (
            topPrice !== null &&
            bottomPrice !== null &&
            Number.isFinite(topPrice) &&
            Number.isFinite(bottomPrice)
          ) {
            const spanTicks = Math.round(Math.abs(topPrice - bottomPrice) / tickFloat);
            if (Number.isFinite(spanTicks) && spanTicks > 0) {
              visiblePriceSpanTicks = BigInt(spanTicks);
            }
          }
        }
        if (visiblePriceSpanTicks === undefined && activeCandles.length > 0) {
          const recent = activeCandles.slice(-60);
          let hi = -Infinity;
          let lo = Infinity;
          for (const c of recent) {
            if (Number.isFinite(c.high) && c.high > hi) hi = c.high;
            if (Number.isFinite(c.low) && c.low < lo) lo = c.low;
          }
          if (Number.isFinite(hi) && Number.isFinite(lo) && hi > lo) {
            const spanTicks = Math.round((hi - lo) / tickFloat);
            if (Number.isFinite(spanTicks) && spanTicks > 0) {
              visiblePriceSpanTicks = BigInt(spanTicks);
            }
          }
        }
        const def = createDefaultPositionAnchors(
          kind,
          points[0],
          barSecStep,
          settings.rrRatio ?? 2,
          { visiblePriceSpanTicks },
        );
        return {
          kind,
          anchors: def.anchors,
          settings: {
            ...settings,
            rrRatio: def.rrRatio,
            position: {
              ...DEFAULT_POSITION_SETTINGS,
              ...settings.position,
              stopTicks: String(def.stopTicks),
            },
          },
        };
      }
      const [entry, end, stop] = points;
      const anchors = [entry, end];
      if (!stop) return { kind, anchors, settings };
      const adjusted = resizePosition({ ...settings, kind, anchors, id: "", symbol }, { side: "stop", timeAnchor: 1 },
        { ...stop, timeSec: end.timeSec });
      return { kind: adjusted.kind, anchors: adjusted.anchors, settings: { ...settings, position: adjusted.position, rrRatio: adjusted.rrRatio } };
    }

    const finishDrawing = (toolKind: PlacedDrawingKind, anchors: AnchorPoint[], label?: string) => {
      const placed = positionPlacement(toolKind, anchors);
      const created = drawingEngineRef.current!.add(placed.kind, symbol, placed.anchors, undefined, label, placed.settings);
      setSelectedDrawingId(created.id);
      setDrawingVersion((v) => v + 1);
      draftAnchors = [];
      draftSettings = null;
      hoverAnchor = null;
      isFreehandDrawing = false;
      lastFreehandPx = null;
      syncHistoryMeta();
      if (!stayInDrawingModeRef.current) {
        setActiveTool("cursor");
      }
    };

    const isInsideChartPlotArea = (clientX: number, clientY: number): boolean => {
      const rect = el.getBoundingClientRect();
      const leftScaleW = chart.priceScale("left").width();
      const rightScaleW = chart.priceScale("right").width();
      const timeScaleH = chart.timeScale().height();
      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      return (
        relX >= leftScaleW &&
        relX < rect.width - rightScaleW &&
        relY >= 0 &&
        relY < rect.height - timeScaleH
      );
    };

    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      if (!isInsideChartPlotArea(ev.clientX, ev.clientY)) return;
      const rect = el.getBoundingClientRect();
      const px = ev.clientX - rect.left - chart.priceScale("left").width();
      const py = ev.clientY - rect.top;
      if (rulerPinned && activeToolRef.current === "cursor" && !ev.shiftKey) {
        rulerStart = null;
        rulerEnd = null;
        rulerPinned = false;
        rulerDragOrigin = null;
        setRulerActive(false);
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }
      const tool =
        (ev.shiftKey || (rulerStart !== null && !rulerPinned)) && activeToolRef.current === "cursor"
          ? "ruler"
          : activeToolRef.current;
      if (tool === "cursor") return;

      if (tool === "zoom_in") {
        zoomBox = { x1: px, y1: py, x2: px, y2: py };
        try {
          pointerSurface.setPointerCapture(ev.pointerId);
        } catch {
          // ignore
        }
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }

      const anchor = toAnchorFromPointer(ev.clientX, ev.clientY, {
        shiftKey: ev.shiftKey,
        metaKey: ev.metaKey,
        ctrlKey: ev.ctrlKey,
        tool,
        originAnchor: draftAnchors[draftAnchors.length - 1],
      });
      if (!anchor) return;

      if (tool === "ruler") {
        if (!rulerStart || rulerPinned) {
          rulerStart = anchor;
          rulerEnd = anchor;
          rulerPinned = false;
          setRulerActive(true);
          rulerDragOrigin = { x: ev.clientX, y: ev.clientY };
          try {
            pointerSurface.setPointerCapture(ev.pointerId);
          } catch {
            // ignore
          }
        } else {
          rulerEnd = anchor;
          rulerPinned = true;
          rulerDragOrigin = null;
        }
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }

      if (drawingsLockedRef.current) {
        showToast("Drawings are locked — unlock to add or edit");
        return;
      }

      const meta = getDrawingToolMeta(tool);
      if (draftAnchors.length === 0) {
        positionDefaults = {};
        draftSettings = getInitialDrawingSettings(tool as PlacedDrawingKind);
      }
      if (meta.interaction === "freehand") {
        isFreehandDrawing = true;
        draftAnchors = [anchor];
        lastFreehandPx = { x: px, y: py };
        try {
          pointerSurface.setPointerCapture(ev.pointerId);
        } catch {
          // ignore
        }
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }

      if (meta.interaction === "multipoint") {
        draftAnchors.push(anchor);
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }

      if (isTradePosition(tool)) {
        // Traditional TradingView click-to-place: single click places immediately, or click-drag to size
        positionPress = { x: ev.clientX, y: ev.clientY, stop: false };
        draftAnchors = [anchor];
        hoverAnchor = anchor;
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }
      draftAnchors.push(anchor);
      if (draftAnchors.length >= meta.requiredAnchors) {
        if (meta.interaction === "text") {
          const captured = [...draftAnchors];
          draftAnchors = [];
          hoverAnchor = null;
          pendingPrimitiveDirty = true;
          scheduleFlush();
          setPendingTextAnnotation({
            kind: tool as PlacedDrawingKind,
            anchors: captured,
            x: Math.max(12, Math.min(rect.width - 230, px)),
            y: Math.max(12, Math.min(rect.height - 64, py)),
            value: "",
          });
          return;
        }
        const stamp = tool === "icon_stamp" ? activeIconStampRef.current : undefined;
        finishDrawing(tool as PlacedDrawingKind, draftAnchors, stamp);
      } else {
        pendingPrimitiveDirty = true;
        scheduleFlush();
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const px = ev.clientX - rect.left - chart.priceScale("left").width();
      const py = ev.clientY - rect.top;

      // Keep living NESW dotted crosshair lines active whenever pointerSurface is handling hover
      const tool = activeToolRef.current;
      const isDrawingSurfaceActive = tool !== "cursor" || shiftPressedRef.current;
      if (isDrawingSurfaceActive) {
        lastDrawingPointerClient = {
          clientX: ev.clientX,
          clientY: ev.clientY,
          shiftKey: ev.shiftKey,
        };
        let cx = px;
        let cy = py;
        const magnetNow = baseMagnetRef.current !== Boolean(ev.metaKey || ev.ctrlKey);
        if (magnetNow && !zoomBox) {
          const snapped = toAnchorFromPointer(ev.clientX, ev.clientY, {
            shiftKey: ev.shiftKey,
            metaKey: ev.metaKey,
            ctrlKey: ev.ctrlKey,
            tool,
            originAnchor: draftAnchors.length > 0 ? draftAnchors[draftAnchors.length - 1] : undefined,
          });
          if (snapped) {
            const sy = candleSeries.priceToCoordinate(Number(snapped.priceTick) * tickFloat);
            const sx = timeSecToCoordinateExt(chart, activeCandles, snapped.timeSec, barSecStep);
            if (sy !== null && Number.isFinite(Number(sy))) cy = Number(sy);
            if (sx !== null && Number.isFinite(sx)) cx = sx;
          }
        }
        drawingCrosshairPx = { x: cx, y: cy };
        chart.clearCrosshairPosition();
        pendingPrimitiveDirty = true;
        scheduleFlush();
      } else if (drawingCrosshairPx !== null) {
        drawingCrosshairPx = null;
        pendingPrimitiveDirty = true;
        scheduleFlush();
      }

      if (zoomBox) {
        zoomBox = { ...zoomBox, x2: px, y2: py };
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }

      if (rulerStart && !rulerPinned) {
        const nextAnchor = toAnchorFromPointer(ev.clientX, ev.clientY, { metaKey: ev.metaKey, ctrlKey: ev.ctrlKey });
        if (nextAnchor) {
          rulerEnd = nextAnchor;
          pendingPrimitiveDirty = true;
          scheduleFlush();
        }
        return;
      }

      if (tool === "cursor" || draftAnchors.length === 0) return;

      const meta = getDrawingToolMeta(tool);
      if (meta.interaction === "freehand" && isFreehandDrawing) {
        if (lastFreehandPx && Math.hypot(px - lastFreehandPx.x, py - lastFreehandPx.y) < 4) {
          return;
        }
        const nextAnchor = toAnchorFromPointer(ev.clientX, ev.clientY, { metaKey: ev.metaKey, ctrlKey: ev.ctrlKey });
        if (nextAnchor) {
          draftAnchors.push(nextAnchor);
          lastFreehandPx = { x: px, y: py };
          pendingPrimitiveDirty = true;
          scheduleFlush();
        }
        return;
      }

      hoverAnchor = toAnchorFromPointer(ev.clientX, ev.clientY, {
        shiftKey: ev.shiftKey,
        metaKey: ev.metaKey,
        ctrlKey: ev.ctrlKey,
        tool,
        originAnchor: draftAnchors[draftAnchors.length - 1],
      });
      pendingPrimitiveDirty = true;
      scheduleFlush();
    };

    const onPointerUp = (ev: PointerEvent) => {
      const tool = activeToolRef.current;
      if (positionPress && isTradePosition(tool)) {
        const moved = Math.hypot(ev.clientX - positionPress.x, ev.clientY - positionPress.y) > 8;
        positionPress = null;
        if (moved) {
          const point = toAnchorFromPointer(ev.clientX, ev.clientY, { ctrlKey: ev.ctrlKey, metaKey: ev.metaKey });
          if (point && draftAnchors.length === 1) {
            finishDrawing(tool as PlacedDrawingKind, [draftAnchors[0], point]);
          } else if (draftAnchors.length >= 1) {
            finishDrawing(tool as PlacedDrawingKind, [draftAnchors[0]]);
          }
        } else if (draftAnchors.length >= 1) {
          finishDrawing(tool as PlacedDrawingKind, [draftAnchors[0]]);
        }
        hoverAnchor = null;
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }
      if (zoomBox) {
        const x1 = Math.min(zoomBox.x1, zoomBox.x2);
        const x2 = Math.max(zoomBox.x1, zoomBox.x2);
        zoomBox = null;
        if (x2 - x1 > 12) {
          const l1 = chart.timeScale().coordinateToLogical(x1);
          const l2 = chart.timeScale().coordinateToLogical(x2);
          if (l1 !== null && l2 !== null && l2 > l1) {
            chart.timeScale().setVisibleLogicalRange({ from: l1, to: l2 });
          }
          if (!stayInDrawingModeRef.current) {
            setActiveTool("cursor");
          }
        }
        pendingPrimitiveDirty = true;
        scheduleFlush();
        return;
      }

      if (rulerStart && !rulerPinned && rulerDragOrigin) {
        const moved = Math.hypot(ev.clientX - rulerDragOrigin.x, ev.clientY - rulerDragOrigin.y);
        if (moved > 8) {
          const nextAnchor = toAnchorFromPointer(ev.clientX, ev.clientY, { metaKey: ev.metaKey, ctrlKey: ev.ctrlKey });
          if (nextAnchor) rulerEnd = nextAnchor;
          rulerPinned = true;
          rulerDragOrigin = null;
          pendingPrimitiveDirty = true;
          scheduleFlush();
        }
        return;
      }

      if (isFreehandDrawing) {
        isFreehandDrawing = false;
        lastFreehandPx = null;
        const tool = activeToolRef.current;
        if (draftAnchors.length >= 2 && tool !== "cursor" && tool !== "ruler" && tool !== "zoom_in") {
          finishDrawing(tool as PlacedDrawingKind, draftAnchors);
        } else {
          draftAnchors = [];
          pendingPrimitiveDirty = true;
          scheduleFlush();
        }
      }
    };

    const onDoubleClick = () => {
      const tool = activeToolRef.current;
      const meta = getDrawingToolMeta(tool);
      if (meta.interaction === "multipoint" && draftAnchors.length >= 2) {
        finishDrawing(tool as PlacedDrawingKind, draftAnchors);
      }
    };

    const onWindowKeyDown = (ev: KeyboardEvent) => {
      if (!keyboardActiveRef.current) return;
      const target = ev.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (ev.key === "Shift") {
        shiftPressedRef.current = true;
        if (activeToolRef.current === "cursor") {
          pointerSurface.style.pointerEvents = "auto";
          pointerSurface.style.cursor = "crosshair";
        }
      }
      if (isTyping) return;

      if (ev.key === "Escape") {
        // Exit active drawing tool without deleting in-progress multipoint/freehand drawings
        const tool = activeToolRef.current;
        const meta = getDrawingToolMeta(tool);
        if (
          (meta.interaction === "multipoint" || meta.interaction === "freehand") &&
          draftAnchors.length >= 2
        ) {
          finishDrawing(tool as PlacedDrawingKind, draftAnchors);
        }
        draftAnchors = [];
        hoverAnchor = null;
        isFreehandDrawing = false;
        rulerStart = null;
        rulerEnd = null;
        rulerPinned = false;
        zoomBox = null;
        drawingCrosshairPx = null;
        pendingPrimitiveDirty = true;
        scheduleFlush();
        setActiveTool("cursor");
        return;
      }

      if (ev.key === "Enter") {
        const tool = activeToolRef.current;
        const meta = getDrawingToolMeta(tool);
        if (meta.interaction === "multipoint" && draftAnchors.length >= 2) {
          finishDrawing(tool as PlacedDrawingKind, draftAnchors);
          return;
        }
      }

      if ((ev.metaKey || ev.ctrlKey) && ev.code === "KeyZ") {
        ev.preventDefault();
        if (ev.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (ev.ctrlKey && ev.code === "KeyY") {
        ev.preventDefault();
        handleRedo();
        return;
      }

      if (ev.altKey && !ev.metaKey && !ev.ctrlKey) {
        if (ev.code === "KeyT" && !ev.shiftKey) {
          ev.preventDefault();
          setActiveTool("trendline");
        } else if (ev.code === "KeyH" && !ev.shiftKey) {
          ev.preventDefault();
          setActiveTool("horizontal_line");
        } else if (ev.code === "KeyJ" && !ev.shiftKey) {
          ev.preventDefault();
          setActiveTool("horizontal_ray");
        } else if (ev.code === "KeyV" && !ev.shiftKey) {
          ev.preventDefault();
          setActiveTool("vertical_line");
        } else if (ev.code === "KeyC" && !ev.shiftKey) {
          ev.preventDefault();
          setActiveTool("crossline");
        } else if (ev.code === "KeyF" && !ev.shiftKey) {
          ev.preventDefault();
          setActiveTool("fib_retracement");
        } else if (ev.code === "KeyR" && ev.shiftKey) {
          ev.preventDefault();
          setActiveTool("box_zone");
        }
      }
    };

    const onWindowKeyUp = (ev: KeyboardEvent) => {
      if (ev.key === "Shift") {
        shiftPressedRef.current = false;
        pointerSurface.style.pointerEvents = "";
        pointerSurface.style.cursor = "";
        if (activeToolRef.current === "cursor" && drawingCrosshairPx !== null) {
          drawingCrosshairPx = null;
          pendingPrimitiveDirty = true;
          scheduleFlush();
        }
      }
    };

    requestOverlayRedrawRef.current = () => {
      primitive.requestUpdate();
    };

    syncCrosshairMagnetRef.current = () => {
      const tool = activeToolRef.current;
      if (tool === "cursor" && !shiftPressedRef.current) {
        if (!lastCrosshairHover) return;
        const rawPrice = candleSeries.coordinateToPrice(lastCrosshairHover.rawY);
        if (rawPrice === null || !Number.isFinite(rawPrice)) return;
        const nextPrice = magnetRef.current
          ? resolveSnapPriceForBar(rawPrice, lastCrosshairHover.bar)
          : rawPrice;
        lastCrosshairPriceRef.current = nextPrice;
        try {
          chart.setCrosshairPosition(nextPrice, lastCrosshairHover.time, candleSeries);
        } catch {
          // Ignore if bar time is not currently indexed
        }
        return;
      }
      if (lastDrawingPointerClient && !zoomBox) {
        const rect = el.getBoundingClientRect();
        let cx = lastDrawingPointerClient.clientX - rect.left - chart.priceScale("left").width();
        let cy = lastDrawingPointerClient.clientY - rect.top;
        if (magnetRef.current) {
          const snapped = toAnchorFromPointer(
            lastDrawingPointerClient.clientX,
            lastDrawingPointerClient.clientY,
            {
              shiftKey: lastDrawingPointerClient.shiftKey,
              metaKey: cmdHeldRef.current,
              ctrlKey: false,
              tool,
              originAnchor: draftAnchors.length > 0 ? draftAnchors[draftAnchors.length - 1] : undefined,
            },
          );
          if (snapped) {
            const sy = candleSeries.priceToCoordinate(Number(snapped.priceTick) * tickFloat);
            const sx = timeSecToCoordinateExt(chart, activeCandles, snapped.timeSec, barSecStep);
            if (sy !== null && Number.isFinite(Number(sy))) cy = Number(sy);
            if (sx !== null && Number.isFinite(sx)) cx = sx;
          }
        }
        drawingCrosshairPx = { x: cx, y: cy };
        pendingPrimitiveDirty = true;
        scheduleFlush();
      }
    };

    const toPixel = (anchor: AnchorPoint): { x: number | null; y: number | null } => {
      const xCoord = timeSecToCoordinateExt(chart, activeCandles, anchor.timeSec, barSecStep);
      const yCoord = candleSeries.priceToCoordinate(Number(anchor.priceTick) * tickFloat);
      return {
        x: xCoord,
        y: yCoord === null ? null : Number(yCoord),
      };
    };

    let dragState: {
      drawingId: string;
      hitKind: "anchor" | "body";
      anchorIndex: number;
      positionHandle?: PositionHandle;
      original: DrawingObject;
      rectangleHandle?: RectangleHandle;
      startAnchor: AnchorPoint;
      origAnchors: AnchorPoint[];
      moved: boolean;
    } | null = null;

    let pendingSelectDrawing: { id: string; startX: number; startY: number } | null = null;

    const getVisibleDrawingsForHit = (): DrawingObject[] => {
      if (drawingsHiddenRef.current) return [];
      return drawingEngineRef.current!
        .list(symbol)
        .filter((d) => !d.hidden && isTimeframeVisible(timeframe, d.visibility, barType));
    };

    const onHostPointerDownCapture = (ev: PointerEvent) => {
      pendingSelectDrawing = null;
      if (ev.button !== 0) return;
      // Never intercept clicks on the left/right price scales or bottom time scale
      // so dragging/double-clicking the axis always resizes the chart instead of hitting drawings.
      if (!isInsideChartPlotArea(ev.clientX, ev.clientY)) return;
      if (replayCutModeRef.current && fullCandles.length > 0) {
        const rect = el.getBoundingClientRect();
        const px = ev.clientX - rect.left - chart.priceScale("left").width();
        const logical = chart.timeScale().coordinateToLogical(px);
        if (logical !== null && Number.isFinite(Number(logical))) {
          const idx = Math.max(0, Math.min(fullCandles.length - 1, Math.round(Number(logical))));
          onReplayPickBarIndexRef.current?.(idx);
          ev.stopPropagation();
          ev.preventDefault();
          return;
        }
      }
      if (activeToolRef.current !== "cursor" || shiftPressedRef.current) return;
      const rect = el.getBoundingClientRect();
      const leftScaleW = chart.priceScale("left").width();
      const rightScaleW = chart.priceScale("right").width();
      const timeScaleH = chart.timeScale().height();
      const plotW = Math.max(1, rect.width - leftScaleW - rightScaleW);
      const plotH = Math.max(1, rect.height - timeScaleH);
      const px = ev.clientX - rect.left - leftScaleW;
      const py = ev.clientY - rect.top;
      const visibleDrawings = getVisibleDrawingsForHit();
      const selected = visibleDrawings.find((drawing) => drawing.id === selectedDrawingIdRef.current);
      const selectedHit = selected && !drawingsLockedRef.current && !selected.locked
        ? hitTestDrawing([selected], px, py, toPixel, plotW, plotH)
        : null;
      const hit = selectedHit?.hitKind === "anchor"
        ? selectedHit
        : hitTestDrawing(visibleDrawings, px, py, toPixel, plotW, plotH);
      if (!hit) {
        if (selectedDrawingIdRef.current !== null) {
          setSelectedDrawingId(null);
          primitive.requestUpdate();
        }
        return; // Do NOT block LWC pan/zoom when clicking empty chart space
      }
      if (cursorStyleRef.current === "eraser") {
        if (!drawingsLockedRef.current && !hit.drawing.locked) {
          drawingEngineRef.current!.remove(hit.drawing.id);
          if (selectedDrawingIdRef.current === hit.drawing.id) {
            setSelectedDrawingId(null);
          }
          syncHistoryMeta();
          setDrawingVersion((v) => v + 1);
          primitive.requestUpdate();
          showToast("Drawing erased");
        }
        ev.stopPropagation();
        ev.preventDefault();
        return;
      }
      const isBoxKind =
        hit.drawing.kind === "box_zone" ||
        hit.drawing.kind === "rotated_rectangle" ||
        hit.drawing.kind === "price_range" ||
        hit.drawing.kind === "date_range" ||
        hit.drawing.kind === "date_price_range" ||
        hit.drawing.kind === "fixed_range_vp" ||
        hit.drawing.kind === "anchored_vp";
      const wasSelected = selectedDrawingIdRef.current === hit.drawing.id;
      if (isBoxKind && !wasSelected) {
        // Click-to-select first: allow panning the chart freely inside unselected boxes;
        // a clean click (< 5px movement) selects the box so the next drag moves or resizes it.
        pendingSelectDrawing = { id: hit.drawing.id, startX: ev.clientX, startY: ev.clientY };
        return;
      }

      setSelectedDrawingId(hit.drawing.id);
      setDrawingVersion((v) => v + 1);
      primitive.requestUpdate();

      if (drawingsLockedRef.current || hit.drawing.locked) return;
      const startAnchor = toAnchorFromPointer(ev.clientX, ev.clientY, { metaKey: ev.metaKey, ctrlKey: ev.ctrlKey });
      if (!startAnchor) return;

      ev.stopPropagation();
      ev.preventDefault();
      dragState = {
        drawingId: hit.drawing.id,
        hitKind: hit.hitKind,
        anchorIndex: hit.anchorIndex,
        positionHandle: hit.positionHandle,
        original: hit.drawing,
        rectangleHandle: hit.rectangleHandle,
        startAnchor,
        origAnchors: hit.drawing.anchors.map((a) => ({ ...a })),
        moved: false,
      };
    };

    const onHostPointerMoveWindow = (ev: PointerEvent) => {
      if (!dragState) return;
      const cur = toAnchorFromPointer(ev.clientX, ev.clientY, { metaKey: ev.metaKey, ctrlKey: ev.ctrlKey });
      if (!cur) return;
      ev.preventDefault();
      let nextAnchors: AnchorPoint[];
      if (dragState.positionHandle) {
        previewDrawingRef.current = { ...dragState.original, ...resizePosition(dragState.original, dragState.positionHandle, cur) };
        dragState.moved = true;
        primitive.requestUpdate();
        return;
      }
      if (dragState.rectangleHandle) {
        nextAnchors = resizeRectangle(dragState.origAnchors, dragState.rectangleHandle, cur);
      } else if (dragState.hitKind === "anchor" && dragState.anchorIndex >= 0) {
        nextAnchors = dragState.origAnchors.map((a, idx) =>
          idx === dragState!.anchorIndex ? cur : { ...a },
        );
      } else {
        const dt = cur.timeSec - dragState.startAnchor.timeSec;
        const dp = cur.priceTick - dragState.startAnchor.priceTick;
        nextAnchors = dragState.origAnchors.map((a) => ({
          timeSec: a.timeSec + dt,
          priceTick: a.priceTick + dp > 1n ? a.priceTick + dp : 1n,
        }));
      }
      dragState.moved = true;
      drawingEngineRef.current!.setAnchorsSilent(dragState.drawingId, nextAnchors);
      primitive.requestUpdate();
    };

    const onHostPointerUpWindow = (ev: PointerEvent) => {
      if (pendingSelectDrawing) {
        const pending = pendingSelectDrawing;
        pendingSelectDrawing = null;
        if (Math.hypot(ev.clientX - pending.startX, ev.clientY - pending.startY) < 5) {
          setSelectedDrawingId(pending.id);
          setDrawingVersion((v) => v + 1);
          primitive.requestUpdate();
        }
      }
      if (!dragState) return;
      const done = dragState;
      dragState = null;
      if (done.moved) {
        const current = drawingEngineRef.current!.getById(done.drawingId);
        if (current) {
          if (done.positionHandle && previewDrawingRef.current) {
            const { kind, anchors, position, rrRatio } = previewDrawingRef.current;
            drawingEngineRef.current!.update(done.drawingId, { kind, anchors, position, rrRatio });
            previewDrawingRef.current = null;
          } else drawingEngineRef.current!.commitMove(done.drawingId, done.origAnchors, current.anchors);
          syncHistoryMeta();
          setDrawingVersion((v) => v + 1);
        }
      }
    };

    const cancelDrag = () => {
      pendingSelectDrawing = null;
      if (!dragState) return;
      if (!dragState.positionHandle) drawingEngineRef.current!.setAnchorsSilent(dragState.drawingId, dragState.origAnchors);
      dragState = null;
      previewDrawingRef.current = null;
      primitive.requestUpdate();
    };

    const onHostDoubleClickCapture = (ev: MouseEvent) => {
      if (activeToolRef.current !== "cursor") return;
      if (!isInsideChartPlotArea(ev.clientX, ev.clientY)) return;
      const rect = el.getBoundingClientRect();
      const leftScaleW = chart.priceScale("left").width();
      const rightScaleW = chart.priceScale("right").width();
      const timeScaleH = chart.timeScale().height();
      const plotW = Math.max(1, rect.width - leftScaleW - rightScaleW);
      const plotH = Math.max(1, rect.height - timeScaleH);
      const px = ev.clientX - rect.left - leftScaleW;
      const py = ev.clientY - rect.top;
      const hit = hitTestDrawing(getVisibleDrawingsForHit(), px, py, toPixel, plotW, plotH);
      if (hit) {
        ev.stopPropagation();
        ev.preventDefault();
        setSelectedDrawingId(hit.drawing.id);
        setDrawingSettingsOpen(true);
      }
    };

    const onDeleteSelectedKey = (ev: KeyboardEvent) => {
      if (!keyboardActiveRef.current) return;
      if (ev.key !== "Delete" && ev.key !== "Backspace") return;
      const target = ev.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const selId = selectedDrawingIdRef.current;
      if (!selId) return;
      ev.preventDefault();
      if (drawingEngineRef.current!.remove(selId)) {
        setSelectedDrawingId(null);
        setDrawingSettingsOpen(false);
        syncHistoryMeta();
        setDrawingVersion((v) => v + 1);
        primitive.requestUpdate();
      }
    };

    el.addEventListener("pointerdown", onHostPointerDownCapture, { capture: true });
    el.addEventListener("dblclick", onHostDoubleClickCapture, { capture: true });
    window.addEventListener("pointermove", onHostPointerMoveWindow);
    window.addEventListener("pointerup", onHostPointerUpWindow);
    window.addEventListener("pointercancel", cancelDrag);
    window.addEventListener("keydown", onDeleteSelectedKey);

    const onPointerLeave = () => {
      lastDrawingPointerClient = null;
      if (drawingCrosshairPx !== null) {
        drawingCrosshairPx = null;
        pendingPrimitiveDirty = true;
        scheduleFlush();
      }
    };

    pointerSurface.addEventListener("pointerdown", onPointerDown);
    pointerSurface.addEventListener("pointermove", onPointerMove);
    pointerSurface.addEventListener("pointerup", onPointerUp);
    pointerSurface.addEventListener("pointerleave", onPointerLeave);
    pointerSurface.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("keydown", onWindowKeyDown);
    window.addEventListener("keyup", onWindowKeyUp);

    let resizeRafId = 0;
    let pendingResizeW = 0;
    let pendingResizeH = 0;
    let lastChartW = 0;
    let lastChartH = 0;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.floor(entry.contentRect.width);
      const h = Math.floor(entry.contentRect.height);
      if (w <= 0 || h <= 0) return;
      pendingResizeW = w;
      pendingResizeH = h;
      if (resizeRafId !== 0) return;
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        if (pendingResizeW === lastChartW && pendingResizeH === lastChartH) return;
        lastChartW = pendingResizeW;
        lastChartH = pendingResizeH;
        chart.resize(lastChartW, lastChartH);
        scheduleFlush();
      });
    });
    ro.observe(el);

    if (replayOpenRef.current && fullCandles.length > 0) applyReplayCutoff();
    else notifyReplayDataset();
    scheduleFlush();

    return () => {
      if (resizeRafId !== 0) {
        cancelAnimationFrame(resizeRafId);
        resizeRafId = 0;
      }
      clearHistoryFade();
      if (olderHistoryUiTimer !== null) {
        clearTimeout(olderHistoryUiTimer);
        olderHistoryUiTimer = null;
      }
      if (historyAutoContinueTimer !== null) {
        clearTimeout(historyAutoContinueTimer);
        historyAutoContinueTimer = null;
      }
      if (historyPrewarmTimer !== null) {
        clearTimeout(historyPrewarmTimer);
        historyPrewarmTimer = null;
      }
      if (cachePersistTimer !== null) {
        clearTimeout(cachePersistTimer);
        cachePersistTimer = null;
      }
      setLoadingOlderHistoryUi(false);
      backfillAbort.abort();
      unsub();
      ro.disconnect();
      requestOverlayRedrawRef.current = null;
      applyReplayCutoffRef.current = null;
      syncCrosshairMagnetRef.current = null;
      tpoRef.current = null;
      el.removeEventListener("pointerdown", onHostPointerDownCapture, { capture: true });
      el.removeEventListener("dblclick", onHostDoubleClickCapture, { capture: true });
      window.removeEventListener("pointermove", onHostPointerMoveWindow);
      window.removeEventListener("pointerup", onHostPointerUpWindow);
      window.removeEventListener("pointercancel", cancelDrag);
      previewDrawingRef.current = null;
      window.removeEventListener("keydown", onDeleteSelectedKey);
      pointerSurface.removeEventListener("pointerdown", onPointerDown);
      pointerSurface.removeEventListener("pointermove", onPointerMove);
      pointerSurface.removeEventListener("pointerup", onPointerUp);
      pointerSurface.removeEventListener("pointerleave", onPointerLeave);
      pointerSurface.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("keydown", onWindowKeyDown);
      window.removeEventListener("keyup", onWindowKeyUp);
      if (rafId !== 0) cancelAnimationFrame(rafId);
      candleSeries.detachPrimitive(primitive);
      priceLinesRef.current = [];
      alertPriceLinesRef.current.clear();
      studyLayersRef.current.clear();
      studyCandleColorsRef.current.clear();
      refreshStudyCandleColorsRef.current = null;
      studyLineSeriesRef.current.clear();
      vwapBandSeriesRef.current.clear();
      vwapFillsRef.current = [];
      studyPanesRef.current.clear();
      chartApiRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      volumeRefreshRef.current = null;
      overlay.dispose();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleRangeWithAlerts);
      syncAlertBadgePositionsRef.current = () => {};
      emitDataWindowRef.current = () => {};
      window.removeEventListener("avalon-crosshair",followPeer);
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, symbol, timeframe, tickSizeE9, dataSource, barType]);

  useEffect(() => {
    const chart = chartApiRef.current;
    if (!chart) return;
    const map = studyLineSeriesRef.current;
    const layers = studyLayersRef.current;
    const barColors = new Map<number, string>();
    const paneMap = studyPanesRef.current;
    const wanted = new Map(studyOverlays.map(s => [s.id, s.overlay !== false]));
    for (const [id, series] of map.entries()) {
      if (!wanted.has(id) || wanted.get(id) === paneMap.has(id)) {
        layers.get(id)?.dispose();
        layers.delete(id);
        try {
          chart.removeSeries(series);
        } catch {
          // Series may already have been detached when its pane closed
        }
        map.delete(id);
        const oscPane = paneMap.get(id);
        if (oscPane) {
          try {
            const idx = oscPane.paneIndex();
            if (idx > 0 && chart.panes()[idx] === oscPane) chart.removePane(idx);
          } catch {
            // Pane already removed
          }
          paneMap.delete(id);
        }
      }
    }
    const times = latestTimesRef.current;
    const fills: VwapFill[] = [];
    const wantedBands = new Set<string>();
    const bandSeries = vwapBandSeriesRef.current;
    const latestMap = new Map<string, number>();
    for (const st of studyOverlays) {
      const isOverlay = st.overlay !== false;
      let series = map.get(st.id);
      if (!series) {
        const resolvedStudyColor = hexWithOpacity(st.color, st.opacity ?? 1);
        if (isOverlay) {
          series = chart.addSeries(LineSeries, {
            color: resolvedStudyColor,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            priceScaleId: "right",
          });
        } else {
          // Dedicated LWC v5 sub-pane for oscillators (RSI, CVD, Footprint Delta)
          const pane = chart.addPane();
          pane.setStretchFactor(0.28);
          series = pane.addSeries(LineSeries, {
            color: resolvedStudyColor,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            priceScaleId: "right",
          });
          if (!st.artifact && st.id.startsWith("wilder_rsi")) {
            series.createPriceLine({
              price: 70,
              color: "rgba(148, 163, 184, 0.35)",
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: "70",
            });
            series.createPriceLine({
              price: 30,
              color: "rgba(148, 163, 184, 0.35)",
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: "30",
            });
          }
          paneMap.set(st.id, pane);
        }
        map.set(st.id, series);
      }
      const visible = !hiddenStudyIds.has(st.id) && isTimeframeVisible(timeframe, st.visibility, barType)
        && !(st.vwap?.hideOnDaily && timeframeToSeconds(timeframe) >= 86_400);
      const scale = effectiveSettings.scales.scalesPlacement === "left" ? "left" : "right";
      const vwap = st.vwap;
      const vwapValues = vwap ? calculateVwap(latestCandlesRef.current, volumeHistoryRef.current, timeframe, st.source ?? "hlc3", vwap) : null;
      const plotTimes = vwapValues && vwapValues.length > times.length && times.length > 0 ? [...times] : times;
      while (plotTimes.length > 0 && vwapValues && plotTimes.length < vwapValues.length) {
        plotTimes.push(timeframeBucketCloseSec(plotTimes[plotTimes.length - 1], timeframe) as UTCTimestamp);
      }
      if (vwap && vwapValues && visible && plotTimes.length) {
        for (const [index, band] of vwap.bands.entries()) {
          if (!band.enabled) continue;
          if (band.fill) fills.push({ color: band.fillColor, opacity: band.fillOpacity,
            points: vwapValues.map((point, i) => point && ({
              time: plotTimes[i], anchor: point.anchor,
              lower: point.value - point.distance * band.multiplier,
              upper: point.value + point.distance * band.multiplier,
            })) });
          for (const direction of ["upper", "lower"] as const) {
            if (!band[direction]) continue;
            const key = `${st.id}:${index}:${direction}`;
            wantedBands.add(key);
            let line = bandSeries.get(key);
            if (!line) {
              line = chart.addSeries(LineSeries, { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
              bandSeries.set(key, line);
            }
            const style = band[`${direction}Style`];
            line.applyOptions({ priceScaleId: scale, color: hexToRgba(band[`${direction}Color`]), lineWidth: 1,
              lineStyle: style === "dashed" ? LineStyle.Dashed : style === "dotted" ? LineStyle.Dotted : LineStyle.Solid });
            line.setData(vwapValues.map((point, i) => point ? {
              time: plotTimes[i], value: point.value + point.distance * band.multiplier * (direction === "upper" ? 1 : -1),
            } : { time: plotTimes[i] }));
          }
        }
      }
      const artifact = st.artifact?.version === 1 ? st.artifact : undefined;
      const artifactTimes = artifact?.barTimes?.length ? artifact.barTimes as UTCTimestamp[] : times;
      const primary = artifact?.plots[0];
      const primaryStyle = primary ? st.plotStyles?.[primary.id] : undefined;
      const primaryShown = primaryStyle?.visible !== false;
      const color = hexWithOpacity(primaryStyle?.color ?? st.color, st.opacity ?? 1);
      const lwcLineStyle =
        st.lineStyle === "dashed" ? LineStyle.Dashed
          : st.lineStyle === "dotted" ? LineStyle.Dotted : LineStyle.Solid;
      series.applyOptions({
        color,
        lineWidth: st.lineWidth ?? 2,
        lineStyle: lwcLineStyle,
        lineVisible: primaryShown && (!primary || primary.kind === "line"),
        priceLineVisible: primaryShown && (st.showPriceLine ?? false),
        visible: visible && vwap?.showLine !== false,
        ...(isOverlay ? { priceScaleId: scale } : {}),
        priceFormat: st.precision === undefined ? { type: "price" } : { type: "price", precision: st.precision, minMove: 10 ** -st.precision },
        lastValueVisible: primaryShown && (st.showPriceLabel ?? true) && effectiveSettings.scales.indicatorsLabel === "value",
      });
      if (artifact) {
        const withDecorations = artifact.plots.length > 1 || artifact.plots.some(plot =>
          (plot.kind !== "line" && !vwap) || plot.markers?.length)
          || artifact.hlines.length || artifact.fillBands.length || artifact.drawings.length || artifact.tables.length;
        if (withDecorations) {
          let layer = layers.get(st.id);
          if (!layer) {
            layer = new StudyArtifactLayer(chart, series as ISeriesApi<SeriesType>);
            layers.set(st.id, layer);
          }
          layer.update({
            artifact, times: artifactTimes, paneIndex: paneMap.get(st.id)?.paneIndex() ?? 0,
            color, scale: isOverlay ? scale : "right", visible, plotStyles: st.plotStyles,
          });
        } else {
          layers.get(st.id)?.dispose();
          layers.delete(st.id);
        }
        if (visible) {
          artifact.barColors.forEach((color, i) => {
            if (color && artifactTimes[i] !== undefined) barColors.set(artifactTimes[i], color);
          });
        }
      } else {
        layers.get(st.id)?.dispose();
        layers.delete(st.id);
      }

      const values = vwapValues ? vwapValues.map(point => point?.value ?? null) : primary?.values ?? st.values;
      const pts = primary && !vwapValues
        ? studyPlotPoints(primary, artifactTimes)
        : studyPlotPoints({ id: "main", kind: "line", title: st.label, values }, plotTimes);
      for (let i = values.length - 1; i >= 0; i--) {
        const latest = finiteStudySample(values[i]);
        if (latest !== null) {
          latestMap.set(st.id, latest);
          break;
        }
      }
      series.setData(pts);
    }
    for (const [key, line] of bandSeries) {
      if (!wantedBands.has(key)) {
        chart.removeSeries(line);
        bandSeries.delete(key);
      }
    }
    const previousColors = studyCandleColorsRef.current;
    if (previousColors.size !== barColors.size || [...barColors].some(([time, color]) => previousColors.get(time) !== color)) {
      studyCandleColorsRef.current = barColors;
      refreshStudyCandleColorsRef.current?.();
    }
    vwapFillsRef.current = fills;
    requestOverlayRedrawRef.current?.();
    studyLatestRef.current = latestMap;
  }, [studyOverlays, hiddenStudyIds, symbol, timeframe, dataSource, barType, effectiveSettings.scales.indicatorsLabel, effectiveSettings.scales.scalesPlacement]);

  const handleToggleVisibility = (key: keyof OverlayVisibility) => {
    if (onToggleOverlayVisibility) {
      onToggleOverlayVisibility(key);
    } else {
      setLocalVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
    }
  };

  const toggleOrderflowLayerHidden = (key: keyof OverlayVisibility) => {
    setHiddenOrderflowLayers((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleStudyVisibility = (id: string) => {
    setHiddenStudyIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectScaleMode = (mode: PriceScaleMode) => {
    setPriceScaleMode(mode);
    onLogScaleChange?.(mode === PriceScaleMode.Logarithmic);
  };

  const symMeta = getSymbolMeta(symbol);
  const precisionDigits = getPrecisionDigits(effectiveSettings, symMeta.decimals);
  const formatPriceValue = (p: number) =>
    p.toLocaleString("en-US", {
      minimumFractionDigits: precisionDigits,
      maximumFractionDigits: precisionDigits,
    });

  const handleChartContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = hostRef.current;
    const cs = candleSeriesRef.current;
    let tpoMergeDay: number | undefined;
    let tpoUnmergeDays: readonly number[] | undefined;
    let price = latestCandlesRef.current[latestCandlesRef.current.length - 1]?.close ?? symMeta.basePrice;
    if (el && cs) {
      const rect = el.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const computed = cs.coordinateToPrice(y);
      if (computed !== null && Number.isFinite(computed)) {
        price = computed;
      }
    }
    const chart = chartApiRef.current;
    const tpo = tpoRef.current;
    const { settings, merges } = tpoOptionsRef.current;
    const range = chart?.timeScale().getVisibleRange();
    if (el && cs && chart && tpo && visibilityRef.current.tpo &&
        (!settings.intradayOnly || timeframeToSeconds(timeframe) < 86_400) &&
        typeof range?.from === "number" && typeof range.to === "number") {
      const rect = el.getBoundingClientRect();
      const tickSize = Number(tickSizeE9) / 1e9;
      const profile = hitTestTpoProfile(
        tpo.visible(range.from, range.to, merges, settings.valueArea, settings.blockMinutes),
        {
          timeToX: (time) => timeSecToCoordinateExt(chart, latestCandlesRef.current, time, timeframeToSeconds(timeframe)),
          priceToY: (price) => cs.priceToCoordinate(price),
        },
        tickSize,
        chart.timeScale().width(),
        e.clientX - rect.left - chart.priceScale("left").width(),
        e.clientY - rect.top,
      );
      if (profile) {
        const day = profile.days[0] ?? alignTimeSecToTimeframe(profile.time, "D");
        if (tpo.days().some((previous) => previous < day)) tpoMergeDay = day;
        if (profile.days.length > 1) tpoUnmergeDays = profile.days;
      }
    }
    const menuWidth = 296;
    const tpoMenuItems = (tpoMergeDay !== undefined ? 1 : 0) + (tpoUnmergeDays ? 1 : 0);
    const menuHeight = 464 + (tpoMenuItems > 0 ? 6 + tpoMenuItems * 28 : 0);
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight));
    setContextMenu({
      x,
      y,
      price,
      formattedPrice: formatPriceValue(price),
      tpoMergeDay,
      tpoUnmergeDays,
    });
  };

  const updateTpoMerges = (merges: number[]) => {
    setTpoMergesBySymbol((current) => ({ ...current, [symbol]: merges }));
    saveTpoPreference(`merges.${symbol}`, merges);
  };

  const handleResetView = () => {
    setAutoScale(true);
    setInvertScale(false);
    setPriceScaleMode(PriceScaleMode.Normal);
    onLogScaleChange?.(false);
    chartApiRef.current?.timeScale().fitContent();
    showToast("Chart view reset");
  };

  const clampBarCoords = useCallback((x: number, y: number): { x: number; y: number } => {
    const container = floatingBarHost ?? chartContainerRef.current;
    const bar = floatingBarRef.current;
    const cw = container?.clientWidth ?? 960;
    const ch = container?.clientHeight ?? 600;
    const bw = bar?.offsetWidth ?? 420;
    const bh = bar?.offsetHeight ?? 40;
    return {
      x: Math.max(8, Math.min(Math.max(8, cw - bw - 8), Math.round(x))),
      y: Math.max(8, Math.min(Math.max(8, ch - bh - 8), Math.round(y))),
    };
  }, [floatingBarHost]);

  const hasPositionedFavorites = floatingBarPos !== null;
  useEffect(() => {
    const container = floatingBarHost ?? chartContainerRef.current;
    const bar = floatingBarRef.current;
    if (!hasPositionedFavorites || !showFloatingBar || !container || !bar) return;

    const keepBarInChart = () => {
      setFloatingBarPos((current) => {
        if (!current) return current;
        const next = clampBarCoords(current.x, current.y);
        return next.x === current.x && next.y === current.y ? current : next;
      });
    };
    keepBarInChart();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(keepBarInChart);
    observer.observe(container);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [clampBarCoords, floatingBarHost, hasPositionedFavorites, showFloatingBar]);

  useEffect(() => {
    if (pendingTextAnnotation) {
      pendingTextInputRef.current?.focus();
    }
  }, [pendingTextAnnotation]);

  const handleBarGripPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const container = floatingBarHost ?? chartContainerRef.current;
    const bar = floatingBarRef.current;
    if (!container || !bar) return;
    const cRect = container.getBoundingClientRect();
    const bRect = bar.getBoundingClientRect();
    const currentX = floatingBarPos ? floatingBarPos.x : bRect.left - cRect.left;
    const currentY = floatingBarPos ? floatingBarPos.y : bRect.top - cRect.top;
    barDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: currentX,
      startY: currentY,
    };
    setIsDraggingBar(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleBarGripPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = barDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    setFloatingBarPos(clampBarCoords(drag.startX + dx, drag.startY + dy));
  };

  const handleBarGripPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = barDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    barDragRef.current = null;
    setIsDraggingBar(false);
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    const finalPos = clampBarCoords(drag.startX + dx, drag.startY + dy);
    setFloatingBarPos(finalPos);
    try {
      window.localStorage?.setItem("avalon.floating_bar_pos.v2", JSON.stringify(finalPos));
    } catch {
      // ignore
    }
  };

  const handleBarGripKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = e.shiftKey ? 32 : 12;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = -step;
    else if (e.key === "ArrowDown") dy = step;
    else return;
    e.preventDefault();
    const container = floatingBarHost ?? chartContainerRef.current;
    const bar = floatingBarRef.current;
    const cRect = container?.getBoundingClientRect();
    const bRect = bar?.getBoundingClientRect();
    const baseX = floatingBarPos ? floatingBarPos.x : cRect && bRect ? bRect.left - cRect.left : 200;
    const baseY = floatingBarPos ? floatingBarPos.y : cRect && bRect ? bRect.top - cRect.top : 12;
    const next = clampBarCoords(baseX + dx, baseY + dy);
    setFloatingBarPos(next);
    try {
      window.localStorage?.setItem("avalon.floating_bar_pos.v2", JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const activeFavorites = favoriteTools ?? DEFAULT_FAVORITE_TOOLS;

  const showWatermark =
    effectiveSettings.canvas.watermark === "always" ||
    (effectiveSettings.canvas.watermark === "replay" && replayOpen);

  const showBuySellButtons =
    effectiveSettings.statusLine.buySellButtons || effectiveSettings.trading.buySellButtons;

  const statusBgStyle = effectiveSettings.statusLine.background
    ? {
        backgroundColor: hexToRgba(
          effectiveSettings.canvas.backgroundColor,
          Math.max(0.05, Math.min(0.95, effectiveSettings.statusLine.backgroundOpacity / 100)),
        ),
      }
    : undefined;

  const floatingBarContent = () => (
    <div ref={floatingBarRef} role="toolbar" aria-label="Favorite drawing tools"
      style={floatingBarPos ? { left: `${floatingBarPos.x}px`, top: `${floatingBarPos.y}px` } : undefined}
      className={`absolute ${floatingBarHost ? "z-[60]" : "z-25"} flex max-w-[calc(100%_-_1rem)] items-center gap-0.5 rounded-xl border border-[#2a2e39] bg-[#1e222d] px-1.5 py-1 shadow-[0_12px_32px_rgba(0,0,0,0.62)] select-none ${floatingBarPos ? "" : "bottom-9 left-1/2 -translate-x-1/2"}`}>
      <button type="button" aria-label="Drag favorites toolbar" title="Drag to move toolbar (or use Arrow keys)"
        onPointerDown={handleBarGripPointerDown} onPointerMove={handleBarGripPointerMove} onPointerUp={handleBarGripPointerUp}
        onPointerCancel={handleBarGripPointerUp} onKeyDown={handleBarGripKeyDown}
        className={`mr-0.5 flex h-7 w-5 shrink-0 items-center justify-center rounded focus-visible:outline-2 focus-visible:outline-sky-400 ${isDraggingBar ? "cursor-grabbing text-[#e6e8ee]" : "cursor-grab text-[#62697a] hover:text-[#b2b8c7]"}`}>
        <svg aria-hidden="true" viewBox="0 0 12 16" className="h-3.5 w-2.5" fill="currentColor"><circle cx="3.5" cy="3" r="1.1" /><circle cx="8.5" cy="3" r="1.1" /><circle cx="3.5" cy="8" r="1.1" /><circle cx="8.5" cy="8" r="1.1" /><circle cx="3.5" cy="13" r="1.1" /><circle cx="8.5" cy="13" r="1.1" /></svg>
      </button>
      <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto px-0.5 [scrollbar-width:none]">
        {activeFavorites.map((toolKind) => {
          const meta = getDrawingToolMeta(toolKind);
          const active = (floatingBarTool ?? activeTool) === toolKind;
          return <button key={toolKind} type="button" title={meta.shortcut ? `${meta.label} (${meta.shortcut})` : meta.label}
            aria-label={`Quick select ${meta.label}`} aria-pressed={active}
            onClick={() => (onFloatingBarSelectTool ?? setActiveTool)(active ? "cursor" : toolKind)}
            className={active ? "flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#2962ff]/18 text-[#2962ff] focus-visible:outline-2 focus-visible:outline-sky-400" : "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#b8becd] hover:bg-[#2a2e39] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"}>
            <DrawingToolIcon kind={toolKind} className="h-[17px] w-[17px]" />
          </button>;
        })}
      </div>
    </div>
  );

  return (
    <div
      style={{ backgroundColor: "#0d1016" }}
      className="relative flex h-full w-full flex-col"
    >
      <Studies active={keyboardActive} chart={chartApiRef} bars={latestCandlesRef} volumes={volumeHistoryRef}/>
      {showInlineToolbar && (
        <ChartOverlayToolbar
          visibility={visibility}
          activeTool={activeTool}
          magnetEnabled={effectiveMagnet}
          canUndo={historyMeta.canUndo}
          canRedo={historyMeta.canRedo}
          drawingCount={historyMeta.count}
          rendererLabel={rendererLabel}
          onToggleVisibility={handleToggleVisibility}
          onSelectTool={setActiveTool}
          onToggleMagnet={toggleMagnet}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onClearDrawings={handleClear}
        />
      )}

      <div
        ref={chartContainerRef}
        className="relative flex-1 overflow-hidden"
        onContextMenu={handleChartContextMenu}
      >
        {paneId===1&&<PaperOverlay symbol={symbol} chart={chartApiRef} series={candleSeriesRef} candles={latestCandlesRef}/>}
        {/* Optional Replay / Always Clean-Room Watermark */}
        {showWatermark && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center select-none"
          >
            <div className="font-mono text-5xl font-bold tracking-widest text-white/[0.045]">
              {formatDisplaySymbol(symMeta.symbol)} · {timeframe}
            </div>
            {replayOpen && (
              <div className="mt-1 font-mono text-xs uppercase tracking-[0.35em] text-amber-300/20">
                Bar Replay
              </div>
            )}
          </div>
        )}

        {/* Transparent Top-Left Institutional Status Line */}
        <div
          style={{
            ...statusBgStyle,
            color: hexToRgba(effectiveSettings.canvas.scalesTextColor, effectiveSettings.canvas.scalesTextOpacity),
          }}
          className="pointer-events-none absolute left-3 top-2.5 z-20 flex flex-col gap-1 rounded px-1.5 py-1 select-none"
        >
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            {effectiveSettings.statusLine.logo && (
              <span
                aria-hidden="true"
                style={{ backgroundColor: symMeta.badgeColor, color: symMeta.badgeText }}
                className="flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold"
              >
                {symMeta.shortLabel.slice(0, 3)}
              </span>
            )}
            {effectiveSettings.statusLine.title && (
              <>
                {effectiveSettings.statusLine.titleMode !== "description" && (
                  <span className="font-semibold tracking-tight">
                    {formatDisplaySymbol(symMeta.symbol)}
                  </span>
                )}
                {effectiveSettings.statusLine.titleMode === "symbol_and_name" && (
                  <>
                    <span className="opacity-65">·</span>
                    <span className="opacity-85">{symMeta.name}</span>
                  </>
                )}
                {effectiveSettings.statusLine.titleMode === "description" && (
                  <span className="font-semibold tracking-tight">
                    {symMeta.name}
                  </span>
                )}
                <span className="opacity-65">·</span>
                <span className="font-mono opacity-85">{timeframe}</span>
                <span className="opacity-65">·</span>
                <span className="opacity-75">{symMeta.exchange}</span>
              </>
            )}
            {effectiveSettings.statusLine.openMarketStatus && (
              <>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#12332a]/90 px-2 py-0.5 text-[10px] font-medium text-[#2dd4bf]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#2dd4bf]" />
                  Open
                </span>
                <span className="rounded bg-[#342512]/90 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                  {symMeta.delayedLabel ?? "Paper Sim"}
                </span>
              </>
            )}
            {lockCursorByTime && (
              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-300 ring-1 ring-sky-500/30">
                Cursor Locked
              </span>
            )}
          </div>

          {(effectiveSettings.statusLine.chartValues ||
            effectiveSettings.statusLine.barChangeValues ||
            effectiveSettings.statusLine.volume) && (
            <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
              <span ref={ohlcRef} className="opacity-90" />
              <span className="text-[10px] opacity-60">{rendererLabel}</span>
            </div>
          )}

          {showBuySellButtons && (
            <div data-trade-buttons={new URLSearchParams(window.location.search).get("tradeButtons") || "filled"} className="pointer-events-none mt-0.5 flex items-center gap-1.5">
              <UiButton variant="ghost" size="xs"
                type="button"
                onClick={() => {
                  onSubmitOrderAtPrice?.("sell", "market");
                  showToast(`Sell 1 ${symbol} market submitted`);
                }}
                className={"pointer-events-auto " + (new URLSearchParams(window.location.search).get("tradeButtons") === "outline" ? "h-7 rounded-md border border-white/15 bg-[#16181f] px-3 text-[11px] text-[#ef8b8b] hover:bg-white/10" : new URLSearchParams(window.location.search).get("tradeButtons") === "split" ? "h-8 rounded-l-md rounded-r-none border-l-2 border-[#e97777] bg-[#202126] px-3 text-[11px] text-[#f4f4f5] hover:bg-[#303136]" : new URLSearchParams(window.location.search).get("tradeButtons") === "filled" ? "h-8 rounded-md bg-[#ad454b] px-3 text-[11px] text-white hover:bg-[#c4565b]" : "h-8 rounded-md bg-[#ad454b] px-3 text-[11px] text-white hover:bg-[#c4565b]")}
              >
                SELL MKT
              </UiButton>
              <UiButton variant="ghost" size="xs"
                type="button"
                onClick={() => {
                  onSubmitOrderAtPrice?.("buy", "market");
                  showToast(`Buy 1 ${symbol} market submitted`);
                }}
                className={"pointer-events-auto " + (new URLSearchParams(window.location.search).get("tradeButtons") === "outline" ? "h-7 rounded-md border border-white/15 bg-[#16181f] px-3 text-[11px] text-[#7fcbb1] hover:bg-white/10" : new URLSearchParams(window.location.search).get("tradeButtons") === "split" ? "-ml-1.5 h-8 rounded-l-none rounded-r-md border-l border-l-white/10 border-r-2 border-r-[#6dbd9e] bg-[#202126] px-3 text-[11px] text-[#f4f4f5] hover:bg-[#303136]" : new URLSearchParams(window.location.search).get("tradeButtons") === "filled" ? "h-8 rounded-md bg-[#28785f] px-3 text-[11px] text-white hover:bg-[#348e70]" : "h-8 rounded-md bg-[#28785f] px-3 text-[11px] text-white hover:bg-[#348e70]")}
              >
                BUY MKT
              </UiButton>
            </div>
          )}

          {effectiveSettings.statusLine.indicatorTitles && (
            <ActiveIndicatorsLegend
              textColor={hexToRgba(effectiveSettings.canvas.scalesTextColor, effectiveSettings.canvas.scalesTextOpacity)}
              studyOverlays={studyOverlays}
              hiddenStudyIds={hiddenStudyIds}
              showVolumeRow={showVolume}
              volumeHidden={volumeHidden || !isTimeframeVisible(timeframe, volumeConfig.visibility, barType)}
              volumeValues={volumeConfig.showStatusValue !== false}
              volumeLabel={volumeConfig.showStatusInputs !== false && volumeConfig.volume?.showAverage ? `Vol (${volumeConfig.period})` : "Vol"}
              onOpenVolumeSettings={() => setVolumeSettingsOpen(true)}
              volLegendRef={volLegendRef}
              studyValRefs={studyValRefs}
              activeOrderflowRows={[
                ...(visibility.vrvp
                  ? [
                      {
                        key: "vrvp" as const,
                        label: "Session Volume Profile",
                        badge: "VRVP",
                        color: "#38bdf8",
                      },
                    ]
                  : []),
                ...(visibility.footprint
                  ? [
                      {
                        key: "footprint" as const,
                        label: "Footprint Bid/Ask",
                        badge: "FP",
                        color: "#34d399",
                      },
                    ]
                  : []),
                ...(visibility.heatmap
                  ? [
                      {
                        key: "heatmap" as const,
                        label: "Order Book Heatmap",
                        badge: "L2",
                        color: "#fb923c",
                      },
                    ]
                  : []),
                ...(visibility.tradeBubbles
                  ? [
                      {
                        key: "tradeBubbles" as const,
                        label: "Large Trade Bubbles",
                        badge: "TAPE",
                        color: "#26a69a",
                      },
                    ]
                  : []),
                ...(visibility.deltaBubblesPro
                  ? [
                      {
                        key: "deltaBubblesPro" as const,
                        label: "Delta Bubbles Pro",
                        badge: "PRO",
                        color: "#ec4899",
                      },
                    ]
                  : []),
                ...(visibility.sessionVp
                  ? [
                      {
                        key: "sessionVp" as const,
                        label: "Session Volume Profile",
                        badge: "SVP",
                        color: "#38bdf8",
                      },
                    ]
                  : []),
                ...(visibility.deltaProfile
                  ? [
                      {
                        key: "deltaProfile" as const,
                        label: "Delta Profile",
                        badge: "ΔP",
                        color: "#10b981",
                      },
                    ]
                  : []),
                ...(visibility.cvdPane
                  ? [
                      {
                        key: "cvdPane" as const,
                        label: "CVD & Volume Delta",
                        badge: "CVD",
                        color: "#22d3ee",
                      },
                    ]
                  : []),
                ...(visibility.gexProfile
                  ? [
                      {
                        key: "gexProfile" as const,
                        label: "Deribit GEX Profile",
                        badge: "GEX",
                        color: "#34d399",
                      },
                    ]
                  : []),
                ...(visibility.expectedMove
                  ? [
                      {
                        key: "expectedMove" as const,
                        label: "Deribit Expected Move",
                        badge: "EM",
                        color: "#818cf8",
                      },
                    ]
                  : []),
                ...(visibility.tpo
                  ? [
                      {
                        key: "tpo" as const,
                        label: "TPO Market Profile",
                        badge: "TPO",
                        color: "#f59e0b",
                      },
                    ]
                  : []),
                ...(visibility.marketStructure
                  ? [
                      {
                        key: "marketStructure" as const,
                        label: "Market Structure (HH/HL/LH/LL)",
                        badge: "BOS",
                        color: "#089981",
                      },
                    ]
                  : []),
                ...(visibility.vwapKeyLevels
                  ? [
                      {
                        key: "vwapKeyLevels" as const,
                        label: `VWAP Key Levels (${vwapKeyLevelsConfig.source})`,
                        badge: "M/PW/W",
                        color: vwapKeyLevelsConfig.monthVwapColor,
                      },
                    ]
                  : []),
                ...(visibility.tradingSessions
                  ? [
                      {
                        key: "tradingSessions" as const,
                        label: `Trading Sessions (${tradingSessionsConfig.timezone.replace("America/", "").replace("Etc/", "").replace("_", " ")})`,
                        badge: /^(\d+)(s|m|h)$/i.test(timeframe) ? "TYO/LDN/NY" : "Intraday",
                        color: tradingSessionsConfig.newYorkColor,
                      },
                    ]
                  : []),
              ]}
              hiddenOrderflowLayers={hiddenOrderflowLayers}
              expanded={indicatorsLegendExpanded}
              indicatorInputs={effectiveSettings.statusLine.indicatorInputs}
              indicatorValues={effectiveSettings.statusLine.indicatorValues}
              formatPriceValue={formatPriceValue}
              onToggleExpanded={() => setIndicatorsLegendExpanded((v) => !v)}
              onToggleVolumeHidden={() => setVolumeHidden((v) => !v)}
              onRemoveVolume={() => {
                setVolumeHidden(false);
                setShowVolume(false);
              }}
              onToggleStudyHidden={toggleStudyVisibility}
              onRemoveStudy={onRemoveStudy}
              onOpenStudySettings={onOpenStudySettings}
              onToggleOrderflowHidden={toggleOrderflowLayerHidden}
              onOpenOrderflowSettings={openOrderflowSettingsByKey}
              onRemoveOrderflow={handleToggleVisibility}
            />
          )}
        </div>

        {/* Low-profile indicator when scrolled left into stitched Coinbase historical candles (ref-driven, 0 React re-renders) */}
        <div
          ref={stitchedPillRef}
          role="status"
          aria-live="polite"
          data-testid="stitched-history-indicator"
          style={{ display: "none" }}
          className={
            loadingOlderHistoryUi
              ? "pointer-events-none absolute bottom-16 left-3 z-20 items-center gap-1.5 rounded border border-[#2c3140]/80 bg-[#14171f]/85 px-2 py-0.5 font-mono text-[10px] text-[#9aa1b2] select-none"
              : "pointer-events-none absolute bottom-10 left-3 z-20 items-center gap-1.5 rounded border border-[#2c3140]/80 bg-[#14171f]/85 px-2 py-0.5 font-mono text-[10px] text-[#9aa1b2] select-none"
          }
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[#60a5fa]/80"
          />
          <span ref={stitchedPillLabelRef}>Coinbase history</span>
        </div>

        {/* Subtle left-edge shimmer + non-flickering status hint while fetching older scroll-back candles */}
        {loadingOlderHistoryUi && (
          <>
            <div
              aria-hidden="true"
              data-testid="older-history-shimmer"
              className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 animate-pulse bg-gradient-to-r from-[#2962ff]/[0.09] via-[#2962ff]/[0.03] to-transparent"
            />
            <div
              role="status"
              aria-live="polite"
              data-testid="older-history-loading"
              className="pointer-events-none absolute bottom-10 left-3 z-20 flex items-center gap-1.5 rounded border border-[#2c3140] bg-[#14171f]/95 px-2 py-0.5 font-mono text-[10px] text-[#9aa1b2] shadow-md select-none"
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400"
              />
              <span>Loading history…</span>
            </div>
          </>
        )}

        {/* Quiet marker shown only when scrolled to the earliest available provider bar */}
        <div
          ref={historyExhaustedPillRef}
          role="status"
          aria-live="polite"
          data-testid="history-exhausted-indicator"
          style={{ display: "none" }}
          className="pointer-events-none absolute bottom-10 left-3 z-20 items-center gap-1.5 rounded border border-[#2c3140]/80 bg-[#14171f]/85 px-2 py-0.5 font-mono text-[10px] text-[#868c9b] select-none"
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[#787b86]"
          />
          <span>Start of available history</span>
        </div>

        {/* Draggable Floating Favorites Drawing & Orderflow Toolbar */}
        {showFloatingBar && (floatingBarHost ? createPortal(
          floatingBarContent(), floatingBarHost
        ) : floatingBarContent())}

        {/* Inline Annotation Text Input Popover */}
        {pendingTextAnnotation && (
          <form
            style={{
              left: `${pendingTextAnnotation.x}px`,
              top: `${pendingTextAnnotation.y}px`,
            }}
            onSubmit={(e) => {
              e.preventDefault();
              const label =
                pendingTextAnnotation.value.trim() ||
                getDrawingToolMeta(pendingTextAnnotation.kind).shortLabel;
              drawingEngineRef.current!.add(
                pendingTextAnnotation.kind,
                symbol,
                pendingTextAnnotation.anchors,
                undefined,
                label,
              );
              syncHistoryMeta();
              setPendingTextAnnotation(null);
              if (!stayInDrawingModeRef.current) {
                setActiveTool("cursor");
              }
            }}
            className="absolute z-40 flex items-center gap-1.5 rounded-lg border border-[#343a4c] bg-[#14171f]/98 p-1.5 shadow-2xl"
          >
            <input
              ref={pendingTextInputRef}
              type="text"
              aria-label="Annotation text"
              placeholder={`Enter ${getDrawingToolMeta(pendingTextAnnotation.kind).label.toLowerCase()}...`}
              value={pendingTextAnnotation.value}
              onChange={(e) =>
                setPendingTextAnnotation((curr) =>
                  curr ? { ...curr, value: e.target.value } : null,
                )
              }
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setPendingTextAnnotation(null);
                }
              }}
              className="h-7 w-44 rounded border border-[#2c3140] bg-[#0e1015] px-2 text-xs text-[#e6e8ee] placeholder-[#6c7385] focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              className="h-7 rounded bg-[#e6e8ee] px-2.5 text-xs font-medium text-[#0c0d11] hover:bg-white"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setPendingTextAnnotation(null)}
              className="h-7 rounded px-2 text-xs text-[#9aa1b2] hover:bg-[#222633] hover:text-white"
            >
              Cancel
            </button>
          </form>
        )}

        {!drawingsHidden &&
          selectedDrawingId &&
          (() => {
            const sel = drawingEngineRef.current!.getById(selectedDrawingId);
            if (!sel || sel.symbol !== symbol) return null;
            return (
              <DrawingQuickStyleBar
                drawing={sel}
                onUpdate={(patch) => {
                  drawingEngineRef.current!.update(sel.id, patch);
                  syncHistoryMeta();
                  setDrawingVersion((v) => v + 1);
                  requestOverlayRedrawRef.current?.();
                }}
                onOpenSettings={() => setDrawingSettingsOpen(true)}
                onDelete={() => {
                  drawingEngineRef.current!.remove(sel.id);
                  setSelectedDrawingId(null);
                  setDrawingSettingsOpen(false);
                  syncHistoryMeta();
                  setDrawingVersion((v) => v + 1);
                  requestOverlayRedrawRef.current?.();
                }}
              />
            );
          })()}

        <div
          ref={hostRef}
          data-cursor-style={activeTool === "cursor" && !shiftHeld && !rulerActive ? cursorStyle : "cross"}
          className="h-full w-full"
        />

        <div
          ref={pointerSurfaceRef}
          aria-label="Chart interactive drawing surface"
          className={
            activeTool === "cursor" && !shiftHeld && !rulerActive
              ? "pointer-events-none absolute inset-0 z-15 h-full w-full"
              : "pointer-events-auto absolute inset-0 z-15 h-full w-full cursor-crosshair"
          }
        />

        <IndicatorSettingsDialog open={volumeSettingsOpen} onOpenChange={open => { setVolumeSettingsOpen(open); if (!open) setVolumePreview(null); }} config={savedVolumeConfig} onPreview={setVolumePreview}
          onSave={(next) => {
            setVolumeConfig(next);
            try { localStorage.setItem("avalon.volume.settings", JSON.stringify(next)); } catch { /* Storage can be unavailable. */ }
          }} />

        <TpoSettingsDialog
          key={symbol}
          open={tpoSettingsOpen}
          onOpenChange={setTpoSettingsOpen}
          settings={tpoSettings}
          onChange={(next) => {
            setTpoSettings(next);
            saveTpoPreference("settings", next);
          }}
          days={tpoDays}
          merges={tpoMerges}
          onMergesChange={updateTpoMerges}
        />

        <HeatmapSettingsDialog
          open={heatmapSettingsOpen}
          onOpenChange={setHeatmapSettingsOpen}
          value={heatmapSettings}
          onChange={(next) => {
            setHeatmapSettings(next);
            saveHeatmapSettings(next);
            heatmapSettingsRef.current = next;
            requestOverlayRedrawRef.current?.();
          }}
          onClearHistory={() => {
            heatmapStoreRef.current.clear();
            requestOverlayRedrawRef.current?.();
          }}
        />

        <TradeBubblesSettingsDialog
          open={tradeBubblesSettingsOpen}
          onOpenChange={setTradeBubblesSettingsOpen}
          value={tradeBubblesSettings}
          onChange={(next) => {
            setTradeBubblesSettings(next);
            saveTradeBubblesSettings(next);
            tradeBubblesSettingsRef.current = next;
            requestOverlayRedrawRef.current?.();
          }}
          onClearHistory={() => {
            tradeBubblesStoreRef.current.clear();
            if (dataSource !== "paper_sim") {
              void clearCachedTradeBubbles(dataSource, symbol);
            }
            requestOverlayRedrawRef.current?.();
          }}
        />

        <FootprintSettingsDialog
          open={footprintSettingsOpen}
          onOpenChange={setFootprintSettingsOpen}
          value={footprintProSettings}
          onChange={(next) => {
            setFootprintProSettings(next);
            saveFootprintProSettings(next);
            footprintProSettingsRef.current = next;
            requestOverlayRedrawRef.current?.();
          }}
        />

        <DeltaProfileSettingsDialog
          open={deltaProfileSettingsOpen}
          settings={deltaProfileSettings}
          onChange={(next) => {
            setDeltaProfileSettings(next);
            saveDeltaProfileSettings(next);
            deltaProfileSettingsRef.current = next;
            requestOverlayRedrawRef.current?.();
          }}
          onClose={() => setDeltaProfileSettingsOpen(false)}
        />

        <DeltaBubblesProSettingsDialog
          open={deltaBubblesProSettingsOpen}
          onOpenChange={setDeltaBubblesProSettingsOpen}
          value={deltaBubblesProSettings}
          onChange={(next) => {
            setDeltaBubblesProSettings(next);
            saveDeltaBubblesProSettings(next);
            deltaBubblesProSettingsRef.current = next;
            requestOverlayRedrawRef.current?.();
          }}
        />

        <VwapKeyLevelsSettingsDialog
          open={vwapKeyLevelsSettingsOpen}
          config={vwapKeyLevelsConfig}
          onOpenChange={setVwapKeyLevelsSettingsOpen}
          onChange={(next) => {
            setVwapKeyLevelsConfig(next);
            saveStoredVwapKeyLevelsConfig(next);
            vwapKeyLevelsConfigRef.current = next;
            requestOverlayRedrawRef.current?.();
          }}
        />

        <TradingSessionsSettingsDialog
          open={tradingSessionsSettingsOpen}
          config={tradingSessionsConfig}
          onOpenChange={setTradingSessionsSettingsOpen}
          onChange={(next) => {
            setTradingSessionsConfig(next);
            saveStoredTradingSessionsConfig(next);
            tradingSessionsConfigRef.current = next;
            requestOverlayRedrawRef.current?.();
          }}
        />

        {/* Bottom-Right Price Scale Context Menu */}
        <div className="absolute bottom-1.5 right-1.5 z-30">
          {scaleMenuOpen && (
            <div
              role="menu"
              aria-label="Price scale and chart overlay options"
              className="mb-1.5 w-56 rounded-lg border border-[#2c3140] bg-[#14171f] py-1.5 text-[12px] text-[#d6dae6] shadow-2xl"
            >
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={autoScale}
                onClick={() => setAutoScale(!autoScale)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#222633]"
              >
                <span className="flex items-center gap-2">
                  <span className="w-3 text-sky-400">{autoScale ? "✓" : ""}</span>
                  Auto (fits data to screen)
                </span>
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={invertScale}
                onClick={() => setInvertScale((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#222633]"
              >
                <span className="flex items-center gap-2">
                  <span className="w-3 text-sky-400">{invertScale ? "✓" : ""}</span>
                  Invert scale
                </span>
                <span className="font-mono text-[10px] text-[#6f7687]">⌥I</span>
              </button>

              <div className="my-1 h-px bg-[#232733]" />

              {[
                { mode: PriceScaleMode.Normal, label: "Regular", hint: "" },
                { mode: PriceScaleMode.Percentage, label: "Percent", hint: "⌥P" },
                { mode: PriceScaleMode.IndexedTo100, label: "Indexed to 100", hint: "" },
                { mode: PriceScaleMode.Logarithmic, label: "Logarithmic", hint: "⌥L" },
              ].map((row) => {
                const checked =
                  row.mode === PriceScaleMode.Logarithmic
                    ? effectiveLogScale
                    : !effectiveLogScale && priceScaleMode === row.mode;
                return (
                  <button
                    key={row.label}
                    type="button"
                    role="menuitemradio"
                    aria-checked={checked}
                    onClick={() => selectScaleMode(row.mode)}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#222633]"
                  >
                    <span className="flex items-center gap-2">
                      <span className="w-3 text-sky-400">{checked ? "✓" : ""}</span>
                      {row.label}
                    </span>
                    {row.hint && (
                      <span className="font-mono text-[10px] text-[#6f7687]">{row.hint}</span>
                    )}
                  </button>
                );
              })}

              <div className="my-1 h-px bg-[#232733]" />

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={showVolume}
                onClick={() => setShowVolume((v) => !v)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#222633]"
              >
                <span className="w-3 text-sky-400">{showVolume ? "✓" : ""}</span>
                Volume Histogram
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={visibility.footprint}
                onClick={() => handleToggleVisibility("footprint")}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#222633]"
              >
                <span className="w-3 text-emerald-400">{visibility.footprint ? "✓" : ""}</span>
                Footprint Bid/Ask Cells
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={visibility.vrvp}
                onClick={() => handleToggleVisibility("vrvp")}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#222633]"
              >
                <span className="w-3 text-sky-400">{visibility.vrvp ? "✓" : ""}</span>
                Volume Profile (VRVP)
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={visibility.tpo}
                onClick={() => handleToggleVisibility("tpo")}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#222633]"
              >
                <span className="w-3 text-amber-400">{visibility.tpo ? "✓" : ""}</span>
                TPO Market Profile (128)
              </button>
              {onOpenSettings && (
                <>
                  <div className="my-1 h-px bg-[#232733]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setScaleMenuOpen(false);
                      onOpenSettings();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[#d6dae6] hover:bg-[#222633] hover:text-white"
                  >
                    <span className="w-3 text-[#8c92a4]">⚙</span>
                    More settings...
                  </button>
                </>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              aria-label="Price scale settings menu"
              aria-expanded={scaleMenuOpen}
              title="Price scale & overlay options"
              onClick={() => setScaleMenuOpen((o) => !o)}
              className="flex h-6 w-6 items-center justify-center rounded border border-[#2a2f3d] bg-[#14171f]/90 text-[#9aa1b2] hover:bg-[#222633] hover:text-white"
            >
              <SettingsCogIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Optional OHLC Table View Overlay */}
        {tableViewOpen && (
          <div className="absolute bottom-10 left-3 z-30 w-[420px] max-w-[90%] rounded-lg border border-[#2c3140] bg-[#14171f] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#252936] px-3 py-1.5">
              <span className="font-mono text-[11px] font-semibold text-[#e6e8ee]">
                {symbol} · {timeframe} Table View (Latest 10 Bars)
              </span>
              <button
                type="button"
                aria-label="Close table view"
                onClick={() => setTableViewOpen(false)}
                className="text-xs text-[#8d94a5] hover:text-white"
              >
                ×
              </button>
            </div>
            <div className="max-h-52 overflow-auto">
              <table className="w-full font-mono text-[11px] tabular-nums">
                <thead className="sticky top-0 bg-[#14171f] text-[10px] uppercase text-[#787f91]">
                  <tr>
                    <th className="px-2 py-1 text-left">Date</th>
                    <th className="px-2 py-1 text-right">Open</th>
                    <th className="px-2 py-1 text-right">High</th>
                    <th className="px-2 py-1 text-right">Low</th>
                    <th className="px-2 py-1 text-right">Close</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1f232e] text-[#c8cdd8]">
                  {latestCandlesRef.current
                    .slice(-10)
                    .reverse()
                    .map((bar) => (
                      <tr key={String(bar.time)} className="hover:bg-[#1c202c]">
                        <td className="px-2 py-1 text-left text-[#9aa1b2]">
                          {formatChartTimestamp(bar.time, effectiveSettings)}
                        </td>
                        <td className="px-2 py-1 text-right">{formatPriceValue(bar.open)}</td>
                        <td className="px-2 py-1 text-right">{formatPriceValue(bar.high)}</td>
                        <td className="px-2 py-1 text-right">{formatPriceValue(bar.low)}</td>
                        <td className="px-2 py-1 text-right font-semibold text-white">
                          {formatPriceValue(bar.close)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Floating Interactive Alert Line Pills (60fps imperative Y-sync) */}
        {effectiveSettings.alerts.alertLines &&
          alerts
            .filter((al) => al.symbol === symbol && getAlertPrimaryPrice(al) !== null)
            .map((al) => {
              const digits = getPrecisionDigits(effectiveSettings, symMeta.decimals);
              const liveSummary = formatAlertConditionSummary(al.symbol, al.conditions, digits);
              const trimmedMsg = al.message.trim();
              const isAutoSummary =
                !trimmedMsg ||
                trimmedMsg.startsWith(`${al.symbol} Crossing`) ||
                trimmedMsg.startsWith(`${al.symbol} Greater`) ||
                trimmedMsg.startsWith(`${al.symbol} Less`);
              const label = isAutoSummary ? liveSummary : trimmedMsg;
              const accent =
                al.status === "active"
                  ? hexToRgba(al.color || effectiveSettings.alerts.alertLineColor)
                  : "#787b86";
              return (
                <div
                  key={al.id}
                  ref={(node) => {
                    if (node) alertBadgeRefs.current.set(al.id, node);
                    else alertBadgeRefs.current.delete(al.id);
                  }}
                  style={{ display: "none", touchAction: "none" }}
                  onPointerDown={(event) => {
                    if (event.button !== 0 || (event.target as HTMLElement).closest('button[aria-label]')) return;
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    alertDragRef.current = { id: al.id, startY: event.clientY, moved: false, price: null };
                  }}
                  onPointerMove={(event) => {
                    const drag = alertDragRef.current;
                    const container = chartContainerRef.current;
                    if (!drag || drag.id !== al.id || !container) return;
                    if (Math.abs(event.clientY - drag.startY) < 3 && !drag.moved) return;
                    drag.moved = true;
                    const y = event.clientY - container.getBoundingClientRect().top;
                    const price = candleSeriesRef.current?.coordinateToPrice(y);
                    if (price == null || !Number.isFinite(price)) return;
                    drag.price = price;
                    alertPriceLinesRef.current.get(al.id)?.applyOptions({ price });
                    const readout = event.currentTarget.querySelector<HTMLElement>("[data-alert-drag-price]");
                    if (readout) {
                      readout.textContent = price.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
                      readout.hidden = false;
                    }
                    event.currentTarget.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
                  }}
                  onPointerUp={(event) => {
                    const drag = alertDragRef.current;
                    alertDragRef.current = null;
                    const readout = event.currentTarget.querySelector<HTMLElement>("[data-alert-drag-price]");
                    if (readout) readout.hidden = true;
                    if (!drag?.moved || drag.price === null) return;
                    suppressAlertClickRef.current = true;
                    const price = Number(drag.price.toFixed(getPrecisionDigits(effectiveSettings, symMeta.decimals)));
                    if (onMoveAlert) onMoveAlert(al.id, price);
                    else setLocalAlerts((previous) => previous.map((item) => {
                      if (item.id !== al.id) return item;
                      const index = item.conditions.findIndex((condition) => condition.valueType === "value" && Number.isFinite(condition.value));
                      return { ...item, conditions: item.conditions.map((condition, i) => i === index ? { ...condition, value: price } : condition) };
                    }));
                    event.stopPropagation();
                  }}
                  onPointerCancel={(event) => {
                    alertDragRef.current = null;
                    const originalPrice = getAlertPrimaryPrice(al);
                    if (originalPrice !== null) alertPriceLinesRef.current.get(al.id)?.applyOptions({ price: originalPrice });
                    const readout = event.currentTarget.querySelector<HTMLElement>("[data-alert-drag-price]");
                    if (readout) readout.hidden = true;
                    syncAlertBadgePositionsRef.current();
                  }}
                  className="group/alertpill pointer-events-auto absolute right-[82px] top-0 z-20 flex min-h-6 cursor-ns-resize items-center gap-1 rounded-md border border-[var(--app-border,#323848)] bg-[var(--app-surface-bg,#1e222d)] px-2 py-0.5 text-[11px] font-medium text-[#e0e3eb] shadow-[0_2px_8px_rgba(0,0,0,0.3)] transition-colors hover:border-[#596171]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (suppressAlertClickRef.current) { suppressAlertClickRef.current = false; return; }
                      onEditAlert?.(al);
                    }}
                    title={`Edit alert: ${label}`}
                    className="flex items-center gap-1.5 text-left hover:text-white focus-visible:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: accent }}
                      className="h-2 w-2 shrink-0 rounded-full"
                    />
                    <span className="max-w-[230px] truncate">{label}</span>
                  </button>
                  <span data-alert-drag-price hidden className="rounded bg-[var(--app-panel-bg,#181c27)] px-1.5 py-0.5 font-mono tabular-nums text-[#f0f3fa]" />
                  {onEditAlert && (
                    <button
                      type="button"
                      title="Edit alert"
                      aria-label={`Edit alert ${label}`}
                      onClick={() => onEditAlert(al)}
                      className="hidden h-5 w-5 items-center justify-center rounded-md text-[#a1a7b4] hover:bg-[var(--app-panel-bg,#2a2e39)] hover:text-white group-hover/alertpill:flex focus-visible:flex"
                    >
                      <SettingsCogIcon className="h-2.5 w-2.5" />
                    </button>
                  )}
                  {onDeleteAlert && (
                    <button
                      type="button"
                      title="Delete alert"
                      aria-label={`Delete alert ${label}`}
                      onClick={() => onDeleteAlert(al.id)}
                      className="hidden h-5 w-5 items-center justify-center rounded-md text-[#a1a7b4] hover:bg-[var(--app-panel-bg,#2a2e39)] hover:text-rose-400 group-hover/alertpill:flex focus-visible:flex"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}

        {/* TradingView-inspired Draft Limit Staging Bar + Armed TP/SL */}
        {effectiveSettings.trading.positionsAndOrders &&
          !replayOpen &&
          draftLimitOrder &&
          draftLimitOrder.symbol === symbol &&
          (() => {
            const digits = getPrecisionDigits(effectiveSettings, symMeta.decimals);
            const isBuy = draftLimitOrder.side === "buy";
            const formatPx = (p: number) =>
              p.toLocaleString("en-US", {
                minimumFractionDigits: digits,
                maximumFractionDigits: digits,
              });
            const rr = calculateRiskReward(
              draftLimitOrder.side,
              draftLimitOrder.price,
              draftLimitOrder.takeProfit,
              draftLimitOrder.stopLoss,
            );

            const startDraftBracketPull = (
              leg: "tp" | "sl",
              event: React.PointerEvent<HTMLButtonElement>,
            ) => {
              if (event.button !== 0 || !onDraftLimitOrderChange) return;
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              const cs = candleSeriesRef.current;
              const existingLine = bracketPriceLinesRef.current.get(`draft:${leg}`);
              const tempLine =
                !existingLine && cs
                  ? cs.createPriceLine({
                      price: draftLimitOrder.price,
                      color: leg === "tp" ? "rgba(8, 153, 129, 0.65)" : "rgba(242, 54, 69, 0.65)",
                      lineWidth: 1,
                      lineStyle: LineStyle.Dotted,
                      axisLabelVisible: true,
                      title: leg === "tp" ? "ARMED TP" : "ARMED SL",
                    })
                  : null;
              bracketDragRef.current = {
                targetKey: "draft",
                leg,
                side: draftLimitOrder.side,
                qty: draftLimitOrder.qty,
                entryPrice: draftLimitOrder.price,
                startY: event.clientY,
                moved: false,
                price: null,
                isNewFromEntry: true,
                isDraft: true,
                tempLine,
              };
            };

            const moveDraftBracketPull = (
              leg: "tp" | "sl",
              event: React.PointerEvent<HTMLButtonElement>,
            ) => {
              const drag = bracketDragRef.current;
              const container = chartContainerRef.current;
              if (!drag || !drag.isDraft || !drag.isNewFromEntry || drag.leg !== leg || !container) return;
              if (Math.abs(event.clientY - drag.startY) < 3 && !drag.moved) return;
              drag.moved = true;
              const y = event.clientY - container.getBoundingClientRect().top;
              const price = candleSeriesRef.current?.coordinateToPrice(y);
              if (price == null || !Number.isFinite(price) || price <= 0) return;
              drag.price = price;
              const line = drag.tempLine ?? bracketPriceLinesRef.current.get(`draft:${leg}`);
              line?.applyOptions({ price });
              const preview = bracketPreviewBadgeRef.current;
              if (preview) {
                const pnl = calculateProjectedPnl(
                  draftLimitOrder.side,
                  draftLimitOrder.qty,
                  draftLimitOrder.price,
                  price,
                );
                preview.style.display = "flex";
                preview.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
                preview.style.borderStyle = "dashed";
                preview.style.borderColor =
                  leg === "tp" ? "rgba(8,153,129,0.75)" : "rgba(242,54,69,0.75)";
                preview.textContent = `○ ARMED ${leg === "tp" ? "TP" : "SL"}  ${formatSignedPnl(pnl)}  ${formatPx(price)}`;
              }
            };

            const endDraftBracketPull = (
              leg: "tp" | "sl",
              commit: boolean,
              event: React.PointerEvent<HTMLButtonElement>,
            ) => {
              const drag = bracketDragRef.current;
              if (!drag || !drag.isDraft || !drag.isNewFromEntry || drag.leg !== leg) return;
              bracketDragRef.current = null;
              if (drag.tempLine && candleSeriesRef.current) {
                try {
                  candleSeriesRef.current.removePriceLine(drag.tempLine);
                } catch {
                  // ignore stale preview line
                }
              }
              if (bracketPreviewBadgeRef.current) {
                bracketPreviewBadgeRef.current.style.display = "none";
              }
              if (commit && drag.moved && drag.price !== null && onDraftLimitOrderChange) {
                const snapped = Number(drag.price.toFixed(digits));
                onDraftLimitOrderChange({
                  ...draftLimitOrder,
                  ...(leg === "tp" ? { takeProfit: snapped } : { stopLoss: snapped }),
                });
                event.stopPropagation();
              } else {
                const orig = leg === "tp" ? draftLimitOrder.takeProfit : draftLimitOrder.stopLoss;
                if (orig !== undefined) {
                  bracketPriceLinesRef.current.get(`draft:${leg}`)?.applyOptions({ price: orig });
                }
                syncAlertBadgePositionsRef.current();
              }
            };

            const renderDraftArmedLeg = (leg: "tp" | "sl", price: number | undefined) => {
              if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return null;
              const isTp = leg === "tp";
              const badgeKey = `draft:${leg}`;
              const pnl = calculateProjectedPnl(
                draftLimitOrder.side,
                draftLimitOrder.qty,
                draftLimitOrder.price,
                price,
              );

              return (
                <div
                  key={badgeKey}
                  data-testid={`draft-bracket-bar-${leg}`}
                  ref={(node) => {
                    if (node) bracketBadgeRefs.current.set(badgeKey, node);
                    else bracketBadgeRefs.current.delete(badgeKey);
                  }}
                  style={{ display: "none", touchAction: "none" }}
                  onPointerDown={(event) => {
                    if (
                      event.button !== 0 ||
                      !onDraftLimitOrderChange ||
                      (event.target as HTMLElement).closest("button")
                    ) {
                      return;
                    }
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    bracketDragRef.current = {
                      targetKey: "draft",
                      leg,
                      side: draftLimitOrder.side,
                      qty: draftLimitOrder.qty,
                      entryPrice: draftLimitOrder.price,
                      startY: event.clientY,
                      moved: false,
                      price: null,
                      isNewFromEntry: false,
                      isDraft: true,
                      tempLine: null,
                    };
                  }}
                  onPointerMove={(event) => {
                    const drag = bracketDragRef.current;
                    const container = chartContainerRef.current;
                    if (!drag || !drag.isDraft || drag.isNewFromEntry || drag.leg !== leg || !container) return;
                    if (Math.abs(event.clientY - drag.startY) < 3 && !drag.moved) return;
                    drag.moved = true;
                    const y = event.clientY - container.getBoundingClientRect().top;
                    const nextPrice = candleSeriesRef.current?.coordinateToPrice(y);
                    if (nextPrice == null || !Number.isFinite(nextPrice) || nextPrice <= 0) return;
                    drag.price = nextPrice;
                    bracketPriceLinesRef.current.get(badgeKey)?.applyOptions({ price: nextPrice });
                    const nextPnl = calculateProjectedPnl(
                      draftLimitOrder.side,
                      draftLimitOrder.qty,
                      draftLimitOrder.price,
                      nextPrice,
                    );
                    const pnlNode = event.currentTarget.querySelector<HTMLElement>("[data-bracket-pnl]");
                    if (pnlNode) pnlNode.textContent = formatSignedPnl(nextPnl);
                    const pxNode = event.currentTarget.querySelector<HTMLElement>("[data-bracket-px]");
                    if (pxNode) pxNode.textContent = formatPx(nextPrice);
                    event.currentTarget.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
                  }}
                  onPointerUp={(event) => {
                    const drag = bracketDragRef.current;
                    if (!drag || !drag.isDraft || drag.isNewFromEntry || drag.leg !== leg) return;
                    bracketDragRef.current = null;
                    if (!drag.moved || drag.price === null || !onDraftLimitOrderChange) return;
                    const snapped = Number(drag.price.toFixed(digits));
                    onDraftLimitOrderChange({
                      ...draftLimitOrder,
                      ...(isTp ? { takeProfit: snapped } : { stopLoss: snapped }),
                    });
                    event.stopPropagation();
                  }}
                  onPointerCancel={() => {
                    const drag = bracketDragRef.current;
                    if (!drag || !drag.isDraft || drag.leg !== leg) return;
                    bracketDragRef.current = null;
                    bracketPriceLinesRef.current.get(badgeKey)?.applyOptions({ price });
                    syncAlertBadgePositionsRef.current();
                  }}
                  title={`Drag to adjust Armed ${isTp ? "Take Profit" : "Stop Loss"} (activates when limit fills)`}
                  className={`pointer-events-auto absolute right-[82px] top-0 z-20 flex h-6 cursor-ns-resize items-center overflow-hidden rounded border border-dashed bg-[#131722]/85 text-[11px] font-medium shadow-[0_2px_8px_rgba(0,0,0,0.3)] select-none ${
                    isTp ? "border-[#089981]/60 text-[#92d6bd]" : "border-[#f23645]/60 text-[#efaaa9]"
                  }`}
                >
                  <span className="flex h-full items-center gap-1 px-1.5 font-mono text-[9.5px] font-semibold tracking-wide">
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full border ${
                        isTp ? "border-[#26a69a]" : "border-[#f23645]"
                      }`}
                    />
                    {isTp ? "ARMED TP" : "ARMED SL"}
                  </span>
                  <span
                    data-bracket-pnl
                    className={`border-l border-white/10 px-1.5 font-mono text-[10px] tabular-nums ${
                      isTp ? "text-[#26a69a]/85" : "text-[#f23645]/85"
                    }`}
                  >
                    {formatSignedPnl(pnl)}
                  </span>
                  <span
                    data-bracket-px
                    className="border-l border-white/10 px-1.5 font-mono text-[10px] tabular-nums text-[#a6acb8]"
                  >
                    {formatPx(price)}
                  </span>
                  {onDraftLimitOrderChange && (
                    <button
                      type="button"
                      title={`Remove Armed ${isTp ? "Take Profit" : "Stop Loss"}`}
                      aria-label={`Remove Armed ${isTp ? "Take Profit" : "Stop Loss"}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDraftLimitOrderChange({
                          ...draftLimitOrder,
                          ...(isTp ? { takeProfit: undefined } : { stopLoss: undefined }),
                        });
                      }}
                      className="flex h-full w-5 items-center justify-center border-l border-white/10 text-[#868c9b] hover:bg-white/10 hover:text-white"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            };

            return (
              <div className="contents">
                <div
                  data-testid="draft-limit-bar"
                  ref={(node) => {
                    if (node) bracketBadgeRefs.current.set("draft:entry", node);
                    else bracketBadgeRefs.current.delete("draft:entry");
                  }}
                  style={{ display: "none", touchAction: "none" }}
                  onPointerDown={(event) => {
                    if (
                      event.button !== 0 ||
                      !onDraftLimitOrderChange ||
                      (event.target as HTMLElement).closest("button")
                    ) {
                      return;
                    }
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    entryDragRef.current = {
                      kind: "draft",
                      badgeKey: "draft:entry",
                      startY: event.clientY,
                      moved: false,
                      price: null,
                    };
                  }}
                  onPointerMove={(event) => {
                    const drag = entryDragRef.current;
                    const container = chartContainerRef.current;
                    if (!drag || drag.kind !== "draft" || !container) return;
                    if (Math.abs(event.clientY - drag.startY) < 3 && !drag.moved) return;
                    drag.moved = true;
                    const y = event.clientY - container.getBoundingClientRect().top;
                    const nextPrice = candleSeriesRef.current?.coordinateToPrice(y);
                    if (nextPrice == null || !Number.isFinite(nextPrice) || nextPrice <= 0) return;
                    drag.price = nextPrice;
                    bracketPriceLinesRef.current.get("draft:entry")?.applyOptions({ price: nextPrice });
                    const pxNode = event.currentTarget.querySelector<HTMLElement>("[data-entry-px]");
                    if (pxNode) pxNode.textContent = formatPx(nextPrice);
                    event.currentTarget.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
                  }}
                  onPointerUp={(event) => {
                    const drag = entryDragRef.current;
                    if (!drag || drag.kind !== "draft") return;
                    entryDragRef.current = null;
                    if (!drag.moved || drag.price === null || !onDraftLimitOrderChange) return;
                    const snapped = Number(drag.price.toFixed(digits));
                    onDraftLimitOrderChange({ ...draftLimitOrder, price: snapped });
                    event.stopPropagation();
                  }}
                  onPointerCancel={() => {
                    if (entryDragRef.current?.kind !== "draft") return;
                    entryDragRef.current = null;
                    bracketPriceLinesRef.current
                      .get("draft:entry")
                      ?.applyOptions({ price: draftLimitOrder.price });
                    syncAlertBadgePositionsRef.current();
                  }}
                  title="Drag to position limit order, then click ✓ to confirm"
                  className={`pointer-events-auto absolute right-[82px] top-0 z-[22] flex h-6 cursor-ns-resize items-center overflow-hidden rounded border border-dashed bg-[#131722]/92 text-[11px] font-medium text-[#e6e8ee] shadow-[0_4px_14px_rgba(0,0,0,0.45)] select-none ${
                    isBuy ? "border-sky-400/75" : "border-rose-400/75"
                  }`}
                >
                  <span
                    className={`flex h-full items-center gap-1.5 px-2 font-mono text-[10px] font-semibold ${
                      isBuy ? "text-sky-300" : "text-rose-300"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 animate-pulse rounded-full ${
                        isBuy ? "bg-sky-400" : "bg-rose-400"
                      }`}
                    />
                    {isBuy ? "BUY LIMIT" : "SELL LIMIT"}
                  </span>
                  <span className="border-l border-white/10 px-1.5 font-mono text-[10px] tabular-nums text-[#d1d4dc]">
                    {draftLimitOrder.qty.toFixed(2)}
                  </span>
                  <span
                    data-entry-px
                    className="border-l border-white/10 px-1.5 font-mono text-[10px] tabular-nums text-[#f0f3fa]"
                  >
                    {formatPx(draftLimitOrder.price)}
                  </span>
                  {rr !== null && (
                    <span className="border-l border-white/10 bg-white/[0.04] px-1.5 font-mono text-[9.5px] font-semibold tabular-nums text-amber-300">
                      {rr.toFixed(1)}R
                    </span>
                  )}
                  {onDraftLimitOrderChange && (
                    <>
                      <button
                        type="button"
                        title="Drag to stage Take Profit (activates when limit fills)"
                        aria-label="Drag staged Take Profit"
                        onPointerDown={(e) => startDraftBracketPull("tp", e)}
                        onPointerMove={(e) => moveDraftBracketPull("tp", e)}
                        onPointerUp={(e) => endDraftBracketPull("tp", true, e)}
                        onPointerCancel={(e) => endDraftBracketPull("tp", false, e)}
                        className="flex h-full cursor-ns-resize items-center border-l border-white/10 px-1.5 font-mono text-[10px] font-semibold text-[#26a69a] hover:bg-[#089981]/20"
                      >
                        TP
                      </button>
                      <button
                        type="button"
                        title="Drag to stage Stop Loss (activates when limit fills)"
                        aria-label="Drag staged Stop Loss"
                        onPointerDown={(e) => startDraftBracketPull("sl", e)}
                        onPointerMove={(e) => moveDraftBracketPull("sl", e)}
                        onPointerUp={(e) => endDraftBracketPull("sl", true, e)}
                        onPointerCancel={(e) => endDraftBracketPull("sl", false, e)}
                        className="flex h-full cursor-ns-resize items-center border-l border-white/10 px-1.5 font-mono text-[10px] font-semibold text-[#f23645] hover:bg-[#f23645]/20"
                      >
                        SL
                      </button>
                    </>
                  )}
                  {onConfirmDraftLimitOrder && (
                    <button
                      type="button"
                      data-testid="confirm-draft-limit-btn"
                      title="Confirm & place Limit Order at this price"
                      aria-label="Confirm limit order"
                      onClick={(e) => {
                        e.stopPropagation();
                        onConfirmDraftLimitOrder(draftLimitOrder);
                      }}
                      className="flex h-full items-center justify-center border-l border-white/10 bg-[#089981]/85 px-2 font-mono text-[11px] font-bold text-white hover:bg-[#089981]"
                    >
                      ✓
                    </button>
                  )}
                  {onDraftLimitOrderChange && (
                    <button
                      type="button"
                      title="Cancel draft limit order"
                      aria-label="Dismiss draft limit order"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDraftLimitOrderChange(null);
                      }}
                      className="flex h-full w-5 items-center justify-center border-l border-white/10 text-[#9598a1] hover:bg-white/10 hover:text-white"
                    >
                      ×
                    </button>
                  )}
                </div>
                {renderDraftArmedLeg("tp", draftLimitOrder.takeProfit)}
                {renderDraftArmedLeg("sl", draftLimitOrder.stopLoss)}
              </div>
            );
          })()}

        {/* Live Open Positions (Active TP/SL ●) & Confirmed Working Limit Orders (Armed TP/SL ○) */}
        {effectiveSettings.trading.positionsAndOrders &&
          liveBracketTargets
            .filter((t) => t.symbol === symbol)
            .map((target) => {
              const digits = getPrecisionDigits(effectiveSettings, symMeta.decimals);
              const isLong = target.side === "buy";
              const isPosition = target.kind === "position";
              const workingOrderId =
                target.kind === "order" && target.key.startsWith("order:")
                  ? target.key.slice("order:".length)
                  : undefined;
              const formatPx = (p: number) =>
                p.toLocaleString("en-US", {
                  minimumFractionDigits: digits,
                  maximumFractionDigits: digits,
                });
              const rr = calculateRiskReward(
                target.side,
                target.entryPrice,
                target.takeProfit,
                target.stopLoss,
              );

              const startPullFromEntry = (
                leg: "tp" | "sl",
                event: React.PointerEvent<HTMLButtonElement>,
              ) => {
                if (event.button !== 0 || !onUpdateOrderBracket) return;
                event.stopPropagation();
                event.currentTarget.setPointerCapture(event.pointerId);
                const cs = candleSeriesRef.current;
                const existingLine = bracketPriceLinesRef.current.get(`${target.key}:${leg}`);
                const tempLine =
                  !existingLine && cs
                    ? cs.createPriceLine({
                        price: target.entryPrice,
                        color: isPosition
                          ? leg === "tp"
                            ? "#089981"
                            : "#f23645"
                          : leg === "tp"
                            ? "rgba(8, 153, 129, 0.6)"
                            : "rgba(242, 54, 69, 0.6)",
                        lineWidth: 1,
                        lineStyle: isPosition ? LineStyle.Dashed : LineStyle.Dotted,
                        axisLabelVisible: true,
                        title: isPosition
                          ? leg === "tp"
                            ? "LIVE TP"
                            : "LIVE SL"
                          : leg === "tp"
                            ? "ARMED TP"
                            : "ARMED SL",
                      })
                    : null;
                bracketDragRef.current = {
                  targetKey: target.key,
                  leg,
                  side: target.side,
                  qty: target.qty,
                  entryPrice: target.entryPrice,
                  startY: event.clientY,
                  moved: false,
                  price: null,
                  isNewFromEntry: true,
                  isDraft: false,
                  tempLine,
                };
              };

              const movePullFromEntry = (
                leg: "tp" | "sl",
                event: React.PointerEvent<HTMLButtonElement>,
              ) => {
                const drag = bracketDragRef.current;
                const container = chartContainerRef.current;
                if (
                  !drag ||
                  drag.isDraft ||
                  !drag.isNewFromEntry ||
                  drag.targetKey !== target.key ||
                  drag.leg !== leg ||
                  !container
                ) {
                  return;
                }
                if (Math.abs(event.clientY - drag.startY) < 3 && !drag.moved) return;
                drag.moved = true;
                const y = event.clientY - container.getBoundingClientRect().top;
                const price = candleSeriesRef.current?.coordinateToPrice(y);
                if (price == null || !Number.isFinite(price) || price <= 0) return;
                drag.price = price;
                const line = drag.tempLine ?? bracketPriceLinesRef.current.get(`${target.key}:${leg}`);
                line?.applyOptions({ price });
                const preview = bracketPreviewBadgeRef.current;
                if (preview) {
                  const pnl = calculateProjectedPnl(target.side, target.qty, target.entryPrice, price);
                  preview.style.display = "flex";
                  preview.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
                  preview.style.borderStyle = isPosition ? "solid" : "dashed";
                  preview.style.borderColor =
                    leg === "tp" ? "rgba(8,153,129,0.85)" : "rgba(242,54,69,0.85)";
                  const prefix = isPosition
                    ? leg === "tp"
                      ? "● TP"
                      : "● SL"
                    : leg === "tp"
                      ? "○ ARMED TP"
                      : "○ ARMED SL";
                  preview.textContent = `${prefix}  ${formatSignedPnl(pnl)}  ${formatPx(price)}`;
                }
              };

              const endPullFromEntry = (
                leg: "tp" | "sl",
                commit: boolean,
                event: React.PointerEvent<HTMLButtonElement>,
              ) => {
                const drag = bracketDragRef.current;
                if (
                  !drag ||
                  drag.isDraft ||
                  !drag.isNewFromEntry ||
                  drag.targetKey !== target.key ||
                  drag.leg !== leg
                ) {
                  return;
                }
                bracketDragRef.current = null;
                if (drag.tempLine && candleSeriesRef.current) {
                  try {
                    candleSeriesRef.current.removePriceLine(drag.tempLine);
                  } catch {
                    // ignore stale preview line
                  }
                }
                if (bracketPreviewBadgeRef.current) {
                  bracketPreviewBadgeRef.current.style.display = "none";
                }
                if (commit && drag.moved && drag.price !== null && onUpdateOrderBracket) {
                  const snapped = Number(drag.price.toFixed(digits));
                  onUpdateOrderBracket(
                    target.key,
                    leg === "tp" ? { takeProfit: snapped } : { stopLoss: snapped },
                  );
                  event.stopPropagation();
                } else {
                  const orig = leg === "tp" ? target.takeProfit : target.stopLoss;
                  if (orig !== undefined) {
                    bracketPriceLinesRef.current.get(`${target.key}:${leg}`)?.applyOptions({ price: orig });
                  }
                  syncAlertBadgePositionsRef.current();
                }
              };

              const renderBracketLegBar = (leg: "tp" | "sl", price: number | undefined) => {
                if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return null;
                const isTp = leg === "tp";
                const badgeKey = `${target.key}:${leg}`;
                const pnl = calculateProjectedPnl(target.side, target.qty, target.entryPrice, price);

                return (
                  <div
                    key={badgeKey}
                    data-testid={
                      isPosition ? `live-bracket-bar-${leg}` : `armed-bracket-bar-${leg}`
                    }
                    ref={(node) => {
                      if (node) bracketBadgeRefs.current.set(badgeKey, node);
                      else bracketBadgeRefs.current.delete(badgeKey);
                    }}
                    style={{ display: "none", touchAction: "none" }}
                    onPointerDown={(event) => {
                      if (
                        event.button !== 0 ||
                        !onUpdateOrderBracket ||
                        (event.target as HTMLElement).closest("button")
                      ) {
                        return;
                      }
                      event.stopPropagation();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      bracketDragRef.current = {
                        targetKey: target.key,
                        leg,
                        side: target.side,
                        qty: target.qty,
                        entryPrice: target.entryPrice,
                        startY: event.clientY,
                        moved: false,
                        price: null,
                        isNewFromEntry: false,
                        isDraft: false,
                        tempLine: null,
                      };
                    }}
                    onPointerMove={(event) => {
                      const drag = bracketDragRef.current;
                      const container = chartContainerRef.current;
                      if (
                        !drag ||
                        drag.isDraft ||
                        drag.isNewFromEntry ||
                        drag.targetKey !== target.key ||
                        drag.leg !== leg ||
                        !container
                      ) {
                        return;
                      }
                      if (Math.abs(event.clientY - drag.startY) < 3 && !drag.moved) return;
                      drag.moved = true;
                      const y = event.clientY - container.getBoundingClientRect().top;
                      const nextPrice = candleSeriesRef.current?.coordinateToPrice(y);
                      if (nextPrice == null || !Number.isFinite(nextPrice) || nextPrice <= 0) return;
                      drag.price = nextPrice;
                      bracketPriceLinesRef.current.get(badgeKey)?.applyOptions({ price: nextPrice });
                      const nextPnl = calculateProjectedPnl(
                        target.side,
                        target.qty,
                        target.entryPrice,
                        nextPrice,
                      );
                      const pnlNode = event.currentTarget.querySelector<HTMLElement>("[data-bracket-pnl]");
                      if (pnlNode) pnlNode.textContent = formatSignedPnl(nextPnl);
                      const pxNode = event.currentTarget.querySelector<HTMLElement>("[data-bracket-px]");
                      if (pxNode) pxNode.textContent = formatPx(nextPrice);
                      event.currentTarget.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
                    }}
                    onPointerUp={(event) => {
                      const drag = bracketDragRef.current;
                      if (
                        !drag ||
                        drag.isDraft ||
                        drag.isNewFromEntry ||
                        drag.targetKey !== target.key ||
                        drag.leg !== leg
                      ) {
                        return;
                      }
                      bracketDragRef.current = null;
                      if (!drag.moved || drag.price === null || !onUpdateOrderBracket) return;
                      const snapped = Number(drag.price.toFixed(digits));
                      onUpdateOrderBracket(
                        target.key,
                        isTp ? { takeProfit: snapped } : { stopLoss: snapped },
                      );
                      event.stopPropagation();
                    }}
                    onPointerCancel={() => {
                      const drag = bracketDragRef.current;
                      if (!drag || drag.isDraft || drag.targetKey !== target.key || drag.leg !== leg) return;
                      bracketDragRef.current = null;
                      bracketPriceLinesRef.current.get(badgeKey)?.applyOptions({ price });
                      syncAlertBadgePositionsRef.current();
                    }}
                    title={
                      isPosition
                        ? `Drag to adjust Live ${isTp ? "Take Profit" : "Stop Loss"}`
                        : `Drag to adjust Armed ${isTp ? "Take Profit" : "Stop Loss"} (activates when limit fills)`
                    }
                    className={
                      isPosition
                        ? `pointer-events-auto absolute right-[82px] top-0 z-20 flex h-6 cursor-ns-resize items-center overflow-hidden rounded border text-[11px] font-medium shadow-[0_2px_10px_rgba(0,0,0,0.4)] select-none ${
                            isTp
                              ? "border-[#089981] bg-[#131722] text-[#f0f3fa]"
                              : "border-[#f23645] bg-[#131722] text-[#f0f3fa]"
                          }`
                        : `pointer-events-auto absolute right-[82px] top-0 z-20 flex h-6 cursor-ns-resize items-center overflow-hidden rounded border border-dashed bg-[#131722]/85 text-[11px] font-medium shadow-[0_2px_8px_rgba(0,0,0,0.3)] select-none ${
                            isTp
                              ? "border-[#089981]/60 text-[#92d6bd]"
                              : "border-[#f23645]/60 text-[#efaaa9]"
                          }`
                    }
                  >
                    {isPosition ? (
                      <span
                        className={`flex h-full items-center gap-1 px-1.5 font-mono text-[10px] font-bold tracking-wide text-white ${
                          isTp ? "bg-[#089981]" : "bg-[#f23645]"
                        }`}
                      >
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-white/95" />
                        {isTp ? "TP" : "SL"}
                      </span>
                    ) : (
                      <span className="flex h-full items-center gap-1 px-1.5 font-mono text-[9.5px] font-semibold tracking-wide">
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full border ${
                            isTp ? "border-[#26a69a]" : "border-[#f23645]"
                          }`}
                        />
                        {isTp ? "ARMED TP" : "ARMED SL"}
                      </span>
                    )}
                    <span
                      data-bracket-pnl
                      className={`border-l border-white/10 px-1.5 font-mono text-[10px] tabular-nums ${
                        isPosition
                          ? isTp
                            ? "text-[#26a69a]"
                            : "text-[#f23645]"
                          : isTp
                            ? "text-[#26a69a]/80"
                            : "text-[#f23645]/80"
                      }`}
                    >
                      {formatSignedPnl(pnl)}
                    </span>
                    <span
                      data-bracket-px
                      className={`border-l border-white/10 px-1.5 font-mono text-[10px] tabular-nums ${
                        isPosition ? "text-[#e6e8ee]" : "text-[#9ea4b2]"
                      }`}
                    >
                      {formatPx(price)}
                    </span>
                    {onUpdateOrderBracket && (
                      <button
                        type="button"
                        title={`Remove ${isPosition ? "" : "Armed "}${isTp ? "Take Profit" : "Stop Loss"}`}
                        aria-label={`Remove ${isPosition ? "" : "Armed "}${isTp ? "Take Profit" : "Stop Loss"}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateOrderBracket(
                            target.key,
                            isTp ? { takeProfit: null } : { stopLoss: null },
                          );
                        }}
                        className="flex h-full w-5 items-center justify-center border-l border-white/10 text-[#9598a1] hover:bg-white/10 hover:text-white"
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              };

              const entryBadgeKey = `${target.key}:entry`;

              return (
                <div key={target.key} className="contents">
                  {/* Live Position Bar OR Draggable Working Limit Order Bar */}
                  <div
                    data-testid={`live-entry-bar-${target.kind}`}
                    ref={(node) => {
                      if (node) bracketBadgeRefs.current.set(entryBadgeKey, node);
                      else bracketBadgeRefs.current.delete(entryBadgeKey);
                    }}
                    style={{ display: "none", touchAction: "none" }}
                    onPointerDown={(event) => {
                      if (
                        isPosition ||
                        !workingOrderId ||
                        !onMoveWorkingOrder ||
                        event.button !== 0 ||
                        (event.target as HTMLElement).closest("button")
                      ) {
                        return;
                      }
                      event.stopPropagation();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      entryDragRef.current = {
                        kind: "order",
                        orderId: workingOrderId,
                        badgeKey: entryBadgeKey,
                        startY: event.clientY,
                        moved: false,
                        price: null,
                      };
                    }}
                    onPointerMove={(event) => {
                      const drag = entryDragRef.current;
                      const container = chartContainerRef.current;
                      if (!drag || drag.kind !== "order" || drag.badgeKey !== entryBadgeKey || !container) {
                        return;
                      }
                      if (Math.abs(event.clientY - drag.startY) < 3 && !drag.moved) return;
                      drag.moved = true;
                      const y = event.clientY - container.getBoundingClientRect().top;
                      const nextPrice = candleSeriesRef.current?.coordinateToPrice(y);
                      if (nextPrice == null || !Number.isFinite(nextPrice) || nextPrice <= 0) return;
                      drag.price = nextPrice;
                      bracketPriceLinesRef.current.get(entryBadgeKey)?.applyOptions({ price: nextPrice });
                      const pxNode = event.currentTarget.querySelector<HTMLElement>("[data-entry-px]");
                      if (pxNode) pxNode.textContent = formatPx(nextPrice);
                      event.currentTarget.style.transform = `translate3d(0, ${Math.round(y - 12)}px, 0)`;
                    }}
                    onPointerUp={(event) => {
                      const drag = entryDragRef.current;
                      if (!drag || drag.kind !== "order" || drag.badgeKey !== entryBadgeKey) return;
                      entryDragRef.current = null;
                      if (!drag.moved || drag.price === null || !workingOrderId || !onMoveWorkingOrder) {
                        return;
                      }
                      const snapped = Number(drag.price.toFixed(digits));
                      onMoveWorkingOrder(workingOrderId, snapped);
                      event.stopPropagation();
                    }}
                    onPointerCancel={() => {
                      if (entryDragRef.current?.badgeKey !== entryBadgeKey) return;
                      entryDragRef.current = null;
                      bracketPriceLinesRef.current
                        .get(entryBadgeKey)
                        ?.applyOptions({ price: target.entryPrice });
                      syncAlertBadgePositionsRef.current();
                    }}
                    title={isPosition ? `${target.label} position` : "Drag to move working limit order"}
                    className={
                      isPosition
                        ? `pointer-events-auto absolute right-[82px] top-0 z-[22] flex h-6 items-center overflow-hidden rounded border bg-[#131722] text-[11px] font-medium text-[#e0e3eb] shadow-[0_2px_10px_rgba(0,0,0,0.4)] select-none ${
                            isLong ? "border-[#089981]" : "border-[#f23645]"
                          }`
                        : `pointer-events-auto absolute right-[82px] top-0 z-[22] flex h-6 cursor-ns-resize items-center overflow-hidden rounded border bg-[#131722]/95 text-[11px] font-medium text-[#e0e3eb] shadow-[0_2px_10px_rgba(0,0,0,0.38)] select-none ${
                            isLong ? "border-[#089981]/75" : "border-[#f23645]/75"
                          }`
                    }
                  >
                    {isPosition ? (
                      <span
                        className={`flex h-full items-center gap-1 px-1.5 font-mono text-[10px] font-bold text-white ${
                          isLong ? "bg-[#089981]" : "bg-[#f23645]"
                        }`}
                      >
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-white/95" />
                        {target.label}
                      </span>
                    ) : (
                      <span className="flex h-full items-center">
                        <span
                          aria-hidden="true"
                          className={`h-full w-[3px] ${isLong ? "bg-[#089981]" : "bg-[#f23645]"}`}
                        />
                        <span
                          className={`px-1.5 font-mono text-[10px] font-semibold ${
                            isLong ? "text-[#26a69a]" : "text-[#f23645]"
                          }`}
                        >
                          {target.label}
                        </span>
                      </span>
                    )}
                    <span className="border-l border-white/10 px-1.5 font-mono text-[10px] tabular-nums text-[#d1d4dc]">
                      {target.qty.toFixed(2)}
                    </span>
                    {!isPosition && (
                      <span
                        data-entry-px
                        className="border-l border-white/10 px-1.5 font-mono text-[10px] tabular-nums text-[#f0f3fa]"
                      >
                        {formatPx(target.entryPrice)}
                      </span>
                    )}
                    {rr !== null && (
                      <span className="border-l border-white/10 bg-white/[0.04] px-1.5 font-mono text-[9.5px] font-semibold tabular-nums text-amber-300">
                        {rr.toFixed(1)}R
                      </span>
                    )}
                    {onUpdateOrderBracket && (
                      <>
                        <button
                          type="button"
                          title={
                            isPosition
                              ? "Drag to set Live Take Profit"
                              : "Drag to arm Take Profit (activates on limit fill)"
                          }
                          aria-label={`Drag Take Profit for ${target.label}`}
                          onPointerDown={(e) => startPullFromEntry("tp", e)}
                          onPointerMove={(e) => movePullFromEntry("tp", e)}
                          onPointerUp={(e) => endPullFromEntry("tp", true, e)}
                          onPointerCancel={(e) => endPullFromEntry("tp", false, e)}
                          className="flex h-full cursor-ns-resize items-center border-l border-white/10 px-1.5 font-mono text-[10px] font-semibold text-[#26a69a] hover:bg-[#089981]/20"
                        >
                          TP
                        </button>
                        <button
                          type="button"
                          title={
                            isPosition
                              ? "Drag to set Live Stop Loss"
                              : "Drag to arm Stop Loss (activates on limit fill)"
                          }
                          aria-label={`Drag Stop Loss for ${target.label}`}
                          onPointerDown={(e) => startPullFromEntry("sl", e)}
                          onPointerMove={(e) => movePullFromEntry("sl", e)}
                          onPointerUp={(e) => endPullFromEntry("sl", true, e)}
                          onPointerCancel={(e) => endPullFromEntry("sl", false, e)}
                          className="flex h-full cursor-ns-resize items-center border-l border-white/10 px-1.5 font-mono text-[10px] font-semibold text-[#f23645] hover:bg-[#f23645]/20"
                        >
                          SL
                        </button>
                      </>
                    )}
                    {!isPosition && workingOrderId && onCancelWorkingOrder && (
                      <button
                        type="button"
                        title="Cancel working limit order"
                        aria-label={`Cancel ${target.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCancelWorkingOrder(workingOrderId);
                        }}
                        className="flex h-full w-5 items-center justify-center border-l border-white/10 text-[#9598a1] hover:bg-[#f23645]/20 hover:text-rose-300"
                      >
                        ×
                      </button>
                    )}
                  </div>

                  {renderBracketLegBar("tp", target.takeProfit)}
                  {renderBracketLegBar("sl", target.stopLoss)}
                </div>
              );
            })}

        {/* Floating Live Preview Badge While Pulling New TP/SL From an Entry Bar */}
        <div
          ref={bracketPreviewBadgeRef}
          aria-hidden="true"
          style={{ display: "none" }}
          className="pointer-events-none absolute right-[82px] top-0 z-30 flex h-6 items-center rounded border bg-[#131722]/95 px-2 font-mono text-[10px] font-semibold tabular-nums text-[#f0f3fa] shadow-lg select-none"
        />

        {/* Auto-Hiding Chart Notification Toast */}
        {toastMsg && (
          <div
            role="status"
            className="absolute bottom-9 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-[#2f3545] bg-[#14171f]/95 px-3 py-1.5 text-[12px] text-[#e6e8ee] shadow-2xl"
          >
            <span>{toastMsg}</span>
            {!effectiveSettings.alerts.autoHideToasts && (
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToastMsg(null)}
                className="text-[#8a90a2] hover:text-white"
              >
                ×
              </button>
            )}
          </div>
        )}

        {/* Right-Click Chart Context Menu */}
        {contextMenu && (
          <ChartContextMenu
            menu={contextMenu}
            symbol={symbol}
            studiesCount={studyOverlays.length}
            drawingCount={historyMeta.count}
            onRemoveDrawings={handleClear}
            lockCursorByTime={lockCursorByTime}
            tableViewOpen={tableViewOpen}
            templates={chartTemplates}
            onClose={() => setContextMenu(null)}
            onMergeTpoProfile={(day) => updateTpoMerges([...new Set([...tpoMerges, day])])}
            onUnmergeTpoProfile={(days) => updateTpoMerges(unmergeTpoDays(tpoMerges, days))}
            onResetView={handleResetView}
            onCopyPrice={(priceText) => {
              if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(priceText).catch(() => {});
              }
              showToast(`Copied price ${priceText}`);
            }}
            onPaste={() => {
              showToast("Paste ready on chart canvas");
            }}
            onAddAlert={(price) => {
              handleAddAlert(price);
            }}
            onSellLimit={(price) => {
              onSubmitOrderAtPrice?.("sell", "limit", price);
              showToast(`Sell 1 ${symbol} @ ${formatPriceValue(price)} limit submitted`);
            }}
            onBuyStop={(price) => {
              onSubmitOrderAtPrice?.("buy", "limit", price);
              showToast(`Buy 1 ${symbol} @ ${formatPriceValue(price)} stop submitted`);
            }}
            onAddOrder={() => {
              onOpenOrderTicket?.();
            }}
            onToggleLockCursor={() => {
              setLockCursorByTime((v) => {
                const next = !v;
                showToast(
                  next
                    ? "Vertical cursor line locked by time"
                    : "Vertical cursor line unlocked",
                );
                return next;
              });
            }}
            onToggleTableView={() => setTableViewOpen((v) => !v)}
            onOpenObjectTree={() => {
              onOpenObjectTree?.();
            }}
            onApplyTemplate={(tpl) => {
              onApplyChartTemplate?.(tpl);
              showToast(`Applied chart template "${tpl.name}"`);
            }}
            onDeleteTemplate={(tplId) => {
              onDeleteChartTemplate?.(tplId);
            }}
            onApplyDefaults={() => {
              onApplyChartDefaults?.();
              showToast("Applied default chart settings");
            }}
            onRemoveIndicators={() => {
              onClearAllStudies?.();
              showToast("Removed chart indicators");
            }}
            onOpenSettings={() => {
              onOpenSettings?.();
            }}
          />
        )}

        <DrawingSettingsDialog
          open={drawingSettingsOpen}
          drawing={selectedDrawingId ? drawingEngineRef.current!.getById(selectedDrawingId) : null}
          tickSizeE9={tickSizeE9}
          decimals={symMeta.decimals}
          barTimes={drawingSettingsOpen ? latestCandlesRef.current.map((c) => Number(c.time)) : undefined}
          onOpenChange={open => {
            setDrawingSettingsOpen(open);
            if (!open) { previewDrawingRef.current = null; requestOverlayRedrawRef.current?.(); }
          }}
          onPreview={drawing => { previewDrawingRef.current = drawing; requestOverlayRedrawRef.current?.(); }}
          onSave={(id, patch) => {
            drawingEngineRef.current!.update(id, patch);
            syncHistoryMeta();
            setDrawingVersion((v) => v + 1);
            requestOverlayRedrawRef.current?.();
          }}
        />

        <VolumeProfileSettingsDialog
          open={vpSettingsOpen}
          title="Session Volume Profile (VRVP)"
          config={sessionVpConfig}
          onOpenChange={open => { setVpSettingsOpen(open); if (!open) setVpPreview(null); }}
          onPreview={setVpPreview}
          onSave={(nextCfg) => {
            setSessionVpConfig(nextCfg);
            try { localStorage.setItem("avalon.session-vp.settings", JSON.stringify(nextCfg)); } catch { /* Storage may be unavailable. */ }
            requestOverlayRedrawRef.current?.();
          }}
        />
      </div>
    </div>
  );
}
