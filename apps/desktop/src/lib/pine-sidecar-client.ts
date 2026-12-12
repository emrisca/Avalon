import {
  timeframeToSeconds, type StudyDrawing, type StudyInputDescriptor, type StudyInputValues,
  finiteStudySample, type StudyMarker, type StudyPlot, type StudyRunResponse, type StudySample, type StudyTable, type StudyVisualArtifact,
  type TransportAdapter,
} from "@avalon/ipc-client";
import type { ChartSeriesSnapshot } from "../panels/chart-panel";

export interface PineStatus { available: boolean; message: string; can_configure: boolean; }
export interface SavedPineScript { name: string; source: string; }

type Point = { t: number; y: unknown; color?: string };
type Anchor = { x: number; y: number };
type PineDrawing =
  | { kind: "shape"; t: number; y: number; shape?: string; text?: string; color?: string }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; xloc: string; color?: string }
  | { kind: "box"; left: number; top: number; right: number; bottom: number; xloc: string; borderColor?: string; backgroundColor?: string }
  | { kind: "label"; x: number; y: number; xloc: string; text: string; textColor?: string; color?: string }
  | { kind: "polyline"; points: Anchor[]; xloc: string; lineColor?: string; closed?: boolean }
  | { kind: "linefill" };

interface PineInput {
  type: string;
  defval: unknown;
  varId?: string;
  title?: string;
  tooltip?: string;
  group?: string;
  options?: unknown[];
  minval?: number;
  maxval?: number;
  step?: number;
}

interface PineScan {
  schema: { declarationType: "indicator" | "strategy" | null; inputs: PineInput[]; error?: string };
}

export interface PineRunOutput {
  declarationType: "indicator" | "strategy" | null;
  inputsMeta: PineInput[];
  appliedProps?: { title?: string; shorttitle?: string; overlay?: boolean; precision?: number };
  visuals: {
    overlays?: { id: string; name: string; kind: string; style?: string; overlay: boolean; color?: string; data: Point[] }[];
    fills?: { color?: string; points: { t: number; y1: unknown; y2: unknown }[] }[];
    hlines?: { id: string; title: string; price: unknown; color?: string; lineStyle?: "solid" | "dashed" | "dotted" }[];
    barColors?: { t: number; color: string }[];
    drawings?: PineDrawing[];
    tables?: { position: string; backgroundColor?: string; cells: ({ text: string; textColor?: string; backgroundColor?: string } | null)[][] }[];
  };
}

export function pineInputs(inputs: readonly PineInput[]): StudyInputDescriptor[] {
  const seen = new Set<string>();
  return inputs.flatMap(input => {
    const id = input.varId || input.title;
    const value = input.defval;
    if (!id || seen.has(id) || (typeof value !== "number" && typeof value !== "string" && typeof value !== "boolean")) return [];
    seen.add(id);
    let kind: StudyInputDescriptor["kind"];
    if (typeof value === "boolean") kind = "bool";
    else if (typeof value === "number") kind = input.type === "int" || input.type === "time" ? "int" : "float";
    else if (input.type === "color" || input.type === "session" || input.type === "timeframe" || input.type === "source") kind = input.type;
    else kind = "string";
    return [{
      id, label: input.title || id, kind, default: value, min: input.minval, max: input.maxval,
      step: input.step, group: input.group, tooltip: input.tooltip,
      options: input.options?.filter((option): option is string | number | boolean =>
        typeof option === typeof value && (typeof option !== "number" || Number.isFinite(option))),
    }];
  });
}

function sample(value: unknown): StudySample {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value === "__pine_nan__") return "__AVALON_NAN__";
  if (value === "__pine_inf__") return "__AVALON_POS_INF__";
  if (value === "__pine_-inf__") return "__AVALON_NEG_INF__";
  return null;
}

