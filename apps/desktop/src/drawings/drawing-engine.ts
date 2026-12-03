import type { TimeframeVisibility } from "../components/indicator-settings-dialog";
import { DEFAULT_POSITION_SETTINGS, positionDistances, loadPositionTemplate, resolvePositionStatsFields, type PositionSettings } from "./position-settings";
import {
  cloneVpConfig,
  DEFAULT_VOLUME_PROFILE_CONFIG,
  cloneAvpConfig,
  loadStoredAvpDefaults,
  loadStoredVpDefaults,
  saveStoredVpDefaults,
  type VolumeProfileConfig,
} from "./volume-profile";

export {
  cloneVpConfig,
  DEFAULT_VOLUME_PROFILE_CONFIG,
  loadStoredVpDefaults,
  saveStoredVpDefaults,
  type VolumeProfileConfig,
};

export type DrawingToolKind =
  | "cursor"
  | "ruler"
  | "zoom_in"
  // Lines
  | "trendline"
  | "ray"
  | "info_line"
  | "extended_line"
  | "trend_angle"
  | "horizontal_line"
  | "horizontal_ray"
  | "vertical_line"
  | "crossline"
  // Fibonacci & Pitchforks
  | "fib_retracement"
  | "fib_extension"
  | "fib_channel"
  | "fib_time_zone"
  | "fib_fan"
  | "fib_trend_time"
  | "fib_circles"
  | "fib_spiral"
  | "fib_arcs"
  | "fib_wedge"
  | "pitchfan"
  // Chart Patterns, Elliott Waves & Cycles
  | "xabcd_pattern"
  | "cypher_pattern"
  | "head_and_shoulders"
  | "abcd_pattern"
  | "triangle_pattern"
  | "three_drives"
  | "elliott_impulse"
  | "elliott_correction"
  | "elliott_triangle"
  | "elliott_double_combo"
  | "elliott_triple_combo"
  | "cyclic_lines"
  | "time_cycles"
  | "sine_line"
  // Forecasting, Volume-Based & Measurers
  | "long_position"
  | "short_position"
  | "position_forecast"
  | "bars_pattern"
  | "ghost_feed"
  | "sector"
  | "anchored_vwap"
  | "fixed_range_vp"
  | "anchored_vp"
  | "price_range"
  | "date_range"
  | "date_price_range"
  // Brushes, Arrows & Shapes
  | "brush"
  | "highlighter"
  | "arrow_marker"
  | "arrow"
  | "arrow_mark_up"
  | "arrow_mark_down"
  | "box_zone"
  | "rotated_rectangle"
  | "path"
  | "circle"
  | "ellipse"
  | "polyline"
  | "triangle"
  | "arc"
  | "curve"
  | "double_curve"
  // Text, Notes & Content
  | "text"
  | "note"
  | "price_note"
  | "pin"
  | "table"
  | "callout"
  | "comment"
  | "price_label"
  | "signpost"
  | "flag_mark"
  | "image_annotation"
  | "post_annotation"
  | "idea_annotation"
  // Icons / Stamps
  | "icon_stamp";

export type PlacedDrawingKind = Exclude<DrawingToolKind, "cursor" | "ruler" | "zoom_in">;

export type ToolSlotId =
  | "lines"
  | "fibs"
  | "patterns"
  | "forecast"
  | "shapes"
  | "text"
  | "icons";

export type ToolInteractionMode =
  | "transient"
  | "points"
  | "freehand"
  | "multipoint"
  | "text";

export interface DrawingToolMeta {
  kind: DrawingToolKind;
  label: string;
  shortLabel: string;
  slot?: ToolSlotId;
  section?: string;
  requiredAnchors: number;
  interaction: ToolInteractionMode;
  defaultColor: string;
  shortcut?: string;
}

export interface AnchorPoint {
  /** Unix timestamp in seconds (LWC UTCTimestamp) */
  timeSec: number;
  /** Exact integer price tick (SV-17 / SV-08) */
  priceTick: bigint;
}

export type DrawingLineStyle = "solid" | "dashed" | "dotted";

export type DrawingVisibility = TimeframeVisibility;
export const DEFAULT_DRAWING_VISIBILITY: DrawingVisibility = {
  ticks: true, seconds: true, minutes: true, hours: true, days: true, weeks: true, months: true, ranges: true,
};

export interface DrawingObject {
  id: string;
  kind: PlacedDrawingKind;
  symbol: string;
  anchors: AnchorPoint[];
  color: string;
  label?: string;
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: DrawingLineStyle;
  fillColor?: string;
  fillOpacity?: number;
  fillEnabled?: boolean;
  showMiddleLine?: boolean;
  middleLineColor?: string;
  middleLineStyle?: DrawingLineStyle;
  extendLeft?: boolean;
  extendRight?: boolean;
  showPriceLabels?: boolean;
  fontSize?: number;
  textColor?: string;
  locked?: boolean;
  hidden?: boolean;
  groupId?: string | null;
  visibility?: DrawingVisibility;
  vpConfig?: VolumeProfileConfig;
  avwapShowBands?: boolean;
  avwapBandMult?: number;
  rrRatio?: number;
  position?: PositionSettings;
}

export interface RectangleHandle {
  timeAnchor?: 0 | 1;
  priceAnchor?: 0 | 1;
}

export function rectangleHandles(
  first?: { x: number | null; y: number | null },
  second?: { x: number | null; y: number | null },
): Array<RectangleHandle & { x: number; y: number }> {
  if (!first || !second || first.x === null || first.y === null || second.x === null || second.y === null) return [];
  const midX = (first.x + second.x) / 2;
  const midY = (first.y + second.y) / 2;
  return [
    { x: first.x, y: first.y, timeAnchor: 0, priceAnchor: 0 },
    { x: second.x, y: second.y, timeAnchor: 1, priceAnchor: 1 },
    { x: first.x, y: second.y, timeAnchor: 0, priceAnchor: 1 },
    { x: second.x, y: first.y, timeAnchor: 1, priceAnchor: 0 },
    { x: first.x, y: midY, timeAnchor: 0 },
    { x: second.x, y: midY, timeAnchor: 1 },
    { x: midX, y: first.y, priceAnchor: 0 },
    { x: midX, y: second.y, priceAnchor: 1 },
  ];
}

export function resizeRectangle(
  anchors: readonly AnchorPoint[],
  handle: RectangleHandle,
  next: AnchorPoint,
): AnchorPoint[] {
  return anchors.map((anchor, index) => ({
    timeSec: index === handle.timeAnchor ? next.timeSec : anchor.timeSec,
    priceTick: index === handle.priceAnchor ? next.priceTick : anchor.priceTick,
  }));
}

export type PositionSide = "target" | "entry" | "stop";
export interface PositionHandle {
  side: PositionSide;
  timeAnchor: 0 | 1;
}

export function isTradePosition(kind: DrawingToolKind) {
  return kind === "long_position" || kind === "short_position";
}

export function isFreehandKind(kind: DrawingToolKind): boolean {
  return kind === "brush" || kind === "highlighter";
}

export function freehandHandles(anchors: readonly AnchorPoint[]): AnchorPoint[] {
  if (anchors.length === 0) return [];
  if (anchors.length === 1) return [anchors[0]];
  return [anchors[0], anchors[anchors.length - 1]];
}

export function positionHandles(
  kind: PlacedDrawingKind, anchors: readonly AnchorPoint[],
  settings?: Partial<DrawingObject>,
) {
  if (!isTradePosition(kind) || anchors.length < 2) return [];
  const [entry, end] = anchors;
  const { targetTicks, stopTicks } = positionDistances(entry.priceTick, end.priceTick, settings?.position, settings?.rrRatio);
  const direction = kind === "short_position" ? -1n : 1n;
  const levels = { entry: entry.priceTick, target: entry.priceTick + direction * targetTicks, stop: entry.priceTick - direction * stopTicks };
  return (["target", "entry", "stop"] as const).flatMap(side =>
    ([0, 1] as const).map(timeAnchor => ({
      side, timeAnchor, timeSec: anchors[timeAnchor].timeSec, priceTick: levels[side],
    })));
}

export const DEFAULT_POSITION_SPAN_BARS = 14;
export const DEFAULT_POSITION_STOP_VISIBLE_PCT = 6;

