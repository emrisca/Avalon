import {
  alignTimeSecToTimeframe,
  BIT_BUY_IMBAL,
  BIT_POC,
  BIT_SELL_IMBAL,
  unpackTradeFlags,
  type FootprintCell,
  type LiveTradeRecord,
} from "@avalon/ipc-client";

const MAX_BARS = 256;
const MAX_LEVELS_PER_BAR = 2048;

export interface FootprintBarData {
  time: number;
  cells: Map<bigint, FootprintCell>;
  poc: FootprintCell;
  buyVolE9: bigint;
  sellVolE9: bigint;
  deltaE9: bigint;
  maxDeltaE9: bigint;
  minDeltaE9: bigint;
  highTick: bigint;
  lowTick: bigint;
}

export interface FootprintCandleSeed {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVolume?: number;
  sellVolume?: number;
}

export class TradeFootprints {
  private readonly bars = new Map<number, FootprintBarData>();
  private readonly realTickTimes = new Set<number>();
  private revision = 0;
  private sortedCache: FootprintBarData[] | null = null;

  constructor(private readonly tickSizeE9: bigint, private readonly timeframe: string) {}

  getRevision(): number {
    return this.revision;
  }

  clear(): void {
    this.bars.clear();
    this.realTickTimes.clear();
    this.revision++;
    this.sortedCache = null;
  }

  /**
   * Seed historical footprint clusters from OHLCV candles for bars that do not yet
   * have real tick-level prints (e.g. Vest Markets 1m where `/v2/trades` is sparse
   * or older than the visible window). Real incoming live ticks always replace
   * seeded data for their bar automatically.
   */
  seedFromCandles(candles: readonly FootprintCandleSeed[]): void {
    if (this.tickSizeE9 <= 0n || candles.length === 0) return;
    const tickFloat = Number(this.tickSizeE9) / 1e9;
    if (!Number.isFinite(tickFloat) || tickFloat <= 0) return;

    const start = Math.max(0, candles.length - MAX_BARS);
    let changed = false;

    for (let i = start; i < candles.length; i++) {
      const c = candles[i];
      if (!c || !Number.isFinite(c.high) || !Number.isFinite(c.low) || c.high <= 0 || c.low <= 0) continue;
      const time = alignTimeSecToTimeframe(c.time, this.timeframe);
      // Never overwrite bars that already have real live tick prints
      if (this.realTickTimes.has(time)) continue;
      const isLast = i === candles.length - 1;
      // Skip already-seeded completed historical bars
      if (!isLast && this.bars.has(time)) continue;

      const totalVol = Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 0;
      if (totalVol <= 0) continue;

      const isUp = c.close >= c.open;
      const range = Math.max(tickFloat, c.high - c.low);
      const bodyLo = Math.min(c.open, c.close);
      const bodyHi = Math.max(c.open, c.close);

      // Estimate buy/sell split from candle direction & close location if not provided
      const closePos = Math.max(0, Math.min(1, (c.close - c.low) / range));
      const defaultBuyRatio = Math.max(0.18, Math.min(0.82, 0.32 + closePos * 0.36 + (isUp ? 0.06 : -0.06)));
      const buyTotal =
        typeof c.buyVolume === "number" && Number.isFinite(c.buyVolume) && c.buyVolume >= 0
          ? c.buyVolume
          : totalVol * defaultBuyRatio;
      const sellTotal =
        typeof c.sellVolume === "number" && Number.isFinite(c.sellVolume) && c.sellVolume >= 0
          ? c.sellVolume
          : Math.max(0, totalVol - buyTotal);

      const lowTick = BigInt(Math.max(1, Math.round(c.low / tickFloat)));
      const highTick = BigInt(Math.max(Number(lowTick), Math.round(c.high / tickFloat)));
      const tickSpan = Number(highTick - lowTick);
      const levels = Math.max(1, Math.min(10, tickSpan + 1));

      // Compute normalized per-level weights peaking inside the candle body
      const weights: number[] = [];
      let wSum = 0;
      for (let k = 0; k < levels; k++) {
        const frac = levels === 1 ? 0.5 : k / (levels - 1);
        const px = c.low + frac * (c.high - c.low);
        const inBody = px >= bodyLo && px <= bodyHi;
        const centerBias = 1 - Math.abs(frac - 0.5) * 0.7;
        const w = (inBody ? 1.65 : 0.65) * centerBias;
        weights.push(w);
        wSum += w;
      }

      const cells = new Map<bigint, FootprintCell>();
      let poc: FootprintCell | null = null;
      let buyVolE9 = 0n;
      let sellVolE9 = 0n;
      let runningDelta = 0n;
      let maxDeltaE9 = 0n;
      let minDeltaE9 = 0n;

      for (let k = 0; k < levels; k++) {
        const frac = levels === 1 ? 0.5 : k / (levels - 1);
        const priceTick =
          levels === 1 ? lowTick : lowTick + BigInt(Math.round(frac * tickSpan));
        const wNorm = wSum > 0 ? weights[k] / wSum : 1 / levels;
        // Upper levels skew slightly more aggressive buy; lower levels slightly more aggressive sell
        const sideTilt = (frac - 0.5) * 0.35;
        const lvBuy = Math.max(0, buyTotal * wNorm * (1 + sideTilt));
        const lvSell = Math.max(0, sellTotal * wNorm * (1 - sideTilt));
        const askE9 = BigInt(Math.max(0, Math.round(lvBuy * 1e9)));
        const bidE9 = BigInt(Math.max(0, Math.round(lvSell * 1e9)));
        if (askE9 === 0n && bidE9 === 0n) continue;

        let cell = cells.get(priceTick);
        if (!cell) {
          cell = { priceTick, bidVolE9: 0n, askVolE9: 0n, tradeCount: 0, imbalanceFlags: 0 };
          cells.set(priceTick, cell);
        }
        cell.askVolE9 += askE9;
        cell.bidVolE9 += bidE9;
        cell.tradeCount += 1;
        buyVolE9 += askE9;
        sellVolE9 += bidE9;
        runningDelta += askE9 - bidE9;
        if (runningDelta > maxDeltaE9) maxDeltaE9 = runningDelta;
        if (runningDelta < minDeltaE9) minDeltaE9 = runningDelta;

        cell.imbalanceFlags = 0;
        if (cell.askVolE9 > 0n && cell.askVolE9 >= cell.bidVolE9 * 3n) cell.imbalanceFlags |= BIT_BUY_IMBAL;
        if (cell.bidVolE9 > 0n && cell.bidVolE9 >= cell.askVolE9 * 3n) cell.imbalanceFlags |= BIT_SELL_IMBAL;
        if (!poc || cell.askVolE9 + cell.bidVolE9 > poc.askVolE9 + poc.bidVolE9) {
          poc = cell;
        }
      }

      if (!poc || cells.size === 0) continue;
      poc.imbalanceFlags |= BIT_POC;

      this.bars.set(time, {
        time,
        cells,
        poc,
        buyVolE9,
        sellVolE9,
        deltaE9: buyVolE9 - sellVolE9,
        maxDeltaE9,
        minDeltaE9,
        highTick,
        lowTick,
      });
      changed = true;
    }

    if (changed) {
      while (this.bars.size > MAX_BARS) {
        const oldest = Math.min(...this.bars.keys());
        this.bars.delete(oldest);
        this.realTickTimes.delete(oldest);
      }
      this.revision++;
      this.sortedCache = null;
    }
  }

