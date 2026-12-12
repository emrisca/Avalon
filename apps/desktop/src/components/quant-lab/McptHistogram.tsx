import { useId, useMemo } from "react";
import type { McptInitPayload, McptMetric, McptProgressPayload } from "../../types/mcpt";
import { formatNumber } from "./mcpt-client";
import { useChartSize } from "./chart-size";
import { ChartTooltip, useChartCursor } from "./chart-inspection";

const BIN_COUNT = 36;

export function McptHistogram({ progress, result, metric }: {
  progress?: McptProgressPayload;
  result?: McptInitPayload;
  metric: McptMetric;
}) {
  const { ref, width, height } = useChartSize();
  const gradient = useId();
  const real = result?.real_score;
  const mean = progress?.perm_mean;
  const distribution = useMemo(() => {
    const scores = progress?.scores ?? [];
    const finite = scores.filter((score): score is number => score !== null && Number.isFinite(score));
    const extent = [...finite];
    if (real != null) extent.push(real);
    if (mean != null) extent.push(mean);
    if (!extent.length || !scores.length) return;
    let min = extent.reduce((a, b) => Math.min(a, b));
    let max = extent.reduce((a, b) => Math.max(a, b));
    if (max === min) {
      const pad = Math.max(Math.abs(min) * 0.025, 0.05);
      min -= pad;
      max += pad;
    }
    const step = (max - min) / BIN_COUNT;
    const bins = Array.from({ length: BIN_COUNT }, (_, index) => ({
      from: min + step * index, count: 0, tail: 0,
    }));
    for (const score of finite) {
      const bin = bins[Math.min(BIN_COUNT - 1, Math.floor((score - min) / step))];
      bin.count++;
      if (real != null && score >= real) bin.tail++;
    }
    return { min, max, step, bins, percentile:real==null||!scores.length?null:100*finite.filter(s=>s<real).length/scores.length, infinite: scores.length - finite.length };
  }, [progress, real, mean]);

  const cursor = useChartCursor(distribution?.bins.length ?? 0);
  const left = 45, right = width - 18, top = 33, bottom = height - 42;
  const highlight = progress && progress.current_p_value <= 0.05 ? "var(--ql-pass)" : "var(--ql-caution)";
  return <section className="ql-card">
    <header>
      <h2>Monte Carlo Permutation Distribution</h2>
      <div className="ql-legend">{distribution?.percentile!=null&&<span>Real P{distribution.percentile.toFixed(1)}</span>}
        <span><i className="ql-chart-swatch" data-tone="blue" />Permuted</span>
        <span><i className="ql-chart-swatch" data-tone="loss" />≥ Real</span>
        <span><i className="ql-chart-mean-key" />Mean</span>
      </div>
    </header>
    <div ref={ref} className="ql-chart">
      {!distribution ? <div className="ql-empty">{progress ? "All permutation scores are infinite" : "Awaiting permutation scores"}</div> : (() => {
        const { min, max, step, bins, infinite } = distribution;
        const peak = Math.max(1, ...bins.map(bin => bin.count));
        const ticks = [...new Set(Array.from({ length: 5 }, (_, i) => Math.round(peak * i / 4)))];
        const binWidth = (right - left) / BIN_COUNT;
        const x = (value: number) => left + (value - min) / (max - min) * (right - left);
        const y = (value: number) => bottom - value / peak * (bottom - top - 6);
        const realX = real == null ? null : x(real);
        const pillX = realX == null ? 0 : Math.min(right - 80, Math.max(left, realX - 40));
        const meanX = mean == null ? null : x(mean);
        const meanNearReal = meanX != null && meanX >= pillX - 28 && meanX <= pillX + 106 && realX !== null;
        const hover = cursor.current?.index;
        const active = hover === undefined ? undefined : bins[hover];
        const activeX = hover === undefined ? left : left + (hover + 0.5) * binWidth;
        return <>
          <svg viewBox={`0 0 ${width} ${height}`} role="img" tabIndex={0}
            aria-label="Histogram of 36 permutation score bins"
            aria-description="Use the left and right arrows to inspect score bins."
            onKeyDown={cursor.onKeyDown} onBlur={cursor.onBlur} onPointerLeave={cursor.onPointerLeave}>
          <defs><linearGradient id={gradient} x2="0%" y2="100%">
            <stop offset="0%" stopColor="var(--ql-accent)" stopOpacity=".78" />
            <stop offset="100%" stopColor="var(--ql-accent)" stopOpacity=".28" />
          </linearGradient></defs>
          {ticks.map(n => <g key={n}>
            <line x1={left} y1={y(n)} x2={right} y2={y(n)} className="ql-gridline" />
            <text x={left - 7} y={y(n) + 4} textAnchor="end">{n}</text>
          </g>)}
          {active && <rect x={activeX - binWidth / 2} y={top} width={binWidth}
            height={bottom - top} className="ql-chart-cursor-fill" rx="2" />}
          {bins.map((bin, index) => {
            const binX = left + index * binWidth;
            return <g key={bin.from}>
              {bin.count > bin.tail && <rect className="ql-hist-bar" fill={`url(#${gradient})`} data-active={hover === index} x={binX + 1} width={Math.max(1, binWidth - 2)} rx="2" y={y(bin.count - bin.tail)} height={bottom - y(bin.count - bin.tail)} />}
              {bin.tail > 0 && <rect className="ql-hist-tail" data-active={hover === index} x={binX + 1} width={Math.max(1, binWidth - 2)} rx="2" y={y(bin.count)} height={y(bin.count - bin.tail) - y(bin.count)} />}
            </g>;
          })}
          {Array.from({ length: 6 }, (_, i) => {
            const tick = min + (max - min) * i / 5;
            return <text key={i} x={x(tick)} y={bottom + 15} textAnchor={i === 0 ? "start" : i === 5 ? "end" : "middle"}>{tick.toFixed(3)}</text>;
          })}
          <text x={(left + right) / 2} y={height - 7} textAnchor="middle">{metric === "pf" ? "Profit Factor" : "Sharpe Ratio"}</text>
          {!!infinite && <text x={right} y={height - 7} textAnchor="end">∞ × {infinite}</text>}
          {meanX !== null && <>
            <line x1={meanX} x2={meanX} y1={top - 4} y2={bottom} stroke="var(--ql-secondary)" strokeDasharray="4 3" />
            <text x={Math.min(right - 16, Math.max(left + 14, meanX))} y={meanNearReal ? top + 9 : 18} textAnchor="middle">Mean</text>
          </>}
          {realX !== null && <>
            <line x1={realX} x2={realX} y1={top - 4} y2={bottom} stroke={highlight} strokeWidth="2" />
            <rect x={pillX} y="4" width="80" height="20" rx="10" fill={highlight} fillOpacity=".16" />
            <text x={pillX + 40} y="18" textAnchor="middle" style={{ fill: highlight }}>Real {formatNumber(real)}</text>
          </>}
          {bins.map((bin, index) => <rect key={bin.from}
            x={left + index * binWidth} y={top} width={binWidth} height={bottom - top}
            fill="transparent" onPointerEnter={() => cursor.movePointer(index)} />)}
          </svg>
          {active && <ChartTooltip
            title={`[${active.from.toFixed(4)}, ${(active.from + step).toFixed(4)}${hover === BIN_COUNT - 1 ? "]" : ")"}`}
            rows={[
              { label: "Below real", value: active.count - active.tail, tone: "blue" },
              { label: "At or above real", value: active.tail, tone: "loss" },
              { label: "Total permutations", value: active.count },
            ]}
            x={activeX} y={top + 8} plotWidth={width} announce={!!cursor.current?.keyboard} />}
        </>;
      })()}
    </div>
  </section>;
}
