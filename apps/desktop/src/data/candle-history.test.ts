import { describe, expect, it } from "vitest";
import {
  HISTORY_SCROLL_TRIGGER_BARS,
  computeHistoryTriggerThreshold,
  prependOlderHistoryBars,
  shiftVisibleLogicalRange,
  shouldFetchOlderHistory,
} from "./candle-history";
import { applyLiveTickToFormingCandle, type FormingCandle } from "./live-candle";
import { applyBarHysteresis } from "../render/hysteresis";

interface SimpleBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

interface SimpleVol {
  time: number;
  value: number;
}

function makeBar(time: number, close = 100): SimpleBar {
  return { time, open: close - 1, high: close + 2, low: close - 2, close };
}

describe("candle-history scroll-left lazy loading helpers", () => {
  it("triggers lazy fetch only when logicalRange.from < 50 and guards pass", () => {
    expect(HISTORY_SCROLL_TRIGGER_BARS).toBe(50);

    expect(
      shouldFetchOlderHistory({
        logicalRange: { from: 49.5, to: 180 },
        loading: false,
        exhausted: false,
        activeBarCount: 500,
        maxBars: 25_000,
      }),
    ).toBe(true);

    expect(
      shouldFetchOlderHistory({
        logicalRange: { from: 50, to: 180 },
        loading: false,
        exhausted: false,
        activeBarCount: 500,
        maxBars: 25_000,
      }),
    ).toBe(false);

    expect(
      shouldFetchOlderHistory({
        logicalRange: { from: 10, to: 100 },
        loading: true,
        exhausted: false,
        activeBarCount: 500,
        maxBars: 25_000,
      }),
    ).toBe(false);

    expect(
      shouldFetchOlderHistory({
        logicalRange: { from: 10, to: 100 },
        loading: false,
        exhausted: true,
        activeBarCount: 500,
        maxBars: 25_000,
      }),
    ).toBe(false);
  });

  it("scales zoom-aware lookahead threshold with visible bar count and clamps to bounds", () => {
    expect(computeHistoryTriggerThreshold(null)).toBe(150);
    expect(computeHistoryTriggerThreshold({ from: 100, to: 180 })).toBe(150);
    expect(computeHistoryTriggerThreshold({ from: 100, to: 500 })).toBe(500);
    expect(computeHistoryTriggerThreshold({ from: 0, to: 4000 })).toBe(1500);
  });

  it("prepends strictly older bars in ascending deduplicated order and shifts logical range without jump", () => {
    const existingCandles: SimpleBar[] = [makeBar(1000, 100), makeBar(1060, 101), makeBar(1120, 102)];
    const existingVolumes: SimpleVol[] = [
      { time: 1000, value: 10 },
      { time: 1060, value: 12 },
      { time: 1120, value: 15 },
    ];
    const existingBuy = [6, 7, 9];
    const existingSell = [4, 5, 6];

    // Incoming page is unsorted, contains a duplicate timestamp (880), and overlaps existing (1000, 1060)
    const incomingCandles: SimpleBar[] = [
      makeBar(940, 99),
      makeBar(880, 97),
      makeBar(1000, 999), // must be excluded (>= oldest 1000)
      makeBar(1060, 999), // must be excluded
      makeBar(880, 98), // duplicate, latest wins
      makeBar(820, 96),
    ];
    const incomingVolumes: SimpleVol[] = [
      { time: 940, value: 9 },
      { time: 880, value: 7 },
      { time: 1000, value: 999 },
      { time: 1060, value: 999 },
      { time: 880, value: 8 },
      { time: 820, value: 6 },
    ];
    const incomingBuy = [5, 3, 0, 0, 4, 3];
    const incomingSell = [4, 4, 0, 0, 4, 3];

    const merged = prependOlderHistoryBars({
      existingCandles,
      existingVolumes,
      existingBuyVolumes: existingBuy,
      existingSellVolumes: existingSell,
      incomingCandles,
      incomingVolumes,
      incomingBuyVolumes: incomingBuy,
      incomingSellVolumes: incomingSell,
    });

    expect(merged.exhausted).toBe(false);
    expect(merged.addedCount).toBe(3);
    expect(merged.candles.map((c) => c.time)).toEqual([820, 880, 940, 1000, 1060, 1120]);
    expect(merged.candles[1].close).toBe(98);
    expect(merged.candles[3].close).toBe(100); // existing bar untouched
    expect(merged.volumes.map((v) => v.value)).toEqual([6, 8, 9, 10, 12, 15]);
    expect(merged.buyVolumes).toEqual([3, 4, 5, 6, 7, 9]);
    expect(merged.sellVolumes).toEqual([3, 4, 4, 4, 5, 6]);

    // Viewport shift preserves exact visible candles
    const prevRange = { from: 12.5, to: 112.5 };
    const shifted = shiftVisibleLogicalRange(prevRange, merged.addedCount);
    expect(shifted).toEqual({ from: 15.5, to: 115.5 });
  });

  it("marks history as exhausted when incoming page is empty or has no bars older than oldest existing", () => {
    const existingCandles = [makeBar(1000, 100), makeBar(1060, 101)];
    const existingVolumes = [
      { time: 1000, value: 10 },
      { time: 1060, value: 11 },
    ];

    const emptyRes = prependOlderHistoryBars({
      existingCandles,
      existingVolumes,
      existingBuyVolumes: [5, 6],
      existingSellVolumes: [5, 5],
      incomingCandles: [],
      incomingVolumes: [],
      incomingBuyVolumes: [],
      incomingSellVolumes: [],
    });
    expect(emptyRes.addedCount).toBe(0);
    expect(emptyRes.exhausted).toBe(true);

    const noOlderRes = prependOlderHistoryBars({
      existingCandles,
      existingVolumes,
      existingBuyVolumes: [5, 6],
      existingSellVolumes: [5, 5],
      incomingCandles: [makeBar(1000, 100), makeBar(1060, 101)],
      incomingVolumes: existingVolumes,
      incomingBuyVolumes: [5, 6],
      incomingSellVolumes: [5, 5],
    });
    expect(noOlderRes.addedCount).toBe(0);
    expect(noOlderRes.exhausted).toBe(true);
  });

  it("preserves active live forming candle updates seamlessly after older bars are prepended", () => {
    const t0 = 1_732_500_000; // aligned to 1m
    let activeCandles: SimpleBar[] = [
      makeBar(t0 - 120, 95_000),
      makeBar(t0 - 60, 95_010),
      { time: t0, open: 95_010, high: 95_020, low: 95_005, close: 95_015 },
    ];
    let activeVolumes: SimpleVol[] = [
      { time: t0 - 120, value: 10 },
      { time: t0 - 60, value: 12 },
      { time: t0, value: 4 },
    ];
    let activeBuy = [5, 7, 2.5];
    let activeSell = [5, 5, 1.5];

    // Live forming candle receives a tick before scroll-left prepend
    let liveForming: FormingCandle | null = {
      ...activeCandles[activeCandles.length - 1],
      volume: 4,
      buyVolume: 2.5,
      sellVolume: 1.5,
    };
    liveForming = applyLiveTickToFormingCandle(
      liveForming,
      { price: 95_035.5, qty: 1.25, side: 1, tsSec: t0 + 18 },
      "1m",
      t0 + 18,
    );
    expect(liveForming).not.toBeNull();
    activeCandles = applyBarHysteresis(
      activeCandles,
      {
        time: liveForming!.time,
        open: liveForming!.open,
        high: liveForming!.high,
        low: liveForming!.low,
        close: liveForming!.close,
      },
      true,
    ).bars;
    activeVolumes[activeVolumes.length - 1] = { time: liveForming!.time, value: liveForming!.volume };
    activeBuy[activeBuy.length - 1] = liveForming!.buyVolume;
    activeSell[activeSell.length - 1] = liveForming!.sellVolume;

    // Now prepend 2 older bars via scroll-left lazy loading
    const prepended = prependOlderHistoryBars({
      existingCandles: activeCandles,
      existingVolumes: activeVolumes,
      existingBuyVolumes: activeBuy,
      existingSellVolumes: activeSell,
      incomingCandles: [makeBar(t0 - 240, 94_980), makeBar(t0 - 180, 94_990)],
      incomingVolumes: [
        { time: t0 - 240, value: 8 },
        { time: t0 - 180, value: 9 },
      ],
      incomingBuyVolumes: [4, 5],
      incomingSellVolumes: [4, 4],
    });
    expect(prepended.addedCount).toBe(2);
    activeCandles = prepended.candles;
    activeVolumes = prepended.volumes;

    // Active forming candle at the tail must be completely intact
    expect(activeCandles[activeCandles.length - 1]).toEqual({
      time: t0,
      open: 95_010,
      high: 95_035.5,
      low: 95_005,
      close: 95_035.5,
    });

    // Subsequent live tick continues updating the same forming candle and rolls over cleanly
    liveForming = applyLiveTickToFormingCandle(
      liveForming,
      { price: 94_998.25, qty: 2.0, side: 2, tsSec: t0 + 42 },
      "1m",
      t0 + 42,
    );
    activeCandles = applyBarHysteresis(
      activeCandles,
      {
        time: liveForming!.time,
        open: liveForming!.open,
        high: liveForming!.high,
        low: liveForming!.low,
        close: liveForming!.close,
      },
      true,
    ).bars;

    expect(activeCandles).toHaveLength(5);
    expect(activeCandles[activeCandles.length - 1]).toEqual({
      time: t0,
      open: 95_010,
      high: 95_035.5,
      low: 94_998.25,
      close: 94_998.25,
    });
  });
});
