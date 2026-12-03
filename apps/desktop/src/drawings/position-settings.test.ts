import { expect, it, vi } from "vitest";
import {
  computePositionStatLines,
  computeTradingViewPositionSummary,
  DEFAULT_POSITION_SETTINGS,
  estimatePositionQuantity,
  positionDecimalE9,
  positionDistances,
  resolvePositionStatsFields,
} from "./position-settings";
import { drawVectorDrawing } from "./render-drawings";
import {
  createDefaultPositionAnchors,
  DEFAULT_POSITION_SPAN_BARS,
  DEFAULT_POSITION_STOP_VISIBLE_PCT,
} from "./drawing-engine";

it("sizes linear positions using the lower of the risk and buying-power limits", () => {
  const amount = positionDecimalE9;
  const settings = {
    ...DEFAULT_POSITION_SETTINGS,
    lotSize: "2",
    accountSize: "1000",
    leverage: "2",
    risk: "2",
    riskUnit: "%" as const,
    quantityPrecision: 2,
  };
  expect(estimatePositionQuantity(amount("100"), amount("5"), settings)).toBe("2.00");
  expect(
    estimatePositionQuantity(amount("100"), amount("5"), {
      ...settings,
      risk: "500",
      riskUnit: "USD",
    }),
  ).toBe("10.00");
  expect(positionDistances(1000n, 850n, { ...settings, stopTicks: "47" })).toEqual({
    targetTicks: 150n,
    stopTicks: 47n,
  });
});

it("resolves legacy and multi-select stats fields and formats fixed-point position metrics", () => {
  expect(resolvePositionStatsFields(DEFAULT_POSITION_SETTINGS)).toEqual([
    "tpTickOffset",
    "riskRewardRatio",
    "slTickOffset",
  ]);
  expect(resolvePositionStatsFields({ stats: "none" })).toEqual([]);
  expect(
    resolvePositionStatsFields({
      statsFields: ["slPl", "tpPriceOffset", "qty", "openClosedPl"],
    }),
  ).toEqual(["tpPriceOffset", "openClosedPl", "qty", "slPl"]);

  const metrics = computePositionStatLines({
    isShort: false,
    entryTick: 1000n,
    targetTicks: 200n,
    stopTicks: 100n,
    tickSizeE9: 1_000_000_000n,
    digits: 2,
    currentPriceE9: 1050_000_000_000n,
    settings: {
      ...DEFAULT_POSITION_SETTINGS,
      accountSize: "10000",
      lotSize: "1",
      risk: "1000",
      riskUnit: "USD",
      leverage: "20",
      quantityPrecision: 1,
      statsFields: [
        "tpPriceOffset",
        "tpPercentOffset",
        "tpTickOffset",
        "tpAmount",
        "tpPl",
        "openClosedPl",
        "qty",
        "riskRewardRatio",
        "slPriceOffset",
        "slPercentOffset",
        "slTickOffset",
        "slAmount",
        "slPl",
      ],
    },
  });

  expect(metrics.tp).toEqual(["+200.00", "+20.00%", "+200t", "+$2000.00", "Acct $12000.00"]);
  expect(metrics.center).toEqual(["P&L +$500.00", "Qty 10.0", "R:R 2.00"]);
  expect(metrics.sl).toEqual(["-100.00", "-10.00%", "-100t", "-$1000.00", "Acct $9000.00"]);
});

it("computes TradingView Long/Short position summaries and click-to-place default anchors", () => {
  const longSummary = computeTradingViewPositionSummary({
    isShort: false,
    entryTick: 1000n,
    targetTicks: 250n,
    stopTicks: 100n,
    tickSizeE9: 1_000_000_000n,
    digits: 2,
  });
  expect(longSummary.entryPrice).toBe("1000.00");
  expect(longSummary.targetPrice).toBe("1250.00");
  expect(longSummary.stopPrice).toBe("900.00");
  expect(longSummary.riskRewardRatio).toBe("2.50");
  expect(longSummary.targetBadge).toBe("Target: 1250.00 (+250.00 / +25.00%)");
  expect(longSummary.entryBadge).toBe("Long · Entry: 1000.00 · R:R 2.50");
  expect(longSummary.stopBadge).toBe("Stop: 900.00 (-100.00 / -10.00%)");

  const shortSummary = computeTradingViewPositionSummary({
    isShort: true,
    entryTick: 1000n,
    targetTicks: 200n,
    stopTicks: 100n,
    tickSizeE9: 1_000_000_000n,
    digits: 2,
  });
  expect(shortSummary.targetPrice).toBe("800.00");
  expect(shortSummary.stopPrice).toBe("1100.00");
  expect(shortSummary.entryBadge).toBe("Short · Entry: 1000.00 · R:R 2.00");

  const longPlacement = createDefaultPositionAnchors(
    "long_position",
    { timeSec: 1_700_000_000, priceTick: 10_000n },
    60,
    2,
  );
  expect(longPlacement.anchors[1].priceTick).toBeGreaterThan(longPlacement.anchors[0].priceTick);
  expect(longPlacement.rrRatio).toBe(2);

  const shortPlacement = createDefaultPositionAnchors(
    "short_position",
    { timeSec: 1_700_000_000, priceTick: 10_000n },
    60,
    2,
  );
  expect(shortPlacement.anchors[1].priceTick).toBeLessThan(shortPlacement.anchors[0].priceTick);
  expect(shortPlacement.rrRatio).toBe(2);
});