export interface DefaultPositionSizingOptions {
  /** Visible vertical price range in integer ticks (e.g. topPrice - bottomPrice). */
  visiblePriceSpanTicks?: bigint | null;
  /** Default horizontal span in bars for the active timeframe (default 14). */
  spanBars?: number;
}

export function createDefaultPositionAnchors(
  kind: "long_position" | "short_position",
  entry: AnchorPoint,
  barSecStep: number,
  defaultRr = 2,
  options?: DefaultPositionSizingOptions,
): { anchors: AnchorPoint[]; stopTicks: bigint; rrRatio: number } {
  const absEntry = entry.priceTick < 0n ? -entry.priceTick : entry.priceTick;
  const visibleSpan = options?.visiblePriceSpanTicks;
  let stopTicks: bigint;
  if (visibleSpan !== undefined && visibleSpan !== null && visibleSpan > 0n) {
    // Compact TradingView-like vertical sizing: ~6% of visible price span for Stop (~12% Target at 2:1 R:R)
    const rawStop = (visibleSpan * BigInt(DEFAULT_POSITION_STOP_VISIBLE_PCT)) / 100n;
    stopTicks = rawStop >= 1n ? rawStop : 1n;
  } else {
    // Compact fallback when visible chart range is unavailable: ~0.25% stop (~0.50% target at 2:1 R:R)
    const rawStop = absEntry > 0n ? (absEntry * 25n) / 10_000n : 10n;
    stopTicks = rawStop >= 4n ? rawStop : absEntry > 0n ? 4n : 10n;
  }
  const ratioScaled = BigInt(Math.max(100, Math.round(defaultRr * 100)));
  const rawTarget = (stopTicks * ratioScaled) / 100n;
  const targetTicks = rawTarget >= 1n ? rawTarget : 1n;
  const direction = kind === "short_position" ? -1n : 1n;
  const spanBars = Math.max(1, Math.round(options?.spanBars ?? DEFAULT_POSITION_SPAN_BARS));
  const spanSec = Math.max(1, Math.round(Math.max(1, barSecStep) * spanBars));
  return {
    anchors: [
      { timeSec: entry.timeSec, priceTick: entry.priceTick },
      { timeSec: entry.timeSec + spanSec, priceTick: entry.priceTick + direction * targetTicks },
    ],
    stopTicks,
    rrRatio: Number((targetTicks * 100n + stopTicks / 2n) / stopTicks) / 100,
  };
}

export function resizePosition(drawing: DrawingObject, handle: PositionHandle, next: AnchorPoint) {
  const [first, end] = drawing.anchors;
  const distances = positionDistances(first.priceTick, end.priceTick, drawing.position, drawing.rrRatio);
  let { targetTicks, stopTicks } = distances;
  let direction = drawing.kind === "short_position" ? -1n : 1n;
  const delta = next.priceTick - first.priceTick;
  if (handle.side !== "entry") {
    const magnitude = delta === 0n ? 1n : delta < 0n ? -delta : delta;
    if (delta !== 0n) direction = (delta < 0n ? -1n : 1n) * (handle.side === "stop" ? -1n : 1n);
    if (handle.side === "stop") stopTicks = magnitude;
    else targetTicks = magnitude;
  }
  let entry = first.priceTick;
  if (handle.side === "entry" && targetTicks + stopTicks >= 2n) {
    const target = entry + direction * targetTicks;
    const stop = entry - direction * stopTicks;
    const low = (target < stop ? target : stop) + 1n;
    const high = (target > stop ? target : stop) - 1n;
    entry = next.priceTick < low ? low : next.priceTick > high ? high : next.priceTick;
    targetTicks = direction * (target - entry);
    stopTicks = direction * (entry - stop);
  }
  const kind: PlacedDrawingKind = direction < 0n ? "short_position" : "long_position";
  return {
    kind,
    anchors: [
      { timeSec: handle.timeAnchor === 0 ? next.timeSec : first.timeSec, priceTick: entry },
      { timeSec: handle.timeAnchor === 1 ? next.timeSec : end.timeSec, priceTick: entry + direction * targetTicks },
    ],
    rrRatio: Number((targetTicks * 100n + stopTicks / 2n) / stopTicks) / 100,
    position: { ...DEFAULT_POSITION_SETTINGS, ...drawing.position, stopTicks: String(stopTicks) },
  };
}

export interface DrawingHitResult {
  drawing: DrawingObject;
  hitKind: "anchor" | "body";
  anchorIndex: number;
  positionHandle?: PositionHandle;
  rectangleHandle?: RectangleHandle;
}

export interface MagnetTarget {
  priceTick: bigint;
  source: "ohlc" | "tpo_poc" | "tpo_vah" | "tpo_val";
}

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

export const FIB_EXT_LEVELS = [0, 0.382, 0.618, 1, 1.272, 1.618, 2.618] as const;

export const ICON_STAMP_CHOICES = [
  "♡",
  "★",
  "✓",
  "▲",
  "▼",
  "⚡",
  "🎯",
  "⚑",
  "⚠",
  "💎",
  "🔥",
  "⛔",
] as const;

export const DEFAULT_FAVORITE_TOOLS: readonly PlacedDrawingKind[] = [
  "box_zone",
  "path",
  "trendline",
  "horizontal_ray",
  "fixed_range_vp",
  "fib_retracement",
  "long_position",
  "anchored_vwap",
  "brush",
  "text",
  "anchored_vp",
];

export const DRAWING_SLOTS: ReadonlyArray<{
  id: ToolSlotId;
  label: string;
  defaultTool: PlacedDrawingKind;
  sections: readonly string[];
}> = [
  {
    id: "lines",
    label: "Trend Line Tools",
    defaultTool: "trendline",
    sections: ["LINES"],
  },
  {
    id: "fibs",
    label: "Gann and Fibonacci Tools",
    defaultTool: "fib_retracement",
    sections: ["FIBONACCI"],
  },
  {
    id: "patterns",
    label: "Patterns, Elliott Waves & Cycles",
    defaultTool: "xabcd_pattern",
    sections: ["CHART PATTERNS", "ELLIOTT WAVES", "CYCLES"],
  },
  {
    id: "forecast",
    label: "Forecasting, Volume & Measurers",
    defaultTool: "long_position",
    sections: ["FORECASTING", "VOLUME-BASED", "MEASURERS"],
  },
  {
    id: "shapes",
    label: "Brushes, Arrows & Shapes",
    defaultTool: "brush",
    sections: ["BRUSHES", "ARROWS", "SHAPES"],
  },
  {
    id: "text",
    label: "Annotation & Content Tools",
    defaultTool: "text",
    sections: ["TEXT AND NOTES", "CONTENT"],
  },
  {
    id: "icons",
    label: "Icons & Stickers",
    defaultTool: "icon_stamp",
    sections: ["ICONS"],
  },
];

