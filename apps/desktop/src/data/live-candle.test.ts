import { describe, expect, it } from "vitest";
import { applyLiveTickToFormingCandle, type FormingCandle } from "./live-candle";

describe("applyLiveTickToFormingCandle", () => {
  it("updates close, high, low, and buy/sell volume on every incoming tick in the same bucket", () => {
    const t0 = 1_732_500_000; // aligned to 1m
    let bar: FormingCandle | null = {
      time: t0,
      open: 95_000.0,
      high: 95_010.0,
      low: 94_995.0,
      close: 95_005.0,
      volume: 10,
      buyVolume: 6,
      sellVolume: 4,
    };

    // High-precision buy tick breaks high
    bar = applyLiveTickToFormingCandle(
      bar,
      { price: 95_012.37, qty: 1.5, side: 1, tsSec: t0 + 12 },
      "1m",
      t0 + 12,
    );
    expect(bar).toEqual({
      time: t0,
      open: 95_000.0,
      high: 95_012.37,
      low: 94_995.0,
      close: 95_012.37,
      volume: 11.5,
      buyVolume: 7.5,
      sellVolume: 4,
    });

    // Sell tick breaks low
    bar = applyLiveTickToFormingCandle(
      bar,
      { price: 94_990.125, qty: 2.25, side: 2, tsSec: t0 + 45 },
      "1m",
      t0 + 45,
    );
    expect(bar).toEqual({
      time: t0,
      open: 95_000.0,
      high: 95_012.37,
      low: 94_990.125,
      close: 94_990.125,
      volume: 13.75,
      buyVolume: 7.5,
      sellVolume: 6.25,
    });
  });

  it("rolls over cleanly into a new bucket when timeframe boundary is crossed", () => {
    const t0 = 1_732_500_000; // 15m aligned? Let's use 1_732_500_000 - (1_732_500_000 % 900)
    const bucket0 = Math.floor(t0 / 900) * 900;
    const initial: FormingCandle = {
      time: bucket0,
      open: 3_400,
      high: 3_420,
      low: 3_395,
      close: 3_415,
      volume: 50,
      buyVolume: 30,
      sellVolume: 20,
    };

    const next = applyLiveTickToFormingCandle(
      initial,
      { price: 3_418.25, qty: 3.5, side: 1, tsSec: bucket0 + 905 },
      "15m",
      bucket0 + 905,
    );
    expect(next).toEqual({
      time: bucket0 + 900,
      open: 3_418.25,
      high: 3_418.25,
      low: 3_418.25,
      close: 3_418.25,
      volume: 3.5,
      buyVolume: 3.5,
      sellVolume: 0,
    });
  });

  it("falls back to nowSec when exchange tick timestamp is missing or zero (e.g. Vest tickers)", () => {
    const nowSec = 1_732_500_120;
    const initial: FormingCandle = {
      time: nowSec,
      open: 230.5,
      high: 230.5,
      low: 230.5,
      close: 230.5,
      volume: 0,
      buyVolume: 0,
      sellVolume: 0,
    };

    const updated = applyLiveTickToFormingCandle(
      initial,
      { price: 231.14, qty: 0, side: 0, tsSec: 0 },
      "1m",
      nowSec + 15,
    );
    expect(updated).toMatchObject({
      time: nowSec,
      open: 230.5,
      high: 231.14,
      low: 230.5,
      close: 231.14,
      volume: 0,
    });
  });

  it("ignores stale ticks older than the active forming candle bucket", () => {
    const t0 = 1_732_500_060;
    const initial: FormingCandle = {
      time: t0,
      open: 185,
      high: 186,
      low: 184,
      close: 185.5,
      volume: 10,
      buyVolume: 5,
      sellVolume: 5,
    };

    const unchanged = applyLiveTickToFormingCandle(
      initial,
      { price: 180, qty: 4, side: 2, tsSec: t0 - 120 },
      "1m",
      t0 + 5,
    );
    expect(unchanged).toBe(initial);
  });
});
