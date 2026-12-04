import { describe, expect, it } from "vitest";
import type { LiveTradeRecord } from "@allegedly/ipc-client";
import { TradeFootprints } from "./trade-footprints";
import { analyzeFootprintBars, formatCompactDelta } from "./footprint-pro";

const E9 = 1_000_000_000n;
const TICK = 1n * E9; // $1 tick for crisp math

function trade(tsSec: number, price: number, qty: number, side: "buy" | "sell"): LiveTradeRecord {
  return {
    seq: 1n,
    tsNs: BigInt(tsSec) * E9,
    priceE9: BigInt(price) * E9,
    qtyE9: BigInt(Math.round(qty * 1000)) * 1_000_000n,
    flags: side === "buy" ? 1 : 2,
  };
}

describe("Footprint Pro Analytics (Stacked Imbalances, Unfinished Auctions, Delta/CVD)", () => {
  it("detects diagonal stacked buy imbalances and tracks naked vs mitigated zones", () => {
    const fp = new TradeFootprints(TICK, "1m");
    const t1 = 1_700_000_040; // bar 1 (aligns to 1_700_000_040 -> 1_700_000_040 / 60)
    const t2 = t1 + 60; // bar 2 (above zone — still naked)
    const t3 = t1 + 120; // bar 3 (retraces into 102 — mitigates zone)

    // Bar 1: diagonal buy imbalances at ticks 101, 102, 103:
    // ask(101)=10 vs bid(100)=2 (5x >= 3x)
    // ask(102)=12 vs bid(101)=2 (6x >= 3x)
    // ask(103)=15 vs bid(102)=3 (5x >= 3x)
    fp.add([
      trade(t1, 100, 2, "sell"),
      trade(t1, 101, 2, "sell"),
      trade(t1, 101, 10, "buy"),
      trade(t1, 102, 3, "sell"),
      trade(t1, 102, 12, "buy"),
      trade(t1, 103, 15, "buy"),
    ]);

    // Bar 2 stays above zone (105..106) -> zone remains naked
    fp.add([trade(t2, 105, 4, "buy"), trade(t2, 106, 2, "buy")]);
    const midAnalysis = analyzeFootprintBars(fp.getBarsSorted(), {
      imbalanceRatio: 3,
      stackedMinCount: 3,
    });
    expect(midAnalysis.stackedZones).toHaveLength(1);
    expect(midAnalysis.stackedZones[0]).toMatchObject({
      side: "buy",
      lowTick: 101n,
      highTick: 103n,
      count: 3,
      testedAtTime: null,
    });

    // Bar 3 retraces down to 102 -> zone is mitigated at bar 3's aligned timestamp
    fp.add([trade(t3, 102, 5, "sell")]);
    const finalAnalysis = analyzeFootprintBars(fp.getBarsSorted(), {
      imbalanceRatio: 3,
      stackedMinCount: 3,
    });
    expect(finalAnalysis.stackedZones[0].testedAtTime).not.toBeNull();
  });

  it("detects unfinished auctions at completed bar highs/lows and tracks mitigation", () => {
    const fp = new TradeFootprints(TICK, "1m");
    const t1 = 1_700_000_040;
    const t2 = t1 + 60;
    const t3 = t1 + 120;

    // Bar 1: low=100 has only bid (finished low), high=102 has BOTH bid and ask (unfinished high!)
    fp.add([
      trade(t1, 100, 5, "sell"),
      trade(t1, 101, 4, "buy"),
      trade(t1, 102, 3, "buy"),
      trade(t1, 102, 2, "sell"),
    ]);

    // Bar 2 trades below high (100..101) -> Bar 1's unfinished high at 102 is still naked
    fp.add([trade(t2, 100, 2, "sell"), trade(t2, 101, 2, "buy")]);

    const analysis1 = analyzeFootprintBars(fp.getBarsSorted(), {
      imbalanceRatio: 3,
      stackedMinCount: 3,
    });
    expect(analysis1.unfinishedAuctions).toHaveLength(1);
    expect(analysis1.unfinishedAuctions[0]).toMatchObject({
      side: "high",
      priceTick: 102n,
      testedAtTime: null,
    });

    // Bar 3 trades up through 102 -> unfinished high is mitigated
    fp.add([trade(t3, 102, 4, "buy")]);
    const analysis2 = analyzeFootprintBars(fp.getBarsSorted(), {
      imbalanceRatio: 3,
      stackedMinCount: 3,
    });
    expect(analysis2.unfinishedAuctions[0].testedAtTime).not.toBeNull();
  });

  it("tracks intra-bar MaxDelta, MinDelta, final Delta, and running CVD across bars", () => {
    const fp = new TradeFootprints(TICK, "1m");
    const t1 = 1_700_000_040;
    const t2 = t1 + 60;

    // Bar 1: +10 -> -15 (delta=-5) -> +8 (delta=+3)
    // => maxDelta=+10, minDelta=-5, final delta=+3, totalVol=33
    fp.add([
      trade(t1, 100, 10, "buy"),
      trade(t1, 100, 15, "sell"),
      trade(t1, 101, 8, "buy"),
    ]);

    // Bar 2: -7 => delta=-7, cvd = 3 - 7 = -4
    fp.add([trade(t2, 100, 7, "sell")]);

    const { summaries } = analyzeFootprintBars(fp.getBarsSorted(), {
      imbalanceRatio: 3,
      stackedMinCount: 3,
    });
    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({
      delta: 3,
      maxDelta: 10,
      minDelta: -5,
      cvd: 3,
      totalVol: 33,
    });
    expect(summaries[1]).toMatchObject({
      delta: -7,
      maxDelta: 0,
      minDelta: -7,
      cvd: -4,
      totalVol: 7,
    });

    expect(formatCompactDelta(1250, true)).toBe("+1.3K");
    expect(formatCompactDelta(-42.5, true)).toBe("-42.5");
    expect(formatCompactDelta(0, true)).toBe("0");
  });
});
