import type { HistoricalOhlcBar } from "@avalon/ipc-client";
import { getMinuteOfDayInTimezone, isMinuteInSession, parseSessionWindow,
  type SessionWindowMinutes, type TradingSessionsConfig } from "../indicators/trading-sessions";
import type { BacktestTrade } from "../replay/backtest-engine";

export type ReplaySession = "Tokyo" | "London" | "NY Open" | "NY PM" | "Overnight" | "Unclassified";
export type VwapContext = "Above +1σ" | "Within 1σ" | "Below −1σ" | "Insufficient history";
export type VolatilityRegime = "Low" | "Normal" | "High" | "Insufficient history";
export type OrderflowAlignment = "With Orderflow" | "Against Orderflow" | "Neutral" | "No Recorded Ticks";
export const REPLAY_SESSIONS: ReplaySession[] = ["Tokyo", "London", "NY Open", "NY PM", "Overnight", "Unclassified"];
export const VWAP_CONTEXTS: VwapContext[] = ["Above +1σ", "Within 1σ", "Below −1σ", "Insufficient history"];
export const VOLATILITY_REGIMES: VolatilityRegime[] = ["Low", "Normal", "High", "Insufficient history"];
export const ORDERFLOW_ALIGNMENTS: OrderflowAlignment[] = [
  "With Orderflow",
  "Against Orderflow",
  "Neutral",
  "No Recorded Ticks",
];

export type PreEntryOrderflowSnapshot =
  | {
    status: "available";
    delta: { delta_e9: string; buy_e9: string; sell_e9: string; trades: number };
    buy_stacked_imbalances: number;
    sell_stacked_imbalances: number;
    unfinished_auction_high: boolean;
    unfinished_auction_low: boolean;
  }
  | { status: "unavailable"; reason: string };

type AnalyticsTrade = Pick<BacktestTrade, "id" | "entryTime" | "exitTime" | "entryPrice" | "side" | "netPnl">;
type SessionConfig = Pick<TradingSessionsConfig, "timezone" | "tokyoHours" | "londonHours" | "newYorkHours">;

interface Metrics {
  trades: number;
  wins: number;
  netMicros: bigint;
  grossProfitMicros: bigint;
  grossLossMicros: bigint;
  peakMicros: bigint;
  maxDrawdownMicros: bigint;
}

const empty = (): Metrics => ({
  trades: 0, wins: 0, netMicros: 0n, grossProfitMicros: 0n, grossLossMicros: 0n, peakMicros: 0n, maxDrawdownMicros: 0n,
});

function fixed(value: number, decimals: number): bigint {
  return BigInt(value.toFixed(decimals).replace(".", ""));
}

function update(metrics: Metrics, pnl: bigint) {
  metrics.trades++;
  metrics.netMicros += pnl;
  if (pnl > 0n) {
    metrics.wins++;
    metrics.grossProfitMicros += pnl;
  } else {
    metrics.grossLossMicros -= pnl;
  }
  if (metrics.netMicros > metrics.peakMicros) metrics.peakMicros = metrics.netMicros;
  const drawdown = metrics.peakMicros - metrics.netMicros;
  if (drawdown > metrics.maxDrawdownMicros) metrics.maxDrawdownMicros = drawdown;
}

function sessionAt(minute: number, windows: (SessionWindowMinutes | null)[]): ReplaySession {
  const [ny, london, tokyo] = windows;
  if (ny && isMinuteInSession(minute, ny)) {
    const offset = (minute - ny.startMin + 1_440) % 1_440;
    return offset < 150 ? "NY Open" : "NY PM";
  }
  if (london && isMinuteInSession(minute, london)) return "London";
  if (tokyo && isMinuteInSession(minute, tokyo)) return "Tokyo";
  return "Overnight";
}