export const DRAWING_TOOL_META: ReadonlyArray<DrawingToolMeta> = [
  { kind: "cursor", label: "Crosshair", shortLabel: "Cursor", requiredAnchors: 0, interaction: "transient", defaultColor: "#e4e4e7" },
  { kind: "ruler", label: "Measure", shortLabel: "Ruler", requiredAnchors: 0, interaction: "transient", defaultColor: "#f23645" },
  { kind: "zoom_in", label: "Zoom In", shortLabel: "Zoom", requiredAnchors: 0, interaction: "transient", defaultColor: "#38bdf8" },

  // LINES
  { kind: "trendline", label: "Trendline", shortLabel: "Trendline", slot: "lines", section: "LINES", requiredAnchors: 2, interaction: "points", defaultColor: "#38bdf8", shortcut: "⌥T" },
  { kind: "ray", label: "Ray", shortLabel: "Ray", slot: "lines", section: "LINES", requiredAnchors: 2, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "info_line", label: "Info line", shortLabel: "Info Line", slot: "lines", section: "LINES", requiredAnchors: 2, interaction: "points", defaultColor: "#60a5fa" },
  { kind: "extended_line", label: "Extended line", shortLabel: "Extended", slot: "lines", section: "LINES", requiredAnchors: 2, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "trend_angle", label: "Trend angle", shortLabel: "Angle", slot: "lines", section: "LINES", requiredAnchors: 2, interaction: "points", defaultColor: "#818cf8" },
  { kind: "horizontal_line", label: "Horizontal line", shortLabel: "H-Line", slot: "lines", section: "LINES", requiredAnchors: 1, interaction: "points", defaultColor: "#f59e0b", shortcut: "⌥H" },
  { kind: "horizontal_ray", label: "Horizontal ray", shortLabel: "H-Ray", slot: "lines", section: "LINES", requiredAnchors: 1, interaction: "points", defaultColor: "#f59e0b", shortcut: "⌥J" },
  { kind: "vertical_line", label: "Vertical line", shortLabel: "V-Line", slot: "lines", section: "LINES", requiredAnchors: 1, interaction: "points", defaultColor: "#94a3b8", shortcut: "⌥V" },
  { kind: "crossline", label: "Crossline", shortLabel: "Cross", slot: "lines", section: "LINES", requiredAnchors: 1, interaction: "points", defaultColor: "#94a3b8", shortcut: "⌥C" },

  // FIBONACCI
  { kind: "fib_retracement", label: "Fib retracement", shortLabel: "Fib", slot: "fibs", section: "FIBONACCI", requiredAnchors: 2, interaction: "points", defaultColor: "#a78bfa", shortcut: "⌥F" },
  { kind: "fib_extension", label: "Trend-based fib extension", shortLabel: "Fib Ext", slot: "fibs", section: "FIBONACCI", requiredAnchors: 3, interaction: "points", defaultColor: "#c084fc" },
  { kind: "fib_channel", label: "Fib channel", shortLabel: "Fib Ch", slot: "fibs", section: "FIBONACCI", requiredAnchors: 3, interaction: "points", defaultColor: "#a78bfa" },
  { kind: "fib_time_zone", label: "Fib time zone", shortLabel: "Fib Time", slot: "fibs", section: "FIBONACCI", requiredAnchors: 2, interaction: "points", defaultColor: "#818cf8" },
  { kind: "fib_fan", label: "Fib speed resistance fan", shortLabel: "Fib Fan", slot: "fibs", section: "FIBONACCI", requiredAnchors: 2, interaction: "points", defaultColor: "#a78bfa" },
  { kind: "fib_trend_time", label: "Trend-based fib time", shortLabel: "T-Fib Time", slot: "fibs", section: "FIBONACCI", requiredAnchors: 3, interaction: "points", defaultColor: "#818cf8" },
  { kind: "fib_circles", label: "Fib circles", shortLabel: "Fib Circ", slot: "fibs", section: "FIBONACCI", requiredAnchors: 2, interaction: "points", defaultColor: "#c084fc" },
  { kind: "fib_spiral", label: "Fib spiral", shortLabel: "Fib Spiral", slot: "fibs", section: "FIBONACCI", requiredAnchors: 2, interaction: "points", defaultColor: "#a78bfa" },
  { kind: "fib_arcs", label: "Fib speed resistance arcs", shortLabel: "Fib Arcs", slot: "fibs", section: "FIBONACCI", requiredAnchors: 2, interaction: "points", defaultColor: "#a78bfa" },
  { kind: "fib_wedge", label: "Fib wedge", shortLabel: "Fib Wedge", slot: "fibs", section: "FIBONACCI", requiredAnchors: 2, interaction: "points", defaultColor: "#818cf8" },
  { kind: "pitchfan", label: "Pitchfan", shortLabel: "Pitchfan", slot: "fibs", section: "FIBONACCI", requiredAnchors: 3, interaction: "points", defaultColor: "#38bdf8" },

  // PATTERNS, ELLIOTT WAVES & CYCLES
  { kind: "xabcd_pattern", label: "XABCD pattern", shortLabel: "XABCD", slot: "patterns", section: "CHART PATTERNS", requiredAnchors: 5, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "cypher_pattern", label: "Cypher pattern", shortLabel: "Cypher", slot: "patterns", section: "CHART PATTERNS", requiredAnchors: 5, interaction: "points", defaultColor: "#2dd4bf" },
  { kind: "head_and_shoulders", label: "Head and shoulders", shortLabel: "H&S", slot: "patterns", section: "CHART PATTERNS", requiredAnchors: 5, interaction: "points", defaultColor: "#fbbf24" },
  { kind: "abcd_pattern", label: "ABCD pattern", shortLabel: "ABCD", slot: "patterns", section: "CHART PATTERNS", requiredAnchors: 4, interaction: "points", defaultColor: "#60a5fa" },
  { kind: "triangle_pattern", label: "Triangle pattern", shortLabel: "Tri Pat", slot: "patterns", section: "CHART PATTERNS", requiredAnchors: 4, interaction: "points", defaultColor: "#a78bfa" },
  { kind: "three_drives", label: "Three drives pattern", shortLabel: "3 Drives", slot: "patterns", section: "CHART PATTERNS", requiredAnchors: 6, interaction: "points", defaultColor: "#34d399" },

  { kind: "elliott_impulse", label: "Elliott impulse wave (12345)", shortLabel: "12345", slot: "patterns", section: "ELLIOTT WAVES", requiredAnchors: 6, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "elliott_correction", label: "Elliott correction wave (ABC)", shortLabel: "ABC", slot: "patterns", section: "ELLIOTT WAVES", requiredAnchors: 4, interaction: "points", defaultColor: "#f59e0b" },
  { kind: "elliott_triangle", label: "Elliott triangle wave (ABCDE)", shortLabel: "ABCDE", slot: "patterns", section: "ELLIOTT WAVES", requiredAnchors: 6, interaction: "points", defaultColor: "#a78bfa" },
  { kind: "elliott_double_combo", label: "Elliott double combo wave (WXY)", shortLabel: "WXY", slot: "patterns", section: "ELLIOTT WAVES", requiredAnchors: 4, interaction: "points", defaultColor: "#fb7185" },
  { kind: "elliott_triple_combo", label: "Elliott triple combo wave (WXYXZ)", shortLabel: "WXYXZ", slot: "patterns", section: "ELLIOTT WAVES", requiredAnchors: 6, interaction: "points", defaultColor: "#2dd4bf" },

  { kind: "cyclic_lines", label: "Cyclic lines", shortLabel: "Cyclic", slot: "patterns", section: "CYCLES", requiredAnchors: 2, interaction: "points", defaultColor: "#94a3b8" },
  { kind: "time_cycles", label: "Time cycles", shortLabel: "T-Cycles", slot: "patterns", section: "CYCLES", requiredAnchors: 2, interaction: "points", defaultColor: "#60a5fa" },
  { kind: "sine_line", label: "Sine line", shortLabel: "Sine", slot: "patterns", section: "CYCLES", requiredAnchors: 2, interaction: "points", defaultColor: "#34d399" },

  // FORECASTING, VOLUME-BASED & MEASURERS
  { kind: "long_position", label: "Risk / Reward", shortLabel: "Risk / Reward", slot: "forecast", section: "FORECASTING", requiredAnchors: 1, interaction: "points", defaultColor: "#089981" },
  { kind: "short_position", label: "Short position", shortLabel: "Short", slot: "forecast", section: "FORECASTING", requiredAnchors: 1, interaction: "points", defaultColor: "#f23645" },
  { kind: "position_forecast", label: "Position forecast", shortLabel: "Forecast", slot: "forecast", section: "FORECASTING", requiredAnchors: 2, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "bars_pattern", label: "Bars pattern", shortLabel: "Bars Pat", slot: "forecast", section: "FORECASTING", requiredAnchors: 2, interaction: "points", defaultColor: "#818cf8" },
  { kind: "ghost_feed", label: "Ghost feed", shortLabel: "Ghost", slot: "forecast", section: "FORECASTING", requiredAnchors: 2, interaction: "points", defaultColor: "#94a3b8" },
  { kind: "sector", label: "Sector", shortLabel: "Sector", slot: "forecast", section: "FORECASTING", requiredAnchors: 3, interaction: "points", defaultColor: "#38bdf8" },

  { kind: "anchored_vwap", label: "Anchored VWAP", shortLabel: "A-VWAP", slot: "forecast", section: "VOLUME-BASED", requiredAnchors: 1, interaction: "points", defaultColor: "#fbbf24" },
  { kind: "fixed_range_vp", label: "Fixed range volume profile", shortLabel: "FRVP", slot: "forecast", section: "VOLUME-BASED", requiredAnchors: 2, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "anchored_vp", label: "Anchored volume profile", shortLabel: "AVP", slot: "forecast", section: "VOLUME-BASED", requiredAnchors: 1, interaction: "points", defaultColor: "#60a5fa" },

  { kind: "price_range", label: "Price range", shortLabel: "Price Rng", slot: "forecast", section: "MEASURERS", requiredAnchors: 2, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "date_range", label: "Date range", shortLabel: "Date Rng", slot: "forecast", section: "MEASURERS", requiredAnchors: 2, interaction: "points", defaultColor: "#a78bfa" },
  { kind: "date_price_range", label: "Date and price range", shortLabel: "Range", slot: "forecast", section: "MEASURERS", requiredAnchors: 2, interaction: "points", defaultColor: "#fb7185" },

  // BRUSHES, ARROWS & SHAPES
  { kind: "brush", label: "Brush", shortLabel: "Brush", slot: "shapes", section: "BRUSHES", requiredAnchors: 2, interaction: "freehand", defaultColor: "#38bdf8" },
  { kind: "highlighter", label: "Highlighter", shortLabel: "Highlight", slot: "shapes", section: "BRUSHES", requiredAnchors: 2, interaction: "freehand", defaultColor: "#facc15" },

  { kind: "arrow_marker", label: "Arrow marker", shortLabel: "Marker", slot: "shapes", section: "ARROWS", requiredAnchors: 2, interaction: "points", defaultColor: "#fbbf24" },
  { kind: "arrow", label: "Arrow", shortLabel: "Arrow", slot: "shapes", section: "ARROWS", requiredAnchors: 2, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "arrow_mark_up", label: "Arrow mark up", shortLabel: "Arrow Up", slot: "shapes", section: "ARROWS", requiredAnchors: 1, interaction: "points", defaultColor: "#26a69a" },
  { kind: "arrow_mark_down", label: "Arrow mark down", shortLabel: "Arrow Dn", slot: "shapes", section: "ARROWS", requiredAnchors: 1, interaction: "points", defaultColor: "#ef5350" },

  { kind: "box_zone", label: "Rectangle", shortLabel: "Rect", slot: "shapes", section: "SHAPES", requiredAnchors: 2, interaction: "points", defaultColor: "#34d399", shortcut: "⌥⇧R" },
  { kind: "rotated_rectangle", label: "Rotated rectangle", shortLabel: "Rot Rect", slot: "shapes", section: "SHAPES", requiredAnchors: 3, interaction: "points", defaultColor: "#34d399" },
  { kind: "path", label: "Path", shortLabel: "Path", slot: "shapes", section: "SHAPES", requiredAnchors: 2, interaction: "multipoint", defaultColor: "#e6e8ee" },
  { kind: "circle", label: "Circle", shortLabel: "Circle", slot: "shapes", section: "SHAPES", requiredAnchors: 2, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "ellipse", label: "Ellipse", shortLabel: "Ellipse", slot: "shapes", section: "SHAPES", requiredAnchors: 2, interaction: "points", defaultColor: "#60a5fa" },
  { kind: "polyline", label: "Polyline", shortLabel: "Polyline", slot: "shapes", section: "SHAPES", requiredAnchors: 3, interaction: "multipoint", defaultColor: "#a78bfa" },
  { kind: "triangle", label: "Triangle", shortLabel: "Triangle", slot: "shapes", section: "SHAPES", requiredAnchors: 3, interaction: "points", defaultColor: "#fbbf24" },
  { kind: "arc", label: "Arc", shortLabel: "Arc", slot: "shapes", section: "SHAPES", requiredAnchors: 3, interaction: "points", defaultColor: "#2dd4bf" },
  { kind: "curve", label: "Curve", shortLabel: "Curve", slot: "shapes", section: "SHAPES", requiredAnchors: 3, interaction: "points", defaultColor: "#38bdf8" },
  { kind: "double_curve", label: "Double curve", shortLabel: "S-Curve", slot: "shapes", section: "SHAPES", requiredAnchors: 4, interaction: "points", defaultColor: "#c084fc" },

  // TEXT AND NOTES & CONTENT
  { kind: "text", label: "Text", shortLabel: "Text", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 1, interaction: "text", defaultColor: "#e6e8ee" },
  { kind: "note", label: "Note", shortLabel: "Note", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 1, interaction: "text", defaultColor: "#fbbf24" },
  { kind: "price_note", label: "Price note", shortLabel: "Price Note", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 2, interaction: "text", defaultColor: "#38bdf8" },
  { kind: "pin", label: "Pin", shortLabel: "Pin", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 1, interaction: "points", defaultColor: "#ef5350" },
  { kind: "table", label: "Table", shortLabel: "Table", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 1, interaction: "points", defaultColor: "#94a3b8" },
  { kind: "callout", label: "Callout", shortLabel: "Callout", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 2, interaction: "text", defaultColor: "#38bdf8" },
  { kind: "comment", label: "Comment", shortLabel: "Comment", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 1, interaction: "text", defaultColor: "#a78bfa" },
  { kind: "price_label", label: "Price label", shortLabel: "Price Lbl", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 1, interaction: "points", defaultColor: "#2962ff" },
  { kind: "signpost", label: "Signpost", shortLabel: "Signpost", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 1, interaction: "text", defaultColor: "#34d399" },
  { kind: "flag_mark", label: "Flag mark", shortLabel: "Flag", slot: "text", section: "TEXT AND NOTES", requiredAnchors: 1, interaction: "points", defaultColor: "#ef5350" },

  { kind: "image_annotation", label: "Image", shortLabel: "Image", slot: "text", section: "CONTENT", requiredAnchors: 1, interaction: "text", defaultColor: "#60a5fa" },
  { kind: "post_annotation", label: "Post", shortLabel: "Post", slot: "text", section: "CONTENT", requiredAnchors: 1, interaction: "text", defaultColor: "#e6e8ee" },
  { kind: "idea_annotation", label: "Idea", shortLabel: "Idea", slot: "text", section: "CONTENT", requiredAnchors: 1, interaction: "text", defaultColor: "#facc15" },

  // ICONS
  { kind: "icon_stamp", label: "Icons & Stickers", shortLabel: "Icon", slot: "icons", section: "ICONS", requiredAnchors: 1, interaction: "points", defaultColor: "#e6e8ee" },
];

