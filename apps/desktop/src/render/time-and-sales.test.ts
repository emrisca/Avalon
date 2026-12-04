import { describe, expect, it } from "vitest";
import type { LiveTradeRecord } from "@allegedly/ipc-client";
import {
  DEFAULT_TIME_AND_SALES_SETTINGS,
  formatTapeSize,
  TimeAndSalesStore,
} from "./time-and-sales";

const E9 = 1_000_000_000n;

function makeTrade(tsMs: number, price: number, qty: number, side: "buy" | "sell"): LiveTradeRecord {
  return {
    seq: 1n,
    tsNs: BigInt(tsMs) * 1_000_000n,
    priceE9: BigInt(Math.round(price * 100)) * 10_000_000n,
    qtyE9: BigInt(Math.round(qty * 1000)) * 1_000_000n,
    flags: side === "buy" ? 1 : 2,
  };
}

describe("TimeAndSalesStore (Live Tape)", () => {
  it("groups rapid same-side fills into VWAP sweeps and splits on side flip or window expiry", () => {
    const store = new TimeAndSalesStore();
    store.recordTrades(
      [
        makeTrade(1_700_000_000_000, 50_000, 2, "buy"),
        makeTrade(1_700_000_000_080, 50_030, 1, "buy"),
        makeTrade(1_700_000_000_120, 50_020, 4, "sell"),
        makeTrade(1_700_000_000_500, 50_010, 1, "sell"),
      ],
      150,
      1_700_000_000_500,
    );

    const entries = store.getEntries();
    // Newest-first
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ side: "sell", qty: 1, isSweep: false, count: 1 });
    expect(entries[1]).toMatchObject({ side: "sell", qty: 4, isSweep: false, count: 1 });
    expect(entries[2].side).toBe("buy");
    expect(entries[2].qty).toBeCloseTo(3, 6);
    expect(entries[2].price).toBeCloseTo(50_010, 6);
    expect(entries[2].isSweep).toBe(true);
    expect(entries[2].count).toBe(2);
  });

  it("filters by side, min_qty, min_notional, and adaptive whale_only", () => {
    const store = new TimeAndSalesStore();
    for (let i = 1; i <= 20; i++) {
      store.recordTrades(
        [makeTrade(1_700_000_000_000 + i * 1000, 50_000, i, i % 2 === 0 ? "buy" : "sell")],
        0,
        1_700_000_000_000 + i * 1000,
      );
    }

    const buyOnly = store.getFilteredRows({
      ...DEFAULT_TIME_AND_SALES_SETTINGS,
      sideFilter: "buy",
    });
    expect(buyOnly).toHaveLength(10);
    expect(buyOnly.every((r) => r.entry.side === "buy")).toBe(true);

    const whales = store.getFilteredRows({
      ...DEFAULT_TIME_AND_SALES_SETTINGS,
      filterMode: "whale_only",
      whalePercentile: 90,
    });
    expect(whales.length).toBeGreaterThanOrEqual(2);
    expect(whales.length).toBeLessThanOrEqual(4);
    expect(whales.every((r) => r.isWhale)).toBe(true);

    const bigNotional = store.getFilteredRows({
      ...DEFAULT_TIME_AND_SALES_SETTINGS,
      filterMode: "min_notional",
      minNotional: 900_000,
    });
    expect(bigNotional.map((r) => r.entry.qty)).toEqual([20, 19, 18]);
  });

  it("computes rolling 60s tape pressure and speed stats", () => {
    const store = new TimeAndSalesStore();
    const now = 1_700_000_060_000;
    store.recordTrades(
      [
        // Outside 60s window
        makeTrade(now - 90_000, 50_000, 100, "sell"),
        // Inside 60s window: 15 buy, 5 sell -> 75% buy, +10 delta
        makeTrade(now - 10_000, 50_000, 15, "buy"),
        makeTrade(now - 2_000, 50_000, 5, "sell"),
      ],
      0,
      now,
    );

    const stats = store.getRollingStats(now, 60_000);
    expect(stats.buyVol).toBeCloseTo(15, 6);
    expect(stats.sellVol).toBeCloseTo(5, 6);
    expect(stats.netDelta).toBeCloseTo(10, 6);
    expect(stats.buyRatio).toBeCloseTo(0.75, 4);
    expect(stats.sampleCount).toBe(2);

    expect(formatTapeSize(125_000, true)).toBe("$125K");
    expect(formatTapeSize(3.45, false)).toBe("3.45");
    expect(formatTapeSize(2_500_000, true)).toBe("$2.5M");
  });
});
