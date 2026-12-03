import { alignTimeSecToTimeframe } from "@allegedly/ipc-client";

export interface FormingCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVolume: number;
  sellVolume: number;
}

export interface LiveTickInput {
  price: number;
  qty: number;
  /** 1 = buy aggressor, 2 = sell aggressor, 0 = unknown/quote */
  side: number;
  /** Exchange timestamp in Unix seconds; falls back to `nowSec` when <= 0. */
  tsSec: number;
}

/**
 * Apply an incoming live tick (trade or ticker quote) directly to the active forming candle.
 * - Immediately updates `close`, expands `high`/`low`, and accumulates `volume` (`buyVolume`/`sellVolume`).
 * - Rolls over cleanly into a new bucket when `alignTimeSecToTimeframe(ts, timeframe) > current.time`.
 * - Falls back to `nowSec` if `tick.tsSec <= 0` so missing exchange timestamps never drop live ticks.
 * - Ignores non-finite or non-positive prices, and ignores ticks strictly older than the active candle bucket.
 */
export function applyLiveTickToFormingCandle(
  current: FormingCandle | null,
  tick: LiveTickInput,
  timeframe: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): FormingCandle | null {
  if (!Number.isFinite(tick.price) || tick.price <= 0) return current;
  const effectiveTs = Number.isFinite(tick.tsSec) && tick.tsSec > 0 ? tick.tsSec : nowSec;
  const bucketSec = alignTimeSecToTimeframe(effectiveTs, timeframe);
  if (bucketSec <= 0) return current;

  const qty = Number.isFinite(tick.qty) && tick.qty > 0 ? tick.qty : 0;
  const buyAdd = tick.side === 1 ? qty : tick.side === 2 ? 0 : qty * 0.5;
  const sellAdd = Math.max(0, qty - buyAdd);

  if (!current) {
    return {
      time: bucketSec,
      open: tick.price,
      high: tick.price,
      low: tick.price,
      close: tick.price,
      volume: qty,
      buyVolume: buyAdd,
      sellVolume: sellAdd,
    };
  }

  // Never move backwards in time (lightweight-charts rejects out-of-order updates)
  if (bucketSec < current.time) {
    return current;
  }

  if (bucketSec > current.time) {
    return {
      time: bucketSec,
      open: tick.price,
      high: tick.price,
      low: tick.price,
      close: tick.price,
      volume: qty,
      buyVolume: buyAdd,
      sellVolume: sellAdd,
    };
  }

  return {
    time: current.time,
    open: current.open,
    high: Math.max(current.high, tick.price),
    low: Math.min(current.low, tick.price),
    close: tick.price,
    volume: current.volume + qty,
    buyVolume: current.buyVolume + buyAdd,
    sellVolume: current.sellVolume + sellAdd,
  };
}
