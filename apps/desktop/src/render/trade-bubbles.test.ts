import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRADE_BUBBLES_SETTINGS,
  formatBubbleLabel,
  selectVisibleBubbles,
  TradeBubblesStore,
  type BubbleDrawCoordBridge,
} from "./trade-bubbles";

function makeBridge(overrides?: Partial<BubbleDrawCoordBridge>): BubbleDrawCoordBridge {
  return {
    timeframe: "1m",
    barSpacing: 12,
    visibleTimeRange: { from: 1_700_000_000, to: 1_700_003_600 },
    timeToX: (sec) => (sec - 1_700_000_000) * 0.2,
    priceToY: (price) => 500 - (price - 50_000) * 0.5,
    ...overrides,
  };
}

describe("TradeBubblesStore & Large Trade Bubbles", () => {
  it("merges consecutive same-side fills within aggregateWindowMs into a VWAP burst", () => {
    const store = new TradeBubblesStore();
    store.recordTrades(
      [
        { tsMs: 1_700_000_060_000, price: 50_000, qty: 2, side: "buy" },
        { tsMs: 1_700_000_060_120, price: 50_030, qty: 1, side: "buy" },
      ],
      250,
    );

    const prints = store.getPrints();
    expect(prints).toHaveLength(1);
    expect(prints[0].qty).toBeCloseTo(3, 6);
    expect(prints[0].price).toBeCloseTo(50_010, 6);
    expect(prints[0].notional).toBeCloseTo(150_030, 6);
    expect(prints[0].count).toBe(2);
    expect(prints[0].side).toBe("buy");
  });

  it("splits bubbles when side flips or aggregate window expires", () => {
    const store = new TradeBubblesStore();
    store.recordTrades(
      [
        { tsMs: 1_700_000_060_000, price: 50_000, qty: 1, side: "buy" },
        { tsMs: 1_700_000_060_050, price: 49_999, qty: 2, side: "sell" },
        { tsMs: 1_700_000_060_500, price: 49_995, qty: 3, side: "sell" },
      ],
      250,
    );

    const prints = store.getPrints();
    expect(prints).toHaveLength(3);
    expect(prints.map((p) => p.side)).toEqual(["buy", "sell", "sell"]);
    expect(prints.map((p) => p.qty)).toEqual([1, 2, 3]);
  });

  it("enforces bounded ring buffer capacity", () => {
    const store = new TradeBubblesStore(64);
    const batch = Array.from({ length: 100 }, (_, i) => ({
      tsMs: 1_700_000_000_000 + i * 1000,
      price: 50_000 + i,
      qty: 1 + i * 0.1,
      side: (i % 2 === 0 ? "buy" : "sell") as "buy" | "sell",
    }));
    store.recordTrades(batch, 0);
    expect(store.size()).toBe(64);
    expect(store.getPrints()[0].price).toBe(50_036);
  });

  it("filters by auto_percentile, min_qty, and min_notional and scales radius with sqrt area", () => {
    const store = new TradeBubblesStore();
    for (let i = 1; i <= 20; i++) {
      store.recordTrades(
        [
          {
            tsMs: 1_700_000_060_000 + i * 60_000,
            price: 50_000,
            qty: i,
            side: i % 2 === 0 ? "buy" : "sell",
          },
        ],
        0,
      );
    }

    const bridge = makeBridge();

    // Auto percentile P85 over 1..20 should pick top ~3-4 prints
    const autoBubbles = selectVisibleBubbles(
      store.getPrints(),
      { ...DEFAULT_TRADE_BUBBLES_SETTINGS, filterMode: "auto_percentile", percentileThreshold: 85 },
      bridge,
    );
    expect(autoBubbles.length).toBeGreaterThanOrEqual(3);
    expect(autoBubbles.length).toBeLessThanOrEqual(5);
    // Sorted smallest -> largest so whales paint on top
    expect(autoBubbles[0].radius).toBeLessThan(autoBubbles[autoBubbles.length - 1].radius);
    expect(autoBubbles[autoBubbles.length - 1].print.qty).toBe(20);

    // Min qty = 15 -> 15..20 (6 prints)
    const qtyBubbles = selectVisibleBubbles(
      store.getPrints(),
      { ...DEFAULT_TRADE_BUBBLES_SETTINGS, filterMode: "min_qty", minQty: 15 },
      bridge,
    );
    expect(qtyBubbles).toHaveLength(6);

    // Min notional = $900,000 -> qty >= 18 at $50,000 (18, 19, 20)
    const notionalBubbles = selectVisibleBubbles(
      store.getPrints(),
      { ...DEFAULT_TRADE_BUBBLES_SETTINGS, filterMode: "min_notional", minNotional: 900_000 },
      bridge,
    );
    expect(notionalBubbles).toHaveLength(3);
    expect(notionalBubbles.map((b) => b.print.qty)).toEqual([18, 19, 20]);
  });

  it("caps visible bubbles to top-N by size when maxVisibleBubbles is exceeded", () => {
    const store = new TradeBubblesStore();
    for (let i = 1; i <= 50; i++) {
      store.recordTrades(
        [{ tsMs: 1_700_000_060_000 + i * 30_000, price: 50_000, qty: i, side: "buy" }],
        0,
      );
    }
    const bubbles = selectVisibleBubbles(
      store.getPrints(),
      { ...DEFAULT_TRADE_BUBBLES_SETTINGS, filterMode: "min_qty", minQty: 0, maxVisibleBubbles: 10 },
      makeBridge(),
    );
    expect(bubbles).toHaveLength(10);
    expect(bubbles[0].print.qty).toBe(41);
    expect(bubbles[9].print.qty).toBe(50);
  });

  it("formats compact qty and notional bubble labels cleanly", () => {
    const base = {
      id: 1,
      tsMs: 1_700_000_000_000,
      tsSec: 1_700_000_000,
      price: 50_000,
      qty: 4.25,
      notional: 212_500,
      side: "buy" as const,
      count: 1,
    };
    expect(formatBubbleLabel(base, "qty")).toBe("4.25");
    expect(formatBubbleLabel(base, "notional")).toBe("$213K");
    expect(formatBubbleLabel({ ...base, notional: 2_450_000 }, "notional")).toBe("$2.5M");
    expect(formatBubbleLabel({ ...base, qty: 0.452 }, "qty")).toBe("0.452");
  });
});
