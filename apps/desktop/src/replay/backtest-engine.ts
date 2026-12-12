import type { HistoricalOhlcBar } from "@avalon/ipc-client";

export type ReplaySide = "long" | "short";
export type BacktestOrderKind = "market" | "limit" | "stop";
export type BacktestExitReason = "manual" | "stop_loss" | "take_profit" | "reverse" | "end_of_data";

export interface BacktestPosition {
  side: ReplaySide;
  qty: number;
  entryPrice: number;
  entryTime: number;
  entryBarIndex: number;
  stopLoss?: number;
  takeProfit?: number;
}

export interface BacktestPendingOrder {
  id: string;
  side: ReplaySide;
  kind: "limit" | "stop";
  qty: number;
  price: number;
  stopLoss?: number;
  takeProfit?: number;
  createdTime: number;
}

export interface BacktestTrade {
  id: string;
  side: ReplaySide;
  qty: number;
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  returnPct: number;
  reason: BacktestExitReason;
  barsHeld: number;
}

export interface BacktestEquityPoint {
  time: number;
  barIndex: number;
  equity: number;
  drawdownPct: number;
}

export interface BacktestMarker {
  time: number;
  price: number;
  side: ReplaySide;
  action: "entry" | "exit";
  label: string;
  pnl?: number;
}

export interface BacktestConfig {
  initialCapital: number;
  feeBps: number; // e.g. 4 = 0.04% per side
  defaultQty: number;
}

export const DEFAULT_BACKTEST_CONFIG: BacktestConfig = {
  initialCapital: 10_000,
  feeBps: 4,
  defaultQty: 0.1,
};

export interface BacktestSummary {
  initialCapital: number;
  equity: number;
  realizedPnl: number;
  unrealizedPnl: number;
  totalReturnPct: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  profitFactor: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  bestTrade: number;
  worstTrade: number;
  totalFees: number;
}

export interface BacktestState {
  config: BacktestConfig;
  cash: number;
  position: BacktestPosition | null;
  pendingOrders: BacktestPendingOrder[];
  trades: BacktestTrade[];
  equityCurve: BacktestEquityPoint[];
  markers: BacktestMarker[];
  peakEquity: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  nextId: number;
}

export function createBacktestState(config: Partial<BacktestConfig> = {}): BacktestState {
  const merged: BacktestConfig = { ...DEFAULT_BACKTEST_CONFIG, ...config };
  return {
    config: merged,
    cash: merged.initialCapital,
    position: null,
    pendingOrders: [],
    trades: [],
    equityCurve: [],
    markers: [],
    peakEquity: merged.initialCapital,
    maxDrawdownUsd: 0,
    maxDrawdownPct: 0,
    nextId: 1,
  };
}

export function computeUnrealizedPnl(position: BacktestPosition | null, markPrice: number): number {
  if (!position || !Number.isFinite(markPrice) || markPrice <= 0) return 0;
  const diff = position.side === "long" ? markPrice - position.entryPrice : position.entryPrice - markPrice;
  return diff * position.qty;
}

export function computeEquity(state: BacktestState, markPrice: number): number {
  return state.cash + computeUnrealizedPnl(state.position, markPrice);
}

function calcFee(notional: number, feeBps: number): number {
  if (!Number.isFinite(notional) || notional <= 0 || feeBps <= 0) return 0;
  return (notional * feeBps) / 10_000;
}

