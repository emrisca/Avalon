import type { HistoricalOhlcBar } from "./historical-ohlc.js";
import { isTauriRuntime } from "./tauri-adapter.js";

export const VEST_WS_URL = "wss://ws-prod.hz.vestmarkets.com/ws?version=1.0";
export const VEST_WS_SERVER_HEADER = "xwebsocketserver";
export const VEST_WS_SERVER_VALUE = "restserver0";
export const VEST_REST_V2_BASE = "https://server-prod.hz.vestmarkets.com/v2";
export const VEST_API_GATEWAY_BASE = "https://api-gateway.hz.vestmarkets.com";
export const VEST_REST_SERVER_HEADER = "xrestservermm";
export const VEST_REST_SERVER_VALUE = "restserver0";
export const VEST_KLINES_PAGE_SIZE = 500;
export const VEST_DEFAULT_INITIAL_LIMIT = 2500;
export const VEST_DEFAULT_MAX_INITIAL_PAGES = 5;
export const VEST_MIN_PAGE_BARS_FOR_PAGINATION = 200;

export interface VestSymbolInfo {
  symbol: string;
  base: string;
  quote: string;
  status: string;
  displayName?: string;
  category?: string;
  priceDecimals?: number;
  sizeDecimals?: number;
}

export interface VestTicker {
  symbol: string;
  markPrice: number;
  indexPrice: number;
  lastPrice: number;
  priceChange: number;
  priceChangePercent: number;
  volume24h: number;
}

export interface VestTrade {
  id: string;
  price: number;
  qty: number;
  timeMs: number;
  isBuyerMaker: boolean;
}

export interface VestDepthSnapshot {
  symbol: string;
  bids: Array<[number, number]>;
  asks: Array<[number, number]>;
}

const CANONICAL_TO_VEST: Record<string, string> = {
  "BTC/USD": "BTC-PERP",
  "BTC-USD": "BTC-PERP",
  "XBT/USD": "BTC-PERP",
  "XBT-USD": "BTC-PERP",
  "ETH/USD": "ETH-PERP",
  "ETH-USD": "ETH-PERP",
  "SOL/USD": "SOL-PERP",
  "SOL-USD": "SOL-PERP",
  "XRP/USD": "XRP-PERP",
  "XRP-USD": "XRP-PERP",
  "DOGE/USD": "DOGE-PERP",
  "DOGE-USD": "DOGE-PERP",
};

const VEST_TO_CANONICAL_CRYPTO: Record<string, string> = {
  "BTC-PERP": "BTC/USD",
  "ETH-PERP": "ETH/USD",
  "SOL-PERP": "SOL/USD",
  "XRP-PERP": "XRP/USD",
  "DOGE-PERP": "DOGE/USD",
};

const VEST_EQUITY_TICKERS = new Set([
  "AAPL",
  "NVDA",
  "MSFT",
  "TSLA",
  "AMZN",
  "META",
  "GOOGL",
  "AMD",
  "SPY",
  "QQQ",
  "IWM",
  "COIN",
  "MSTR",
  "PLTR",
]);

export function mapSymbolToVestSymbol(symbol: string): string {
  const norm = symbol.trim().toUpperCase();
  if (norm.endsWith("-PERP")) return norm;
  if (norm in CANONICAL_TO_VEST) return CANONICAL_TO_VEST[norm];
  if (VEST_EQUITY_TICKERS.has(norm)) return `${norm}-USD-PERP`;
  if (norm.includes("/")) {
    const base = norm.split("/")[0];
    return `${base}-PERP`;
  }
  return norm;
}

export function mapVestSymbolToCanonical(vestSymbol: string): string {
  const norm = vestSymbol.trim().toUpperCase();
  if (norm in VEST_TO_CANONICAL_CRYPTO) return VEST_TO_CANONICAL_CRYPTO[norm];
  if (norm.endsWith("-USD-PERP")) {
    const ticker = norm.slice(0, -"-USD-PERP".length);
    if (VEST_EQUITY_TICKERS.has(ticker)) return ticker;
  }
  return norm;
}

