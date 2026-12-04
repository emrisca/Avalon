import { describe, expect, it } from "vitest";
import {
  makeCandleCacheKey,
  mergeCachedAndFreshBars,
  readCachedCandleHistory,
  writeCachedCandleHistory,
  type CachedCandleBar,
} from "./candle-history-cache";

function bar(time: number, close: number, volume = 10): CachedCandleBar {
  return { time, open: close - 1, high: close + 1, low: close - 2, close, volume };
}

describe("candle-history-cache", () => {
  it("builds deterministic composite cache keys", () => {
    expect(makeCandleCacheKey("coinbase_ws", "BTCUSDT", "15m")).toBe(
      "coinbase_ws:BTCUSDT:15m",
    );
  });

  it("merges older cached bars with fresh bars, letting fresh bars override collisions", () => {
    const cached = [bar(100, 10), bar(200, 20), bar(300, 30)];
    const fresh = [bar(300, 35, 99), bar(400, 40)];

    const merged = mergeCachedAndFreshBars(cached, fresh);
    expect(merged.map((b) => b.time)).toEqual([100, 200, 300, 400]);
    expect(merged[2].close).toBe(35);
    expect(merged[2].volume).toBe(99);
  });

  it("caps merged bars to the newest maxBars entries", () => {
    const cached = [bar(100, 1), bar(200, 2), bar(300, 3)];
    const fresh = [bar(400, 4), bar(500, 5)];

    const merged = mergeCachedAndFreshBars(cached, fresh, 3);
    expect(merged.map((b) => b.time)).toEqual([300, 400, 500]);
  });

  it("gracefully no-ops read/write when IndexedDB is unavailable", async () => {
    await expect(
      writeCachedCandleHistory("coinbase_ws", "BTCUSDT", "15m", [bar(100, 10)]),
    ).resolves.toBeUndefined();
    await expect(
      readCachedCandleHistory("coinbase_ws", "BTCUSDT", "15m"),
    ).resolves.toEqual([]);
  });
});
