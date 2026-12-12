import { describe, expect, it } from "vitest";
import type { LiveL2BookLevel, LiveTradeRecord } from "@avalon/ipc-client";
import {
  aggregateDomLevelsByTickGroup,
  DOM_TICK_GROUPS,
  makeBookRows,
  computeBookImbalance,
  DomPullingStackingTracker,
  formatDomQty,
  formatSignedPullStack,
} from "./dom-pulling-stacking";

const E9 = 1_000_000_000n;

function lv(price: number, qty: number, side: "bid" | "ask"): LiveL2BookLevel {
  return {
    priceE9: BigInt(Math.round(price * 100)) * 10_000_000n,
    qtyE9: BigInt(Math.round(qty * 1000)) * 1_000_000n,
    sideActionFlags: side === "bid" ? 0 : 1,
    orderCount: 1,
  };
}

function tr(price: number, qty: number, side: "buy" | "sell"): LiveTradeRecord {
  return {
    seq: 1n,
    tsNs: 1_700_000_000n * E9,
    priceE9: BigInt(Math.round(price * 100)) * 10_000_000n,
    qtyE9: BigInt(Math.round(qty * 1000)) * 1_000_000n,
    flags: side === "buy" ? 1 : 2,
  };
}

describe("DomPullingStackingTracker & SuperDOM helpers", () => {
  it("tracks positive stacking and negative pulling deltas on bid and ask levels", () => {
    const tracker = new DomPullingStackingTracker();
    const pBid = 50_000n * E9;
    const pAsk = 50_001n * E9;

    // Initial baseline at t=0
    tracker.recordBookSnapshot([lv(50_000, 10, "bid")], [lv(50_001, 20, "ask")], 10_000, 30);
    expect(tracker.getPullStackDeltaE9("bid", pBid, 10_000, 30)).toBe(0n);
    expect(tracker.getPullStackDeltaE9("ask", pAsk, 10_000, 30)).toBe(0n);

    // Bid stacks +5 (10 -> 15), Ask pulls -8 (20 -> 12) at t=5s
    tracker.recordBookSnapshot([lv(50_000, 15, "bid")], [lv(50_001, 12, "ask")], 15_000, 30);
    expect(tracker.getPullStackDeltaE9("bid", pBid, 15_000, 30)).toBe(5n * E9);
    expect(tracker.getPullStackDeltaE9("ask", pAsk, 15_000, 30)).toBe(-8n * E9);
  });

  it("advances baseline cleanly in rolling window mode and supports manual reset", () => {
    const tracker = new DomPullingStackingTracker();
    const pBid = 50_000n * E9;

    tracker.recordBookSnapshot([lv(50_000, 10, "bid")], [], 10_000, 10);
    tracker.recordBookSnapshot([lv(50_000, 18, "bid")], [], 15_000, 10);
    expect(tracker.getPullStackDeltaE9("bid", pBid, 15_000, 10)).toBe(8n * E9);

    // At t=26s (window=10s -> cutoff=16s), the t=15s sample (18) becomes the new baseline anchor
    tracker.recordBookSnapshot([lv(50_000, 20, "bid")], [], 26_000, 10);
    expect(tracker.getPullStackDeltaE9("bid", pBid, 26_000, 10)).toBe(2n * E9);

    // Manual reset re-anchors delta to 0 without clearing session volume
    tracker.recordTrades([tr(50_000, 4, "buy")]);
    tracker.resetPullingStacking(27_000);
    expect(tracker.getPullStackDeltaE9("bid", pBid, 27_000, 10)).toBe(0n);
    expect(tracker.getSessionVolume(pBid)?.totalE9).toBe(4n * E9);
  });

  it("accumulates session volume by price with buy/sell split and tracks Session POC", () => {
    const tracker = new DomPullingStackingTracker();
    const p1 = 50_000n * E9;
    const p2 = 50_001n * E9;

    tracker.recordTrades([
      tr(50_000, 3, "buy"),
      tr(50_000, 2, "sell"),
      tr(50_001, 8, "buy"),
    ]);

    const sv1 = tracker.getSessionVolume(p1);
    expect(sv1?.buyE9).toBe(3n * E9);
    expect(sv1?.sellE9).toBe(2n * E9);
    expect(sv1?.totalE9).toBe(5n * E9);

    expect(tracker.getPocPriceE9()).toBe(p2);
    expect(tracker.getMaxSessionVolumeE9()).toBe(8n * E9);
    expect(tracker.getLastTradePriceE9()).toBe(p2);
    expect(tracker.getLastTradeSide()).toBe(1);
  });

  it("computes book imbalance ratio and formats signed P/S and quantities", () => {
    const imb = computeBookImbalance(
      [lv(50_000, 60, "bid"), lv(49_999, 15, "bid")],
      [lv(50_001, 25, "ask")],
    );
    expect(imb.bidRatio).toBeCloseTo(0.75, 4);

    expect(formatDomQty(1_500_000_000n)).toBe("1.50");
    expect(formatDomQty(125_000_000_000n)).toBe("125");
    expect(formatSignedPullStack(5_500_000_000n)).toBe("+5.5");
    expect(formatSignedPullStack(-12_000_000_000n)).toBe("-12");
    expect(formatSignedPullStack(0n)).toBe("");
    expect(formatSignedPullStack(500_000n)).toBe("");
  });
});