function sessionClock(config: SessionConfig, windows: (SessionWindowMinutes | null)[]) {
  const dates = new Intl.DateTimeFormat("en-CA", {
    timeZone: config.timezone, year: "numeric", month: "2-digit", day: "2-digit",
  });
  return (time: number) => {
    const minute = getMinuteOfDayInTimezone(time, config.timezone);
    const session = sessionAt(minute, windows);
    const index = session === "NY Open" || session === "NY PM" ? 0 : session === "London" ? 1 : session === "Tokyo" ? 2 : -1;
    const window = windows[index];
    const previousDay = window && window.startMin > window.endMin && minute < window.endMin;
    const fields = dates.formatToParts(time * 1_000);
    const datePart = (type: "year" | "month" | "day") => Number(fields.find(part => part.type === type)?.value);
    const ordinal = Date.UTC(datePart("year"), datePart("month") - 1, datePart("day")) / 86_400_000
      - (previousDay ? 1 : 0);
    return { session, key: `${index}/${ordinal}` };
  };
}

function sessionVwap(
  bars: readonly HistoricalOhlcBar[], identify: ReturnType<typeof sessionClock>, stepSec: number,
) {
  let key = "";
  let priorTime = 0;
  let volume = 0n;
  let weighted = 0n;
  let weightedSquares = 0n;
  return bars.map(bar => {
    const session = identify(bar.time);
    if (key !== session.key || bar.time - priorTime > stepSec * 1.5) {
      key = session.key;
      volume = 0n;
      weighted = 0n;
      weightedSquares = 0n;
    }
    priorTime = bar.time;
    const weight = fixed(Math.max(0, bar.volume), 9);
    const price = (fixed(bar.high, 9) + fixed(bar.low, 9) + fixed(bar.close, 9)) / 3n;
    volume += weight;
    weighted += weight * price;
    weightedSquares += weight * price * price;
    return { key, volume, weighted, varianceNumerator: volume * weightedSquares - weighted * weighted };
  });
}

function atrSeries(bars: readonly HistoricalOhlcBar[]): bigint[] {
  const result: bigint[] = [];
  let lastClose: bigint | undefined;
  let atr = 0n;
  for (const bar of bars) {
    const high = fixed(bar.high, 9);
    const low = fixed(bar.low, 9);
    const prior = lastClose ?? high;
    const trueRange = (high > prior ? high : prior) - (low < prior ? low : prior);
    atr = result.length < 14 ? atr + trueRange : (atr * 13n + trueRange) / 14n;
    if (result.length === 13) atr /= 14n;
    result.push(atr);
    lastClose = fixed(bar.close, 9);
  }
  return result;
}

function priorBarCount(bars: readonly HistoricalOhlcBar[], entry: number, stepSec: number) {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (bars[mid].time + stepSec <= entry) low = mid + 1;
    else high = mid;
  }
  return low;
}

function classifyOrderflow(
  side: "long" | "short",
  snapshot?: PreEntryOrderflowSnapshot,
): OrderflowAlignment {
  if (snapshot?.status !== "available") {
    return "No Recorded Ticks";
  }
  const delta = BigInt(snapshot.delta.delta_e9);
  if (delta === 0n) return "Neutral";
  const aligned = side === "long" ? delta > 0n : delta < 0n;
  return aligned ? "With Orderflow" : "Against Orderflow";
}

function computeSharpeAndSortino(pnls: readonly number[]): { sharpe: number | null; sortino: number | null } {
  if (pnls.length < 2) return { sharpe: null, sortino: null };
  const n = pnls.length;
  const mean = pnls.reduce((acc, v) => acc + v, 0) / n;
  const variance = pnls.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / (n - 1);
  const stdDev = Math.sqrt(variance);
  const sharpe = stdDev > 0 ? mean / stdDev : null;
  const downsideSq = pnls.reduce((acc, v) => acc + (v < 0 ? v * v : 0), 0) / n;
  const downsideDev = Math.sqrt(downsideSq);
  const sortino = downsideDev > 0 ? mean / downsideDev : null;
  return { sharpe, sortino };
}