export function isVestSymbolSupported(symbol: string): boolean {
  const norm = symbol.trim().toUpperCase();
  if (!norm) return false;
  return (
    norm.endsWith("-PERP") ||
    norm in CANONICAL_TO_VEST ||
    VEST_EQUITY_TICKERS.has(norm) ||
    norm.includes("/")
  );
}

export function vestSymbolMatches(expectedWireSymbol: string, candidate: string): boolean {
  const cand = candidate.trim();
  if (!cand) return false;
  const expected = expectedWireSymbol.trim().toUpperCase();
  if (cand.toUpperCase() === expected) return true;
  return mapSymbolToVestSymbol(cand) === expected;
}

/**
 * Map Allegedly chart timeframe to Vest Markets `/v2/klines` interval string.
 */
export function mapTimeframeToVestInterval(tf: string): string {
  switch (tf) {
    case "1m":
      return "1m";
    case "3m":
      return "3m";
    case "5m":
      return "5m";
    case "15m":
      return "15m";
    case "30m":
      return "30m";
    case "1h":
      return "1h";
    case "2h":
      return "2h";
    case "4h":
      return "4h";
    case "D":
    case "1D":
      return "1d";
    case "W":
    case "1W":
      return "1w";
    case "M":
    case "1M":
      return "1M";
    default:
      return "1h";
  }
}

export function buildVestSubscribePayload(symbol: string, id = 1): string {
  const wire = mapSymbolToVestSymbol(symbol);
  return JSON.stringify({
    method: "SUBSCRIBE",
    params: ["tickers", `${wire}@trades`, `${wire}@depth`, `${wire}@kline_1m`],
    id,
  });
}

function toUnixSec(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n >= 1_000_000_000_000 ? Math.floor(n / 1000) : Math.floor(n);
}

/**
 * Parse Vest Markets `/v2/klines` or `/v2/klines/history` response.
 * Supports both array-of-arrays `[openTimeMs, open, high, low, close, closeTimeMs, volume, ...]`
 * and `{ klines: [...] }` or object rows `{ openTime, open, high, low, close, volume }`.
 * Passing `limit = 0` (the default) preserves all parsed bars without truncation.
 */
