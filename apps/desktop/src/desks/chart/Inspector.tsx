import { useState, useRef, useEffect } from "react";
import { UiButton } from "@avalon/ui-chrome";
import {
  CandlestickSeries,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type UTCTimestamp,
  type SeriesMarker,
} from "lightweight-charts";
import { Studies } from "./Studies";
export type Snapshot = {
  asset: string;
  bars: {time: UTCTimestamp; open:number; high:number; low:number; close:number; volume:number}[];
  markers: SeriesMarker<UTCTimestamp>[];
};
export function Inspector({
  charts,
  close,
}: {
  charts: Snapshot[];
  close: () => void;
}) {
  const [selected, select] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<IChartApi | null>(null);
  const current = charts[selected]!;
  const bars = useRef(
    current.bars.map(({time, open, high, low, close}) => ({
      time,
      open,
      high,
      low,
      close,
    })),
  );
  const volumes = useRef(
    current.bars.map(({time, volume:value}) => ({ time, value })),
  );
  useEffect(() => {
    const style = getComputedStyle(document.documentElement);
    const c = createChart(host.current!, {
      autoSize: true,
      grid: { vertLines: { color: style.getPropertyValue("--app-border").trim() }, horzLines: { color: style.getPropertyValue("--app-border").trim() } },
      layout: {
        background: { color: style.getPropertyValue("--well").trim() },
        textColor: style.getPropertyValue("--app-muted").trim(),
      },
      timeScale: { timeVisible: true },
    });
    api.current = c;
    const series = c.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#f43f5e",
      borderVisible: false,
    });
    bars.current = current.bars.map(({time, open, high, low, close}) => ({
      time,
      open,
      high,
      low,
      close,
    }));
    volumes.current = current.bars.map(({time, volume:value}) => ({
      time,
      value,
    }));
    series.setData(bars.current);
    createSeriesMarkers(series, current.markers);
    return () => {
      api.current = null;
      c.remove();
    };
  }, [current]);
  return (
    <div className="inspection">
      <aside className="research-rail">
        <UiButton onClick={close}>Close replay ×</UiButton>
        <Studies inline chart={api} bars={bars} volumes={volumes} />
        {charts.map((c, i) => (
          <UiButton
            key={c.asset}
            aria-pressed={selected === i}
            onClick={() => select(i)}
          >
            {c.asset}
          </UiButton>
        ))}
        {current.markers.map(({time, text:label}, i) => (
          <UiButton
            key={i}
            onClick={() => {
              const idx = bars.current.findIndex((b) => b.time === time);
              api.current
                ?.timeScale()
                .setVisibleLogicalRange({ from: idx - 45, to: idx + 25 });
            }}
          >
            {label} · {new Date(time * 1000).toISOString().slice(0, 16)}
          </UiButton>
        ))}
      </aside>
      <div style={{ position: "relative", flex: 1 }}>
        <div style={{ position: "absolute", inset: 0 }} ref={host} />

      </div>
    </div>
  );
}