describe("grouped order book snapshots", () => {
  it.each([10_000_000n, 250_000_000n, 500_000_000n])(
    "conserves fixed-point sizes, counts, deltas and traded volume at tick %s", tick => {
      const ladder = Array.from({ length: 30 }, (_, i) => ({
        priceE9: 100n * E9 + BigInt(i) * tick, qtyE9: BigInt(i + 1),
        sideActionFlags: 0, orderCount: i + 1,
      }));
      const tracker = new DomPullingStackingTracker();
      tracker.recordBookSnapshot(ladder, [], 10_000);
      const next = ladder.slice(1).map(level => ({ ...level, qtyE9: level.qtyE9 + 2n }));
      tracker.recordBookSnapshot(next, [], 11_000);
      tracker.recordTrades(ladder.map((level, i) => ({
        ...tr(1, 1, i % 2 === 0 ? "buy" : "sell"),
        priceE9: level.priceE9, qtyE9: level.qtyE9,
      })));
      for (const group of DOM_TICK_GROUPS) {
        const step = group === 1 ? 0n : tick * BigInt(group);
        const output = aggregateDomLevelsByTickGroup(ladder, step, "bid");
        expect(output.reduce((sum, level) => sum + level.qtyE9, 0n)).toBe(465n);
        expect(output.reduce((sum, level) => sum + (level.orderCount ?? 0), 0)).toBe(465);
        expect(output.every((level, i) => i === 0 || output[i - 1].priceE9 > level.priceE9)).toBe(true);
        expect([...tracker.groupedDeltas("bid", step, 11_000, 30).values()].reduce((a, b) => a + b, 0n)).toBe(57n);
        const volume = [...tracker.sessionVolumeView(step).levels.values()];
        expect(volume.reduce((sum, level) => sum + level.buyE9, 0n)).toBe(225n);
        expect(volume.reduce((sum, level) => sum + level.sellE9, 0n)).toBe(240n);
      }
    },
  );

  it("leaves partial counts unknown and exports one row with cumulative sizes for each side", () => {
    const tracker = new DomPullingStackingTracker();
    const bids = [
      { ...lv(101, 3, "bid"), orderCount: 0 },
      { ...lv(100, 7, "bid"), orderCount: 9 },
      lv(99, 2, "bid"),
    ];
    const asks = [lv(101.5, 8, "ask"), lv(102, 12, "ask")];
    tracker.recordBookSnapshot(bids, asks, 10_000);
    tracker.recordTrades([tr(101.5, 2, "buy")]);
    const step = 2n * E9;
    const rows = makeBookRows(aggregateDomLevelsByTickGroup(bids, step, "bid"),
      aggregateDomLevelsByTickGroup(asks, step, "ask"), tracker, step, 10_001, 30);
    expect(rows.map(row => row.price)).toEqual(["102", "100", "98"]);
    expect(rows[1]).toMatchObject({ bidOrders: null, bidSize: "10", askSize: "8", askOrders: 1,
      sessionVolume: "2", cumulativeBid: "10", cumulativeAsk: "8" });
    expect(rows[0].cumulativeAsk).toBe("20");
    expect(rows[2].cumulativeBid).toBe("12");
  });
});
