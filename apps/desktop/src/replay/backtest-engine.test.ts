import { describe, expect, it } from "vitest";
import type { HistoricalOhlcBar } from "@avalon/ipc-client";
import {
  closeOpenPosition,
  createBacktestState,
  evaluateReplayBar,
  executeMarketOrder,
  findBarIndexAtOrBefore,
  placePendingOrder,
  replayCursorIndex,
  runStrategyBacktest,
  summarizeBacktest,
} from "./backtest-engine";

function bar(time: number, open: number, high: number, low: number, close: number, volume = 100): HistoricalOhlcBar {
  return { time, open, high, low, close, volume };
}

describe("Market Replay & Backtest Engine", () => {
  it("keeps the replay date anchored when earlier candles shift every index", () => {
    const initial = [{ time: 300 }, { time: 400 }, { time: 500 }];
    const selected = initial[0].time;
    const latest = initial[initial.length - 1].time;
    const extended = [{ time: 100 }, { time: 200 }, ...initial];

    expect(replayCursorIndex(initial, selected)).toBe(0);
    expect(replayCursorIndex(extended, selected)).toBe(2);
    expect(extended[replayCursorIndex(extended, selected)].time).toBe(selected);
    expect(replayCursorIndex(extended, 0)).toBe(0);
    expect(replayCursorIndex(extended, latest)).toBe(extended.length - 1);
    expect(replayCursorIndex([{ time: 100 }], null)).toBe(0);
  });

  it("executes long/short market orders, computes exact fees & PnL, and reverses positions", () => {
    let state = createBacktestState({ initialCapital: 10_000, feeBps: 10, defaultQty: 1 });
    // Buy 1 @ 100 (entry fee = 0.10)
    state = executeMarketOrder(state, {
      side: "long",
      qty: 1,
      bar: bar(1000, 99, 101, 98, 100),
      barIndex: 0,
    });
    expect(state.position?.side).toBe("long");
    expect(state.cash).toBeCloseTo(9_999.9, 6);

    // Close @ 110 (gross +10, exit fee 0.11, net +9.79)
    state = closeOpenPosition(state, bar(2000, 105, 112, 104, 110), 1);
    expect(state.position).toBeNull();
    expect(state.trades).toHaveLength(1);
    expect(state.trades[0].grossPnl).toBeCloseTo(10, 6);
    expect(state.trades[0].fees).toBeCloseTo(0.21, 6);
    expect(state.trades[0].netPnl).toBeCloseTo(9.79, 6);
    expect(state.trades[0].barsHeld).toBe(1);

    const summary = summarizeBacktest(state, 110);
    expect(summary.equity).toBeCloseTo(10_009.79, 6);
    expect(summary.winRatePct).toBe(100);
    expect(summary.totalTrades).toBe(1);
  });

  it("applies conservative worst-case ordering when both SL and TP occur in the same bar", () => {
    let state = createBacktestState({ initialCapital: 10_000, feeBps: 0, defaultQty: 2 });
    state = executeMarketOrder(state, {
      side: "long",
      qty: 2,
      bar: bar(1000, 100, 101, 99, 100),
      barIndex: 0,
      stopLoss: 95,
      takeProfit: 110,
    });

    // Bar spans 90..115 -> both SL (95) and TP (110) are inside bar; SL must win
    state = evaluateReplayBar(state, bar(2000, 100, 115, 90, 108), 1);
    expect(state.position).toBeNull();
    expect(state.trades).toHaveLength(1);
    expect(state.trades[0].reason).toBe("stop_loss");
    expect(state.trades[0].exitPrice).toBe(95);
    expect(state.trades[0].netPnl).toBe(-10);
  });

  it("fills resting limit orders and tracks max drawdown across equity curve", () => {
    let state = createBacktestState({ initialCapital: 10_000, feeBps: 0, defaultQty: 10 });
    state = placePendingOrder(state, {
      side: "long",
      kind: "limit",
      qty: 10,
      price: 95,
      takeProfit: 105,
      createdTime: 1000,
    });

    // Bar 1 does not reach 95
    state = evaluateReplayBar(state, bar(2000, 100, 102, 96, 98), 1);
    expect(state.position).toBeNull();
    expect(state.pendingOrders).toHaveLength(1);

    // Bar 2 dips to 94 -> fills limit @ 95, closes at 92 -> unrealized -30 (drawdown 0.3%)
    state = evaluateReplayBar(state, bar(3000, 98, 99, 94, 92), 2);
    expect(state.position?.entryPrice).toBe(95);
    expect(state.pendingOrders).toHaveLength(0);
    expect(state.maxDrawdownUsd).toBeCloseTo(30, 6);

    // Bar 3 rallies to 106 -> hits TP @ 105 (+100 profit)
    state = evaluateReplayBar(state, bar(4000, 93, 106, 93, 104), 3);
    expect(state.position).toBeNull();
    expect(state.trades[0].reason).toBe("take_profit");
    expect(state.trades[0].netPnl).toBeCloseTo(100, 6);
  });

  it("runs deterministic EMA crossover strategy backtest over historical candles", () => {
    const bars: HistoricalOhlcBar[] = [];
    for (let i = 0; i < 60; i++) {
      // Smooth sine wave price series so EMA fast/slow crosses multiple times
      const price = 100 + Math.sin(i / 5) * 15;
      bars.push(bar(1_700_000_000 + i * 3600, price - 0.5, price + 1.2, price - 1.2, price));
    }

    const res = runStrategyBacktest(
      bars,
      { id: "ema_cross", fastPeriod: 5, slowPeriod: 12, qty: 1, stopLossPct: 5, takeProfitPct: 10 },
      { initialCapital: 10_000, feeBps: 4 },
    );

    expect(res.summary.totalTrades).toBeGreaterThan(0);
    expect(res.state.equityCurve.length).toBe(bars.length);
    expect(res.state.position).toBeNull();
    expect(Number.isFinite(res.summary.equity)).toBe(true);
  });

  it("finds bar index at or before a target timestamp via binary search", () => {
    const bars = [
      { time: 1000 },
      { time: 2000 },
      { time: 3000 },
      { time: 4000 },
    ];
    expect(findBarIndexAtOrBefore(bars, 500)).toBe(0);
    expect(findBarIndexAtOrBefore(bars, 1000)).toBe(0);
    expect(findBarIndexAtOrBefore(bars, 2500)).toBe(1);
    expect(findBarIndexAtOrBefore(bars, 3000)).toBe(2);
    expect(findBarIndexAtOrBefore(bars, 9999)).toBe(3);
  });
});
