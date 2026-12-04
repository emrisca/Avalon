import type { PaperAccountSnapshot } from "@allegedly/ipc-client";

export interface OrderBracket {
  takeProfit?: number;
  stopLoss?: number;
}

export interface DraftLimitOrder {
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  price: number;
  takeProfit?: number;
  stopLoss?: number;
}

export type OrderBracketMap = Record<string, OrderBracket>;

export interface LiveChartBracketTarget {
  /** `order:<order_id>` for working orders, `pos:<symbol>` for open net positions */
  key: string;
  kind: "order" | "position";
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  entryPrice: number;
  label: string;
  takeProfit?: number;
  stopLoss?: number;
}

export function positionBracketKey(symbol: string): string {
  return `pos:${symbol}`;
}

export function orderBracketKey(orderId: string): string {
  return `order:${orderId}`;
}

export function calculateProjectedPnl(
  side: "buy" | "sell",
  qty: number,
  entryPrice: number,
  targetPrice: number,
): number {
  if (!Number.isFinite(qty) || !Number.isFinite(entryPrice) || !Number.isFinite(targetPrice)) {
    return 0;
  }
  const delta = side === "buy" ? targetPrice - entryPrice : entryPrice - targetPrice;
  return delta * Math.abs(qty);
}

export function formatSignedPnl(pnl: number): string {
  if (!Number.isFinite(pnl)) return "$0.00";
  const sign = pnl > 0 ? "+" : pnl < 0 ? "-" : "";
  const abs = Math.abs(pnl);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function calculateRiskReward(
  side: "buy" | "sell",
  entryPrice: number,
  takeProfit?: number,
  stopLoss?: number,
): number | null {
  if (
    typeof takeProfit !== "number" ||
    typeof stopLoss !== "number" ||
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(takeProfit) ||
    !Number.isFinite(stopLoss)
  ) {
    return null;
  }
  const reward = side === "buy" ? takeProfit - entryPrice : entryPrice - takeProfit;
  const risk = side === "buy" ? entryPrice - stopLoss : stopLoss - entryPrice;
  if (reward <= 0 || risk <= 0) return null;
  return reward / risk;
}

export function checkLimitOrderTriggered(
  side: "buy" | "sell",
  limitPrice: number,
  currentPrice: number,
): boolean {
  if (!Number.isFinite(limitPrice) || !Number.isFinite(currentPrice) || limitPrice <= 0 || currentPrice <= 0) {
    return false;
  }
  return side === "buy" ? currentPrice <= limitPrice : currentPrice >= limitPrice;
}

export function checkBracketHit(
  side: "buy" | "sell",
  price: number,
  bracket: OrderBracket | undefined,
): "tp" | "sl" | null {
  if (!bracket || !Number.isFinite(price) || price <= 0) return null;
  if (side === "buy") {
    if (typeof bracket.stopLoss === "number" && price <= bracket.stopLoss) return "sl";
    if (typeof bracket.takeProfit === "number" && price >= bracket.takeProfit) return "tp";
  } else {
    if (typeof bracket.stopLoss === "number" && price >= bracket.stopLoss) return "sl";
    if (typeof bracket.takeProfit === "number" && price <= bracket.takeProfit) return "tp";
  }
  return null;
}

export function deriveLiveChartBracketTargets(
  account: PaperAccountSnapshot,
  symbol: string,
  bracketsByKey: OrderBracketMap,
  fallbackPrice?: number,
): LiveChartBracketTarget[] {
  const targets: LiveChartBracketTarget[] = [];

  // 1) Open net position for this symbol
  const rawPos = account.net_position_e9[symbol];
  if (rawPos) {
    try {
      const posE9 = BigInt(rawPos);
      if (posE9 !== 0n) {
        const side: "buy" | "sell" = posE9 > 0n ? "buy" : "sell";
        const qty = Number(posE9 > 0n ? posE9 : -posE9) / 1e9;
        // Derive entry price from the latest filled order for this symbol on the same side
        let entryPrice = fallbackPrice ?? 0;
        for (let i = account.orders.length - 1; i >= 0; i--) {
          const ord = account.orders[i];
          if (ord.symbol !== symbol || ord.status !== "filled") continue;
          const pRaw = ord.fill_price_e9 ?? ord.limit_price_e9;
          if (pRaw) {
            const p = Number(pRaw) / 1e9;
            if (Number.isFinite(p) && p > 0) {
              entryPrice = p;
              break;
            }
          }
        }
        if (Number.isFinite(entryPrice) && entryPrice > 0) {
          const key = positionBracketKey(symbol);
          const br = bracketsByKey[key];
          targets.push({
            key,
            kind: "position",
            symbol,
            side,
            qty,
            entryPrice,
            label: side === "buy" ? "LONG" : "SHORT",
            takeProfit: br?.takeProfit,
            stopLoss: br?.stopLoss,
          });
        }
      }
    } catch {
      // Ignore malformed position string
    }
  }

  // 2) Working / pending limit orders for this symbol
  for (const ord of account.orders) {
    if (ord.symbol !== symbol || !ord.limit_price_e9) continue;
    if (ord.status !== "working") continue;
    const price = Number(ord.limit_price_e9) / 1e9;
    if (!Number.isFinite(price) || price <= 0) continue;
    const qty = Math.abs(Number(ord.qty_e9) / 1e9);
    const side: "buy" | "sell" = ord.side.toLowerCase() === "buy" ? "buy" : "sell";
    const key = orderBracketKey(ord.order_id);
    const br = bracketsByKey[key];
    targets.push({
      key,
      kind: "order",
      symbol,
      side,
      qty: Number.isFinite(qty) && qty > 0 ? qty : 0.5,
      entryPrice: price,
      label: `${side === "buy" ? "BUY" : "SELL"} ${ord.order_type.toUpperCase()}`,
      takeProfit: br?.takeProfit,
      stopLoss: br?.stopLoss,
    });
  }

  return targets;
}