export function getDrawingToolMeta(kind: DrawingToolKind): DrawingToolMeta {
  return (
    DRAWING_TOOL_META.find((m) => m.kind === kind) ??
    DRAWING_TOOL_META[0]
  );
}

const FAVORITES_STORAGE_KEY = "allegedly.drawing_favorites.v1";

export function loadStoredFavorites(): PlacedDrawingKind[] {
  if (typeof window === "undefined" || !window.localStorage) {
    return [...DEFAULT_FAVORITE_TOOLS];
  }
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [...DEFAULT_FAVORITE_TOOLS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_FAVORITE_TOOLS];
    const valid = new Set(
      DRAWING_TOOL_META.filter(
        (m) => m.kind !== "cursor" && m.kind !== "ruler" && m.kind !== "zoom_in",
      ).map((m) => m.kind),
    );
    const filtered = parsed.filter(
      (k): k is PlacedDrawingKind => typeof k === "string" && valid.has(k as PlacedDrawingKind),
    );
    return [...new Set(filtered)];
  } catch {
    return [...DEFAULT_FAVORITE_TOOLS];
  }
}

export function saveStoredFavorites(favs: readonly PlacedDrawingKind[]): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favs));
  } catch {
    // Ignore storage quota errors
  }
}

export interface RulerCandleInput {
  timeSec: number;
  volume: number;
}

export interface RulerMetrics {
  startPrice: number;
  endPrice: number;
  deltaPrice: number;
  pctChange: number;
  deltaTicks: bigint;
  barCount: number;
  durationSec: number;
  durationLabel: string;
  cumulativeVolume: number;
  volumeLabel: string;
  isNegative: boolean;
}

export function formatDurationCompact(seconds: number): string {
  const abs = Math.max(0, Math.round(Math.abs(seconds)));
  if (abs === 0) return "0m";
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (mins > 0) {
    return `${mins}m`;
  }
  return `${abs}s`;
}