function closePositionInternal(
  state: BacktestState,
  exitPrice: number,
  exitTime: number,
  barIndex: number,
  reason: BacktestExitReason,
): BacktestState {
  const pos = state.position;
  if (!pos) return state;

  const grossPnl = computeUnrealizedPnl(pos, exitPrice);
  const entryFee = calcFee(pos.entryPrice * pos.qty, state.config.feeBps);
  const exitFee = calcFee(exitPrice * pos.qty, state.config.feeBps);
  const totalFees = entryFee + exitFee;
  // Note: entryFee was already deducted from cash on open; only deduct exitFee + add grossPnl now.
  const nextCash = state.cash + grossPnl - exitFee;
  const netPnl = grossPnl - totalFees;
  const entryNotional = pos.entryPrice * pos.qty;
  const returnPct = entryNotional > 0 ? (netPnl / entryNotional) * 100 : 0;

  const trade: BacktestTrade = {
    id: `bt-${state.nextId}`,
    side: pos.side,
    qty: pos.qty,
    entryTime: pos.entryTime,
    entryPrice: pos.entryPrice,
    exitTime,
    exitPrice,
    grossPnl,
    fees: totalFees,
    netPnl,
    returnPct,
    reason,
    barsHeld: Math.max(0, barIndex - pos.entryBarIndex),
  };

  const marker: BacktestMarker = {
    time: exitTime,
    price: exitPrice,
    side: pos.side === "long" ? "short" : "long",
    action: "exit",
    label: `${reason === "stop_loss" ? "SL" : reason === "take_profit" ? "TP" : "Close"} ${netPnl >= 0 ? "+" : ""}$${netPnl.toFixed(2)}`,
    pnl: netPnl,
  };

  return {
    ...state,
    cash: nextCash,
    position: null,
    trades: [...state.trades, trade],
    markers: [...state.markers, marker],
    nextId: state.nextId + 1,
  };
}

function openPositionInternal(
  state: BacktestState,
  side: ReplaySide,
  qty: number,
  fillPrice: number,
  time: number,
  barIndex: number,
  stopLoss?: number,
  takeProfit?: number,
): BacktestState {
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(fillPrice) || fillPrice <= 0) {
    return state;
  }

  let next = state;
  // If opposite position is open, close it first (reverse).
  if (next.position && next.position.side !== side) {
    next = closePositionInternal(next, fillPrice, time, barIndex, "reverse");
  }

  const entryFee = calcFee(fillPrice * qty, next.config.feeBps);

  // If same-side position exists, scale in (weighted average entry).
  if (next.position && next.position.side === side) {
    const prev = next.position;
    const totalQty = prev.qty + qty;
    const avgEntry = (prev.entryPrice * prev.qty + fillPrice * qty) / totalQty;
    const marker: BacktestMarker = {
      time,
      price: fillPrice,
      side,
      action: "entry",
      label: `${side === "long" ? "Add Long" : "Add Short"} ${qty}`,
    };
    return {
      ...next,
      cash: next.cash - entryFee,
      position: {
        ...prev,
        qty: totalQty,
        entryPrice: avgEntry,
        stopLoss: stopLoss ?? prev.stopLoss,
        takeProfit: takeProfit ?? prev.takeProfit,
      },
      markers: [...next.markers, marker],
      nextId: next.nextId + 1,
    };
  }

  const marker: BacktestMarker = {
    time,
    price: fillPrice,
    side,
    action: "entry",
    label: `${side === "long" ? "Buy" : "Sell"} ${qty}`,
  };

  return {
    ...next,
    cash: next.cash - entryFee,
    position: {
      side,
      qty,
      entryPrice: fillPrice,
      entryTime: time,
      entryBarIndex: barIndex,
      stopLoss,
      takeProfit,
    },
    markers: [...next.markers, marker],
    nextId: next.nextId + 1,
  };
}

export function executeMarketOrder(
  state: BacktestState,
  params: {
    side: ReplaySide;
    qty: number;
    bar: HistoricalOhlcBar;
    barIndex: number;
    stopLoss?: number;
    takeProfit?: number;
  },
): BacktestState {
  const next = openPositionInternal(
    state,
    params.side,
    params.qty,
    params.bar.close,
    params.bar.time,
    params.barIndex,
    params.stopLoss,
    params.takeProfit,
  );
  return recordEquityPoint(next, params.bar, params.barIndex);
}

export function closeOpenPosition(
  state: BacktestState,
  bar: HistoricalOhlcBar,
  barIndex: number,
  reason: BacktestExitReason = "manual",
): BacktestState {
  if (!state.position) return state;
  const next = closePositionInternal(state, bar.close, bar.time, barIndex, reason);
  return recordEquityPoint(next, bar, barIndex);
}