export function replayReport(
  trades: readonly AnalyticsTrade[], inputBars: readonly HistoricalOhlcBar[],
  config: SessionConfig, barSeconds?: number,
  preEntryOrderflow?: ReadonlyMap<string, PreEntryOrderflowSnapshot>,
) {
  const bars = barSeconds ? inputBars.filter(bar =>
    [bar.time, bar.high, bar.low, bar.close, bar.volume].every(Number.isFinite)
    && Math.max(Math.abs(bar.high), Math.abs(bar.low), Math.abs(bar.close), Math.abs(bar.volume)) < 1e21)
    .sort((a, b) => a.time - b.time) : [];
  const atr = atrSeries(bars);
  const windows = [config.newYorkHours, config.londonHours, config.tokyoHours].map(parseSessionWindow);
  const identify = sessionClock(config, windows);
  const vwap = sessionVwap(bars, identify, barSeconds ?? 0);
  const total = empty();
  const bySession = new Map(REPLAY_SESSIONS.map(name => [name, empty()]));
  const byRegime = new Map(VOLATILITY_REGIMES.map(name => [name, empty()]));
  const byVwap = new Map(VWAP_CONTEXTS.map(name => [name, empty()]));
  const byOrderflow = new Map(ORDERFLOW_ALIGNMENTS.map(name => [name, empty()]));
  const pnlSeries: number[] = [];
  const tagged = [...trades].sort((a, b) => a.exitTime - b.exitTime).flatMap(trade => {
    if (![trade.entryTime, trade.exitTime, trade.netPnl].every(Number.isFinite) || Math.abs(trade.netPnl) >= 1e21) return [];
    const entry = priorBarCount(bars, trade.entryTime, barSeconds ?? 0);
    const tag = identify(trade.entryTime);
    const session = barSeconds ? tag.session : "Unclassified";
    const context = vwap[entry - 1];
    let vwapContext: VwapContext = "Insufficient history";
    if (context?.key === tag.key && context.varianceNumerator > 0n
      && trade.entryTime - bars[entry - 1].time <= (barSeconds ?? 0) * 2
      && Number.isFinite(trade.entryPrice) && Math.abs(trade.entryPrice) < 1e21) {
      const difference = fixed(trade.entryPrice, 9) * context.volume - context.weighted;
      vwapContext = difference * difference <= context.varianceNumerator
        ? "Within 1σ" : difference > 0n ? "Above +1σ" : "Below −1σ";
    }
    const recentAtr = atr.slice(Math.max(13, entry - 61), Math.max(13, entry - 1));
    let regime: VolatilityRegime = "Insufficient history";
    if (recentAtr.length === 60) {
      const current = atr[entry - 1];
      const less = recentAtr.filter(value => value < current).length;
      const equal = recentAtr.filter(value => value === current).length;
      const percentile = (2 * less + equal) * 100 / (2 * recentAtr.length);
      regime = percentile < 33 ? "Low" : percentile > 66 ? "High" : "Normal";
    }
    const sumVolume = (from: number, to: number) => bars.slice(from, to)
      .reduce((acc, bar) => acc + fixed(bar.volume, 9), 0n);
    const priorVolume = entry >= 25 ? sumVolume(entry - 25, entry - 5) : 0n;
    const volumeRatioBps = priorVolume > 0n ? sumVolume(entry - 5, entry) * 40_000n / priorVolume : null;
    const orderflowSnapshot = preEntryOrderflow?.get(trade.id);
    const orderflowAlignment = classifyOrderflow(trade.side, orderflowSnapshot);
    const pnlMicros = fixed(trade.netPnl, 6);
    pnlSeries.push(trade.netPnl);
    update(total, pnlMicros);
    update(bySession.get(session)!, pnlMicros);
    update(byRegime.get(regime)!, pnlMicros);
    update(byVwap.get(vwapContext)!, pnlMicros);
    update(byOrderflow.get(orderflowAlignment)!, pnlMicros);
    return [{ id: trade.id, side: trade.side, entryTime: trade.entryTime, exitTime: trade.exitTime,
      session, regime, vwapContext, orderflowAlignment, orderflow: orderflowSnapshot ?? null, pnlMicros, volumeRatioBps }];
  });
  const { sharpe, sortino } = computeSharpeAndSortino(pnlSeries);
  return {
    total,
    sharpe,
    sortino,
    bySession: [...bySession.entries()],
    byRegime: [...byRegime.entries()],
    byVwap: [...byVwap.entries()],
    byOrderflow: [...byOrderflow.entries()],
    config,
    trades: tagged,
  };
}