export function formatCompactVolume(vol: number): string {
  const abs = Math.abs(vol);
  if (abs >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(2)} B`;
  if (abs >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)} M`;
  if (abs >= 1_000) return `${(vol / 1_000).toFixed(2)} K`;
  return Math.round(vol).toLocaleString("en-US");
}

/**
 * Computes exact Ruler / Measure tool metrics using BigInt tick deltas (SV-08 / SV-17).
 */
export function computeRulerMetrics(params: {
  start: AnchorPoint;
  end: AnchorPoint;
  tickSizeE9: bigint;
  bars: readonly RulerCandleInput[];
}): RulerMetrics {
  const { start, end, tickSizeE9, bars } = params;
  const tickFloat = Number(tickSizeE9) / 1e9;
  const startPrice = Number(start.priceTick) * tickFloat;
  const endPrice = Number(end.priceTick) * tickFloat;
  const deltaTicks = end.priceTick - start.priceTick;
  const deltaPrice = Number(deltaTicks) * tickFloat;
  const pctChange = startPrice !== 0 ? (deltaPrice / startPrice) * 100 : 0;

  const minSec = Math.min(start.timeSec, end.timeSec);
  const maxSec = Math.max(start.timeSec, end.timeSec);
  let barCount = 0;
  let cumulativeVolume = 0;
  for (const bar of bars) {
    if (bar.timeSec >= minSec && bar.timeSec <= maxSec) {
      barCount += 1;
      cumulativeVolume += Number.isFinite(bar.volume) ? bar.volume : 0;
    }
  }
  if (barCount === 0 && bars.length > 0) {
    barCount = 1;
  }

  const durationSec = Math.abs(end.timeSec - start.timeSec);
  return {
    startPrice,
    endPrice,
    deltaPrice,
    pctChange,
    deltaTicks,
    barCount,
    durationSec,
    durationLabel: formatDurationCompact(durationSec),
    cumulativeVolume,
    volumeLabel: formatCompactVolume(cumulativeVolume),
    isNegative: deltaTicks < 0n,
  };
}

/**
 * Zone-based candle magnet snap (price space):
 * - Above (or at) top of wick (`high`) -> `high` (top of wick)
 * - Between top of wick and top of candle body (`max(open, close)`) -> top of candle body
 * - Below (or at) bottom of wick (`low`) -> `low` (bottom of wick)
 * - Between bottom of wick and bottom of candle body (`min(open, close)`) -> bottom of candle body
 * - Inside candle body -> closer of body top or body bottom
 */
export function snapPriceToCandleZone(
  cursorPrice: number,
  bar: { open: number; high: number; low: number; close: number },
): number {
  const { open, high, low, close } = bar;
  const bodyTop = Math.max(open, close);
  const bodyBottom = Math.min(open, close);

  if (cursorPrice >= high) {
    return high;
  }
  if (cursorPrice > bodyTop) {
    return bodyTop;
  }
  if (cursorPrice <= low) {
    return low;
  }
  if (cursorPrice < bodyBottom) {
    return bodyBottom;
  }
  return cursorPrice >= (bodyTop + bodyBottom) / 2 ? bodyTop : bodyBottom;
}

/**
 * Exact integer tick version of zone-based candle magnet snap.
 */
export function snapTickToCandleZone(
  cursorTick: bigint,
  bar: { openTick: bigint; highTick: bigint; lowTick: bigint; closeTick: bigint },
): bigint {
  const bodyTop = bar.openTick >= bar.closeTick ? bar.openTick : bar.closeTick;
  const bodyBottom = bar.openTick <= bar.closeTick ? bar.openTick : bar.closeTick;

  if (cursorTick >= bar.highTick) {
    return bar.highTick;
  }
  if (cursorTick > bodyTop) {
    return bodyTop;
  }
  if (cursorTick <= bar.lowTick) {
    return bar.lowTick;
  }
  if (cursorTick < bodyBottom) {
    return bodyBottom;
  }
  return cursorTick * 2n >= bodyTop + bodyBottom ? bodyTop : bodyBottom;
}

/**
 * Exact integer SV-17 magnet snap (0 sub-tick float error).
 */
export function snapTickToMagnet(
  cursorTick: bigint,
  targets: readonly MagnetTarget[],
  maxDistanceTicks: bigint,
): { snappedTick: bigint; target: MagnetTarget | null } {
  let bestTarget: MagnetTarget | null = null;
  let bestDist = maxDistanceTicks + 1n;

  for (const t of targets) {
    const diff = t.priceTick >= cursorTick ? t.priceTick - cursorTick : cursorTick - t.priceTick;
    if (diff <= maxDistanceTicks && diff < bestDist) {
      bestDist = diff;
      bestTarget = t;
    }
  }

  return bestTarget
    ? { snappedTick: bestTarget.priceTick, target: bestTarget }
    : { snappedTick: cursorTick, target: null };
}

const DRAWING_SETTINGS_KEY = "allegedly.drawing.latest-settings.v1";
const DRAWING_SETTING_KEYS = [
  "color", "label", "lineWidth", "lineStyle", "fillColor", "fillOpacity", "fillEnabled",
  "showMiddleLine", "middleLineColor", "middleLineStyle", "extendLeft", "extendRight",
  "showPriceLabels", "fontSize", "textColor", "visibility", "vpConfig",
  "avwapShowBands", "avwapBandMult", "rrRatio", "position",
] as const satisfies readonly (keyof DrawingObject)[];

type DrawingSettings = Partial<Pick<DrawingObject, (typeof DRAWING_SETTING_KEYS)[number]>>;

function loadLatestDrawingSettings(kind: PlacedDrawingKind): DrawingSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(DRAWING_SETTINGS_KEY) ?? "{}");
    const settings = stored?.[kind];
    return settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
  } catch {
    return {};
  }
}

export function getInitialDrawingSettings(kind: PlacedDrawingKind): DrawingSettings & { color: string } {
  const meta = getDrawingToolMeta(kind);
  const isPosition = kind === "long_position" || kind === "short_position";
  const template = isPosition ? loadPositionTemplate(kind) : null;
  const latest = loadLatestDrawingSettings(kind);
  return {
    ...template,
    ...(kind === "fixed_range_vp"
      ? { vpConfig: loadStoredVpDefaults() }
      : kind === "anchored_vp"
        ? { vpConfig: loadStoredAvpDefaults(), extendRight: true }
        : {}),
    ...(isPosition ? { rrRatio: 2 } : {}),
    ...latest,
    color: latest.color ?? template?.color ?? (isPosition ? "#808080" : meta.defaultColor ?? "#38bdf8"),
  };
}

export function saveLatestDrawingSettings(drawing: DrawingObject): void {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(DRAWING_SETTINGS_KEY) ?? "{}");
    const stored = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
    const settings: Record<string, unknown> = {};
    for (const key of DRAWING_SETTING_KEYS) {
      if (drawing[key] !== undefined) settings[key] = drawing[key];
    }
    localStorage.setItem(DRAWING_SETTINGS_KEY, JSON.stringify({ ...stored, [drawing.kind]: settings }));
  } catch {
    // Storage may be unavailable.
  }
}

type HistoryAction =
  | { type: "add"; drawing: DrawingObject }
  | { type: "delete"; drawing: DrawingObject; index: number }
  | { type: "move"; id: string; before: AnchorPoint[]; after: AnchorPoint[] }
  | { type: "update"; id: string; before: DrawingObject; after: DrawingObject }
  | { type: "clear"; symbol?: string; previous: DrawingObject[] };

function cloneDrawing(d: DrawingObject): DrawingObject {
  return {
    ...d,
    anchors: d.anchors.map((a) => ({ ...a })),
    visibility: d.visibility
      ? {
          ...d.visibility,
          limits: d.visibility.limits ? { ...d.visibility.limits } : undefined,
        }
      : undefined,
    position: d.position
      ? {
          ...d.position,
          statsFields: resolvePositionStatsFields(d.position),
        }
      : undefined,
    vpConfig: d.vpConfig ? cloneVpConfig(d.vpConfig) : undefined,
  };
}