export function placePendingOrder(
  state: BacktestState,
  order: Omit<BacktestPendingOrder, "id">,
): BacktestState {
  if (!Number.isFinite(order.qty) || order.qty <= 0 || !Number.isFinite(order.price) || order.price <= 0) {
    return state;
  }
  const created: BacktestPendingOrder = {
    ...order,
    id: `ord-${state.nextId}`,
  };
  return {
    ...state,
    pendingOrders: [...state.pendingOrders, created],
    nextId: state.nextId + 1,
  };
}

export function cancelPendingOrder(state: BacktestState, orderId: string): BacktestState {
  return {
    ...state,
    pendingOrders: state.pendingOrders.filter((o) => o.id !== orderId),
  };
}

export function updatePositionBracket(
  state: BacktestState,
  stopLoss?: number,
  takeProfit?: number,
): BacktestState {
  if (!state.position) return state;
  return {
    ...state,
    position: {
      ...state.position,
      stopLoss,
      takeProfit,
    },
  };
}

function recordEquityPoint(state: BacktestState, bar: HistoricalOhlcBar, barIndex: number): BacktestState {
  const equity = computeEquity(state, bar.close);
  const peakEquity = Math.max(state.peakEquity, equity);
  const ddUsd = Math.max(0, peakEquity - equity);
  const ddPct = peakEquity > 0 ? (ddUsd / peakEquity) * 100 : 0;
  const maxDrawdownUsd = Math.max(state.maxDrawdownUsd, ddUsd);
  const maxDrawdownPct = Math.max(state.maxDrawdownPct, ddPct);

  const prev = state.equityCurve[state.equityCurve.length - 1];
  const point: BacktestEquityPoint = {
    time: bar.time,
    barIndex,
    equity,
    drawdownPct: ddPct,
  };

  const equityCurve =
    prev && prev.barIndex === barIndex
      ? [...state.equityCurve.slice(0, -1), point]
      : [...state.equityCurve, point];

  return {
    ...state,
    peakEquity,
    maxDrawdownUsd,
    maxDrawdownPct,
    equityCurve,
  };
}

/**
 * Evaluates resting limit/stop orders and open position SL/TP against a newly revealed bar.
 * Uses conservative worst-case ordering when both SL and TP fall within the same bar: SL wins.
 */
export function evaluateReplayBar(
  state: BacktestState,
  bar: HistoricalOhlcBar,
  barIndex: number,
): BacktestState {
  let next = state;

  // 1. Check existing position SL/TP first.
  if (next.position) {
    const pos = next.position;
    if (pos.side === "long") {
      const hitSl = pos.stopLoss !== undefined && bar.low <= pos.stopLoss;
      const hitTp = pos.takeProfit !== undefined && bar.high >= pos.takeProfit;
      if (hitSl && pos.stopLoss !== undefined) {
        const fill = bar.open <= pos.stopLoss ? bar.open : pos.stopLoss;
        next = closePositionInternal(next, fill, bar.time, barIndex, "stop_loss");
      } else if (hitTp && pos.takeProfit !== undefined) {
        const fill = bar.open >= pos.takeProfit ? bar.open : pos.takeProfit;
        next = closePositionInternal(next, fill, bar.time, barIndex, "take_profit");
      }
    } else {
      const hitSl = pos.stopLoss !== undefined && bar.high >= pos.stopLoss;
      const hitTp = pos.takeProfit !== undefined && bar.low <= pos.takeProfit;
      if (hitSl && pos.stopLoss !== undefined) {
        const fill = bar.open >= pos.stopLoss ? bar.open : pos.stopLoss;
        next = closePositionInternal(next, fill, bar.time, barIndex, "stop_loss");
      } else if (hitTp && pos.takeProfit !== undefined) {
        const fill = bar.open <= pos.takeProfit ? bar.open : pos.takeProfit;
        next = closePositionInternal(next, fill, bar.time, barIndex, "take_profit");
      }
    }
  }

  // 2. Check pending limit/stop orders.
  if (next.pendingOrders.length > 0) {
    const remaining: BacktestPendingOrder[] = [];
    for (const order of next.pendingOrders) {
      let triggered = false;
      let fillPrice = order.price;
      if (order.kind === "limit") {
        if (order.side === "long" && bar.low <= order.price) {
          triggered = true;
          fillPrice = bar.open < order.price ? bar.open : order.price;
        } else if (order.side === "short" && bar.high >= order.price) {
          triggered = true;
          fillPrice = bar.open > order.price ? bar.open : order.price;
        }
      } else {
        if (order.side === "long" && bar.high >= order.price) {
          triggered = true;
          fillPrice = bar.open > order.price ? bar.open : order.price;
        } else if (order.side === "short" && bar.low <= order.price) {
          triggered = true;
          fillPrice = bar.open < order.price ? bar.open : order.price;
        }
      }

      if (triggered) {
        next = openPositionInternal(
          next,
          order.side,
          order.qty,
          fillPrice,
          bar.time,
          barIndex,
          order.stopLoss,
          order.takeProfit,
        );
      } else {
        remaining.push(order);
      }
    }
    if (remaining.length !== next.pendingOrders.length) {
      next = { ...next, pendingOrders: remaining };
    }
  }

  return recordEquityPoint(next, bar, barIndex);
}

