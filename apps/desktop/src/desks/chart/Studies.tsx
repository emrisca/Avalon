import { calculateVwap, DEFAULT_VWAP } from "../../indicators/vwap-settings";
import { createPortal } from "react-dom";
import { createContext, useId, useContext, useEffect, useRef, useState, type RefObject } from "react";
import { UiButton } from "@avalon/ui-chrome";
import {
  LineSeries,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type UTCTimestamp,
} from "lightweight-charts";
type Candle = CandlestickData<UTCTimestamp>;
type Volume = HistogramData<UTCTimestamp>;
const kernel = Array.from({ length: 32 }, (_, n) =>
  Math.exp(-0.5 * (n / 2) ** 2),
);
const studies = [
  "Donchian",
  "NY opening range",
  "Value area",
  "Wilder ATR",
  "Relative volume",
  "Hawkes",
  "Entropy",
  "Previous week VWAP",
  "Daily VWAP",
  "Weekly VWAP",
  "Monthly VWAP",
  "KDE mode",
];
const ny = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/New_York",
});
const quantile = (sorted: number[], q: number) => {
  const n = (sorted.length - 1) * q;
  return (
    sorted[Math.floor(n)]! * (1 - (n % 1)) + sorted[Math.ceil(n)]! * (n % 1)
  );
};
export function compute(
  name: string,
  bars: readonly Candle[],
  volumes: readonly Volume[],
) {
  if (name.endsWith("VWAP")) {
    const anchor = name.startsWith("Daily")
      ? "D"
      : name.startsWith("Monthly")
        ? "M"
        : "W";
    const points = calculateVwap(bars, volumes, "1", "hlc3", {
      ...DEFAULT_VWAP,
      anchor,
    });
    let prior: (typeof points)[number] = null;
    return [0, 1, -1, 2, -2].map((multiplier) => {
      prior = null;
      return points.flatMap((p, i) => {
        if (!p) return [];
        const last = points[i - 1];
        if (last && p.anchor !== last.anchor) prior = last;
        const value = name.startsWith("Previous") ? prior : p;
        return value
          ? [
              {
                time: bars[i]!.time,
                value: value.value + multiplier * value.distance,
              },
            ]
          : [];
      });
    });
  }
  const out: { time: UTCTimestamp; value: number }[][] = [[], [], []];
  let atr = 0,
    state = NaN,
    hi = -Infinity,
    lo = Infinity,
    day = -1;
  const history: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!,
      prev = bars[i - 1]?.close ?? b.close;
    const push = (...values: number[]) =>
      values.forEach((value, j) => {
        if (Number.isFinite(value)) out[j]!.push({ time: b.time, value });
      });
    const tr = Math.max(b.high, prev) - Math.min(b.low, prev);
    const old = atr;
    atr += (tr - atr) / Math.min(i + 1, 14);
    if (name === "Wilder ATR" && i >= 13) push(atr);
    if (name === "Donchian" && i >= 30) {
      const closes = bars.slice(i - 30, i).map((c) => c.close);
      push(Math.max(...closes), Math.min(...closes));
    }
    if (name === "Relative volume" && i >= 20 && volumes[i]) {
      const samples = volumes
        .slice(i - 20, i)
        .map((v) => v.value)
        .sort((a, b) => a - b);
      const median = ((samples[9] ?? 0) + (samples[10] ?? 0)) / 2;
      if (median > 0) push(volumes[i]!.value / median);
    }
    if (name === "Hawkes" && i >= 14 && old > 0) {
      const decay = 2 ** (-1 / 12);
      const x = (b.high - b.low) / old;
      state = Number.isFinite(state) ? decay * state + (1 - decay) * x : x;
      if (history.length === 84) {
        const sorted = [...history].sort((a, b) => a - b);
        push(state, quantile(sorted, 0.75), quantile(sorted, 0.25));
        history.shift();
      }
      history.push(state);
    }
    if (name === "Entropy" && i >= 49) {
      const counts = new Map<string, number>();
      for (let j = i - 47; j <= i; j++) {
        const key = [0, 1, 2]
          .sort((a, b) => bars[j - a]!.close - bars[j - b]!.close)
          .join("");
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      push(
        [...counts.values()].reduce(
          (s, n) => s - (n / 48) * Math.log(n / 48),
          0,
        ) / Math.log(6),
      );
    }
    if (name === "NY opening range") {
      const clock = ny.format(b.time * 1000);
      if (day !== Math.floor(b.time / 86400)) {
        day = Math.floor(b.time / 86400);
        hi = -Infinity;
        lo = Infinity;
      }
      if (clock >= "09:30" && clock < "10:00") {
        hi = Math.max(hi, b.high);
        lo = Math.min(lo, b.low);
      }
      if (clock >= "09:30" && clock < "16:00") push(hi, lo);
    }
    if ((name === "Value area" || name === "KDE mode") && i >= 83) {
      const closes = bars.slice(i - 83, i + 1).map((c) => c.close);
      const min = Math.min(...closes),
        step = (Math.max(...closes) - min) / 31 || 1;
      const bins = Array<number>(32).fill(0);
      for (const close of closes) {
        const j = Math.round((close - min) / step);
        bins[j] = bins[j]! + 1;
      }
      if (name === "KDE mode") {
        const density = bins.map((_, j) =>
          bins.reduce(
            (total, count, k) => total + count * kernel[Math.abs(j - k)]!,
            0,
          ),
        );
        push(min + density.indexOf(Math.max(...density)) * step);
        continue;
      }
      const mode = bins.indexOf(Math.max(...bins));
      let l = mode,
        h = mode,
        count = bins[mode]!;
      while (count < 0.7 * closes.length) {
        if ((bins[l - 1] ?? -1) > (bins[h + 1] ?? -1)) count += bins[--l]!;
        else count += bins[++h]!;
      }
      push(min + h * step, min + mode * step, min + l * step);
    }
  }
  return out.filter((line) => line.length);
}
export const StudiesSlot = createContext<HTMLDivElement | null>(null);

