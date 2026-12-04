import { describe, expect, it, vi } from "vitest";
import {
  buildVestSubscribePayload,
  fetchVestDepth,
  fetchVestExchangeInfo,
  fetchVestKlines,
  fetchVestTickerLatest,
  fetchVestTrades,
  isVestSymbolSupported,
  mapSymbolToVestSymbol,
  mapTimeframeToVestInterval,
  mapVestSymbolToCanonical,
  parseVestDepthResponse,
  parseVestExchangeInfoResponse,
  parseVestKlinesResponse,
  parseVestTickerLatestResponse,
  parseVestTradesResponse,
  vestSymbolMatches,
  VEST_REST_SERVER_HEADER,
  VEST_REST_SERVER_VALUE,
} from "./vest-client.js";
import { fetchHistoricalOhlc } from "./historical-ohlc.js";

describe("Vest Markets REST client & parsers", () => {
  it("maps symbols, timeframes, and builds the exact SUBSCRIBE payload", () => {
    expect(mapSymbolToVestSymbol("BTC/USD")).toBe("BTC-PERP");
    expect(mapSymbolToVestSymbol("ETH/USD")).toBe("ETH-PERP");
    expect(mapSymbolToVestSymbol("SOL/USD")).toBe("SOL-PERP");
    expect(mapSymbolToVestSymbol("AAPL")).toBe("AAPL-USD-PERP");
    expect(mapSymbolToVestSymbol("NVDA")).toBe("NVDA-USD-PERP");
    expect(mapSymbolToVestSymbol("ARB-PERP")).toBe("ARB-PERP");
    expect(mapVestSymbolToCanonical("BTC-PERP")).toBe("BTC/USD");
    expect(mapVestSymbolToCanonical("AAPL-USD-PERP")).toBe("AAPL");
    expect(mapVestSymbolToCanonical("NVDA-USD-PERP")).toBe("NVDA");
    expect(isVestSymbolSupported("BTC/USD")).toBe(true);
    expect(isVestSymbolSupported("AAPL")).toBe(true);
    expect(isVestSymbolSupported("AAPL-USD-PERP")).toBe(true);
    expect(vestSymbolMatches("BTC-PERP", "BTC/USD")).toBe(true);
    expect(vestSymbolMatches("AAPL-USD-PERP", "AAPL")).toBe(true);
    expect(vestSymbolMatches("AAPL-USD-PERP", "aapl-usd-perp")).toBe(true);
    expect(vestSymbolMatches("BTC-PERP", "ETH-PERP")).toBe(false);
    expect(mapTimeframeToVestInterval("1m")).toBe("1m");
    expect(mapTimeframeToVestInterval("1h")).toBe("1h");
    expect(mapTimeframeToVestInterval("D")).toBe("1d");
    expect(mapTimeframeToVestInterval("W")).toBe("1w");

    expect(JSON.parse(buildVestSubscribePayload("BTC/USD"))).toEqual({
      method: "SUBSCRIBE",
      params: ["tickers", "BTC-PERP@trades", "BTC-PERP@depth", "BTC-PERP@kline_1m"],
      id: 1,
    });
  });

  it("parses Vest klines, tickers, exchangeInfo, trades, and depth payloads", () => {
    const bars = parseVestKlinesResponse([
      [1_732_500_060_000, "95100.0", "95250.5", "95050.0", "95200.0", 1_732_500_119_999, "12.5"],
      [1_732_500_000_000, "95000.0", "95120.0", "94980.0", "95100.0", 1_732_500_059_999, "8.25"],
    ]);
    expect(bars).toHaveLength(2);
    expect(bars[0]).toEqual({
      time: 1_732_500_000,
      open: 95000,
      high: 95120,
      low: 94980,
      close: 95100,
      volume: 8.25,
    });
    expect(bars[1].close).toBe(95200);

    // Live Vest `/v2/klines` 9-element Binance-style format: [openTime, O, H, L, C, volume, closeTime, quoteVol, trades]
    const liveFormatBars = parseVestKlinesResponse({
      data: [
        [1_796_361_420_000, 51650.04, 51701.49, 51630.24, 51697.44, 0, 1_796_361_480_000, 0, 0],
        [1_796_361_360_000, 51483.23, 51676.51, 51481.46, 51650.04, 7.1321, 1_796_361_420_000, 368_000, 42],
      ],
    });
    expect(liveFormatBars).toHaveLength(2);
    expect(liveFormatBars[0].volume).toBe(7.1321);
    expect(liveFormatBars[1].volume).toBe(0);

    const tickers = parseVestTickerLatestResponse({
      tickers: [
        {
          symbol: "BTC-PERP",
          markPrice: "95123.45",
          indexPrice: "95120.00",
          lastPrice: "95125.00",
          priceChange: "125.00",
          priceChangePercent: "0.13",
        },
      ],
    });
    expect(tickers).toHaveLength(1);
    expect(tickers[0].symbol).toBe("BTC-PERP");
    expect(tickers[0].lastPrice).toBe(95125);

    const info = parseVestExchangeInfoResponse({
      symbols: [{ symbol: "BTC-PERP", base: "BTC", quote: "USD", status: "TRADING", priceDecimals: 2 }],
    });
    expect(info[0]).toMatchObject({ symbol: "BTC-PERP", base: "BTC", quote: "USD" });

    const trades = parseVestTradesResponse([
      { id: "t1", price: "95100.5", qty: "0.4", time: 1_732_500_000_000, isBuyerMaker: true },
    ]);
    expect(trades[0]).toMatchObject({ price: 95100.5, qty: 0.4, isBuyerMaker: true });

    const depth = parseVestDepthResponse("BTC/USD", {
      bids: [["95099.5", "1.2"]],
      asks: [["95100.5", "0.8"]],
    });
    expect(depth.symbol).toBe("BTC-PERP");
    expect(depth.bids).toEqual([[95099.5, 1.2]]);
    expect(depth.asks).toEqual([[95100.5, 0.8]]);
  });

  it("sends xrestservermm header on v2 endpoints and routes klines history via endTime", async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, headers });
      if (url.includes("/ticker/latest")) {
        return new Response(JSON.stringify({ tickers: [{ symbol: "ETH-PERP", markPrice: "3450.5" }] }), { status: 200 });
      }
      if (url.includes("/exchangeInfo")) {
        return new Response(JSON.stringify({ symbols: [{ symbol: "ETH-PERP" }] }), { status: 200 });
      }
      if (url.includes("/trades")) {
        return new Response(JSON.stringify([{ id: "1", price: "3450", qty: "1", time: 1_732_500_000_000 }]), { status: 200 });
      }
      if (url.includes("/depth")) {
        return new Response(JSON.stringify({ bids: [["3449", "2"]], asks: [["3451", "3"]] }), { status: 200 });
      }
      return new Response(
        JSON.stringify([[1_732_500_000_000, "3440", "3460", "3435", "3450", 1_732_500_059_999, "100"]]),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const tickers = await fetchVestTickerLatest({ fetchImpl: mockFetch });
    expect(tickers[0].symbol).toBe("ETH-PERP");
    await fetchVestExchangeInfo({ fetchImpl: mockFetch });
    await fetchVestTrades("ETH/USD", { fetchImpl: mockFetch });
    await fetchVestDepth("ETH/USD", { fetchImpl: mockFetch });

    // All 4 v2 server-prod calls must send xrestservermm: restserver0
    for (let i = 0; i < 4; i++) {
      expect(calls[i].headers[VEST_REST_SERVER_HEADER]).toBe(VEST_REST_SERVER_VALUE);
    }

    const latestBars = await fetchHistoricalOhlc({
      source: "vest_ws",
      symbol: "ETH/USD",
      timeframe: "1m",
      fetchImpl: mockFetch,
    });
    expect(latestBars).toHaveLength(1);
    expect(calls[4].url).toContain("https://api-gateway.hz.vestmarkets.com/v2/klines?symbol=ETH-PERP&interval=1m");

    const olderBars = await fetchHistoricalOhlc({
      source: "vest_ws",
      symbol: "ETH/USD",
      timeframe: "1m",
      endTimeSec: 1_732_500_000,
      fetchImpl: mockFetch,
    });
    expect(olderBars).toHaveLength(1);
    expect(calls[5].url).toContain("/v2/klines/history?symbol=ETH-PERP&interval=1m&endTime=1732500000000");
  });

  it("does not truncate >1500 bars in parseVestKlinesResponse by default", () => {
    const startMs = 1_700_000_000_000;
    const rows = Array.from({ length: 2200 }, (_, i) => [
      startMs + i * 60_000,
      "100",
      "102",
      "99",
      "101",
      startMs + i * 60_000 + 59_999,
      "10",
    ]);
    // Add an unsorted duplicate at the end to verify sorting + deduplication
    rows.push([startMs, "100", "105", "99", "104", startMs + 59_999, "15"]);

    const parsed = parseVestKlinesResponse(rows);
    expect(parsed).toHaveLength(2200);
    expect(parsed[0].time).toBe(startMs / 1000);
    expect(parsed[0].close).toBe(104);
    expect(parsed[parsed.length - 1].time).toBe((startMs + 2199 * 60_000) / 1000);
  });

  it("paginates backwards across multiple /v2/klines/history pages up to 2500 bars, deduplicating boundary timestamps", async () => {
    const stepSec = 3600;
    const latestStartSec = 1_732_500_000;
    const makeRows = (firstSec: number, count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const tsMs = (firstSec + idx * stepSec) * 1000;
        return [tsMs, "95000", "95100", "94900", "95050", tsMs + stepSec * 1000 - 1, "25"];
      });

    const requestedUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (!url.includes("/klines/history")) {
        // Page 0: 500 newest bars starting at latestStartSec
        return new Response(JSON.stringify(makeRows(latestStartSec, 500)), { status: 200 });
      }
      const parsed = new URL(url);
      const endMs = Number(parsed.searchParams.get("endTime"));
      const endSec = Math.floor(endMs / 1000);
      // Include overlapping boundary bar at `endSec` plus 499 strictly older bars (500 total)
      const firstSec = endSec - 499 * stepSec;
      return new Response(JSON.stringify(makeRows(firstSec, 500)), { status: 200 });
    }) as unknown as typeof fetch;

    const bars = await fetchHistoricalOhlc({
      source: "vest_ws",
      symbol: "BTC/USD",
      timeframe: "1h",
      fetchImpl: mockFetch,
    });

    // 5 pages total: 1 initial (500) + 4 older pages (4 * 499 strictly older) = 2496 bars
    expect(requestedUrls).toHaveLength(5);
    expect(requestedUrls[0]).toContain("/v2/klines?symbol=BTC-PERP&interval=1h");
    expect(requestedUrls[1]).toContain(
      `/v2/klines/history?symbol=BTC-PERP&interval=1h&endTime=${latestStartSec * 1000}`,
    );
    expect(bars).toHaveLength(2496);
    for (let i = 1; i < bars.length; i++) {
      expect(bars[i].time).toBeGreaterThan(bars[i - 1].time);
    }
  });

  it("stops pagination early when history is exhausted (empty page or no strictly older bars)", async () => {
    const stepSec = 60;
    const latestStartSec = 1_732_500_000;
    const makeRows = (firstSec: number, count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const tsMs = (firstSec + idx * stepSec) * 1000;
        return [tsMs, "100", "101", "99", "100.5", tsMs + 59_999, "5"];
      });

    let callCount = 0;
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      callCount++;
      const url = String(input);
      if (!url.includes("/klines/history")) {
        return new Response(JSON.stringify(makeRows(latestStartSec, 500)), { status: 200 });
      }
      if (callCount === 2) {
        // Older page with 500 bars
        return new Response(JSON.stringify(makeRows(latestStartSec - 500 * stepSec, 500)), {
          status: 200,
        });
      }
      // Page 3 returns empty array => history exhausted
      return new Response(JSON.stringify([]), { status: 200 });
    }) as unknown as typeof fetch;

    const bars = await fetchVestKlines({
      symbol: "SOL/USD",
      timeframe: "1m",
      limit: 2500,
      fetchImpl: mockFetch,
    });

    expect(callCount).toBe(3);
    expect(bars).toHaveLength(1000);
    expect(bars[0].time).toBe(latestStartSec - 500 * stepSec);
    expect(bars[bars.length - 1].time).toBe(latestStartSec + 499 * stepSec);

    // Also test non-progressing page (returns only bars >= oldestSec)
    let staleCalls = 0;
    const staleFetch = vi.fn(async (input: RequestInfo | URL) => {
      staleCalls++;
      const url = String(input);
      if (!url.includes("/klines/history")) {
        return new Response(JSON.stringify(makeRows(latestStartSec, 500)), { status: 200 });
      }
      // Returns same timestamps >= oldestSec -> must terminate immediately
      return new Response(JSON.stringify(makeRows(latestStartSec, 500)), { status: 200 });
    }) as unknown as typeof fetch;

    const staleBars = await fetchVestKlines({
      symbol: "SOL/USD",
      timeframe: "1m",
      limit: 2500,
      fetchImpl: staleFetch,
    });
    expect(staleCalls).toBe(2);
    expect(staleBars).toHaveLength(500);
  });
});