  add(trades: readonly LiveTradeRecord[]): void {
    if (this.tickSizeE9 <= 0n) return;
    for (const trade of trades) {
      const { side } = unpackTradeFlags(trade.flags);
      if ((side !== 1 && side !== 2) || trade.qtyE9 <= 0n) continue;
      const time = alignTimeSecToTimeframe(Number(trade.tsNs / 1_000_000_000n), this.timeframe);
      const priceTick = (trade.priceE9 + this.tickSizeE9 / 2n) / this.tickSizeE9;
      if (!this.realTickTimes.has(time)) {
        // Real live ticks take ownership over any OHLCV-seeded bar at this timestamp
        this.bars.delete(time);
        this.realTickTimes.add(time);
      }
      let bar = this.bars.get(time);
      let cell = bar?.cells.get(priceTick);
      if (!cell) {
        if (bar && bar.cells.size >= MAX_LEVELS_PER_BAR) continue;
        cell = { priceTick, bidVolE9: 0n, askVolE9: 0n, tradeCount: 0, imbalanceFlags: 0 };
        if (!bar) {
          bar = {
            time,
            cells: new Map(),
            poc: cell,
            buyVolE9: 0n,
            sellVolE9: 0n,
            deltaE9: 0n,
            maxDeltaE9: 0n,
            minDeltaE9: 0n,
            highTick: priceTick,
            lowTick: priceTick,
          };
          this.bars.set(time, bar);
        }
        bar.cells.set(priceTick, cell);
      }
      if (!bar) continue;

      if (priceTick > bar.highTick) bar.highTick = priceTick;
      if (priceTick < bar.lowTick) bar.lowTick = priceTick;

      if (side === 1) {
        cell.askVolE9 += trade.qtyE9;
        bar.buyVolE9 += trade.qtyE9;
        bar.deltaE9 += trade.qtyE9;
      } else {
        cell.bidVolE9 += trade.qtyE9;
        bar.sellVolE9 += trade.qtyE9;
        bar.deltaE9 -= trade.qtyE9;
      }
      if (bar.deltaE9 > bar.maxDeltaE9) bar.maxDeltaE9 = bar.deltaE9;
      if (bar.deltaE9 < bar.minDeltaE9) bar.minDeltaE9 = bar.deltaE9;

      cell.tradeCount++;
      cell.imbalanceFlags &= BIT_POC;
      if (cell.askVolE9 > 0n && cell.askVolE9 >= cell.bidVolE9 * 3n) cell.imbalanceFlags |= BIT_BUY_IMBAL;
      if (cell.bidVolE9 > 0n && cell.bidVolE9 >= cell.askVolE9 * 3n) cell.imbalanceFlags |= BIT_SELL_IMBAL;
      if (cell.askVolE9 + cell.bidVolE9 > bar.poc.askVolE9 + bar.poc.bidVolE9) {
        bar.poc.imbalanceFlags &= ~BIT_POC;
        bar.poc = cell;
      }
      bar.poc.imbalanceFlags |= BIT_POC;
      this.revision++;
      this.sortedCache = null;
    }
    while (this.bars.size > MAX_BARS) {
      this.bars.delete(Math.min(...this.bars.keys()));
      this.revision++;
      this.sortedCache = null;
    }
  }

  *visible(from: number, to: number): IterableIterator<[number, Iterable<FootprintCell>]> {
    for (const [time, bar] of this.bars) {
      if (time >= from && time <= to) yield [time, bar.cells.values()];
    }
  }

  /** Return all stored footprint bars sorted ascending by timestamp (cached per revision). */
  getBarsSorted(): FootprintBarData[] {
    if (this.bars.size === 0) return [];
    if (this.sortedCache === null) {
      this.sortedCache = [...this.bars.values()].sort((a, b) => a.time - b.time);
    }
    return this.sortedCache;
  }
}
