import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MARKET_DATA_PROVIDERS } from "@allegedly/ui-chrome";
import { SymbolSearchDialog } from "./symbol-search-dialog";
import { clearDynamicSymbols, getSymbolMeta } from "../data/symbols";
import {
  classifyVestSymbol,
  loadVestCatalog,
  resetVestCatalogCache,
  STATIC_VEST_SYMBOLS,
} from "../data/vest-catalog";

if (typeof Element !== "undefined" && typeof Element.prototype.getAnimations !== "function") {
  Element.prototype.getAnimations = () => [];
}

const MOCK_VEST_EXCHANGE_INFO = {
  symbols: [
    { symbol: "BTC-PERP", base: "BTC", quote: "USD", status: "TRADING", displayName: "Bitcoin Perpetual", category: "Crypto", priceDecimals: 2 },
    { symbol: "ETH-PERP", base: "ETH", quote: "USD", status: "TRADING", displayName: "Ethereum Perpetual", category: "Crypto", priceDecimals: 2 },
    { symbol: "ARB-PERP", base: "ARB", quote: "USD", status: "TRADING", displayName: "Arbitrum Perpetual", category: "Crypto", priceDecimals: 4 },
    { symbol: "HYPE-PERP", base: "HYPE", quote: "USD", status: "TRADING", displayName: "Hyperliquid Perpetual", category: "Crypto", priceDecimals: 3 },
    { symbol: "NVDA-USD-PERP", base: "NVDA", quote: "USD", status: "TRADING", displayName: "NVIDIA Corp Perpetual", category: "Equities", priceDecimals: 2 },
    { symbol: "PLTR-USD-PERP", base: "PLTR", quote: "USD", status: "TRADING", displayName: "Palantir Technologies Perpetual", category: "Equities", priceDecimals: 2 },
    { symbol: "SPX-USD-PERP", base: "SPX", quote: "USD", status: "TRADING", displayName: "S&P 500 Index Perpetual", category: "Indices", priceDecimals: 2 },
    { symbol: "EUR-USD-PERP", base: "EUR", quote: "USD", status: "TRADING", displayName: "Euro / US Dollar Perpetual", category: "FX", priceDecimals: 4 },
    { symbol: "XAU-USD-PERP", base: "XAU", quote: "USD", status: "TRADING", displayName: "Gold / US Dollar Perpetual", category: "Commodities", priceDecimals: 2 },
    { symbol: "OLD-PERP", base: "OLD", quote: "USD", status: "DELISTED", displayName: "Delisted Market", category: "Crypto", priceDecimals: 2 },
  ],
};

function createMockVestFetch(payload: unknown = MOCK_VEST_EXCHANGE_INFO) {
  return vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
}

beforeEach(() => {
  resetVestCatalogCache();
  clearDynamicSymbols();
});

afterEach(() => {
  cleanup();
  resetVestCatalogCache();
  clearDynamicSymbols();
});

