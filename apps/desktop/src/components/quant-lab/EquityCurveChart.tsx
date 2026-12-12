import {Curve} from "../../desks/quant/Research";
import { useId, useMemo } from "react";
import type { McptInitPayload } from "../../types/mcpt";
import { useChartSize } from "./chart-size";
import { ChartTooltip, useChartCursor } from "./chart-inspection";
import { formatNumber, formatPercent, utcDate } from "./mcpt-client";

const axisDate = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const axisTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

export function EquityCurveChart({ result }: { result?: McptInitPayload }) {
  const { ref, width, height } = useChartSize();
  const gradient = useId();
  const points = useMemo(() => (result?.equity_curve ?? []).map(({ ts, equity }) => ({
    ts, equity, time: Date.parse(ts),
  })).filter(point => Number.isFinite(point.time) && Number.isFinite(point.equity)), [result]);
  const cursor = useChartCursor(points.length);
  const left = 51, right = width - 20, top = 28, bottom = height - 31;
  const last = points.at(-1);
  const color = (last?.equity ?? 1) >= 1 ? "var(--ql-pass)" : "var(--ql-fail)";
  const split = result?.split_ts ? Date.parse(result.split_ts) : undefined;

  return <section className="ql-card ql-equity">
    <header>
      <h2>Real Equity Curve</h2>
      <div className="ql-equity-summary">
        {last && <span className={last.equity >= 1 ? "ql-pass" : "ql-fail"}>Final <strong>{formatNumber(last.equity, 3)}×</strong></span>}
        <span>Sharpe <strong>{formatNumber(result?.sharpe, 2)}</strong></span>
      </div>
    </header>
    <div className="ql-chart" ref={ref}>
      {!last ? <div className="ql-empty">Run MCPT or select a saved run</div> : (() => {
        const first = points[0];
        const min = Math.min(0.998, ...points.map(point => point.equity));
        const max = Math.max(1.002, ...points.map(point => point.equity));
        const x = (value: number) => left + (value - first.time) / Math.max(1, last.time - first.time) * (right - left);
        const y = (value: number) => bottom - (value - min) / (max - min) * (bottom - top);
        const line = points.map(point => `${x(point.time)},${y(point.equity)}`).join(" ");
        const point = cursor.current ? points[cursor.current.index] : undefined;
        const timeRange = last.time - first.time;
        const tickCount = timeRange === 0 ? 1 : width < 460 ? 3 : 5;
        const timeTicks = Array.from({ length: tickCount }, (_, index) =>
          first.time + timeRange * index / Math.max(1, tickCount - 1));
        const formatTick = timeRange < 86400000 ? axisTime : timeRange > 366 * 86400000 ? fullDate : axisDate;
        const yTicks = Array.from({ length: 5 }, (_, index) => min + (max - min) * index / 4)
          .filter(tick => Math.abs(y(tick) - y(1)) >= 16);
        yTicks.push(1);
        const splitX = split !== undefined && split > first.time && split <= last.time ? x(split) : undefined;
        return <>
          <svg viewBox={`0 0 ${width} ${height}`} role="img" tabIndex={0} aria-label="Real equity curve with UTC time axis"
          aria-description="Use the left and right arrows to inspect equity points."
          onKeyDown={cursor.onKeyDown} onBlur={cursor.onBlur} onPointerLeave={cursor.onPointerLeave}
          onPointerMove={event => {
            const rect = event.currentTarget.getBoundingClientRect();
            const pixel = (event.clientX - rect.left) * width / rect.width;
            if (pixel < left || pixel > right) return cursor.onPointerLeave();
            const t = first.time + (pixel - left) / (right - left) * (last.time - first.time);
            let nearest = 0;
            for (let i = 1; i < points.length; i++) {
              if (Math.abs(points[i].time - t) < Math.abs(points[nearest].time - t)) nearest = i;
            }
            cursor.movePointer(nearest);
          }}>
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity=".37" />
            <stop offset="65%" stopColor={color} stopOpacity=".12" />
            <stop offset="100%" stopColor={color} stopOpacity=".015" />
          </linearGradient></defs>
          {splitX !== undefined && <rect x={left} y={top} width={splitX - left} height={bottom - top} className="ql-chart-cursor-fill" />}
          {yTicks.map(tick => <g key={tick}>
            {tick !== 1 && <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} className="ql-gridline" />}
            <text x={left - 7} y={y(tick) + 4} textAnchor="end">{tick === 1 ? "1.00" : tick.toFixed(max - min < .04 ? 3 : 2)}</text>
          </g>)}
          <line x1={left} x2={right} y1={y(1)} y2={y(1)} stroke="var(--ql-muted)" strokeDasharray="3 3" />
          <polygon points={`${left},${bottom} ${line} ${x(last.time)},${bottom}`} fill={`url(#${gradient})`} />
          <polyline points={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
          {splitX !== undefined && <>
            <line x1={splitX} x2={splitX} y1={top} y2={bottom} stroke="var(--ql-secondary)" strokeDasharray="4 3" />
            <text x={Math.min(right - 55, splitX + 5)} y={14}>OOS Start</text>
          </>}
          {timeTicks.map((tick, index) => <text key={tick} x={x(tick)} y={bottom + 17}
            textAnchor={index === 0 ? "start" : index === tickCount - 1 ? "end" : "middle"}>{formatTick.format(tick)}</text>)}
          {point && <>
            <line x1={x(point.time)} x2={x(point.time)} y1={top} y2={bottom} className="ql-chart-crosshair" />
            <line x1={left} x2={right} y1={y(point.equity)} y2={y(point.equity)} className="ql-chart-crosshair" />
            <circle cx={x(point.time)} cy={y(point.equity)} r="4" fill={color} stroke="var(--ql-panel)" strokeWidth="2" />
          </>}
          </svg>
          {point && <ChartTooltip title={`${utcDate(point.ts)} ${point.ts.slice(11, 16)} UTC`}
            rows={[
              { label: "Equity", value: `${formatNumber(point.equity)}×`, tone: point.equity >= 1 ? "gain" : "loss" },
              { label: "Cumulative return", value: formatPercent(point.equity - 1, 2) },
            ]}
            x={x(point.time)} y={top + 8} plotWidth={width} announce={!!cursor.current?.keyboard} />}
        </>;
      })()}
    </div>
    {result&&<div style={{height:42,paddingInline:14}} title="Underwater drawdown · sampled"><Curve items={[result]} underwater/></div>}
    <div className="ql-breakdown">
      <div><span className="ql-pass">TP: {result?.tp_count ?? "—"}</span><span className="ql-fail">SL: {result?.sl_count ?? "—"}</span><span>Time Stop: {result?.time_stop_count ?? "—"}</span></div>
      <div><span>Long: {result?.long_trades ?? "—"} (PF {formatNumber(result?.long_pf, 2)})</span><span>Short: {result?.short_trades ?? "—"} (PF {formatNumber(result?.short_pf, 2)})</span></div>
    </div>
  </section>;
}