export function summarizeBacktest(state: BacktestState, markPrice: number): BacktestSummary {
  const realizedPnl = state.trades.reduce((sum, t) => sum + t.netPnl, 0);
  const totalFees = state.trades.reduce((sum, t) => sum + t.fees, 0);
  const unrealizedPnl = computeUnrealizedPnl(state.position, markPrice);
  const equity = computeEquity(state, markPrice);
  const totalReturnPct =
    state.config.initialCapital > 0
      ? ((equity - state.config.initialCapital) / state.config.initialCapital) * 100
      : 0;

  const wins = state.trades.filter((t) => t.netPnl > 0);
  const losses = state.trades.filter((t) => t.netPnl < 0);
  const grossProfit = wins.reduce((sum, t) => sum + t.netPnl, 0);
  const grossLoss = Math.abs(losses.reduce((sum, t) => sum + t.netPnl, 0));

  const totalTrades = state.trades.length;
  const winRatePct = totalTrades > 0 ? (wins.length / totalTrades) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Number.POSITIVE_INFINITY : 0;
  const avgWin = wins.length > 0 ? grossProfit / wins.length : 0;
  const avgLoss = losses.length > 0 ? -grossLoss / losses.length : 0;
  const expectancy = totalTrades > 0 ? realizedPnl / totalTrades : 0;
  const bestTrade = totalTrades > 0 ? Math.max(...state.trades.map((t) => t.netPnl)) : 0;
  const worstTrade = totalTrades > 0 ? Math.min(...state.trades.map((t) => t.netPnl)) : 0;

  return {
    initialCapital: state.config.initialCapital,
    equity,
    realizedPnl,
    unrealizedPnl,
    totalReturnPct,
    totalTrades,
    winningTrades: wins.length,
    losingTrades: losses.length,
    winRatePct,
    profitFactor,
    maxDrawdownUsd: state.maxDrawdownUsd,
    maxDrawdownPct: state.maxDrawdownPct,
    avgWin,
    avgLoss,
    expectancy,
    bestTrade,
    worstTrade,
    totalFees,
  };
}

export type BuiltinStrategyId = "ema_cross" | "rsi_reversion" | "donchian_breakout";

export interface BuiltinStrategyParams {
  id: BuiltinStrategyId;
  fastPeriod: number;
  slowPeriod: number;
  qty: number;
  stopLossPct?: number;
  takeProfitPct?: number;
}

export const DEFAULT_STRATEGY_PARAMS: BuiltinStrategyParams = {
  id: "ema_cross",
  fastPeriod: 9,
  slowPeriod: 21,
  qty: 0.1,
  stopLossPct: 2,
  takeProfitPct: 4,
};