describe("SymbolSearchDialog provider filter tabs & Vest Markets catalog", () => {
  it("renders All plus a tab for every registered data provider with ticker counts", async () => {
    const mockFetch = createMockVestFetch();
    render(
      <SymbolSearchDialog
        open
        watchlistSymbols={["BTC/USD"]}
        providerConfigs={{}}
        onOpenChange={vi.fn()}
        onSelectSymbol={vi.fn()}
        onToggleWatchlist={vi.fn()}
        onConfigureProvider={vi.fn()}
        vestFetchImpl={mockFetch}
      />,
    );

    const tablist = screen.getByRole("tablist", { name: "Filter by data provider" });
    expect(tablist).toBeTruthy();

    const allTab = screen.getByRole("tab", { name: /^All/i });
    expect(allTab.getAttribute("aria-selected")).toBe("true");

    for (const prov of MARKET_DATA_PROVIDERS) {
      const escaped = prov.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(screen.getByRole("tab", { name: new RegExp(escaped, "i") })).toBeTruthy();
    }

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled();
    });
  });

  it("populates Vest Markets tab from mocked exchangeInfo across crypto, equities, indices, FX, and commodities", async () => {
    const mockFetch = createMockVestFetch();
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <SymbolSearchDialog
        open
        watchlistSymbols={[]}
        providerConfigs={{}}
        onOpenChange={onOpenChange}
        onSelectSymbol={onSelect}
        onToggleWatchlist={vi.fn()}
        onConfigureProvider={vi.fn()}
        vestFetchImpl={mockFetch}
      />,
    );

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    const vestTab = screen.getByRole("tab", { name: /Vest Markets/i });
    fireEvent.click(vestTab);
    expect(vestTab.getAttribute("aria-selected")).toBe("true");

    // Live Vest perpetuals across asset classes should be listed, delisted excluded
    expect(screen.getByText("ARB-PERP")).toBeTruthy();
    expect(screen.getByText("Arbitrum Perpetual")).toBeTruthy();
    expect(screen.getByText("HYPE-PERP")).toBeTruthy();
    expect(screen.getByText("PLTR-USD-PERP")).toBeTruthy();
    expect(screen.getByText("SPX-USD-PERP")).toBeTruthy();
    expect(screen.getByText("EUR-USD-PERP")).toBeTruthy();
    expect(screen.getByText("XAU-USD-PERP")).toBeTruthy();
    expect(screen.getByText("Gold / US Dollar Perpetual")).toBeTruthy();
    expect(screen.queryByText("OLD-PERP")).toBeNull();
    // Non-Vest futures like NQ1! should not appear on Vest Markets tab
    expect(screen.queryByText("NQ1!")).toBeNull();

    // Dynamic symbol metadata is registered for chart/watchlist lookups
    expect(getSymbolMeta("XAU-USD-PERP").assetBadge).toBe("COMMODITY PERP");
    expect(getSymbolMeta("ARB-PERP").decimals).toBe(4);

    // Clicking a Vest ticker selects it with providerId "vest_ws" and closes dialog
    fireEvent.click(screen.getByText("XAU-USD-PERP"));
    expect(onSelect).toHaveBeenCalledWith("XAU-USD-PERP", "vest_ws");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("filters search queries and asset categories cleanly within a selected provider tab", async () => {
    const mockFetch = createMockVestFetch();
    render(
      <SymbolSearchDialog
        open
        watchlistSymbols={[]}
        providerConfigs={{}}
        onOpenChange={vi.fn()}
        onSelectSymbol={vi.fn()}
        onToggleWatchlist={vi.fn()}
        onConfigureProvider={vi.fn()}
        vestFetchImpl={mockFetch}
      />,
    );

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled();
    });

    // Switch to Vest Markets tab and search for Gold
    fireEvent.click(screen.getByRole("tab", { name: /Vest Markets/i }));
    const searchInput = screen.getByLabelText("Search symbol or provider");
    fireEvent.change(searchInput, { target: { value: "Gold" } });

    expect(screen.getByText("XAU-USD-PERP")).toBeTruthy();
    expect(screen.queryByText("ARB-PERP")).toBeNull();
    expect(screen.queryByText("GC1!")).toBeNull();

    // Clear search and compose Vest Markets tab with Stocks category
    fireEvent.change(searchInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Stocks" }));
    expect(screen.getByText("PLTR-USD-PERP")).toBeTruthy();
    expect(screen.getByText("NVDA")).toBeTruthy();
    expect(screen.queryByText("ARB-PERP")).toBeNull();
    expect(screen.queryByText("XAU-USD-PERP")).toBeNull();
  });

  it("switches active provider when selecting a ticker from Kraken or Coinbase tabs and preserves keyboard & watchlist actions", async () => {
    const mockFetch = createMockVestFetch();
    const onSelect = vi.fn();
    const onToggleWl = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <SymbolSearchDialog
        open
        watchlistSymbols={[]}
        providerConfigs={{}}
        onOpenChange={onOpenChange}
        onSelectSymbol={onSelect}
        onToggleWatchlist={onToggleWl}
        onConfigureProvider={vi.fn()}
        vestFetchImpl={mockFetch}
      />,
    );

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled();
    });

    // Switch to Coinbase tab — BTC/USD default provider is Kraken, but picking from Coinbase tab must pass coinbase_ws
    fireEvent.click(screen.getByRole("tab", { name: /Coinbase/i }));
    expect(screen.getByText("BTC/USD")).toBeTruthy();
    expect(screen.queryByText("NQ1!")).toBeNull();

    // Watchlist button passes coinbase_ws
    fireEvent.click(screen.getByRole("button", { name: "Add BTC/USD to watchlist" }));
    expect(onToggleWl).toHaveBeenCalledWith("BTC/USD", "coinbase_ws");

    // Keyboard navigation: ArrowDown to ETH/USD, Enter selects ETH/USD on coinbase_ws
    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "ArrowDown" });
    fireEvent.keyDown(dialog, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("ETH/USD", "coinbase_ws");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("falls back cleanly to static Vest symbols when offline or exchangeInfo fails, and caches live results", async () => {
    const failingFetch = vi.fn(async () => {
      throw new Error("Network offline");
    });

    const offlineResult = await loadVestCatalog({ fetchImpl: failingFetch, force: true });
    expect(offlineResult.source).toBe("fallback");
    expect(offlineResult.symbols.length).toBe(STATIC_VEST_SYMBOLS.length);

    // Live fetch succeeds and populates cache
    const liveFetch = createMockVestFetch();
    const liveResult = await loadVestCatalog({ fetchImpl: liveFetch, force: true });
    expect(liveResult.source).toBe("live");
    expect(liveResult.symbols).toHaveLength(10);

    // Subsequent non-forced call hits cache without calling fetch again
    const cachedResult = await loadVestCatalog({ fetchImpl: failingFetch });
    expect(cachedResult.source).toBe("cache");
    expect(cachedResult.symbols).toHaveLength(10);

    // Classifier maps asset classes accurately
    expect(classifyVestSymbol({ symbol: "XAU-USD-PERP", base: "XAU", quote: "USD", status: "TRADING" }).assetBadge).toBe("COMMODITY PERP");
    expect(classifyVestSymbol({ symbol: "EUR-USD-PERP", base: "EUR", quote: "USD", status: "TRADING" }).assetClass).toBe("Forex");
    expect(classifyVestSymbol({ symbol: "SPX-USD-PERP", base: "SPX", quote: "USD", status: "TRADING" }).assetClass).toBe("Indices");
  });
});
