export const STUDY_GAP_I64 = -(1n << 63n);

export type StudySample = number | null | "__AVALON_NA__" | "__AVALON_NAN__" | "__AVALON_POS_INF__" | "__AVALON_NEG_INF__";
export type StudyInputValue = boolean | number | string;
export type StudyInputValues = Record<string, StudyInputValue>;

export interface StudyInputDescriptor {
  id: string;
  label: string;
  kind: "int" | "float" | "bool" | "string" | "source" | "color" | "session" | "timeframe";
  default: StudyInputValue;
  group?: string | null;
  tooltip?: string | null;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  options?: StudyInputValue[];
}

export interface StudyMarker {
  time: number;
  value: StudySample;
  color?: string | null;
  text?: string | null;
  shape?: "circle" | "square" | "triangle_up" | "triangle_down" | "cross" | null;
}

export interface StudyPlot {
  id: string;
  title: string;
  kind: "line" | "histogram" | "columns" | "area" | "stepline" | "circles" | "cross";
  values: StudySample[];
  color?: string | null;
  colors?: (string | null)[];
  markers?: StudyMarker[];
}

export interface StudyHline {
  id: string;
  price: StudySample;
  title: string;
  color: string;
  style: "solid" | "dashed" | "dotted";
  width: 1 | 2 | 3 | 4;
}

export interface StudyPoint { time: number; price: StudySample; }

export type StudyDrawing =
  | { kind: "line"; from: StudyPoint; to: StudyPoint; color: string }
  | { kind: "box"; from: StudyPoint; to: StudyPoint; color: string; fill?: string | null }
  | { kind: "label"; at: StudyPoint; text: string; color: string }
  | { kind: "polyline"; points: StudyPoint[]; color: string };

export interface StudyTable {
  position: "top_left" | "top_right" | "bottom_left" | "bottom_right";
  rows: { text: string; color?: string | null; background?: string | null }[][];
}

export interface StudyPosition { side: string; quantity: StudySample; entry: StudyPoint; }

export interface StudyVisualArtifact {
  version: 1;
  meta: {
    id: string;
    title: string;
    shortTitle?: string | null;
    overlay: boolean;
    precision?: number | null;
    runtime: "native" | "wasm" | "luau" | "pine-sidecar";
  };
  barTimes?: number[];
  inputs: StudyInputDescriptor[];
  plots: StudyPlot[];
  fillBands: {
    plotA?: string | null; plotB?: string | null;
    points?: { time: number; a: StudySample; b: StudySample }[];
    color: string; opacity: number;
  }[];
  hlines: StudyHline[];
  barColors: (string | null)[];
  drawings: StudyDrawing[];
  tables: StudyTable[];
  strategyState?: {
    equityCurve: StudyPoint[];
    closedTrades: { position: StudyPosition; exit: StudyPoint; pnl: StudySample }[];
    openPosition?: StudyPosition | null;
    metrics: Record<string, StudySample>;
  };
}

export function encodeStudySample(value: number | null): StudySample {
  if (Number.isNaN(value)) return "__AVALON_NAN__";
  if (value === Infinity) return "__AVALON_POS_INF__";
  if (value === -Infinity) return "__AVALON_NEG_INF__";
  return value;
}

export function decodeStudySample(value: StudySample): number | null {
  switch (value) {
    case "__AVALON_NA__": return null;
    case "__AVALON_NAN__": return Number.NaN;
    case "__AVALON_POS_INF__": return Infinity;
    case "__AVALON_NEG_INF__": return -Infinity;
    default: return value;
  }
}

export function finiteStudySample(value: StudySample): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function decodeStudyFixedSample(value: bigint): bigint | null {
  return value === STUDY_GAP_I64 ? null : value;
}

export function legacyStudyArtifact(
  id: string, title: string, overlay: boolean, values: readonly (number | null)[],
  runtime: StudyVisualArtifact["meta"]["runtime"], barTimes?: number[], inputs: StudyInputDescriptor[] = [],
): StudyVisualArtifact {
  return {
    version: 1, meta: { id, title, overlay, runtime }, barTimes, inputs,
    plots: [{ id: "main", title, kind: "line", values: values.map(encodeStudySample) }],
    fillBands: [], hlines: [], barColors: [], drawings: [], tables: [],
  };
}