const plotKinds: ReadonlySet<string> = new Set(["line", "histogram", "columns", "area", "stepline", "circles", "cross"]);
const tablePositions: ReadonlySet<string> = new Set(["top_left", "top_right", "bottom_left", "bottom_right"]);

function drawingAnchor(times: readonly number[], x: number, y: number, location: string) {
  const time = location === "bi" || location === "bar_index" ? times[x] : Math.trunc(x / 1000);
  return Number.isSafeInteger(time) && Number.isFinite(y) ? { time, price: y } : null;
}

export function pineArtifact(id: string, title: string, barTimes: number[], result: PineRunOutput): StudyVisualArtifact {
  const { visuals } = result;
  const timeIndex = new Map(barTimes.map((time, i) => [time * 1000, i]));
  const plots: StudyPlot[] = (visuals.overlays ?? []).map(overlay => {
    const values = new Array<StudySample>(barTimes.length).fill(null);
    const colors: (string | null)[] = new Array(barTimes.length).fill(null);
    let perBarColor = false;
    for (const point of overlay.data) {
      const index = timeIndex.get(point.t);
      if (index === undefined) continue;
      values[index] = sample(point.y);
      if (point.color) {
        colors[index] = point.color;
        perBarColor = true;
      }
    }
    const style = overlay.style ?? overlay.kind;
    return {
      id: overlay.id, title: overlay.name,
      kind: plotKinds.has(style) ? style as StudyPlot["kind"] : "line",
      values, color: overlay.color, colors: perBarColor ? colors : undefined,
    };
  });
  const drawings: StudyDrawing[] = [];
  const markers: StudyMarker[] = [];
  for (const drawing of visuals.drawings ?? []) {
    switch (drawing.kind) {
      case "shape": {
        const label = drawing.shape?.toLowerCase() ?? "";
        const shape = label.includes("triangle") ? label.includes("down") ? "triangle_down" : "triangle_up"
          : label.includes("cross") ? "cross" : label.includes("square") ? "square" : "circle";
        markers.push({ time: Math.trunc(drawing.t / 1000), value: drawing.y, text: drawing.text, color: drawing.color, shape });
        break;
      }
      case "line": {
        const from = drawingAnchor(barTimes, drawing.x1, drawing.y1, drawing.xloc);
        const to = drawingAnchor(barTimes, drawing.x2, drawing.y2, drawing.xloc);
        if (from && to) drawings.push({ kind: "line", from, to, color: drawing.color ?? "#619fff" });
        break;
      }
      case "box": {
        const from = drawingAnchor(barTimes, drawing.left, drawing.top, drawing.xloc);
        const to = drawingAnchor(barTimes, drawing.right, drawing.bottom, drawing.xloc);
        if (from && to) drawings.push({ kind: "box", from, to, color: drawing.borderColor ?? "#619fff", fill: drawing.backgroundColor });
        break;
      }
      case "label": {
        const at = drawingAnchor(barTimes, drawing.x, drawing.y, drawing.xloc);
        if (at) drawings.push({ kind: "label", at, text: drawing.text, color: drawing.textColor ?? drawing.color ?? "#619fff" });
        break;
      }
      case "polyline": {
        const points = drawing.points.flatMap(({ x, y }) => drawingAnchor(barTimes, x, y, drawing.xloc) ?? []);
        if (drawing.closed && points.length) points.push(points[0]);
        if (points.length > 1) drawings.push({ kind: "polyline", points, color: drawing.lineColor ?? "#619fff" });
        break;
      }
      case "linefill": break;
    }
  }
  if (markers.length && !plots.length) plots.push({ id: "markers", title: "Markers", kind: "line", values: [] });
  if (markers.length) plots[0].markers = markers;
  const barColors = new Array<string | null>(barTimes.length).fill(null);
  for (const point of visuals.barColors ?? []) {
    const index = timeIndex.get(point.t);
    if (index !== undefined) barColors[index] = point.color;
  }
  return {
    version: 1,
    meta: {
      id, title, overlay: result.appliedProps?.overlay ?? visuals.overlays?.[0]?.overlay ?? true,
      precision: result.appliedProps?.precision, shortTitle: result.appliedProps?.shorttitle,
      runtime: "pine-sidecar",
    },
    barTimes, plots, drawings, barColors, inputs: pineInputs(result.inputsMeta),
    fillBands: (visuals.fills ?? []).map(fill => ({
      color: fill.color ?? "#619fff", opacity: fill.color ? 1 : 0.18,
      points: fill.points.map(point => ({
        time: Math.trunc(point.t / 1000), a: sample(point.y1), b: sample(point.y2),
      })).sort((a, b) => a.time - b.time),
    })),
    hlines: (visuals.hlines ?? []).map(line => ({
      id: line.id, price: sample(line.price), title: line.title,
      color: line.color ?? "#8c92a3", style: line.lineStyle ?? "solid", width: 1,
    })),
    tables: (visuals.tables ?? []).map(table => ({
      position: tablePositions.has(table.position) ? table.position as StudyTable["position"] : "top_right",
      rows: table.cells.map(row => row.map(cell => ({
        text: cell?.text ?? "", color: cell?.textColor, background: cell?.backgroundColor ?? table.backgroundColor,
      }))),
    })),
  };
}

