import { describe, expect, it } from "vitest";
import { computePerpSizing, perpAmountFromMarginPercent } from "./perp-sizing";

describe("Perp Sizing Math", () => {
  it("computes base qty, required margin, fee, and liquidation price in USD notional mode", () => {
    const res = computePerpSizing({
      side: "buy",
      price: 100_000,
      amount: 10_000, // $10,000 notional
      sizeUnit: "usd",
      leverage: 10,
      availableMargin: 50_000,
      maintenanceMarginRate: 0.005,
      feeBps: 4,
    });
    expect(res.baseQty).toBeCloseTo(0.1, 6);
    expect(res.notionalUsd).toBeCloseTo(10_000, 6);
    expect(res.requiredMarginUsd).toBeCloseTo(1_000, 6);
    // 100,000 * (1 - (0.10 - 0.005)) = 90,500
    expect(res.estLiquidationPrice).toBeCloseTo(90_500, 2);
    expect(res.estFeeUsd).toBeCloseTo(4, 6);
    expect(res.marginUtilizationPct).toBeCloseTo(2, 6);
  });

  it("computes notional and base qty from margin collateral mode", () => {
    const res = computePerpSizing({
      side: "sell",
      price: 50_000,
      amount: 500, // $500 margin
      sizeUnit: "margin",
      leverage: 20,
      availableMargin: 10_000,
      maintenanceMarginRate: 0.005,
    });
    expect(res.requiredMarginUsd).toBeCloseTo(500, 6);
    expect(res.notionalUsd).toBeCloseTo(10_000, 6);
    expect(res.baseQty).toBeCloseTo(0.2, 6);
    // Short liq: 50,000 * (1 + (0.05 - 0.005)) = 52,250
    expect(res.estLiquidationPrice).toBeCloseTo(52_250, 2);
  });

  it("converts margin allocation percentages cleanly for all 3 perp size units", () => {
    expect(
      perpAmountFromMarginPercent({
        percent: 25,
        availableMargin: 10_000,
        leverage: 10,
        price: 50_000,
        sizeUnit: "margin",
      }),
    ).toBeCloseTo(2_500, 6);

    expect(
      perpAmountFromMarginPercent({
        percent: 25,
        availableMargin: 10_000,
        leverage: 10,
        price: 50_000,
        sizeUnit: "usd",
      }),
    ).toBeCloseTo(25_000, 6);

    expect(
      perpAmountFromMarginPercent({
        percent: 25,
        availableMargin: 10_000,
        leverage: 10,
        price: 50_000,
        sizeUnit: "base",
      }),
    ).toBeCloseTo(0.5, 6);
  });
});
