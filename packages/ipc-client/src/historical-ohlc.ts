import type { MarketDataSourceId } from "./transport.js";
import { fetchVestKlines, VEST_DEFAULT_INITIAL_LIMIT } from "./vest-client.js";

export interface HistoricalOhlcBar {
  /** Bar open timestamp in Unix seconds (UTC). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const TIMEFRAME_SECONDS: Record<string, number> = {
  "1m": 60,
  "3m": 180,
  "5m": 300,
  "15m": 900,
  "30m": 1800,
  "1h": 3600,
  "2h": 7200,
  "4h": 14400,
  D: 86400,
  "1D": 86400,
  W: 604800,
  "1W": 604800,
  M: 2592000,
  "1M": 2592000,
};

export function timeframeToSeconds(tf: string): number {
  if (tf in TIMEFRAME_SECONDS) return TIMEFRAME_SECONDS[tf];
  const m = /^(\d+)([tsmhDWM])$/.exec(tf.trim());
  if (!m) return 60;
  const n = Math.max(1, Number.parseInt(m[1], 10));
  switch (m[2]) {
    case "t":
      // Tick bars synthesize a smooth time step proportional to tick count
      return Math.max(5, Math.min(3600, Math.round(n * 0.6)));
    case "s":
      return n;
    case "m":
      return n * 60;
    case "h":
      return n * 3600;
    case "D":
      return n * 86400;
    case "W":
      return n * 604800;
    case "M":
      return n * 2592000;
    default:
      return 60;
  }
}

/**
 * Aligns any Unix timestamp (seconds, UTC) down to the exact open timestamp of the
 * candle bucket for `tf`.
 * - Intraday (`1m`..`4h`) & Daily (`D`): aligned to exact UTC epoch multiples of duration
 * - Weekly (`W`): aligned to UTC Monday 00:00:00
 * - Monthly (`M`): aligned to UTC 1st of month 00:00:00
 */
export function alignTimeSecToTimeframe(tsSec: number, tf: string): number {
  const sec = Math.floor(tsSec);
  if (!Number.isFinite(sec) || sec <= 0) return 0;

  if (tf === "M" || tf === "1M") {
    const d = new Date(sec * 1000);
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);
  }

  if (tf === "W" || tf === "1W") {
    // Unix epoch 1970-01-01 was Thursday (day 4). Shift by 3 days so Monday is 0.
    const dayStart = Math.floor(sec / 86400) * 86400;
    const dow = new Date(dayStart * 1000).getUTCDay(); // 0=Sun..6=Sat
    const daysSinceMonday = (dow + 6) % 7;
    return dayStart - daysSinceMonday * 86400;
  }

  const step = Math.max(60, timeframeToSeconds(tf));
  return Math.floor(sec / step) * step;
}

/**
 * Returns the exact close timestamp (Unix seconds, UTC) of the candle that opened at `openSec`.
 */
export function timeframeBucketCloseSec(openSec: number, tf: string): number {
  if (tf === "M" || tf === "1M") {
    const d = new Date(openSec * 1000);
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000);
  }
  return openSec + Math.max(60, timeframeToSeconds(tf));
}

/**
 * Aggregates finer-grained OHLCV bars into exact timeframe buckets so every returned
 * bar truly spans the requested open-to-close duration (`3m`, `15m`, `30m`, `2h`, `4h`, `W`, `M`, etc.).
 */
export function aggregateOhlcBars(
  bars: readonly HistoricalOhlcBar[],
  tf: string,
  limit = 0,
): HistoricalOhlcBar[] {
  if (bars.length === 0) return [];
  const sorted = [...bars].sort((a, b) => a.time - b.time);
  const out: HistoricalOhlcBar[] = [];

  for (const bar of sorted) {
    const bucket = alignTimeSecToTimeframe(bar.time, tf);
    const prev = out[out.length - 1];
    if (prev && prev.time === bucket) {
      if (bar.high > prev.high) prev.high = bar.high;
      if (bar.low < prev.low) prev.low = bar.low;
      prev.close = bar.close;
      prev.volume += bar.volume;
    } else {
      out.push({
        time: bucket,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      });
    }
  }

  if (limit > 0 && out.length > limit) {
    return out.slice(out.length - limit);
  }
  return out;
}

const KRAKEN_REST_PAIRS: Record<string, string> = {
  "BTC/USD": "XBTUSD",
  "ETH/USD": "ETHUSD",
  "SOL/USD": "SOLUSD",
};

