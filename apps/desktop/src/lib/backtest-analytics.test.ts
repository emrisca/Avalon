import { describe, expect, it } from "vitest";
import { DEFAULT_TRADING_SESSIONS_CONFIG } from "../indicators/trading-sessions";
import { replayReport, type PreEntryOrderflowSnapshot } from "./backtest-analytics";

const entry = (value: string) => Date.parse(value) / 1_000;
const trade = (id: string, time: number, netPnl: number) => ({
  id, entryTime: time, exitTime: time + 2, entryPrice: 100, side: "long" as const, netPnl,
});

describe("replay post-mortems", () => {
  it("classifies New York with daylight saving and groups 120 closed trades exactly", () => {
    const winter = entry("2026-01-05T14:35:00Z");
    const summer = entry("2026-07-06T13:35:00Z");
    const trades = Array.from({ length: 120 }, (_, i) =>
      trade(String(i), (i < 60 ? winter : summer) + i * 2, i % 2 ? -0.35 : 1.25));
    const report = replayReport(trades, [], DEFAULT_TRADING_SESSIONS_CONFIG, 60);
    expect(report.total.trades).toBe(120);
    expect(report.total.wins).toBe(60);
    expect(report.total.netMicros).toBe(54_000_000n);
    expect(report.total.maxDrawdownMicros).toBe(350_000n);
    expect(report.trades.every(trade => trade.session === "NY Open")).toBe(true);
    expect(replayReport(trades, [], DEFAULT_TRADING_SESSIONS_CONFIG).trades[0].session).toBe("Unclassified");
  });

  it("excludes the entry bar and all later bars from ATR and pre-entry volume context", () => {
    const start = entry("2026-07-06T12:00:00Z");
    const bars = Array.from({ length: 100 }, (_, i) => ({
      time: start + 60 * i, open: 100, close: 100, high: 101, low: 99, volume: i < 80 ? 10 : 20,
    }));
    const closed = [trade("a", start + 86 * 60, 5)];
    const before = replayReport(closed, bars, DEFAULT_TRADING_SESSIONS_CONFIG, 60);
    const changed = bars.map((bar, i) => i < 86 ? bar : { ...bar, high: 3000, volume: 50_000 });
    const after = replayReport(closed, changed, DEFAULT_TRADING_SESSIONS_CONFIG, 60);
    expect(after.trades).toEqual(before.trades);
    expect(after.trades[0].regime).toBe("Normal");
    expect(after.trades[0].volumeRatioBps).toBe(19_047n);
  });

  it("uses only prior in-session bars for the volume-weighted price band", () => {
    const time = entry("2026-07-06T14:00:00Z");
    const bars = [99, 100, 101, 5].map((price, i) => ({
      time: time + 60 * i, open: price, close: price, high: price, low: price, volume: 10,
    }));
    const report = replayReport([{ ...trade("above", time + 180, 1), entryPrice: 102 },
      { ...trade("inside", time + 180, 2), entryPrice: 100 },
      { ...trade("below", time + 180, 3), entryPrice: 98 }], bars, DEFAULT_TRADING_SESSIONS_CONFIG, 60);
    expect(report.trades.map(t => t.vwapContext)).toEqual(["Above +1σ", "Within 1σ", "Below −1σ"]);
  });

  it("computes Sharpe, Sortino, and honest pre-entry orderflow alignment", () => {
    const t0 = entry("2026-07-06T14:00:00Z");
    const trades = [
      { ...trade("t1", t0, 10), side: "long" as const },
      { ...trade("t2", t0 + 60, -4), side: "long" as const },
      { ...trade("t3", t0 + 120, 6), side: "short" as const },
      { ...trade("t4", t0 + 180, 2), side: "short" as const },
    ];
    const exact = (delta_e9: string) => ({
      status: "available" as const,
      delta: { delta_e9, buy_e9: "0", sell_e9: "0", trades: 1 },
      buy_stacked_imbalances: 0, sell_stacked_imbalances: 0,
      unfinished_auction_high: false, unfinished_auction_low: false,
    });
    const orderflow = new Map<string, PreEntryOrderflowSnapshot>([
      ["t1", exact("12000000000000000000")],
      ["t2", exact("-8")],
      ["t3", exact("-5")],
      ["t4", { status: "unavailable", reason: "non_exact_provenance" }],
    ]);
    const report = replayReport(trades, [], DEFAULT_TRADING_SESSIONS_CONFIG, 60, orderflow);
    expect(report.sharpe).not.toBeNull();
    expect(report.sortino).not.toBeNull();
    expect(report.sharpe!).toBeGreaterThan(0);
    expect(report.sortino!).toBeGreaterThan(report.sharpe!);
    expect(report.trades.map(t => t.orderflowAlignment)).toEqual([
      "With Orderflow",
      "Against Orderflow",
      "With Orderflow",
      "No Recorded Ticks",
    ]);
    const byOf = new Map(report.byOrderflow);
    expect(byOf.get("With Orderflow")?.trades).toBe(2);
    expect(byOf.get("Against Orderflow")?.trades).toBe(1);
    expect(byOf.get("No Recorded Ticks")?.trades).toBe(1);
  });

});