export function Studies({
  active = true, inline = false,
  chart,
  bars,
  volumes,
}: {
  active?: boolean; inline?: boolean;
  chart: RefObject<IChartApi | null>;
  bars: RefObject<readonly Candle[]>;
  volumes: RefObject<readonly Volume[]>;
}) {
  const [open, set] = useState(false);
  const [enabled, toggle] = useState<string[]>([]);
  const menuId = useId();
  const slot = useContext(StudiesSlot);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = () => menu.current?.hidePopover();
    window.addEventListener("resize",close);
    return () => window.removeEventListener("resize",close);
  }, [open]);
  useEffect(() => { if (!active) set(false); }, [active]);
  useEffect(() => {
    if (!enabled.length) return;
    let api: IChartApi | null = null,
      stamp = "";
    const groups = new Map<string, ReturnType<typeof make>[]>();
    function make(c: IChartApi, pane: number, j: number, name: string) {
      return c.addSeries(
        LineSeries,
        {
          color: ["#38bdf8", "#f59e0b", "#a78bfa"][j % 3]!,
          lineWidth: 1,
          lineStyle: pane === 0 || j > 0 ? 2 : 0,
          title: j ? "" : name,
          priceLineVisible: false,
          lastValueVisible: !j,
          crosshairMarkerVisible: false,
        },
        pane,
      );
    }
    function refresh() {
      const c = chart.current,
        last = bars.current.at(-1);
      if (!c || !last || !c.chartElement().getClientRects().length) return;
      if (c !== api) {
        groups.clear();
        api = c;
        stamp = "";
      }
      const key = [
        bars.current.length,
        last.time,
        last.close,
        last.high,
        last.low,
        volumes.current.at(-1)?.value,
      ].join("/");
      if (key === stamp) return;
      stamp = key;
      for (const name of enabled) {
        const data = compute(
          name,
          bars.current.slice(-3000),
          volumes.current.slice(-3000),
        );
        if (!data.length) continue;
        let group = groups.get(name);
        if (!group) {
          const pane =
            studies.indexOf(name) >= 3 && studies.indexOf(name) <= 6
              ? c.panes().length
              : 0;
          group = data.map((_, j) => make(c, pane, j, name));
          groups.set(name, group);
          if (pane) c.panes()[pane]?.setHeight(110);
        }
        data.forEach((line, j) => group[j]?.setData(line));
      }
    }
    refresh();
    const timer = setInterval(refresh, 1500);
    return () => {
      clearInterval(timer);
      if (api && chart.current === api)
        for (const group of groups.values())
          for (const s of group) api.removeSeries(s);
    };
  }, [enabled, chart, bars, volumes]);
  if (!active || (!inline && !slot)) return null;
  const control = (
    <>
      <UiButton variant="ghost" size="sm" popoverTarget={menuId} className="quant-trigger" aria-expanded={open}
        title="Quant studies for this chart"
        onClick={(event) => {
          const panel = menu.current;
          if (!panel) return;
          const rect = event.currentTarget.getBoundingClientRect();
          panel.style.left = Math.max(4, Math.min(rect.left, window.innerWidth - 208)) + "px";
          panel.style.top = rect.bottom + 5 + "px";
          panel.style.maxHeight = Math.max(100, window.innerHeight - rect.bottom - 16) + "px";
        }}>
        <span aria-hidden="true">ƒx</span><span className="hidden min-[1100px]:inline">Quant</span>{enabled.length || ""}
      </UiButton>
      <div id={menuId} ref={menu} popover="auto" className="chart-studies"
        onToggle={event => set(event.currentTarget.matches(":popover-open"))}>
        {studies.map((name) => (
          <UiButton
            key={name}
            size="xs"
            variant="ghost"
            aria-pressed={enabled.includes(name)}
            onClick={() =>
              toggle(
                enabled.includes(name)
                  ? enabled.filter((n) => n !== name)
                  : [...enabled, name],
              )
            }
          >
            {name}
          </UiButton>
        ))}
      </div>
    </>
  );
  return inline ? control : createPortal(control, slot!);
}