export async function scanPine(transport: TransportAdapter, source: string): Promise<StudyInputDescriptor[]> {
  const scan = await transport.invokeJson<unknown, PineScan>("pine_sidecar_evaluate", {
    op: "scan", source, overrides: { inputs: {}, props: {} },
  });
  if (scan.schema.error) throw new Error(scan.schema.error);
  if (!scan.schema.declarationType) throw new Error("Pine script has no indicator or strategy declaration.");
  return pineInputs(scan.schema.inputs);
}

export async function evaluatePine(
  transport: TransportAdapter, source: string, id: string, title: string, symbol: string,
  timeframe: string, snapshot: ChartSeriesSnapshot, tickSize: number, inputs?: StudyInputValues,
): Promise<StudyVisualArtifact> {
  const duration = timeframeToSeconds(timeframe);
  if (!/^(?:\d+[smh]|\d*[DWM])$/.test(timeframe)) throw new Error("Pine requires a time-based chart.");
  const normalizedTf = timeframe.endsWith("s") ? `${duration}S`
    : /[DWM]$/.test(timeframe) ? timeframe : String(duration / 60);
  const start = Math.max(0, snapshot.times.length - 5_000);
  const times = snapshot.times.slice(start);
  if (!times.length) throw new Error("Load chart bars before running Pine.");
  const bars = times.map((time, index) => {
    const i = index + start;
    const close = snapshot.closes[i];
    return [time * 1000, snapshot.opens?.[i] ?? close, snapshot.highs?.[i] ?? close,
      snapshot.lows?.[i] ?? close, close, snapshot.volumes[i] ?? 0];
  });
  const [base, quote] = symbol.split("/");
  const symbolInfo = { ticker: symbol, tickerid: symbol, description: symbol, timezone: "Etc/UTC", mintick: tickSize,
    pointvalue: 1, ...(quote ? { basecurrency: base, currency: quote } : {}) };
  const result = await transport.invokeJson<unknown, PineRunOutput>("pine_sidecar_evaluate", {
    op: "run", source, symbol, timeframe: normalizedTf, barMs: duration * 1_000,
    symbolInfo, overrides: { inputs: inputs ?? {}, props: {} }, bars,
  });
  return pineArtifact(id, title, times, result);
}

export function pineStudyResponse(artifact: StudyVisualArtifact): StudyRunResponse {
  return {
    id: artifact.meta.id, label: artifact.meta.title, overlay: artifact.meta.overlay, artifact,
    values: artifact.plots[0]?.values.map(finiteStudySample) ?? [],
    memory_pool_reserved_bytes: 0, memory_pool_cap_bytes: 0,
  };
}
