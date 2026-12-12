import { finiteStudySample, type StudyDrawing, type StudyPlot, type StudyPoint,
  type StudyVisualArtifact } from "@avalon/ipc-client";
import { AreaSeries, HistogramSeries, LineSeries, LineStyle, LineType, type IChartApi,
  type IPriceLine, type IPrimitivePaneView, type ISeriesApi, type ISeriesPrimitive,
  type LineData, type SeriesType, type Time, type UTCTimestamp, type WhitespaceData } from "lightweight-charts";

export function studyPlotPoints(
  plot: StudyPlot, times: readonly UTCTimestamp[],
): (LineData<UTCTimestamp> | WhitespaceData<UTCTimestamp>)[] {
  const points: (LineData<UTCTimestamp> | WhitespaceData<UTCTimestamp>)[] = [];
  for (let i = 0; i < Math.min(plot.values.length, times.length); i++) {
    const value = finiteStudySample(plot.values[i]);
    const color = plot.colors?.[i] ?? undefined;
    points.push(value === null ? { time: times[i] } : { time: times[i], value, color });
  }
  return points;
}

function firstIndex(times: readonly UTCTimestamp[], threshold: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (times[mid] < threshold) low = mid + 1;
    else high = mid;
  }
  return low;
}

type StudySeries = ISeriesApi<"Line"> | ISeriesApi<"Histogram"> | ISeriesApi<"Area">;
type AnchorSeries = ISeriesApi<SeriesType>;

interface RenderInput {
  artifact: StudyVisualArtifact;
  times: readonly UTCTimestamp[];
  paneIndex: number;
  color: string;
  scale: string;
  visible: boolean;
  plotStyles?: Record<string, { visible?: boolean; color?: string }>;
}

function lineStyle(style: string) {
  return style === "dashed" ? LineStyle.Dashed : style === "dotted" ? LineStyle.Dotted : LineStyle.Solid;
}

function addPlot(chart: IChartApi, plot: StudyPlot, pane: number): StudySeries {
  if (plot.kind === "histogram" || plot.kind === "columns") return chart.addSeries(HistogramSeries, {}, pane);
  if (plot.kind === "area") return chart.addSeries(AreaSeries, {}, pane);
  return chart.addSeries(LineSeries, {}, pane);
}