const COINBASE_CRYPTO_BASES = new Set([
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "DOGE",
  "ADA",
  "AVAX",
  "LINK",
  "LTC",
  "SUI",
  "ARB",
  "OP",
  "AAVE",
  "UNI",
  "BCH",
  "NEAR",
  "APT",
  "DOT",
  "ATOM",
  "FIL",
  "HBAR",
  "ICP",
  "INJ",
  "SEI",
  "TIA",
  "RENDER",
  "FET",
  "BONK",
  "WIF",
  "PEPE",
  "SHIB",
]);

export function mapSymbolToKrakenRestPair(symbol: string): string | null {
  return KRAKEN_REST_PAIRS[symbol] ?? null;
}

export function mapSymbolToCoinbaseProduct(symbol: string): string | null {
  const norm = symbol.trim().toUpperCase();
  if (!norm) return null;
  // Never map equity perps (e.g. AAPL-USD-PERP) or futures (ES1!) to Coinbase spot.
  if (norm.endsWith("-USD-PERP")) return null;
  let base = norm;
  if (norm.includes("/")) {
    const [lhs, rhs] = norm.split("/");
    if (rhs !== "USD" && rhs !== "USDT" && rhs !== "USDC") return null;
    base = lhs;
  } else if (norm.endsWith("-PERP")) {
    base = norm.slice(0, -"-PERP".length);
  } else if (norm.endsWith("-USD")) {
    base = norm.slice(0, -"-USD".length);
  } else {
    return null;
  }
  if (base === "XBT") base = "BTC";
  return COINBASE_CRYPTO_BASES.has(base) ? `${base}-USD` : null;
}

export function canStitchCoinbaseBehindVest(symbol: string): boolean {
  return mapSymbolToCoinbaseProduct(symbol) !== null;
}

/**
 * Valid Kraken OHLC intervals in minutes: 1, 5, 15, 30, 60, 240, 1440, 10080.
 * Always picks a native interval that cleanly divides `tf` so `aggregateOhlcBars`
 * produces exact `3m`, `2h`, and calendar `M` candles.
 */
export function mapTimeframeToKrakenInterval(tf: string): number {
  switch (tf) {
    case "1m":
    case "3m":
      return 1;
    case "5m":
      return 5;
    case "15m":
      return 15;
    case "30m":
      return 30;
    case "1h":
    case "2h":
      return 60;
    case "4h":
      return 240;
    case "D":
    case "1D":
    case "M":
    case "1M":
      return 1440;
    case "W":
    case "1W":
      return 10080;
    default:
      return 60;
  }
}

/**
 * Valid Coinbase Exchange granularities in seconds: 60, 300, 900, 3600, 21600, 86400.
 * Always picks a native granularity that cleanly divides `tf` (e.g. 3600s for 4h, NOT 6h!)
 * so `aggregateOhlcBars` builds true `3m`, `30m`, `2h`, `4h`, `W`, and `M` candles.
 */
export function mapTimeframeToCoinbaseGranularity(tf: string): number {
  switch (tf) {
    case "1m":
    case "3m":
      return 60;
    case "5m":
      return 300;
    case "15m":
    case "30m":
      return 900;
    case "1h":
    case "2h":
    case "4h":
      return 3600;
    case "D":
    case "1D":
    case "W":
    case "1W":
    case "M":
    case "1M":
      return 86400;
    default:
      return 3600;
  }
}

function finalizeSortedBars(bars: HistoricalOhlcBar[], limit: number): HistoricalOhlcBar[] {
  bars.sort((a, b) => a.time - b.time);
  const deduped: HistoricalOhlcBar[] = [];
  for (const bar of bars) {
    if (
      !Number.isFinite(bar.time) ||
      !Number.isFinite(bar.open) ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low) ||
      !Number.isFinite(bar.close) ||
      !Number.isFinite(bar.volume) ||
      bar.time <= 0
    ) {
      continue;
    }
    if (deduped.length > 0 && deduped[deduped.length - 1].time === bar.time) {
      deduped[deduped.length - 1] = bar;
    } else {
      deduped.push(bar);
    }
  }
  if (limit > 0 && deduped.length > limit) {
    return deduped.slice(deduped.length - limit);
  }
  return deduped;
}

/**
 * Parse Kraken `/0/public/OHLC` JSON response.
 * Row format: `[time, open, high, low, close, vwap, volume, count]`
 */
