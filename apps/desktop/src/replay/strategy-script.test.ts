import { describe, expect, it } from "vitest";
import type { HistoricalOhlcBar } from "@allegedly/ipc-client";
import {
  DEFAULT_STRATEGY_SCRIPT,
  runCustomStrategyScript,
  STRATEGY_SCRIPT_TEMPLATES,
} from "./strategy-script";

function makeWaveBars(count = 120): HistoricalOhlcBar[] {
  const bars: HistoricalOhlcBar[] = [];
  for (let i = 0; i < count; i++) {
    const base = 50_000 + Math.sin(i / 6) * 2_500 + i * 15;
    bars.push({
      time: 1_700_000_000 + i * 3600,
      open: base - 80,
      high: base + 220,
      low: base - 220,
      close: base,
      volume: 100 + (i % 7) * 25,
    });
  }
  return bars;
}

describe("Sandboxed Strategy Script Engine", () => {
  it("runs all built-in starter strategy templates cleanly with zero errors", () => {
    const bars = makeWaveBars(120);
    for (const tpl of STRATEGY_SCRIPT_TEMPLATES) {
      const result = runCustomStrategyScript(bars, tpl.code, {
        initialCapital: 10_000,
        feeBps: 4,
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.state.equityCurve.length).toBe(bars.length);
        expect(result.summary.totalTrades).toBeGreaterThan(0);
        expect(Number.isFinite(result.summary.equity)).toBe(true);
      }
    }
  });

  it("supports inline if-then syntax, lookback indexing, and explicit close()", () => {
    const bars = makeWaveBars(80);
    const script = `
      fast = sma(close, 5)
      if close > fast and close[1] <= fast[1] and position == 0 then buy(0.2, sl=3%, tp=6%)
      if close < fast and position == 1 then close()
    `;
    const res = runCustomStrategyScript(bars, script, { initialCapital: 10_000, feeBps: 0 });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.totalTrades).toBeGreaterThan(0);
      expect(res.state.markers.length).toBeGreaterThan(0);
    }
  });

  it("returns clear line-numbered errors for invalid syntax, unknown variables, or unknown functions", () => {
    const bars = makeWaveBars(20);

    const badVar = runCustomStrategyScript(bars, `x = nonexistent_var + 1\nif x > 0:\n  buy(0.1)`);
    expect(badVar.ok).toBe(false);
    if (!badVar.ok) {
      expect(badVar.line).toBe(1);
      expect(badVar.error).toContain("Unknown variable");
    }

    const badFn = runCustomStrategyScript(bars, `x = foo(close, 5)\nif x > 0:\n  buy(0.1)`);
    expect(badFn.ok).toBe(false);
    if (!badFn.ok) {
      expect(badFn.line).toBe(1);
      expect(badFn.error).toContain("Unknown function");
    }

    const emptyIf = runCustomStrategyScript(bars, `if close > open:\n`);
    expect(emptyIf.ok).toBe(false);
    if (!emptyIf.ok) {
      expect(emptyIf.line).toBe(1);
    }

    expect(DEFAULT_STRATEGY_SCRIPT).toContain("crossover");
  });
});
