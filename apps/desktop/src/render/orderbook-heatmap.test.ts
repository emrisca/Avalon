import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_HEATMAP_SETTINGS,
  OrderbookHeatmapStore,
  drawOrderbookHeatmap,
  sampleHeatmapColor,
} from "./orderbook-heatmap";

describe("orderbook-heatmap", () => {
  it("records, coalesces, sorts, and caps L2 snapshot columns", () => {
    const store = new OrderbookHeatmapStore(3);
    expect(
      store.recordSnapshot(
        1000,
        [
          { price: 100, size: 5, side: "bid" },
          { price: 101, size: 12, side: "bid" },
          { price: 103, size: 8, side: "ask" },
          { price: 102, size: 4, side: "ask" },
        ],
        10,
      ),
    ).toBe(true);

    // Within same 10s bucket -> updates in place
    store.recordSnapshot(1004, [{ price: 101, size: 20, side: "bid" }], 10);
    expect(store.getColumns()).toHaveLength(1);
    expect(store.getColumns()[0].bids[0]).toEqual([101, 20]);

    // Advance buckets beyond cap (3)
    store.recordSnapshot(1010, [{ price: 101, size: 10, side: "bid" }], 10);
    store.recordSnapshot(1020, [{ price: 101, size: 15, side: "bid" }], 10);
    store.recordSnapshot(1030, [{ price: 101, size: 25, side: "bid" }], 10);

    expect(store.getColumns().map((c) => c.timeSec)).toEqual([1010, 1020, 1030]);
  });

  it("samples distinct RGBA colors across palettes and bid/ask split mode", () => {
    const thermal = sampleHeatmapColor("thermal", 0.8, "bid", 0.7);
    const inferno = sampleHeatmapColor("inferno", 0.8, "ask", 0.7);
    const mono = sampleHeatmapColor("monochrome", 0.5, "bid", 0.8);
    expect(thermal).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
    expect(inferno).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
    expect(mono).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);

    const bidSplit = sampleHeatmapColor("cyan_amber", 0.75, "bid", 0.8);
    const askSplit = sampleHeatmapColor("cyan_amber", 0.75, "ask", 0.8);
    expect(bidSplit).not.toBe(askSplit);
  });

  it("renders liquidity bands and right-edge depth bars respecting whale cutoff", () => {
    const store = new OrderbookHeatmapStore(10);
    store.recordSnapshot(
      1700000000,
      [
        { price: 100, size: 100, side: "bid" }, // large whale wall
        { price: 99, size: 2, side: "bid" },    // below 50% cutoff
        { price: 101, size: 80, side: "ask" },  // large ask wall
      ],
      1,
    );

    const fillRect = vi.fn();
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      fillStyle: "",
      fillRect,
    } as unknown as CanvasRenderingContext2D;

    drawOrderbookHeatmap(
      ctx,
      800,
      400,
      store,
      {
        barSpacing: 12,
        visibleTimeRange: null,
        timeToX: () => 500,
        priceToY: (p) => 400 - (p - 95) * 20,
      },
      { ...DEFAULT_HEATMAP_SETTINGS, minSizeCutoffPct: 50, showCurrentDepthBars: true },
      0.5,
      60,
    );

    // 2 heatmap wall bands (100 & 101) + 2 right-edge depth bars = 4 fillRect calls (99 filtered out)
    expect(fillRect).toHaveBeenCalledTimes(4);
  });
});