export function parseKrakenOhlcResponse(payload: unknown, limit = 1500): HistoricalOhlcBar[] {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid Kraken OHLC payload");
  }
  const obj = payload as { error?: unknown; result?: Record<string, unknown> };
  if (Array.isArray(obj.error) && obj.error.length > 0) {
    throw new Error(`Kraken OHLC error: ${obj.error.join(", ")}`);
  }
  const result = obj.result;
  if (!result || typeof result !== "object") {
    throw new Error("Missing result in Kraken OHLC response");
  }
  const entry = Object.entries(result).find(
    ([key, val]) => key !== "last" && Array.isArray(val),
  );
  if (!entry || !Array.isArray(entry[1])) {
    return [];
  }
  const rows = entry[1] as unknown[];
  const bars: HistoricalOhlcBar[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 7) continue;
    const time = Math.floor(Number(row[0]));
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[6]);
    bars.push({ time, open, high, low, close, volume });
  }
  return finalizeSortedBars(bars, limit);
}

/**
 * Parse Coinbase Exchange `/products/{product}/candles` JSON response.
 * Row format: `[time, low, high, open, close, volume]` (returned newest-first).
 */
export function parseCoinbaseCandlesResponse(payload: unknown, limit = 1500): HistoricalOhlcBar[] {
  if (!Array.isArray(payload)) {
    throw new Error("Invalid Coinbase candles payload");
  }
  const bars: HistoricalOhlcBar[] = [];
  for (const row of payload) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const time = Math.floor(Number(row[0]));
    const low = Number(row[1]);
    const high = Number(row[2]);
    const open = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    bars.push({ time, open, high, low, close, volume });
  }
  return finalizeSortedBars(bars, limit);
}

