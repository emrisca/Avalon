import { useEffect, useState, useRef, type RefObject } from "react";
import { UiButton } from "@avalon/ui-chrome";
import type {
  Logical,
  IChartApi,
  ISeriesApi,
  SeriesType,
  UTCTimestamp,
  CandlestickData,
} from "lightweight-charts";
import type { ClosedTrade, OpenPosition } from "../../types/mcpt";
type Paper = ClosedTrade | OpenPosition;
export function chartSymbol(s: string) {
  return ["ES", "NQ", "GC", "CL"].includes(s)
    ? s + "1!"
    : s.replace("-USD", "/USD");
}
export function PaperOverlay({
  symbol,
  chart,
  series,
  candles,
}: {
  symbol: string;
  chart: RefObject<IChartApi | null>;
  series: RefObject<ISeriesApi<SeriesType> | null>;
  candles: RefObject<CandlestickData<UTCTimestamp>[]>;
}) {
  const [trade, set] = useState<Paper>();
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    function select(e: Event) {
      set((e as CustomEvent<{ paper?: Paper }>).detail?.paper);
    }
    window.addEventListener("inspect-chart", select);
    return () => window.removeEventListener("inspect-chart", select);
  }, []);
  useEffect(() => {
    if (!trade || symbol !== chartSymbol(trade.symbol)) return;
    const entry =
      Date.parse("entry_ts" in trade ? trade.entry_ts : trade.opened_at) / 1000;
    const end =
      "exit_ts" in trade ? Date.parse(trade.exit_ts) / 1000 : Date.now() / 1000;
    let focused = false;
    function draw() {
      const c = chart.current,
        s = series.current,
        root = svg.current,
        b = candles.current;
      if (!c || !s || !root || !b.length) return;
      const scale = c.timeScale();
      if (
        entry < b[0]!.time ||
        entry > b[b.length - 1]!.time + (b.at(-1)!.time - (b.at(-2)?.time ?? 0))
      ) {
        root.style.visibility = "hidden";
        return;
      }
      const start = scale.timeToIndex(entry as UTCTimestamp, true),
        finish = scale.timeToIndex(end as UTCTimestamp, true);
      if (start == null || finish == null) return;
      if (!focused) {
        scale.setVisibleLogicalRange({ from: start - 25, to: finish + 20 });
        focused = true;
      }
      const x = scale.logicalToCoordinate(Number(start) as Logical),
        last = scale.logicalToCoordinate(Number(finish) as Logical),
        y = s.priceToCoordinate(trade!.entry_price);
      if (x == null || last == null || y == null) return;
      root.style.visibility = "visible";
      root.querySelector("text")!.setAttribute("x", String(x));
      root.querySelector("text")!.setAttribute("y", String(y));
      const exit = root.querySelectorAll("text")[1]!;
      exit.setAttribute("x", String(last));
      exit.setAttribute(
        "y",
        String(
          "exit_price" in trade! && trade.exit_price
            ? s.priceToCoordinate(trade.exit_price)
            : y,
        ),
      );
      const levels =
        "stop_loss" in trade!
          ? [trade.stop_loss, trade.take_profit]
          : [
              Reflect.get(trade!, "stop_price"),
              Reflect.get(trade!, "tp1_price"),
            ];
      root.querySelectorAll("rect").forEach((box, i) => {
        const p = levels[i],
          to = typeof p === "number" ? s.priceToCoordinate(p) : null;
        box.setAttribute("x", String(x));
        box.setAttribute("width", String(Math.max(8, last - x)));
        box.setAttribute("y", String(Math.min(y, to ?? y)));
        box.setAttribute("height", String(Math.abs(y - (to ?? y))));
      });
    }
    draw();
    const timer = setInterval(draw, 100);
    return () => clearInterval(timer);
  }, [trade, symbol, chart, series, candles]);
  if (!trade || symbol !== chartSymbol(trade.symbol)) return null;
  return (
    <>
      <svg
        ref={svg}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 16,
          pointerEvents: "none",
          visibility: "hidden",
          font: "12px var(--mono)",
        }}
        width="100%"
        height="100%"
      >
        <rect fill="#f43f5e33" />
        <rect fill="#10b98133" />
        <text fill={trade.side === "LONG" ? "#10b981" : "#f43f5e"}>
          {trade.side === "LONG" ? "▲" : "▼"} {trade.entry_price}
        </text>
        <text fill="#f59e0b">
          {"exit_reason" in trade ? trade.exit_reason : ""}
        </text>
      </svg>
      <UiButton
        style={{ position: "absolute", zIndex: 24, bottom: 44, left: 15 }}
        size="xs"
        onClick={() => set(undefined)}
      >
        Paper #{trade.id} · {trade.side} @ {trade.entry_price} ·{" "}
        {"entry_ts" in trade ? trade.entry_ts : trade.opened_at} ×
      </UiButton>
    </>
  );
}
