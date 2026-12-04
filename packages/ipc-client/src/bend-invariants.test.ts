import { describe, expect, it } from "vitest";
// @ts-expect-error Compiled Bend 2.0 ES module (generated via `pnpm bend:build`)
import BendCore from "../../../bend/dist/allegedly_core.mjs";

type BendCandle = {
  $: "Bar";
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type BendList<T> = { $: "Nil" } | { $: "Con"; head: T; tail: BendList<T> };

function toBendList<T>(items: readonly T[]): BendList<T> {
  let list: BendList<T> = { $: "Nil" };
  for (let i = items.length - 1; i >= 0; i--) {
    list = { $: "Con", head: items[i], tail: list };
  }
  return list;
}

describe("Bend 2.0 formally verified financial core (bend/allegedly_core.bend)", () => {
  it("merges sequential candles while conserving open, close, high, low, and exact integer volume", () => {
    const a: BendCandle = { $: "Bar", open: 100, high: 108, low: 98, close: 105, volume: 40 };
    const b: BendCandle = { $: "Bar", open: 105, high: 112, low: 102, close: 110, volume: 60 };
    const merged = BendCore.merge_candle(a, b) as BendCandle;
    expect(BendCore.candle_open(merged)).toBe(100);
    expect(BendCore.candle_close(merged)).toBe(110);
    expect(merged.high).toBe(112);
    expect(merged.low).toBe(98);
    expect(BendCore.candle_volume(merged)).toBe(100);
    expect(BendCore.main()).toBe(100);
  });

  it("conserves total volume across concatenated candle lists", () => {
    const xs = toBendList<BendCandle>([
      { $: "Bar", open: 50, high: 55, low: 48, close: 52, volume: 12 },
      { $: "Bar", open: 52, high: 58, low: 51, close: 57, volume: 18 },
    ]);
    const ys = toBendList<BendCandle>([
      { $: "Bar", open: 57, high: 60, low: 55, close: 59, volume: 25 },
    ]);
    const combined = BendCore.candle_concat(xs, ys);
    expect(BendCore.total_volume(combined)).toBe(
      BendCore.total_volume(xs) + BendCore.total_volume(ys),
    );
    expect(BendCore.total_volume(combined)).toBe(55);
  });

  it("enforces Vest <-> Coinbase stitch boundary disjointness (never overwrites boundary bar)", () => {
    expect(BendCore.stitch_keep_fallback(99, 100)).toBe(true);
    expect(BendCore.stitch_keep_fallback(100, 100)).toBe(false);
    expect(BendCore.stitch_keep_fallback(101, 100)).toBe(false);
  });

  it("verifies Footprint Pro diagonal imbalance, stacked zone, unfinished auction, and sweep merge rules", () => {
    expect(BendCore.imbalance_qualifies(15, 5, 3)).toBe(true);
    expect(BendCore.imbalance_qualifies(14, 5, 3)).toBe(false);
    expect(BendCore.imbalance_qualifies(0, 0, 3)).toBe(false);

    expect(BendCore.stacked_imbalance_qualifies(3, 3)).toBe(true);
    expect(BendCore.stacked_imbalance_qualifies(2, 3)).toBe(false);

    expect(BendCore.unfinished_auction_at_extreme(4, 2)).toBe(true);
    expect(BendCore.unfinished_auction_at_extreme(4, 0)).toBe(false);
    expect(BendCore.unfinished_auction_at_extreme(0, 2)).toBe(false);

    expect(BendCore.sweep_within_window(1000, 1150, 150)).toBe(true);
    expect(BendCore.sweep_within_window(1000, 1151, 150)).toBe(false);
    expect(BendCore.sweep_within_window(1000, 999, 150)).toBe(false);
  });
});