it("uses compact TradingView-like default width and visible-range-proportional height for Long/Short positions", () => {
  // Horizontal width: compact 12-16 bars (default 14 bars) in the active timeframe
  expect(DEFAULT_POSITION_SPAN_BARS).toBeGreaterThanOrEqual(12);
  expect(DEFAULT_POSITION_SPAN_BARS).toBeLessThanOrEqual(16);

  const entry = { timeSec: 1_700_000_000, priceTick: 95_000_00n }; // e.g. BTC $95,000.00 in $0.01 ticks
  const visiblePriceSpanTicks = 20_000n; // $200.00 visible chart range on a 5m chart

  const long5m = createDefaultPositionAnchors("long_position", entry, 300, 2, {
    visiblePriceSpanTicks,
  });
  expect(long5m.anchors[1].timeSec - long5m.anchors[0].timeSec).toBe(
    DEFAULT_POSITION_SPAN_BARS * 300,
  );
  // Stop ~6% of visible price span (1,200 ticks = $12), Target ~12% (2,400 ticks = $24) -> 2:1 R:R
  const expectedStop = (visiblePriceSpanTicks * BigInt(DEFAULT_POSITION_STOP_VISIBLE_PCT)) / 100n;
  expect(long5m.stopTicks).toBe(expectedStop);
  expect(long5m.anchors[1].priceTick - entry.priceTick).toBe(expectedStop * 2n);
  expect(long5m.rrRatio).toBe(2);
  // Total box height is 18% of visible price span (compact, fits comfortably on screen)
  const totalBoxTicks = long5m.stopTicks + (long5m.anchors[1].priceTick - entry.priceTick);
  expect(Number(totalBoxTicks) / Number(visiblePriceSpanTicks)).toBeCloseTo(0.18, 2);

  const short1h = createDefaultPositionAnchors("short_position", entry, 3600, 2, {
    visiblePriceSpanTicks,
  });
  expect(short1h.anchors[1].timeSec - short1h.anchors[0].timeSec).toBe(
    DEFAULT_POSITION_SPAN_BARS * 3600,
  );
  expect(short1h.stopTicks).toBe(expectedStop);
  expect(entry.priceTick - short1h.anchors[1].priceTick).toBe(expectedStop * 2n);

  // Fallback without visiblePriceSpanTicks stays compact (~0.25% stop, ~0.50% target)
  const fallback = createDefaultPositionAnchors("long_position", entry, 60, 2);
  expect(fallback.stopTicks).toBe((entry.priceTick * 25n) / 10_000n);
  expect(fallback.anchors[1].timeSec - fallback.anchors[0].timeSec).toBe(
    DEFAULT_POSITION_SPAN_BARS * 60,
  );
});

it("hides position stats when unselected by default and respects statsFields when selected", () => {
  expect(DEFAULT_POSITION_SETTINGS.alwaysShowStats).toBe(false);
  expect(DEFAULT_POSITION_SETTINGS.priceLabels).toBe(false);

  const makeMockCtx = () => {
    const texts: string[] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
      fillText: vi.fn((text: string) => {
        texts.push(text);
      }),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "middle",
    } as unknown as CanvasRenderingContext2D;
    return { ctx, texts };
  };

  const bridge = {
    timeToX: (time: number) => (time === 1000 ? 100 : 300),
    priceToY: (price: number) => 500 - price,
    barSpacing: 8,
    visibleTimeRange: { from: 0, to: 10_000 },
  };
  const anchors = [
    { timeSec: 1000, priceTick: 100n },
    { timeSec: 2000, priceTick: 120n },
  ];

  // Unselected with defaults -> zero text labels drawn
  const unselected = makeMockCtx();
  drawVectorDrawing(unselected.ctx, 800, 600, "long_position", anchors, "#089981", 1, bridge, [], [], undefined, false, { rrRatio: 2 }, false);
  expect(unselected.texts).toEqual([]);

  // Selected with ONLY riskRewardRatio -> only "R:R 2.00" is drawn (no Target/Stop banners)
  const ratioOnly = makeMockCtx();
  drawVectorDrawing(
    ratioOnly.ctx,
    800,
    600,
    "long_position",
    anchors,
    "#089981",
    1,
    bridge,
    [],
    [],
    undefined,
    false,
    { rrRatio: 2, position: { ...DEFAULT_POSITION_SETTINGS, statsFields: ["riskRewardRatio"] } },
    true,
  );
  expect(ratioOnly.texts).toEqual(["R:R 2.00"]);

  // Non-compact ratio-only -> "Risk/Reward 2.00"
  const nonCompact = makeMockCtx();
  drawVectorDrawing(
    nonCompact.ctx,
    800,
    600,
    "long_position",
    anchors,
    "#089981",
    1,
    bridge,
    [],
    [],
    undefined,
    false,
    { rrRatio: 2, position: { ...DEFAULT_POSITION_SETTINGS, compact: false, statsFields: ["riskRewardRatio"] } },
    true,
  );
  expect(nonCompact.texts).toEqual(["Risk/Reward 2.00"]);

  // Unselected with alwaysShowStats: true -> shows configured stats
  const alwaysOn = makeMockCtx();
  drawVectorDrawing(
    alwaysOn.ctx,
    800,
    600,
    "long_position",
    anchors,
    "#089981",
    1,
    bridge,
    [],
    [],
    undefined,
    false,
    { rrRatio: 2, position: { ...DEFAULT_POSITION_SETTINGS, alwaysShowStats: true, statsFields: ["riskRewardRatio"] } },
    false,
  );
  expect(alwaysOn.texts).toEqual(["R:R 2.00"]);
});