export function parseVestKlinesResponse(payload: unknown, limit = 0): HistoricalOhlcBar[] {
  let rows: unknown[];
  if (Array.isArray(payload)) {
    rows = payload;
  } else if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const candidate = obj.klines ?? obj.data ?? obj.candles;
    if (!Array.isArray(candidate)) {
      throw new Error("Invalid Vest klines payload");
    }
    rows = candidate;
  } else {
    throw new Error("Invalid Vest klines payload");
  }

  const bars: HistoricalOhlcBar[] = [];
  for (const row of rows) {
    if (Array.isArray(row) && row.length >= 5) {
      const time = toUnixSec(row[0]);
      const open = Number(row[1]);
      const high = Number(row[2]);
      const low = Number(row[3]);
      const close = Number(row[4]);
      // Vest `/v2/klines` returns Binance-style 9-element arrays:
      //   [openTime, O, H, L, C, volume, closeTime, quoteVolume, trades]
      // whereas some legacy/mock payloads use [openTime, O, H, L, C, closeTime, volume].
      // Detect which slot holds the Unix-ms closeTime (>= 1e11) so closeTime is never misread as volume.
      const col5 = Number(row[5]);
      const col6 = Number(row[6]);
      const col5IsTimestamp = Number.isFinite(col5) && col5 >= 1e11;
      const col6IsTimestamp = Number.isFinite(col6) && col6 >= 1e11;
      const volume = col5IsTimestamp
        ? Number.isFinite(col6) && !col6IsTimestamp
          ? col6
          : 0
        : Number.isFinite(col5)
          ? col5
          : Number.isFinite(col6) && !col6IsTimestamp
            ? col6
            : 0;
      if (
        time > 0 &&
        Number.isFinite(open) &&
        Number.isFinite(high) &&
        Number.isFinite(low) &&
        Number.isFinite(close)
      ) {
        bars.push({ time, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 });
      }
    } else if (row && typeof row === "object") {
      const r = row as Record<string, unknown>;
      const time = toUnixSec(r.openTime ?? r.t ?? r.time);
      const open = Number(r.open ?? r.o);
      const high = Number(r.high ?? r.h);
      const low = Number(r.low ?? r.l);
      const close = Number(r.close ?? r.c);
      const volume = Number(r.volume ?? r.v ?? 0);
      if (
        time > 0 &&
        Number.isFinite(open) &&
        Number.isFinite(high) &&
        Number.isFinite(low) &&
        Number.isFinite(close)
      ) {
        bars.push({ time, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 });
      }
    }
  }

  bars.sort((a, b) => a.time - b.time);
  const deduped: HistoricalOhlcBar[] = [];
  for (const bar of bars) {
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

export function parseVestTickerLatestResponse(payload: unknown): VestTicker[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? ((payload as Record<string, unknown>).tickers ??
          (payload as Record<string, unknown>).data ??
          [])
      : [];
  if (!Array.isArray(list)) return [];
  const out: VestTicker[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const symbol = String(r.symbol ?? "").trim();
    if (!symbol) continue;
    const markPrice = Number(r.markPrice ?? r.lastPrice ?? r.indexPrice ?? 0);
    const indexPrice = Number(r.indexPrice ?? markPrice);
    const lastPrice = Number(r.lastPrice ?? markPrice);
    const priceChange = Number(r.priceChange ?? 0);
    const priceChangePercent = Number(r.priceChangePercent ?? r.priceChangePct ?? 0);
    const volume24h = Number(r.volume ?? r.volume24h ?? r.quoteVolume ?? 0);
    if (!Number.isFinite(markPrice) || markPrice <= 0) continue;
    out.push({
      symbol,
      markPrice,
      indexPrice: Number.isFinite(indexPrice) ? indexPrice : markPrice,
      lastPrice: Number.isFinite(lastPrice) ? lastPrice : markPrice,
      priceChange: Number.isFinite(priceChange) ? priceChange : 0,
      priceChangePercent: Number.isFinite(priceChangePercent) ? priceChangePercent : 0,
      volume24h: Number.isFinite(volume24h) ? volume24h : 0,
    });
  }
  return out;
}

export function parseVestExchangeInfoResponse(payload: unknown): VestSymbolInfo[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? ((payload as Record<string, unknown>).symbols ??
          (payload as Record<string, unknown>).markets ??
          (payload as Record<string, unknown>).data ??
          [])
      : [];
  if (!Array.isArray(list)) return [];
  const out: VestSymbolInfo[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const symbol = String(r.symbol ?? "").trim();
    if (!symbol) continue;
    const displayName =
      typeof r.displayName === "string" && r.displayName.trim()
        ? r.displayName.trim()
        : typeof r.name === "string" && r.name.trim()
          ? r.name.trim()
          : undefined;
    const category =
      typeof r.category === "string" && r.category.trim()
        ? r.category.trim()
        : typeof r.assetClass === "string" && r.assetClass.trim()
          ? r.assetClass.trim()
          : typeof r.marketType === "string" && r.marketType.trim()
            ? r.marketType.trim()
            : typeof r.type === "string" && r.type.trim()
              ? r.type.trim()
              : undefined;
    out.push({
      symbol,
      base: String(r.base ?? symbol.split("-")[0] ?? symbol),
      quote: String(r.quote ?? "USD"),
      status: String(r.status ?? "TRADING"),
      displayName,
      category,
      priceDecimals: Number.isFinite(Number(r.priceDecimals)) ? Number(r.priceDecimals) : undefined,
      sizeDecimals: Number.isFinite(Number(r.sizeDecimals)) ? Number(r.sizeDecimals) : undefined,
    });
  }
  return out;
}

export function parseVestTradesResponse(payload: unknown): VestTrade[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? ((payload as Record<string, unknown>).trades ??
          (payload as Record<string, unknown>).data ??
          [])
      : [];
  if (!Array.isArray(list)) return [];
  const out: VestTrade[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const price = Number(r.price ?? r.p);
    const qty = Number(r.qty ?? r.q ?? r.size);
    const timeMs = Number(r.time ?? r.timestamp ?? 0);
    if (!Number.isFinite(price) || !Number.isFinite(qty)) continue;
    out.push({
      id: String(r.id ?? `${timeMs}-${price}`),
      price,
      qty,
      timeMs: Number.isFinite(timeMs) ? timeMs : 0,
      isBuyerMaker: Boolean(r.isBuyerMaker ?? r.m ?? false),
    });
  }
  return out;
}

export function parseVestDepthResponse(symbol: string, payload: unknown): VestDepthSnapshot {
  const obj = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const parseSide = (raw: unknown): Array<[number, number]> => {
    if (!Array.isArray(raw)) return [];
    const levels: Array<[number, number]> = [];
    for (const lv of raw) {
      if (Array.isArray(lv) && lv.length >= 2) {
        const p = Number(lv[0]);
        const q = Number(lv[1]);
        if (Number.isFinite(p) && Number.isFinite(q) && q > 0) levels.push([p, q]);
      }
    }
    return levels;
  };
  return {
    symbol: mapSymbolToVestSymbol(symbol),
    bids: parseSide(obj.bids),
    asks: parseSide(obj.asks),
  };
}

interface TauriInvokeGlobal {
  __TAURI_INTERNALS__?: {
    invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

async function fetchVestEndpoint(params: {
  endpoint:
    | "exchangeInfo"
    | "v3/exchangeInfo"
    | "ticker/latest"
    | "trades"
    | "depth"
    | "klines"
    | "klines/history";
  query?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<unknown> {
  const { endpoint, query, signal, fetchImpl } = params;

  // Prefer Rust Tauri proxy when running in desktop shell (zero CORS issues, guarantees custom header).
  if (!fetchImpl && isTauriRuntime()) {
    const tauriInvoke = (globalThis as unknown as TauriInvokeGlobal).__TAURI_INTERNALS__?.invoke;
    if (typeof tauriInvoke === "function") {
      return await tauriInvoke<unknown>("vest_rest_request", {
        payload: { endpoint, query: query ?? null },
      });
    }
  }

  const doFetch = fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") {
    throw new Error("Fetch API unavailable in current runtime");
  }

  const isV2 =
    endpoint === "exchangeInfo" ||
    endpoint === "ticker/latest" ||
    endpoint === "trades" ||
    endpoint === "depth";
  const url = isV2
    ? `${VEST_REST_V2_BASE}/${endpoint}${query ? `?${query}` : ""}`
    : endpoint === "v3/exchangeInfo"
      ? `${VEST_API_GATEWAY_BASE}/v3/exchangeInfo`
      : `${VEST_API_GATEWAY_BASE}/v2/${endpoint}${query ? `?${query}` : ""}`;

  const headers: Record<string, string> = isV2
    ? { [VEST_REST_SERVER_HEADER]: VEST_REST_SERVER_VALUE }
    : {};
  const res = await doFetch(url, { signal, headers });
  if (!res.ok) {
    throw new Error(`Vest REST ${endpoint} HTTP ${res.status}`);
  }
  return await res.json();
}

export async function fetchVestExchangeInfo(options?: {
  useV3?: boolean;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<VestSymbolInfo[]> {
  const json = await fetchVestEndpoint({
    endpoint: options?.useV3 ? "v3/exchangeInfo" : "exchangeInfo",
    signal: options?.signal,
    fetchImpl: options?.fetchImpl,
  });
  return parseVestExchangeInfoResponse(json);
}

export async function fetchVestTickerLatest(options?: {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<VestTicker[]> {
  const json = await fetchVestEndpoint({
    endpoint: "ticker/latest",
    signal: options?.signal,
    fetchImpl: options?.fetchImpl,
  });
  return parseVestTickerLatestResponse(json);
}

export async function fetchVestTrades(
  symbol: string,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<VestTrade[]> {
  const wire = mapSymbolToVestSymbol(symbol);
  const json = await fetchVestEndpoint({
    endpoint: "trades",
    query: `symbol=${encodeURIComponent(wire)}`,
    signal: options?.signal,
    fetchImpl: options?.fetchImpl,
  });
  return parseVestTradesResponse(json);
}

export async function fetchVestDepth(
  symbol: string,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<VestDepthSnapshot> {
  const wire = mapSymbolToVestSymbol(symbol);
  const json = await fetchVestEndpoint({
    endpoint: "depth",
    query: `symbol=${encodeURIComponent(wire)}`,
    signal: options?.signal,
    fetchImpl: options?.fetchImpl,
  });
  return parseVestDepthResponse(wire, json);
}

export async function fetchVestKlines(params: {
  symbol: string;
  timeframe: string;
  limit?: number;
  endTimeSec?: number;
  maxPages?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<HistoricalOhlcBar[]> {
  const wire = mapSymbolToVestSymbol(params.symbol);
  const interval = mapTimeframeToVestInterval(params.timeframe);
  const isHistory =
    typeof params.endTimeSec === "number" &&
    Number.isFinite(params.endTimeSec) &&
    params.endTimeSec > 0;

  if (isHistory) {
    const endMs = Math.floor(params.endTimeSec! * 1000);
    const query = `symbol=${encodeURIComponent(wire)}&interval=${encodeURIComponent(interval)}&endTime=${endMs}`;
    const json = await fetchVestEndpoint({
      endpoint: "klines/history",
      query,
      signal: params.signal,
      fetchImpl: params.fetchImpl,
    });
    return parseVestKlinesResponse(json, params.limit ?? 0);
  }

  const targetLimit = params.limit ?? VEST_DEFAULT_INITIAL_LIMIT;
  const baseQuery = `symbol=${encodeURIComponent(wire)}&interval=${encodeURIComponent(interval)}`;
  const firstJson = await fetchVestEndpoint({
    endpoint: "klines",
    query: baseQuery,
    signal: params.signal,
    fetchImpl: params.fetchImpl,
  });
  let collected = parseVestKlinesResponse(firstJson, 0);

  const maxPages =
    params.maxPages !== undefined
      ? Math.max(1, Math.floor(params.maxPages))
      : targetLimit > 0
        ? Math.min(6, Math.max(1, Math.ceil(targetLimit / VEST_KLINES_PAGE_SIZE)))
        : VEST_DEFAULT_MAX_INITIAL_PAGES;

  if (
    maxPages > 1 &&
    collected.length >= VEST_MIN_PAGE_BARS_FOR_PAGINATION &&
    (targetLimit <= 0 || collected.length < targetLimit)
  ) {
    let oldestSec = collected[0].time;
    for (let page = 1; page < maxPages; page++) {
      if (params.signal?.aborted) break;
      if (targetLimit > 0 && collected.length >= targetLimit) break;
      const endMs = Math.floor(oldestSec * 1000);
      if (endMs <= 0) break;
      try {
        const pageJson = await fetchVestEndpoint({
          endpoint: "klines/history",
          query: `${baseQuery}&endTime=${endMs}`,
          signal: params.signal,
          fetchImpl: params.fetchImpl,
        });
        const pageBars = parseVestKlinesResponse(pageJson, 0);
        if (pageBars.length === 0) break;
        const olderBars = pageBars.filter((bar) => bar.time < oldestSec);
        if (olderBars.length === 0) break;
        collected = [...olderBars, ...collected];
        oldestSec = collected[0].time;
        if (pageBars.length < VEST_MIN_PAGE_BARS_FOR_PAGINATION) break;
      } catch {
        break;
      }
    }
  }

  if (targetLimit > 0 && collected.length > targetLimit) {
    return collected.slice(collected.length - targetLimit);
  }
  return collected;
}