export interface FetchHistoricalOhlcParams {
  source: MarketDataSourceId;
  symbol: string;
  timeframe: string;
  limit?: number;
  /** Optional upper timestamp bound (Unix seconds) for paginating older historical candles. */
  endTimeSec?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface HistoricalOhlcStitchInfo {
  primarySource: MarketDataSourceId;
  fallbackSource: MarketDataSourceId;
  primaryLabel: string;
  fallbackLabel: string;
  /**
   * Exact open timestamp (Unix seconds, UTC) of the earliest primary (Vest) bar.
   * All bars with `time < boundaryTimeSec` were stitched from `fallbackSource` (Coinbase).
   */
  boundaryTimeSec: number;
}

export interface FetchHistoricalOhlcWithStitchResult {
  bars: HistoricalOhlcBar[];
  /** True when the primary source has no older history to the left of the returned bars. */
  primaryExhausted: boolean;
  /** Non-null when fallback historical bars were stitched strictly to the left of primary. */
  stitch: HistoricalOhlcStitchInfo | null;
}

/**
 * Fetch real historical OHLCV candles from Kraken or Coinbase Exchange ONLY when
 * `source` is an explicit live feed (`kraken_ws_v2` or `coinbase_ws`).
 * Aggregates finer exchange candles into exact requested timeframe buckets when needed.
 * Never issues any network call when `source === "paper_sim"` (SV-01 invariant).
 */
export async function fetchHistoricalOhlc(
  params: FetchHistoricalOhlcParams,
): Promise<HistoricalOhlcBar[]> {
  const {
    source,
    symbol,
    timeframe,
    limit = 1500,
    endTimeSec,
    signal,
    fetchImpl = globalThis.fetch,
  } = params;

  if (source === "paper_sim" || globalThis.navigator?.onLine === false) {
    return [];
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch API unavailable in current runtime");
  }

  const tfSec = timeframeToSeconds(timeframe);

  if (source === "vest_ws") {
    const effectiveLimit =
      params.limit !== undefined ? params.limit : endTimeSec ? 0 : VEST_DEFAULT_INITIAL_LIMIT;
    const raw = await fetchVestKlines({
      symbol,
      timeframe,
      limit: effectiveLimit,
      endTimeSec,
      signal,
      fetchImpl: params.fetchImpl,
    });
    return finalizeSortedBars(raw, effectiveLimit);
  }

  if (source === "kraken_ws_v2") {
    const pair = mapSymbolToKrakenRestPair(symbol);
    if (!pair) return [];
    const interval = mapTimeframeToKrakenInterval(timeframe);
    const url = `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(pair)}&interval=${interval}`;
    const res = await fetchImpl(url, { signal });
    if (!res.ok) {
      throw new Error(`Kraken OHLC HTTP ${res.status}`);
    }
    const json: unknown = await res.json();
    const raw = parseKrakenOhlcResponse(json, 0);
    return interval * 60 < tfSec
      ? aggregateOhlcBars(raw, timeframe, limit)
      : finalizeSortedBars(raw, limit);
  }

  if (source === "coinbase_ws") {
    const product = mapSymbolToCoinbaseProduct(symbol);
    if (!product) return [];
    const granularity = mapTimeframeToCoinbaseGranularity(timeframe);
    const aggFactor = Math.max(1, Math.round(tfSec / granularity));
    const baseUrl = `https://api.exchange.coinbase.com/products/${encodeURIComponent(product)}/candles`;
    const windowSec = granularity * 300;

    // Single older window when scroll-back requests candles strictly before `endTimeSec`.
    if (typeof endTimeSec === "number" && Number.isFinite(endTimeSec) && endTimeSec > 0) {
      const endIso = new Date((endTimeSec - granularity) * 1000).toISOString();
      const windowStart = Math.max(0, endTimeSec - windowSec);
      const firstBucket = alignTimeSecToTimeframe(windowStart, timeframe);
      const start = firstBucket < windowStart ? timeframeBucketCloseSec(firstBucket, timeframe) : firstBucket;
      const startIso = new Date(start * 1000).toISOString();
      const url = `${baseUrl}?granularity=${granularity}&start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`;
      const res = await fetchImpl(url, { signal });
      if (!res.ok) {
        throw new Error(`Coinbase candles HTTP ${res.status}`);
      }
      const json: unknown = await res.json();
      const raw = parseCoinbaseCandlesResponse(json, 0).filter((bar) => bar.time >= start && bar.time < endTimeSec);
      return granularity < tfSec
        ? aggregateOhlcBars(raw, timeframe, limit)
        : finalizeSortedBars(raw, limit);
    }

    const firstUrl = `${baseUrl}?granularity=${granularity}`;
    const firstRes = await fetchImpl(firstUrl, { signal });
    if (!firstRes.ok) {
      throw new Error(`Coinbase candles HTTP ${firstRes.status}`);
    }
    const firstJson: unknown = await firstRes.json();
    const collected = parseCoinbaseCandlesResponse(firstJson, 0);

    // Paginate backwards (up to 6 chunks) to cover both long history and aggregated timeframes.
    const desiredRaw = limit * aggFactor;
    const maxPages = Math.min(6, Math.max(1, Math.ceil(desiredRaw / 300)));
    if (maxPages > 1 && collected.length >= 200) {
      let oldestSec = collected[0].time;
      for (let page = 1; page < maxPages; page++) {
        if (signal?.aborted) break;
        const pageEnd = oldestSec - granularity;
        const pageStart = Math.max(0, pageEnd - windowSec);
        if (pageEnd <= pageStart) break;
        const pageUrl = `${baseUrl}?granularity=${granularity}&start=${encodeURIComponent(
          new Date(pageStart * 1000).toISOString(),
        )}&end=${encodeURIComponent(new Date(pageEnd * 1000).toISOString())}`;
        try {
          const pageRes = await fetchImpl(pageUrl, { signal });
          if (!pageRes.ok) break;
          const pageJson: unknown = await pageRes.json();
          const pageBars = parseCoinbaseCandlesResponse(pageJson, 300);
          if (pageBars.length === 0) break;
          collected.unshift(...pageBars);
          oldestSec = pageBars[0].time;
          if (pageBars.length < 150) break;
        } catch {
          break;
        }
      }
    }

    return granularity < tfSec
      ? aggregateOhlcBars(collected, timeframe, limit)
      : finalizeSortedBars(collected, limit);
  }

  return [];
}

interface StitchCacheEntry {
  result: FetchHistoricalOhlcWithStitchResult;
  expiresAtMs: number;
}

const STITCH_CACHE_TTL_MS = 60_000;
const STITCH_CACHE_MAX_ENTRIES = 48;
const stitchCache = new Map<string, StitchCacheEntry>();
const inflightStitchRequests = new Map<string, Promise<FetchHistoricalOhlcWithStitchResult>>();

export function clearHistoricalOhlcCache(): void {
  stitchCache.clear();
  inflightStitchRequests.clear();
}

function getStitchCacheKey(params: FetchHistoricalOhlcParams): string | null {
  // Never cache custom test fetchImpls or paginated scroll-back windows
  if (params.fetchImpl || params.endTimeSec !== undefined || params.source === "paper_sim") {
    return null;
  }
  return `${params.source}|${params.symbol}|${params.timeframe}|${params.limit ?? 1500}`;
}

function writeStitchCache(key: string, result: FetchHistoricalOhlcWithStitchResult): void {
  if (stitchCache.size >= STITCH_CACHE_MAX_ENTRIES) {
    const oldestKey = stitchCache.keys().next().value;
    if (oldestKey !== undefined) stitchCache.delete(oldestKey);
  }
  stitchCache.set(key, {
    result,
    expiresAtMs: Date.now() + STITCH_CACHE_TTL_MS,
  });
}

/**
 * Fetches initial historical OHLCV bars and, when on Vest Markets (`vest_ws`) for a
 * crypto symbol that Coinbase Exchange also lists, seamlessly stitches older Coinbase
 * bars strictly to the left of Vest's earliest perp candle once Vest history runs out.
 *
 * Uses an in-memory 60s LRU cache + in-flight request deduplication + parallel Coinbase
 * window fetches so switching providers/timeframes is fast and never stalls.
 */
export async function fetchHistoricalOhlcWithStitch(
  params: FetchHistoricalOhlcParams,
): Promise<FetchHistoricalOhlcWithStitchResult> {
  const cacheKey = getStitchCacheKey(params);
  if (cacheKey) {
    const cached = stitchCache.get(cacheKey);
    if (cached && cached.expiresAtMs > Date.now()) {
      return cached.result;
    }
    const existingInflight = inflightStitchRequests.get(cacheKey);
    if (existingInflight) {
      return existingInflight;
    }
  }

  const run = async (): Promise<FetchHistoricalOhlcWithStitchResult> => {
    const { source, symbol, timeframe, limit = 1500, endTimeSec, signal, fetchImpl } = params;
    const primaryBars = await fetchHistoricalOhlc(params);

    if (source !== "vest_ws" || endTimeSec !== undefined) {
      return { bars: primaryBars, primaryExhausted: false, stitch: null };
    }

    const primaryExhausted = primaryBars.length > 0 && primaryBars.length < limit;
    if (!primaryExhausted || !canStitchCoinbaseBehindVest(symbol)) {
      return { bars: primaryBars, primaryExhausted, stitch: null };
    }

    const boundaryTimeSec = primaryBars[0].time;
    const remaining = Math.max(0, limit - primaryBars.length);
    const maxFallbackPages = Math.min(3, Math.max(1, Math.ceil(remaining / 300)));

    // Fetch Coinbase windows strictly before `boundaryTimeSec` in parallel (3x faster than sequential).
    const granularity = mapTimeframeToCoinbaseGranularity(timeframe);
    const windowSec = granularity * 300;
    const pagePromises = Array.from({ length: maxFallbackPages }, (_, pageIdx) => {
      const pageEndSec = boundaryTimeSec - pageIdx * windowSec;
      if (pageEndSec <= 0) return Promise.resolve<HistoricalOhlcBar[]>([]);
      return fetchHistoricalOhlc({
        source: "coinbase_ws",
        symbol,
        timeframe,
        limit: 300,
        endTimeSec: pageEndSec,
        signal,
        fetchImpl,
      }).catch(() => [] as HistoricalOhlcBar[]);
    });

    const pages = await Promise.all(pagePromises);
    const stitchedOlder = finalizeSortedBars(
      pages.flat().filter((bar) => bar.time < boundaryTimeSec),
      0,
    );

    if (stitchedOlder.length === 0) {
      return { bars: primaryBars, primaryExhausted: true, stitch: null };
    }

    const trimmedOlder =
      stitchedOlder.length > remaining
        ? stitchedOlder.slice(stitchedOlder.length - remaining)
        : stitchedOlder;

    return {
      bars: finalizeSortedBars([...trimmedOlder, ...primaryBars], 0),
      primaryExhausted: true,
      stitch: {
        primarySource: "vest_ws",
        fallbackSource: "coinbase_ws",
        primaryLabel: "Vest",
        fallbackLabel: "Coinbase",
        boundaryTimeSec,
      },
    };
  };

  if (!cacheKey) {
    return run();
  }

  const promise = run()
    .then((result) => {
      if (result.bars.length > 0) {
        writeStitchCache(cacheKey, result);
      }
      return result;
    })
    .finally(() => {
      inflightStitchRequests.delete(cacheKey);
    });

  inflightStitchRequests.set(cacheKey, promise);
  return promise;
}