/**
 * Deterministic clean-room Drawing Engine with full Undo/Redo command stack
 * and .atanalysis.toml persistence (E06 / SV-17).
 */
export class DrawingEngine {
  private drawings: DrawingObject[] = [];
  private undoStack: HistoryAction[] = [];
  private redoStack: HistoryAction[] = [];
  private idCounter = 0;

  public list(symbol?: string): readonly DrawingObject[] {
    return symbol ? this.drawings.filter((d) => d.symbol === symbol) : this.drawings;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public add(
    kind: PlacedDrawingKind,
    symbol: string,
    anchors: AnchorPoint[],
    color?: string,
    label?: string,
    placement?: Pick<DrawingObject, "position" | "rrRatio">,
  ): DrawingObject {
    const settings = getInitialDrawingSettings(kind);
    const drawing: DrawingObject = {
      ...settings,
      ...placement,
      id: `drw-${++this.idCounter}`,
      kind,
      symbol,
      anchors: anchors.map((a) => ({ ...a })),
      color: color ?? settings.color,
      ...(label !== undefined ? { label } : {}),
    };
    this.drawings.push(drawing);
    this.undoStack.push({ type: "add", drawing });
    this.redoStack.length = 0;
    return drawing;
  }

  public getById(id: string): DrawingObject | null {
    return this.drawings.find((d) => d.id === id) ?? null;
  }

  public move(id: string, nextAnchors: AnchorPoint[]): boolean {
    const target = this.drawings.find((d) => d.id === id);
    if (!target) return false;
    const before = target.anchors.map((a) => ({ ...a }));
    const after = nextAnchors.map((a) => ({ ...a }));
    target.anchors = after;
    this.undoStack.push({ type: "move", id, before, after });
    this.redoStack.length = 0;
    return true;
  }

  public setAnchorsSilent(id: string, nextAnchors: AnchorPoint[]): boolean {
    const target = this.drawings.find((d) => d.id === id);
    if (!target) return false;
    target.anchors = nextAnchors.map((a) => ({ ...a }));
    return true;
  }

  public commitMove(id: string, beforeAnchors: AnchorPoint[], afterAnchors: AnchorPoint[]): void {
    this.undoStack.push({
      type: "move",
      id,
      before: beforeAnchors.map((a) => ({ ...a })),
      after: afterAnchors.map((a) => ({ ...a })),
    });
    this.redoStack.length = 0;
  }

  public update(
    id: string,
    patch: Partial<Omit<DrawingObject, "id" | "symbol">>,
  ): DrawingObject | null {
    const idx = this.drawings.findIndex((d) => d.id === id);
    if (idx === -1) return null;
    const before = cloneDrawing(this.drawings[idx]);
    const next: DrawingObject = cloneDrawing({
      ...this.drawings[idx],
      ...patch,
      anchors: patch.anchors ? patch.anchors.map((a) => ({ ...a })) : this.drawings[idx].anchors,
      visibility: patch.visibility ? { ...patch.visibility } : this.drawings[idx].visibility,
      vpConfig: patch.vpConfig
        ? cloneVpConfig(patch.vpConfig)
        : this.drawings[idx].vpConfig
          ? cloneVpConfig(this.drawings[idx].vpConfig)
          : undefined,
    });
    this.drawings[idx] = next;
    if (DRAWING_SETTING_KEYS.some((key) => key in patch)) saveLatestDrawingSettings(next);
    this.undoStack.push({ type: "update", id, before, after: cloneDrawing(next) });
    this.redoStack.length = 0;
    return next;
  }

  public reorder(id: string, targetId: string, position: "before" | "after" = "before"): boolean {
    if (id === targetId) return false;
    const fromIdx = this.drawings.findIndex((d) => d.id === id);
    const toIdx = this.drawings.findIndex((d) => d.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return false;
    const [item] = this.drawings.splice(fromIdx, 1);
    const adjustedTo = this.drawings.findIndex((d) => d.id === targetId);
    if (adjustedTo === -1) {
      this.drawings.splice(fromIdx, 0, item);
      return false;
    }
    const insertAt = position === "after" ? adjustedTo + 1 : adjustedTo;
    this.drawings.splice(insertAt, 0, item);
    return true;
  }

  public remove(id: string): boolean {
    const index = this.drawings.findIndex((d) => d.id === id);
    if (index === -1) return false;
    const [removed] = this.drawings.splice(index, 1);
    this.undoStack.push({ type: "delete", drawing: removed, index });
    this.redoStack.length = 0;
    return true;
  }

  public clear(symbol?: string): void {
    const prev = this.drawings.map((d) => ({ ...d, anchors: d.anchors.map((a) => ({ ...a })) }));
    if (symbol) {
      this.drawings = this.drawings.filter((d) => d.symbol !== symbol);
    } else {
      this.drawings = [];
    }
    this.undoStack.push({ type: "clear", symbol, previous: prev });
    this.redoStack.length = 0;
  }

  public undo(): boolean {
    const action = this.undoStack.pop();
    if (!action) return false;
    switch (action.type) {
      case "add":
        this.drawings = this.drawings.filter((d) => d.id !== action.drawing.id);
        break;
      case "delete":
        this.drawings.splice(action.index, 0, action.drawing);
        break;
      case "move": {
        const d = this.drawings.find((x) => x.id === action.id);
        if (d) d.anchors = action.before.map((a) => ({ ...a }));
        break;
      }
      case "update": {
        const idx = this.drawings.findIndex((x) => x.id === action.id);
        if (idx !== -1) this.drawings[idx] = cloneDrawing(action.before);
        break;
      }
      case "clear":
        this.drawings = action.previous.map((d) => ({
          ...d,
          anchors: d.anchors.map((a) => ({ ...a })),
        }));
        break;
    }
    this.redoStack.push(action);
    return true;
  }

  public redo(): boolean {
    const action = this.redoStack.pop();
    if (!action) return false;
    switch (action.type) {
      case "add":
        this.drawings.push(action.drawing);
        break;
      case "delete":
        this.drawings.splice(action.index, 1);
        break;
      case "move": {
        const d = this.drawings.find((x) => x.id === action.id);
        if (d) d.anchors = action.after.map((a) => ({ ...a }));
        break;
      }
      case "update": {
        const idx = this.drawings.findIndex((x) => x.id === action.id);
        if (idx !== -1) this.drawings[idx] = cloneDrawing(action.after);
        break;
      }
      case "clear":
        if (action.symbol) {
          this.drawings = this.drawings.filter((d) => d.symbol !== action.symbol);
        } else {
          this.drawings = [];
        }
        break;
    }
    this.undoStack.push(action);
    return true;
  }

  /**
   * Canonical `.atanalysis.toml` deterministic serializer (ADR-0001 / SV-07).
   */
  public toAtAnalysisToml(): string {
    const lines: string[] = [
      'schema_version = "allegedly.analysis.v1"',
      "",
    ];
    for (const d of this.drawings) {
      lines.push("[[drawings]]");
      lines.push(`id = "${escapeToml(d.id)}"`);
      lines.push(`kind = "${d.kind}"`);
      lines.push(`symbol = "${escapeToml(d.symbol)}"`);
      lines.push(`color = "${escapeToml(d.color)}"`);
      if (d.label !== undefined) {
        lines.push(`label = "${escapeToml(d.label)}"`);
      }
      if (d.lineWidth !== undefined) {
        lines.push(`line_width = ${d.lineWidth}`);
      }
      if (d.lineStyle !== undefined) {
        lines.push(`line_style = "${d.lineStyle}"`);
      }
      if (d.fillColor !== undefined) {
        lines.push(`fill_color = "${escapeToml(d.fillColor)}"`);
      }
      if (d.fillOpacity !== undefined) {
        lines.push(`fill_opacity = ${d.fillOpacity.toFixed(2)}`);
      }
      if (d.extendLeft) lines.push("extend_left = true");
      if (d.extendRight) lines.push("extend_right = true");
      if (d.locked) lines.push("locked = true");
      if (d.fontSize !== undefined) lines.push(`font_size = ${d.fontSize}`);
      if (d.textColor !== undefined) lines.push(`text_color = "${escapeToml(d.textColor)}"`);
      if (d.avwapShowBands) lines.push("avwap_show_bands = true");
      if (d.avwapBandMult !== undefined) lines.push(`avwap_band_mult = ${d.avwapBandMult.toFixed(2)}`);
      if (d.position) lines.push(`position_json = "${escapeToml(JSON.stringify(d.position))}"`);
      if (d.rrRatio !== undefined) lines.push(`rr_ratio = ${d.rrRatio.toFixed(2)}`);
      if (d.visibility) {
        lines.push(`visibility_json = "${escapeToml(JSON.stringify(d.visibility))}"`);
      }
      if (d.vpConfig) {
        lines.push(`vp_config_json = "${escapeToml(JSON.stringify(d.vpConfig))}"`);
      }
      const anchorStrs = d.anchors.map(
        (a) => `{ time_sec = ${a.timeSec}, price_tick = "${a.priceTick.toString()}" }`,
      );
      lines.push(`anchors = [${anchorStrs.join(", ")}]`);
      lines.push("");
    }
    return lines.join("\n");
  }

  /**
   * Loads drawings from canonical `.atanalysis.toml`.
   */
  public loadFromAtAnalysisToml(toml: string): number {
    const parsed: DrawingObject[] = [];
    const blocks = toml.split("[[drawings]]").slice(1);
    let maxNumericId = 0;
    for (const block of blocks) {
      const id = matchTomlStr(block, "id");
      const kind = matchTomlStr(block, "kind") as PlacedDrawingKind | null;
      const symbol = matchTomlStr(block, "symbol");
      const color = matchTomlStr(block, "color") ?? "#38bdf8";
      const label = matchTomlStr(block, "label") ?? undefined;
      if (!id || !kind || !symbol) continue;

      const idMatch = /^drw-(\d+)$/.exec(id);
      if (idMatch) {
        const n = Number.parseInt(idMatch[1], 10);
        if (Number.isFinite(n) && n > maxNumericId) {
          maxNumericId = n;
        }
      }

      const anchors: AnchorPoint[] = [];
      const anchorRegex = /\{\s*time_sec\s*=\s*(-?\d+)\s*,\s*price_tick\s*=\s*"(-?\d+)"\s*\}/g;
      for (const m of block.matchAll(anchorRegex)) {
        anchors.push({
          timeSec: Number.parseInt(m[1], 10),
          priceTick: BigInt(m[2]),
        });
      }
      const lwStr = matchTomlNum(block, "line_width");
      const lineWidth =
        lwStr && [1, 2, 3, 4].includes(lwStr) ? (lwStr as 1 | 2 | 3 | 4) : undefined;
      const lsStr = matchTomlStr(block, "line_style");
      const lineStyle =
        lsStr === "solid" || lsStr === "dashed" || lsStr === "dotted" ? lsStr : undefined;
      const fillColor = matchTomlStr(block, "fill_color") ?? undefined;
      const fillOpacity = matchTomlFloat(block, "fill_opacity") ?? undefined;
      const extendLeft = matchTomlBool(block, "extend_left") ?? undefined;
      const extendRight = matchTomlBool(block, "extend_right") ?? undefined;
      const locked = matchTomlBool(block, "locked") ?? undefined;
      const fontSize = matchTomlNum(block, "font_size") ?? undefined;
      const textColor = matchTomlStr(block, "text_color") ?? undefined;
      const avwapShowBands = matchTomlBool(block, "avwap_show_bands") ?? undefined;
      const avwapBandMult = matchTomlFloat(block, "avwap_band_mult") ?? undefined;
      const rrRatio = matchTomlFloat(block, "rr_ratio") ?? undefined;
      let position: PositionSettings | undefined;
      const positionJson = matchTomlStr(block, "position_json");
      if (positionJson) {
        try {
          const saved = JSON.parse(positionJson) as Partial<PositionSettings>;
          position = { ...DEFAULT_POSITION_SETTINGS, ...saved, statsFields: resolvePositionStatsFields(saved) };
        } catch {
          position = undefined;
        }
      }
      const visJson = matchTomlStr(block, "visibility_json");
      let visibility: DrawingVisibility | undefined;
      if (visJson) {
        try {
          visibility = { ...DEFAULT_DRAWING_VISIBILITY, ...(JSON.parse(visJson) as Partial<DrawingVisibility>) };
        } catch {
          visibility = undefined;
        }
      }
      const vpJson = matchTomlStr(block, "vp_config_json");
      let vpConfig: VolumeProfileConfig | undefined;
      if (vpJson) {
        try {
          const parsedVp = JSON.parse(vpJson) as Partial<VolumeProfileConfig>;
          vpConfig = kind === "anchored_vp" ? cloneAvpConfig(parsedVp) : cloneVpConfig(parsedVp);
        } catch {
          vpConfig = undefined;
        }
      } else if (kind === "anchored_vp") {
        vpConfig = cloneAvpConfig();
      }
      parsed.push({
        id,
        kind,
        symbol,
        color,
        label,
        anchors,
        ...(lineWidth !== undefined ? { lineWidth } : {}),
        ...(lineStyle !== undefined ? { lineStyle } : {}),
        ...(fillColor !== undefined ? { fillColor } : {}),
        ...(fillOpacity !== undefined ? { fillOpacity } : {}),
        ...(extendLeft ? { extendLeft } : {}),
        ...(extendRight ? { extendRight } : {}),
        ...(locked ? { locked } : {}),
        ...(fontSize !== undefined ? { fontSize } : {}),
        ...(textColor !== undefined ? { textColor } : {}),
        ...(avwapShowBands ? { avwapShowBands } : {}),
        ...(avwapBandMult !== undefined ? { avwapBandMult } : {}),
        ...(rrRatio !== undefined ? { rrRatio } : {}),
        ...(position ? { position } : {}),
        ...(visibility ? { visibility } : {}),
        ...(vpConfig ? { vpConfig } : {}),
      });
    }
    this.drawings = parsed;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.idCounter = Math.max(parsed.length, maxNumericId);
    return parsed.length;
  }
}

function escapeToml(s: string): string {
  return s
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t");
}

function unescapeToml(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length) {
      const next = s[++i];
      if (next === "\\") out += "\\";
      else if (next === '"') out += '"';
      else if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else out += next;
    } else {
      out += ch;
    }
  }
  return out;
}

