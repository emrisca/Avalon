import { describe, expect, it } from "vitest";
import type { PaperAccountSnapshot } from "@allegedly/ipc-client";
import {
  calculateProjectedPnl,
  calculateRiskReward,
  checkBracketHit,
  checkLimitOrderTriggered,
  deriveLiveChartBracketTargets,
  formatSignedPnl,
  orderBracketKey,
  positionBracketKey,
} from "./live-order-brackets";

describe("live-order-brackets", () => {
  it("calculates projected P&L accurately for long and short positions", () => {
    expect(calculateProjectedPnl("buy", 2, 100, 115)).toBe(30);
    expect(calculateProjectedPnl("buy", 2, 100, 92)).toBe(-16);
    expect(calculateProjectedPnl("sell", 2, 100, 88)).toBe(24);
    expect(calculateProjectedPnl("sell", 2, 100, 107)).toBe(-14);
    expect(formatSignedPnl(310.5)).toBe("+$310.50");
    expect(formatSignedPnl(-42.25)).toBe("-$42.25");
  });

  it("detects TP and SL hits for long and short positions", () => {
    expect(checkBracketHit("buy", 110, { takeProfit: 110, stopLoss: 95 })).toBe("tp");
    expect(checkBracketHit("buy", 94.5, { takeProfit: 110, stopLoss: 95 })).toBe("sl");
    expect(checkBracketHit("buy", 102, { takeProfit: 110, stopLoss: 95 })).toBeNull();

    expect(checkBracketHit("sell", 90, { takeProfit: 90, stopLoss: 105 })).toBe("tp");
    expect(checkBracketHit("sell", 105.5, { takeProfit: 90, stopLoss: 105 })).toBe("sl");
    expect(checkBracketHit("sell", 98, { takeProfit: 90, stopLoss: 105 })).toBeNull();
  });

  it("computes risk-reward ratio and evaluates limit order trigger thresholds", () => {
    expect(calculateRiskReward("buy", 100, 120, 90)).toBeCloseTo(2.0);
    expect(calculateRiskReward("sell", 100, 85, 105)).toBeCloseTo(3.0);
    expect(calculateRiskReward("buy", 100, 95, 90)).toBeNull();
    expect(calculateRiskReward("buy", 100, 120, undefined)).toBeNull();

    expect(checkLimitOrderTriggered("buy", 60_000, 59_950)).toBe(true);
    expect(checkLimitOrderTriggered("buy", 60_000, 60_000)).toBe(true);
    expect(checkLimitOrderTriggered("buy", 60_000, 60_050)).toBe(false);

    expect(checkLimitOrderTriggered("sell", 62_000, 62_100)).toBe(true);
    expect(checkLimitOrderTriggered("sell", 62_000, 61_900)).toBe(false);
  });

  it("derives live chart bracket targets for open positions and working orders", () => {
    const account: PaperAccountSnapshot = {
      mode: "PAPER / SIM",
      live_armed: false,
      net_position_e9: {
        BTCUSDT: (500_000_000n).toString(), // +0.5 BTC long
      },
      orders: [
        {
          order_id: "ord-fill-1",
          symbol: "BTCUSDT",
          side: "buy",
          order_type: "market",
          qty_e9: (500_000_000n).toString(),
          limit_price_e9: null,
          fill_price_e9: (60_000n * 1_000_000_000n).toString(),
          status: "filled",
          created_ms: 1,
        },
        {
          order_id: "ord-work-2",
          symbol: "BTCUSDT",
          side: "buy",
          order_type: "limit",
          qty_e9: (250_000_000n).toString(),
          limit_price_e9: (58_500n * 1_000_000_000n).toString(),
          fill_price_e9: null,
          status: "working",
          created_ms: 2,
        },
      ],
    };

    const brackets = {
      [positionBracketKey("BTCUSDT")]: { takeProfit: 63_000, stopLoss: 59_000 },
      [orderBracketKey("ord-work-2")]: { takeProfit: 61_000 },
    };

    const targets = deriveLiveChartBracketTargets(account, "BTCUSDT", brackets, 60_100);
    expect(targets).toHaveLength(2);

    expect(targets[0]).toMatchObject({
      key: "pos:BTCUSDT",
      kind: "position",
      side: "buy",
      qty: 0.5,
      entryPrice: 60_000,
      label: "LONG",
      takeProfit: 63_000,
      stopLoss: 59_000,
    });

    expect(targets[1]).toMatchObject({
      key: "order:ord-work-2",
      kind: "order",
      side: "buy",
      qty: 0.25,
      entryPrice: 58_500,
      label: "BUY LIMIT",
      takeProfit: 61_000,
      stopLoss: undefined,
    });
  });
});
