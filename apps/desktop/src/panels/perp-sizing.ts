export type OrderSizingMode = "contracts" | "perp";
export type PerpSizeUnit = "usd" | "margin" | "base";
export type PerpMarginMode = "cross" | "isolated";

export interface PerpSizingInput {
  side: "buy" | "sell";
  price: number;
  amount: number;
  sizeUnit: PerpSizeUnit;
  leverage: number;
  availableMargin: number;
  maintenanceMarginRate?: number; // default 0.005 (0.5%)
  feeBps?: number; // default 4 bps (0.04%)
}

export interface PerpSizingResult {
  baseQty: number;
  notionalUsd: number;
  requiredMarginUsd: number;
  estLiquidationPrice: number | null;
  estFeeUsd: number;
  marginUtilizationPct: number;
}

export function computePerpSizing(input: PerpSizingInput): PerpSizingResult {
  const price = Number.isFinite(input.price) && input.price > 0 ? input.price : 0;
  const amount = Number.isFinite(input.amount) && input.amount > 0 ? input.amount : 0;
  const leverage = Math.max(1, Math.min(100, Number.isFinite(input.leverage) ? input.leverage : 1));
  const mmr = input.maintenanceMarginRate ?? 0.005;
  const feeBps = input.feeBps ?? 4;

  let notionalUsd = 0;
  let baseQty = 0;
  let requiredMarginUsd = 0;

  if (price > 0 && amount > 0) {
    if (input.sizeUnit === "usd") {
      notionalUsd = amount;
      baseQty = notionalUsd / price;
      requiredMarginUsd = notionalUsd / leverage;
    } else if (input.sizeUnit === "margin") {
      requiredMarginUsd = amount;
      notionalUsd = requiredMarginUsd * leverage;
      baseQty = notionalUsd / price;
    } else {
      baseQty = amount;
      notionalUsd = baseQty * price;
      requiredMarginUsd = notionalUsd / leverage;
    }
  }

  let estLiquidationPrice: number | null = null;
  if (price > 0 && baseQty > 0) {
    const buffer = 1 / leverage - mmr;
    if (input.side === "buy") {
      estLiquidationPrice = Math.max(0, price * (1 - Math.max(0, buffer)));
    } else {
      estLiquidationPrice = price * (1 + Math.max(0, buffer));
    }
  }

  const estFeeUsd = (notionalUsd * feeBps) / 10_000;
  const marginUtilizationPct =
    input.availableMargin > 0 ? (requiredMarginUsd / input.availableMargin) * 100 : 0;

  return {
    baseQty,
    notionalUsd,
    requiredMarginUsd,
    estLiquidationPrice,
    estFeeUsd,
    marginUtilizationPct,
  };
}

/**
 * Converts a margin allocation percentage (e.g. 25%) into the active sizeUnit input value.
 */
export function perpAmountFromMarginPercent(params: {
  percent: number;
  availableMargin: number;
  leverage: number;
  price: number;
  sizeUnit: PerpSizeUnit;
}): number {
  const pct = Math.max(0, Math.min(100, params.percent)) / 100;
  const margin = params.availableMargin * pct;
  const leverage = Math.max(1, params.leverage);
  const notional = margin * leverage;
  if (params.sizeUnit === "margin") return margin;
  if (params.sizeUnit === "usd") return notional;
  return params.price > 0 ? notional / params.price : 0;
}