function matchTomlStr(block: string, key: string): string | null {
  const re = new RegExp(`^${key}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`, "m");
  const m = block.match(re);
  return m ? unescapeToml(m[1]) : null;
}


function matchTomlNum(block: string, key: string): number | null {
  const re = new RegExp(`^${key}\\s*=\\s*(-?\\d+)`, "m");
  const m = block.match(re);
  return m ? Number.parseInt(m[1], 10) : null;
}

function matchTomlFloat(block: string, key: string): number | null {
  const re = new RegExp(`^${key}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)`, "m");
  const m = block.match(re);
  return m ? Number.parseFloat(m[1]) : null;
}

function matchTomlBool(block: string, key: string): boolean | null {
  const re = new RegExp(`^${key}\\s*=\\s*(true|false)`, "m");
  const m = block.match(re);
  return m ? m[1] === "true" : null;
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Hit-tests drawings in reverse z-order (most recently added first).
 * Checks anchor handles first (10px radius), then line/shape/badge geometry (8px tolerance).
 */
export function hitTestDrawing(
  drawings: readonly DrawingObject[],
  px: number,
  py: number,
  toPixel: (anchor: AnchorPoint) => { x: number | null; y: number | null },
  canvasWidth: number,
  canvasHeight: number,
): DrawingHitResult | null {
  const ANCHOR_TOL = 10;
  const BODY_TOL = 8;

  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i];
    const pts = d.anchors.map(toPixel);

    if (isTradePosition(d.kind)) {
      const handles = positionHandles(d.kind, d.anchors, d).map(h => ({ ...h, ...toPixel(h) }));
      let nearest: PositionHandle | undefined;
      let distance = ANCHOR_TOL;
      for (const h of handles) {
        if (h.x === null || h.y === null) continue;
        const dist = Math.hypot(px - h.x, py - h.y);
        if (dist <= distance) { nearest = h; distance = dist; }
      }
      if (nearest) return { drawing: d, hitKind: "anchor", anchorIndex: -1, positionHandle: nearest };
      const xs = handles.flatMap(h => h.x === null ? [] : [h.x]);
      const ys = handles.flatMap(h => h.y === null ? [] : [h.y]);
      if (px >= Math.min(...xs) - BODY_TOL && px <= Math.max(...xs) + BODY_TOL &&
          py >= Math.min(...ys) - BODY_TOL && py <= Math.max(...ys) + BODY_TOL)
        return { drawing: d, hitKind: "body", anchorIndex: -1 };
      continue;
    }

    if (d.kind === "box_zone") {
      let best: RectangleHandle | undefined;
      let distance = ANCHOR_TOL;
      for (const handle of rectangleHandles(pts[0], pts[1])) {
        const candidateDistance = Math.hypot(px - handle.x, py - handle.y);
        if (candidateDistance <= ANCHOR_TOL && (!best || candidateDistance < distance)) {
          best = handle;
          distance = candidateDistance;
        }
      }
      if (best) return { drawing: d, hitKind: "anchor", anchorIndex: -1, rectangleHandle: best };
    }

    // 1. Anchor handles first
    if (isFreehandKind(d.kind)) {
      const endpointIndices = pts.length <= 1 ? (pts.length === 1 ? [0] : []) : [0, pts.length - 1];
      for (const ai of endpointIndices) {
        const p = pts[ai];
        if (p.x !== null && p.y !== null && Math.hypot(px - p.x, py - p.y) <= ANCHOR_TOL) {
          return { drawing: d, hitKind: "anchor", anchorIndex: ai };
        }
      }
    } else {
      for (let ai = 0; ai < pts.length; ai++) {
        const p = pts[ai];
        if (p.x !== null && p.y !== null && Math.hypot(px - p.x, py - p.y) <= ANCHOR_TOL) {
          return { drawing: d, hitKind: "anchor", anchorIndex: ai };
        }
      }
    }

    const p0 = pts[0];
    const p1 = pts[1];

    // 2. Infinite / single-anchor lines
    if (d.kind === "horizontal_line" && p0?.y !== null) {
      if (Math.abs(py - p0.y) <= BODY_TOL) return { drawing: d, hitKind: "body", anchorIndex: -1 };
      continue;
    }
    if (d.kind === "horizontal_ray" && p0?.y !== null) {
      const startX = p0.x ?? 0;
      if (px >= startX - BODY_TOL && Math.abs(py - p0.y) <= BODY_TOL) {
        return { drawing: d, hitKind: "body", anchorIndex: -1 };
      }
      continue;
    }
    if (d.kind === "vertical_line" && p0?.x !== null) {
      if (Math.abs(px - p0.x) <= BODY_TOL) return { drawing: d, hitKind: "body", anchorIndex: -1 };
      continue;
    }
    if (d.kind === "crossline" && p0?.x !== null && p0.y !== null) {
      if (Math.abs(px - p0.x) <= BODY_TOL || Math.abs(py - p0.y) <= BODY_TOL) {
        return { drawing: d, hitKind: "body", anchorIndex: -1 };
      }
      continue;
    }

    // 3a. Fixed Range & Anchored Volume Profile hit test (must run BEFORE single-anchor badge block!)
    if (d.kind === "fixed_range_vp") {
      const x0 = p0?.x ?? 0;
      const x1 = p1?.x ?? canvasWidth;
      const minX = Math.min(x0, x1) - BODY_TOL;
      const rawMaxX = Math.max(x0, x1) + BODY_TOL;
      const histBandMax =
        d.vpConfig?.extendRight
          ? Math.max(rawMaxX, Math.min(canvasWidth, Math.max(0, minX) + Math.max(180, canvasWidth * 0.35)))
          : rawMaxX;
      if (px >= minX && px <= histBandMax && py >= 0 && py <= canvasHeight) {
        return { drawing: d, hitKind: "body", anchorIndex: -1 };
      }
      continue;
    }
    if (d.kind === "anchored_vp") {
      const avpCfg = cloneAvpConfig(d.vpConfig);
      const anchorX = p0?.x !== null && p0?.x !== undefined ? p0.x : 0;
      const clampedStart = Math.max(0, Math.min(canvasWidth, anchorX));
      const widthFrac = Math.max(0.05, Math.min(1, avpCfg.widthPercent / 100));
      const spanW = Math.max(80, canvasWidth - clampedStart);
      const histWidth = Math.max(24, Math.round(spanW * widthFrac));
      const isRight = avpCfg.placement !== "left";
      const inHistogram = isRight
        ? px >= canvasWidth - histWidth - BODY_TOL && px <= canvasWidth && py >= 0 && py <= canvasHeight
        : px >= clampedStart - BODY_TOL && px <= clampedStart + histWidth + BODY_TOL && py >= 0 && py <= canvasHeight;
      const onAnchorLine = p0?.x !== null && p0?.x !== undefined && Math.abs(px - p0.x) <= BODY_TOL;
      const onAnchorLevel = p0?.y !== null && p0?.y !== undefined && px >= clampedStart && Math.abs(py - p0.y) <= 14;
      if (inHistogram || onAnchorLine || onAnchorLevel) {
        return { drawing: d, hitKind: "body", anchorIndex: -1 };
      }
      continue;
    }
    if (d.kind === "anchored_vwap") {
      const startX = p0?.x ?? 0;
      if (px >= startX - BODY_TOL && px <= canvasWidth && p0?.y !== null && p0?.y !== undefined) {
        if (Math.abs(py - p0.y) <= 28) {
          return { drawing: d, hitKind: "body", anchorIndex: -1 };
        }
      }
      continue;
    }

    // 3b. Single-anchor text/marker badges
    if (pts.length === 1 && p0?.x !== null && p0.y !== null) {
      if (px >= p0.x - 16 && px <= p0.x + 120 && py >= p0.y - 24 && py <= p0.y + 24) {
        return { drawing: d, hitKind: "body", anchorIndex: -1 };
      }
      continue;
    }

    // 4. Rectangular / Fib / Position / Range zones
    if (
      p0?.x !== null &&
      p0?.y !== null &&
      p1?.x !== null &&
      p1?.y !== null &&
      (d.kind === "box_zone" ||
        d.kind === "fib_retracement" ||
        d.kind === "fib_extension" ||
        d.kind === "price_range" ||
        d.kind === "date_range" ||
        d.kind === "date_price_range" ||
        d.kind === "circle" ||
        d.kind === "ellipse")
    ) {
      const minX = Math.min(p0.x, p1.x) - BODY_TOL;
      const maxX = Math.max(p0.x, p1.x) + BODY_TOL;
      const minY = Math.min(p0.y, p1.y) - BODY_TOL;
      const maxY = Math.max(p0.y, p1.y) + BODY_TOL;
      if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
        return { drawing: d, hitKind: "body", anchorIndex: -1 };
      }
    }

    // 5. Extended / ray trendline hit test
    if (
      p0?.x !== null &&
      p0?.y !== null &&
      p1?.x !== null &&
      p1?.y !== null &&
      (d.kind === "ray" || d.kind === "extended_line" || d.extendLeft || d.extendRight)
    ) {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy);
      if (len > 0.5) {
        const scale = (canvasWidth + canvasHeight) / len;
        const sx = d.kind === "extended_line" || d.extendLeft ? p0.x - dx * scale : p0.x;
        const sy = d.kind === "extended_line" || d.extendLeft ? p0.y - dy * scale : p0.y;
        const ex = d.kind === "extended_line" || d.kind === "ray" || d.extendRight ? p0.x + dx * scale : p1.x;
        const ey = d.kind === "extended_line" || d.kind === "ray" || d.extendRight ? p0.y + dy * scale : p1.y;
        if (pointToSegmentDist(px, py, sx, sy, ex, ey) <= BODY_TOL) {
          return { drawing: d, hitKind: "body", anchorIndex: -1 };
        }
      }
    }

    // 6. Polyline / multi-segment hit test across consecutive anchors
    for (let si = 0; si < pts.length - 1; si++) {
      const a = pts[si];
      const b = pts[si + 1];
      if (a.x !== null && a.y !== null && b.x !== null && b.y !== null) {
        if (pointToSegmentDist(px, py, a.x, a.y, b.x, b.y) <= BODY_TOL) {
          return { drawing: d, hitKind: "body", anchorIndex: -1 };
        }
      }
    }
  }

  return null;
}