/** Shared study decorations are drawn in Lightweight Charts' synchronous pane coordinates. */
export class StudyArtifactLayer implements ISeriesPrimitive<Time> {
  private input: RenderInput | null = null;
  private readonly plots = new Map<string, { kind: StudyPlot["kind"]; series: StudySeries }>();
  private readonly lines = new Map<string, IPriceLine>();
  private readonly view: IPrimitivePaneView = {
    zOrder: () => "top",
    renderer: () => ({
      draw: target => {
        if (!this.input?.visible) return;
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          this.paint(context, mediaSize.width, mediaSize.height);
        });
      },
    }),
  };

  constructor(private readonly chart: IChartApi, private readonly anchor: AnchorSeries) {
    anchor.attachPrimitive(this);
  }

  paneViews() { return [this.view]; }

  update(input: RenderInput) {
    this.input = input;
    const { artifact, paneIndex, times, color, scale, visible } = input;
    const wanted = new Set<string>();
    artifact.plots.forEach((plot, index) => {
      if (plot.kind === "cross" || (index === 0 && plot.kind === "line")) return;
      wanted.add(plot.id);
      let entry = this.plots.get(plot.id);
      if (entry?.kind !== plot.kind) {
        if (entry) this.chart.removeSeries(entry.series);
        entry = { kind: plot.kind, series: addPlot(this.chart, plot, paneIndex) };
        this.plots.set(plot.id, entry);
      }
      const plotColor = input.plotStyles?.[plot.id]?.color ?? (index === 0 ? color : plot.color ?? color);
      const base = { priceLineVisible: false, lastValueVisible: false, priceScaleId: scale, visible: visible && input.plotStyles?.[plot.id]?.visible !== false };
      switch (entry.series.seriesType()) {
        case "Line":
          (entry.series as ISeriesApi<"Line">).applyOptions({
            ...base, color: plotColor,
            lineType: plot.kind === "stepline" ? LineType.WithSteps : LineType.Simple,
            lineVisible: plot.kind !== "circles", pointMarkersVisible: plot.kind === "circles",
          });
          break;
        case "Area":
          (entry.series as ISeriesApi<"Area">).applyOptions({
            ...base, lineColor: plotColor, topColor: plotColor, bottomColor: "transparent",
          });
          break;
        case "Histogram":
          (entry.series as ISeriesApi<"Histogram">).applyOptions({ ...base, color: plotColor });
      }
      entry.series.setData(studyPlotPoints(plot, times));
    });
    for (const [id, entry] of this.plots) {
      if (wanted.has(id)) continue;
      this.chart.removeSeries(entry.series);
      this.plots.delete(id);
    }
    const keep = new Set<string>();
    if (visible) {
      for (const line of artifact.hlines) {
        const price = finiteStudySample(line.price);
        if (price === null) continue;
        const options = { price, color: line.color, lineWidth: line.width, lineStyle: lineStyle(line.style),
          axisLabelVisible: true, title: line.title };
        keep.add(line.id);
        const existing = this.lines.get(line.id);
        if (existing) existing.applyOptions(options);
        else this.lines.set(line.id, this.anchor.createPriceLine(options));
      }
    }
    for (const [id, line] of this.lines) {
      if (keep.has(id)) continue;
      this.anchor.removePriceLine(line);
      this.lines.delete(id);
    }
  }

  dispose() {
    for (const { series } of this.plots.values()) this.chart.removeSeries(series);
    for (const line of this.lines.values()) this.anchor.removePriceLine(line);
    this.anchor.detachPrimitive(this);
    this.plots.clear();
    this.lines.clear();
  }

  private paint(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const input = this.input;
    if (!input) return;
    const { artifact, times, color } = input;
    const scale = this.chart.timeScale();
    const range = scale.getVisibleRange();
    const from = typeof range?.from === "number" ? range.from : -Infinity;
    const to = typeof range?.to === "number" ? range.to : Infinity;
    const x = (t: number) => Number.isSafeInteger(t) ? scale.timeToCoordinate(t as UTCTimestamp) : null;
    const y = (v: number) => this.anchor.priceToCoordinate(v);
    const locate = ({ time, price }: StudyPoint) => {
      const value = finiteStudySample(price);
      const px = x(time);
      const py = value === null ? null : y(value);
      return px === null || py === null ? null : { x: px, y: py };
    };
    const start = Math.max(0, firstIndex(times, from) - 1);
    const end = Math.min(times.length, firstIndex(times, to) + 2);
    const line = (points: StudyPoint[]) => {
      let connected = false;
      ctx.beginPath();
      for (const point of points) {
        const p = locate(point);
        if (!p) { connected = false; continue; }
        if (connected) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
        connected = true;
      }
      ctx.stroke();
    };
    const symbol = (px: number, py: number, shape: string) => {
      ctx.beginPath();
      if (shape === "cross") {
        ctx.moveTo(px - 3, py); ctx.lineTo(px + 3, py);
        ctx.moveTo(px, py - 3); ctx.lineTo(px, py + 3);
        ctx.stroke();
      } else if (shape === "square") {
        ctx.fillRect(px - 3, py - 3, 6, 6);
      } else if (shape === "triangle_up" || shape === "triangle_down") {
        const direction = shape === "triangle_up" ? 1 : -1;
        ctx.moveTo(px, py - 4 * direction);
        ctx.lineTo(px - 4, py + 3 * direction);
        ctx.lineTo(px + 4, py + 3 * direction);
        ctx.fill();
      } else {
        ctx.arc(px, py, 3, 0, 2 * Math.PI);
        ctx.fill();
      }
    };

    ctx.save();
    ctx.font = "11px ui-monospace, monospace";
    ctx.textBaseline = "middle";
    for (const band of artifact.fillBands) {
      const resolve = (id?: string | null) => {
        const plot = artifact.plots.find(p => p.id === id);
        const hline = artifact.hlines.find(item => item.id === id);
        return (index: number) => {
          const value = finiteStudySample(plot?.values[index] ?? hline?.price ?? null);
          return value === null ? null : y(value);
        };
      };
      const a = resolve(band.plotA);
      const b = resolve(band.plotB);
      ctx.fillStyle = band.color;
      ctx.globalAlpha = band.opacity;
      ctx.beginPath();
      for (let i = start + 1; !band.points?.length && i < end; i++) {
        const left = x(times[i - 1]);
        const right = x(times[i]);
        const al = a(i - 1), ar = a(i), bl = b(i - 1), br = b(i);
        if (left === null || right === null || al === null || ar === null || bl === null || br === null) continue;
        ctx.moveTo(left, al); ctx.lineTo(right, ar); ctx.lineTo(right, br); ctx.lineTo(left, bl); ctx.closePath();
      }
      if (band.points?.length) {
        const points = band.points;
        for (let i = 1; i < points.length; i++) {
          const l = points[i - 1], r = points[i];
          if (l.time > to) break;
          if (r.time < from) continue;
          const al = finiteStudySample(l.a), bl = finiteStudySample(l.b);
          const ar = finiteStudySample(r.a), br = finiteStudySample(r.b);
          if (al === null || ar === null || bl === null || br === null) continue;
          const left = x(l.time), right = x(r.time);
          const ay1 = y(al), by1 = y(bl), ay2 = y(ar), by2 = y(br);
          if (left === null || right === null || ay1 === null || by1 === null || ay2 === null || by2 === null) continue;
          ctx.moveTo(left, ay1); ctx.lineTo(right, ay2); ctx.lineTo(right, by2); ctx.lineTo(left, by1); ctx.closePath();
        }
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const draw = (drawing: StudyDrawing) => {
      ctx.fillStyle = ctx.strokeStyle = drawing.color;
      switch (drawing.kind) {
        case "line": line([drawing.from, drawing.to]); break;
        case "polyline": line(drawing.points); break;
        case "label": {
          const p = locate(drawing.at);
          if (p) ctx.fillText(drawing.text, p.x, p.y);
          break;
        }
        case "box": {
          const first = locate(drawing.from);
          const second = locate(drawing.to);
          if (!first || !second) break;
          const left = Math.min(first.x, second.x), top = Math.min(first.y, second.y);
          const w = Math.abs(first.x - second.x), h = Math.abs(first.y - second.y);
          if (drawing.fill) { ctx.fillStyle = drawing.fill; ctx.fillRect(left, top, w, h); }
          ctx.strokeRect(left, top, w, h);
          break;
        }
      }
    };
    for (const drawing of artifact.drawings) draw(drawing);
    for (const plot of artifact.plots) {
      if (input.plotStyles?.[plot.id]?.visible === false) continue;
      if (plot.kind === "cross") {
        for (let i = start; i < end; i++) {
          const point = locate({ time: times[i], price: plot.values[i] ?? null });
          if (!point) continue;
          ctx.strokeStyle = plot.colors?.[i] ?? input.plotStyles?.[plot.id]?.color ?? plot.color ?? color;
          symbol(point.x, point.y, "cross");
        }
      }
      for (const marker of plot.markers ?? []) {
        if (marker.time < from || marker.time > to) continue;
        const point = locate({ time: marker.time, price: marker.value });
        if (!point) continue;
        ctx.strokeStyle = ctx.fillStyle = marker.color ?? plot.color ?? color;
        if (marker.shape) symbol(point.x, point.y, marker.shape);
        if (marker.text) ctx.fillText(marker.text, point.x + 6, point.y);
      }
    }
    const cornerOffsets = new Map<string, number>();
    for (const table of artifact.tables) {
      const rowHeight = 19;
      const rows = table.rows.slice(0, Math.floor((height - 16) / rowHeight));
      const sizes: number[] = [];
      for (const row of rows) {
        row.forEach((cell, index) => { sizes[index] = Math.min(200, Math.max(sizes[index] ?? 0, ctx.measureText(cell.text).width + 16)); });
      }
      const w = sizes.reduce((sum, size) => sum + size, 0);
      const offset = cornerOffsets.get(table.position) ?? 8;
      const left = table.position.endsWith("right") ? Math.max(8, width - w - 8) : 8;
      const top = table.position.startsWith("bottom") ? height - rows.length * rowHeight - offset : offset;
      cornerOffsets.set(table.position, offset + rows.length * rowHeight + 4);
      rows.forEach((row, j) => {
        let column = left;
        row.forEach((cell, i) => {
          ctx.fillStyle = cell.background ?? "rgba(26, 30, 40, 0.92)";
          ctx.fillRect(column, top + j * rowHeight, sizes[i], rowHeight);
          ctx.fillStyle = cell.color ?? "#e6e8ee";
          ctx.fillText(cell.text, column + 8, top + j * rowHeight + rowHeight / 2, sizes[i] - 12);
          column += sizes[i];
        });
      });
    }
    ctx.restore();
  }
}