function computeEmaSeries(values: readonly number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(Number.NaN);
  if (period <= 0 || values.length === 0) return out;
  const k = 2 / (period + 1);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function computeRsiSeries(closes: readonly number[], period: number): number[] {
  const out = new Array<number>(closes.length).fill(Number.NaN);
  if (closes.length <= period || period <= 0) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta >= 0) gainSum += delta;
    else lossSum -= delta;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/**
 * Runs a deterministic bar-by-bar strategy backtest over real Vest/Coinbase candles.
 * Zero look-ahead bias: signals computed on bar `i` execute at bar `i` close.
 */
export function runStrategyBacktest(
  bars: readonly HistoricalOhlcBar[],
  strategy: BuiltinStrategyParams,
  config: Partial<BacktestConfig> = {},
): { state: BacktestState; summary: BacktestSummary } {
  let state = createBacktestState({ ...config, defaultQty: strategy.qty });
  if (bars.length < 3) {
    return { state, summary: summarizeBacktest(state, bars[bars.length - 1]?.close ?? 0) };
  }

  const closes = bars.map((b) => b.close);
  const fastPeriod = Math.max(2, Math.round(strategy.fastPeriod));
  const slowPeriod = Math.max(fastPeriod + 1, Math.round(strategy.slowPeriod));
  const emaFast = strategy.id === "ema_cross" ? computeEmaSeries(closes, fastPeriod) : [];
  const emaSlow = strategy.id === "ema_cross" ? computeEmaSeries(closes, slowPeriod) : [];
  const rsi = strategy.id === "rsi_reversion" ? computeRsiSeries(closes, fastPeriod) : [];

  const bracketFor = (side: ReplaySide, price: number) => {
    const slPct = strategy.stopLossPct && strategy.stopLossPct > 0 ? strategy.stopLossPct / 100 : 0;
    const tpPct = strategy.takeProfitPct && strategy.takeProfitPct > 0 ? strategy.takeProfitPct / 100 : 0;
    const stopLoss =
      slPct > 0 ? (side === "long" ? price * (1 - slPct) : price * (1 + slPct)) : undefined;
    const takeProfit =
      tpPct > 0 ? (side === "long" ? price * (1 + tpPct) : price * (1 - tpPct)) : undefined;
    return { stopLoss, takeProfit };
  };

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    state = evaluateReplayBar(state, bar, i);
    if (i < slowPeriod) continue;

    let signal: ReplaySide | null = null;
    if (strategy.id === "ema_cross") {
      const prevDiff = emaFast[i - 1] - emaSlow[i - 1];
      const currDiff = emaFast[i] - emaSlow[i];
      if (prevDiff <= 0 && currDiff > 0) signal = "long";
      else if (prevDiff >= 0 && currDiff < 0) signal = "short";
    } else if (strategy.id === "rsi_reversion") {
      const prevRsi = rsi[i - 1];
      const currRsi = rsi[i];
      if (Number.isFinite(prevRsi) && Number.isFinite(currRsi)) {
        if (prevRsi < 30 && currRsi >= 30) signal = "long";
        else if (prevRsi > 70 && currRsi <= 70) signal = "short";
      }
    } else if (strategy.id === "donchian_breakout") {
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = i - fastPeriod; j < i; j++) {
        if (bars[j].high > hi) hi = bars[j].high;
        if (bars[j].low < lo) lo = bars[j].low;
      }
      if (bar.close > hi) signal = "long";
      else if (bar.close < lo) signal = "short";
    }

    if (signal && state.position?.side !== signal) {
      const { stopLoss, takeProfit } = bracketFor(signal, bar.close);
      state = executeMarketOrder(state, {
        side: signal,
        qty: strategy.qty,
        bar,
        barIndex: i,
        stopLoss,
        takeProfit,
      });
    }
  }

  const lastBar = bars[bars.length - 1];
  if (state.position && lastBar) {
    state = closeOpenPosition(state, lastBar, bars.length - 1, "end_of_data");
  }

  return {
    state,
    summary: summarizeBacktest(state, lastBar?.close ?? 0),
  };
}

/** Finds the bar index at or immediately before `targetTimeSec` (binary search). */
export function findBarIndexAtOrBefore(bars: readonly { time: number }[], targetTimeSec: number): number {
  if (bars.length === 0) return 0;
  if (targetTimeSec <= bars[0].time) return 0;
  if (targetTimeSec >= bars[bars.length - 1].time) return bars.length - 1;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (bars[mid].time <= targetTimeSec) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Resolve the selected timestamp against the full timeline, including newly loaded history. */
export function replayCursorIndex(bars: readonly { time: number }[], time: number | null): number {
  if (time !== null) return findBarIndexAtOrBefore(bars, time);
  return Math.max(0, bars.length - Math.max(1, Math.min(100, Math.floor(bars.length / 3))));
}
