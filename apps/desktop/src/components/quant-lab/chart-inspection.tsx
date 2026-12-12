import { useState, type KeyboardEvent, type ReactNode } from "react";

export function useChartCursor(count: number) {
  const [cursor, setCursor] = useState<{ index: number; keyboard: boolean }>();
  const current = cursor && cursor.index < count ? cursor : undefined;

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (!count) return;
    const index = current?.index ?? 0;
    const targets = new Map([
      ["ArrowLeft", Math.max(0, index - 1)],
      ["ArrowRight", Math.min(count - 1, index + 1)],
      ["Home", 0],
      ["End", count - 1],
    ]);
    const target = targets.get(event.key);
    if (event.key === "Escape") {
      setCursor(undefined);
    } else if (target !== undefined) {
      event.preventDefault();
      setCursor({ index: target, keyboard: true });
    }
  }

  return {
    current,
    onKeyDown,
    onBlur: () => setCursor(undefined),
    onPointerLeave: () => setCursor(previous => previous?.keyboard ? previous : undefined),
    movePointer: (index: number) => setCursor(previous =>
      previous?.index === index && !previous.keyboard ? previous : { index, keyboard: false }),
  };
}

type TooltipRow = { label: string; value: ReactNode; tone?: "blue" | "gain" | "loss" };

export function ChartTooltip({ title, rows, x, y, plotWidth, announce }: {
  title: string;
  rows: TooltipRow[];
  x: number;
  y: number;
  plotWidth: number;
  announce: boolean;
}) {
  const preferredSide = x + 218 <= plotWidth ? x + 12 : x - 206;
  const left = Math.max(8, Math.min(plotWidth - 202, preferredSide));

  return <>
    <div className="ql-chart-tooltip" aria-hidden="true" style={{ left, top: y }}>
      <div className="ql-chart-tooltip-title">{title}</div>
      <dl>{rows.map(({ label, value, tone }) => <div key={label}>
        <dt>{tone && <span className="ql-chart-swatch" data-tone={tone} />}{label}</dt>
        <dd>{value}</dd>
      </div>)}</dl>
    </div>
    <span className="sr-only" role="status">{announce && <>
      {title}. {rows.map(({ label, value }) => <span key={label}>{label} {value}. </span>)}
    </>}</span>
  </>;
}
