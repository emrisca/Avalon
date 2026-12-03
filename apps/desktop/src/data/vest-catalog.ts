import {
  fetchVestExchangeInfo,
  mapVestSymbolToCanonical,
  type VestSymbolInfo,
} from "@allegedly/ipc-client";
import {
  registerDynamicSymbols,
  SYMBOL_CATALOG,
  type SymbolAssetClass,
  type SymbolMeta,
} from "./symbols";

const CACHE_TTL_MS = 5 * 60 * 1000;

export interface VestCatalogLoadResult {
  symbols: readonly VestSymbolInfo[];
  source: "live" | "cache" | "fallback";
}

/**
 * Static fallback list of Vest Markets perpetual markets when offline or when
 * live `/v3/exchangeInfo` & `/v2/exchangeInfo` requests fail.
 */
export const STATIC_VEST_SYMBOLS: readonly VestSymbolInfo[] = [
  // Crypto perpetuals
  { symbol: "BTC-PERP", base: "BTC", quote: "USD", status: "TRADING", displayName: "Bitcoin Perpetual", category: "Crypto", priceDecimals: 2 },
  { symbol: "ETH-PERP", base: "ETH", quote: "USD", status: "TRADING", displayName: "Ethereum Perpetual", category: "Crypto", priceDecimals: 2 },
  { symbol: "SOL-PERP", base: "SOL", quote: "USD", status: "TRADING", displayName: "Solana Perpetual", category: "Crypto", priceDecimals: 2 },
  { symbol: "XRP-PERP", base: "XRP", quote: "USD", status: "TRADING", displayName: "XRP Perpetual", category: "Crypto", priceDecimals: 4 },
  { symbol: "DOGE-PERP", base: "DOGE", quote: "USD", status: "TRADING", displayName: "Dogecoin Perpetual", category: "Crypto", priceDecimals: 5 },
  { symbol: "ARB-PERP", base: "ARB", quote: "USD", status: "TRADING", displayName: "Arbitrum Perpetual", category: "Crypto", priceDecimals: 4 },
  { symbol: "SUI-PERP", base: "SUI", quote: "USD", status: "TRADING", displayName: "Sui Perpetual", category: "Crypto", priceDecimals: 4 },
  { symbol: "AVAX-PERP", base: "AVAX", quote: "USD", status: "TRADING", displayName: "Avalanche Perpetual", category: "Crypto", priceDecimals: 2 },
  { symbol: "LINK-PERP", base: "LINK", quote: "USD", status: "TRADING", displayName: "Chainlink Perpetual", category: "Crypto", priceDecimals: 3 },
  { symbol: "HYPE-PERP", base: "HYPE", quote: "USD", status: "TRADING", displayName: "Hyperliquid Perpetual", category: "Crypto", priceDecimals: 3 },
  // Equity perpetuals
  { symbol: "NVDA-USD-PERP", base: "NVDA", quote: "USD", status: "TRADING", displayName: "NVIDIA Corp Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "AAPL-USD-PERP", base: "AAPL", quote: "USD", status: "TRADING", displayName: "Apple Inc Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "MSFT-USD-PERP", base: "MSFT", quote: "USD", status: "TRADING", displayName: "Microsoft Corp Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "TSLA-USD-PERP", base: "TSLA", quote: "USD", status: "TRADING", displayName: "Tesla Inc Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "AMZN-USD-PERP", base: "AMZN", quote: "USD", status: "TRADING", displayName: "Amazon.com Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "META-USD-PERP", base: "META", quote: "USD", status: "TRADING", displayName: "Meta Platforms Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "GOOGL-USD-PERP", base: "GOOGL", quote: "USD", status: "TRADING", displayName: "Alphabet Inc Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "AMD-USD-PERP", base: "AMD", quote: "USD", status: "TRADING", displayName: "AMD Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "COIN-USD-PERP", base: "COIN", quote: "USD", status: "TRADING", displayName: "Coinbase Global Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "MSTR-USD-PERP", base: "MSTR", quote: "USD", status: "TRADING", displayName: "Strategy Inc Perpetual", category: "Stocks", priceDecimals: 2 },
  { symbol: "PLTR-USD-PERP", base: "PLTR", quote: "USD", status: "TRADING", displayName: "Palantir Technologies Perpetual", category: "Stocks", priceDecimals: 2 },
  // ETF & Index perpetuals
  { symbol: "SPY-USD-PERP", base: "SPY", quote: "USD", status: "TRADING", displayName: "SPDR S&P 500 ETF Perpetual", category: "Funds", priceDecimals: 2 },
  { symbol: "QQQ-USD-PERP", base: "QQQ", quote: "USD", status: "TRADING", displayName: "Invesco QQQ ETF Perpetual", category: "Funds", priceDecimals: 2 },
  { symbol: "IWM-USD-PERP", base: "IWM", quote: "USD", status: "TRADING", displayName: "iShares Russell 2000 ETF Perpetual", category: "Funds", priceDecimals: 2 },
  { symbol: "SPX-USD-PERP", base: "SPX", quote: "USD", status: "TRADING", displayName: "S&P 500 Index Perpetual", category: "Indices", priceDecimals: 2 },
  { symbol: "NDX-USD-PERP", base: "NDX", quote: "USD", status: "TRADING", displayName: "Nasdaq-100 Index Perpetual", category: "Indices", priceDecimals: 2 },
  // FX perpetuals
  { symbol: "EUR-USD-PERP", base: "EUR", quote: "USD", status: "TRADING", displayName: "Euro / US Dollar Perpetual", category: "Forex", priceDecimals: 4 },
  { symbol: "GBP-USD-PERP", base: "GBP", quote: "USD", status: "TRADING", displayName: "British Pound / US Dollar Perpetual", category: "Forex", priceDecimals: 4 },
  { symbol: "USD-JPY-PERP", base: "USD", quote: "JPY", status: "TRADING", displayName: "US Dollar / Japanese Yen Perpetual", category: "Forex", priceDecimals: 2 },
  // Commodities perpetuals
  { symbol: "XAU-USD-PERP", base: "XAU", quote: "USD", status: "TRADING", displayName: "Gold / US Dollar Perpetual", category: "Commodities", priceDecimals: 2 },
  { symbol: "XAG-USD-PERP", base: "XAG", quote: "USD", status: "TRADING", displayName: "Silver / US Dollar Perpetual", category: "Commodities", priceDecimals: 3 },
  { symbol: "WTI-USD-PERP", base: "WTI", quote: "USD", status: "TRADING", displayName: "WTI Crude Oil Perpetual", category: "Commodities", priceDecimals: 2 },
];

const KNOWN_ETF_BASES = new Set(["SPY", "QQQ", "IWM", "DIA", "TLT", "GLD", "SLV", "USO", "VOO"]);
const KNOWN_INDEX_BASES = new Set(["SPX", "NDX", "DJI", "RUT", "VIX", "DXY", "US500", "US100", "NAS100", "SP500", "GER40", "UK100", "JP225"]);
const KNOWN_FX_BASES = new Set(["EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "AUDUSD", "USDCAD"]);
const KNOWN_COMMODITY_BASES = new Set(["XAU", "XAG", "WTI", "BRENT", "CL", "GC", "SI", "NG", "COPPER", "GOLD", "SILVER", "OIL", "USOIL", "UKOIL"]);
const KNOWN_EQUITY_BASES = new Set([
  "AAPL", "NVDA", "MSFT", "TSLA", "AMZN", "META", "GOOGL", "GOOG", "AMD",
  "COIN", "MSTR", "PLTR", "NFLX", "INTC", "ORCL", "CRM", "AVGO", "HOOD",
  "UBER", "ABNB", "SHOP", "SQ", "PYPL", "DIS", "BA", "JPM", "GS", "V", "MA",
  "WMT", "COST", "UNH", "LLY", "NVO", "ARM", "SMCI", "MU", "QCOM", "CRWD",
  "SNOW", "NET", "RBLX", "GME", "AMC", "BABA", "TSM", "ASML",
]);

const KNOWN_DISPLAY_NAMES: Record<string, string> = {
  BTC: "Bitcoin",
  ETH: "Ethereum",
  SOL: "Solana",
  XRP: "XRP",
  DOGE: "Dogecoin",
  ARB: "Arbitrum",
  OP: "Optimism",
  SUI: "Sui",
  AVAX: "Avalanche",
  LINK: "Chainlink",
  HYPE: "Hyperliquid",
  PEPE: "Pepe",
  WIF: "dogwifhat",
  AAVE: "Aave",
  UNI: "Uniswap",
  LTC: "Litecoin",
  BCH: "Bitcoin Cash",
  ADA: "Cardano",
  DOT: "Polkadot",
  ATOM: "Cosmos",
  NEAR: "NEAR Protocol",
  APT: "Aptos",
  SEI: "Sei",
  TIA: "Celestia",
  INJ: "Injective",
  TAO: "Bittensor",
  TON: "Toncoin",
  TRX: "TRON",
  BNB: "BNB",
  NVDA: "NVIDIA Corp",
  AAPL: "Apple Inc",
  MSFT: "Microsoft Corp",
  TSLA: "Tesla Inc",
  AMZN: "Amazon.com",
  META: "Meta Platforms",
  GOOGL: "Alphabet Inc",
  AMD: "AMD",
  COIN: "Coinbase Global",
  MSTR: "Strategy Inc",
  PLTR: "Palantir Technologies",
  HOOD: "Robinhood Markets",
  NFLX: "Netflix Inc",
  AVGO: "Broadcom Inc",
  SPY: "SPDR S&P 500 ETF",
  QQQ: "Invesco QQQ ETF",
  IWM: "iShares Russell 2000 ETF",
  SPX: "S&P 500 Index",
  NDX: "Nasdaq-100 Index",
  EUR: "Euro / US Dollar",
  GBP: "British Pound / US Dollar",
  XAU: "Gold / US Dollar",
  XAG: "Silver / US Dollar",
  WTI: "WTI Crude Oil",
  BRENT: "Brent Crude Oil",
};

interface ClassifiedVestMarket {
  assetClass: SymbolAssetClass;
  assetBadge: string;
  badgeColor: string;
  badgeText: string;
  name: string;
  shortLabel: string;
}

export function classifyVestSymbol(info: VestSymbolInfo): ClassifiedVestMarket {
  const symUpper = info.symbol.trim().toUpperCase();
  const baseUpper = (info.base || symUpper.split("-")[0] || symUpper).trim().toUpperCase();
  const catLower = (info.category ?? "").trim().toLowerCase();

  let assetClass: SymbolAssetClass = "Crypto";
  let assetBadge = "CRYPTO PERP";
  let badgeColor = "#14b8a6";
  let badgeText = "#0b0e14";

  if (
    catLower.includes("fx") ||
    catLower.includes("forex") ||
    catLower.includes("currency") ||
    KNOWN_FX_BASES.has(baseUpper) ||
    symUpper.startsWith("USD-JPY") ||
    symUpper.startsWith("USD-CHF") ||
    symUpper.startsWith("USD-CAD")
  ) {
    assetClass = "Forex";
    assetBadge = "FX PERP";
    badgeColor = "#2563eb";
    badgeText = "#ffffff";
  } else if (
    catLower.includes("commodit") ||
    catLower.includes("metal") ||
    catLower.includes("energy") ||
    KNOWN_COMMODITY_BASES.has(baseUpper)
  ) {
    assetClass = "Futures";
    assetBadge = "COMMODITY PERP";
    badgeColor = "#d97706";
    badgeText = "#ffffff";
  } else if (catLower.includes("index") || catLower.includes("indices") || KNOWN_INDEX_BASES.has(baseUpper)) {
    assetClass = "Indices";
    assetBadge = "INDEX PERP";
    badgeColor = "#b91c1c";
    badgeText = "#ffffff";
  } else if (catLower.includes("etf") || catLower.includes("fund") || KNOWN_ETF_BASES.has(baseUpper)) {
    assetClass = "Funds";
    assetBadge = "ETF PERP";
    badgeColor = "#0284c7";
    badgeText = "#ffffff";
  } else if (
    catLower.includes("equit") ||
    catLower.includes("stock") ||
    catLower.includes("rwa") ||
    KNOWN_EQUITY_BASES.has(baseUpper) ||
    (symUpper.endsWith("-USD-PERP") && !KNOWN_FX_BASES.has(baseUpper) && !KNOWN_COMMODITY_BASES.has(baseUpper))
  ) {
    assetClass = "Stocks";
    assetBadge = "EQUITY PERP";
    badgeColor = "#0ea5e9";
    badgeText = "#ffffff";
  }

  const knownName = KNOWN_DISPLAY_NAMES[baseUpper];
  const name =
    info.displayName && info.displayName.trim().length > 0
      ? info.displayName.trim()
      : knownName
        ? `${knownName} Perpetual`
        : `${baseUpper} / ${info.quote || "USD"} Perpetual`;

  const shortLabel = baseUpper.slice(0, 3);
  return { assetClass, assetBadge, badgeColor, badgeText, name, shortLabel };
}

function decimalsToTickSizeE9(decimals: number): bigint {
  const clamped = Math.max(0, Math.min(8, Math.floor(decimals)));
  return BigInt(Math.max(1, Math.round(10 ** (9 - clamped))));
}

export function vestSymbolInfoToMeta(info: VestSymbolInfo): SymbolMeta {
  const wireSymbol = info.symbol.trim().toUpperCase();
  const classified = classifyVestSymbol(info);
  const decimals =
    typeof info.priceDecimals === "number" && Number.isFinite(info.priceDecimals)
      ? Math.max(0, Math.min(8, Math.floor(info.priceDecimals)))
      : classified.assetClass === "Forex"
        ? 4
        : 2;

  return {
    symbol: wireSymbol,
    shortLabel: classified.shortLabel,
    name: classified.name,
    exchange: "VEST",
    assetClass: classified.assetClass,
    assetBadge: classified.assetBadge,
    defaultProvider: "vest_ws",
    providers: [{ providerId: "vest_ws", exchange: "VEST", feedSymbol: wireSymbol }],
    badgeColor: classified.badgeColor,
    badgeText: classified.badgeText,
    basePrice: 100,
    tickSizeE9: decimalsToTickSizeE9(decimals),
    decimals,
    seedChange: 0,
    seedChangePct: 0,
    delayedLabel: "Free Live",
  };
}

/**
 * Merge static `SYMBOL_CATALOG` entries with Vest Markets `exchangeInfo` symbols.
 * Existing canonical entries gain/update their `vest_ws` provider option; any
 * additional Vest perpetuals are appended as full `SymbolMeta` items.
 */
export function mergeCatalogWithVestSymbols(
  baseCatalog: readonly SymbolMeta[],
  vestInfos: readonly VestSymbolInfo[],
): SymbolMeta[] {
  const vestByCanonical = new Map<string, VestSymbolInfo>();
  const activeVestInfos: VestSymbolInfo[] = [];
  const seenWire = new Set<string>();

  for (const raw of vestInfos) {
    const wire = raw.symbol.trim().toUpperCase();
    if (!wire || seenWire.has(wire)) continue;
    const statusUpper = (raw.status ?? "TRADING").trim().toUpperCase();
    if (statusUpper === "DELISTED" || statusUpper === "INACTIVE") continue;
    seenWire.add(wire);
    activeVestInfos.push({ ...raw, symbol: wire });
    const canonical = mapVestSymbolToCanonical(wire).toUpperCase();
    vestByCanonical.set(canonical, { ...raw, symbol: wire });
    vestByCanonical.set(wire, { ...raw, symbol: wire });
  }

  const matchedWires = new Set<string>();
  const merged: SymbolMeta[] = baseCatalog.map((item) => {
    const upperSym = item.symbol.toUpperCase();
    const existingVestOpt = item.providers.find((p) => p.providerId === "vest_ws");
    const matched =
      vestByCanonical.get(upperSym) ??
      (existingVestOpt?.feedSymbol
        ? vestByCanonical.get(existingVestOpt.feedSymbol.toUpperCase())
        : undefined);

    if (!matched) return item;
    matchedWires.add(matched.symbol);

    if (existingVestOpt) {
      if (existingVestOpt.feedSymbol === matched.symbol) return item;
      return {
        ...item,
        providers: item.providers.map((p) =>
          p.providerId === "vest_ws" ? { ...p, feedSymbol: matched.symbol } : p,
        ),
      };
    }

    return {
      ...item,
      providers: [
        ...item.providers,
        { providerId: "vest_ws", exchange: "VEST", feedSymbol: matched.symbol },
      ],
    };
  });

  const extraMetas: SymbolMeta[] = [];
  for (const info of activeVestInfos) {
    if (matchedWires.has(info.symbol)) continue;
    const meta = vestSymbolInfoToMeta(info);
    extraMetas.push(meta);
    merged.push(meta);
  }

  registerDynamicSymbols(extraMetas);
  return merged;
}

interface VestCatalogCacheEntry {
  symbols: readonly VestSymbolInfo[];
  fetchedAtMs: number;
  source: "live" | "fallback";
}

let cachedEntry: VestCatalogCacheEntry | null = null;
let inFlightPromise: Promise<VestCatalogLoadResult> | null = null;

export function getCachedVestCatalog(): readonly VestSymbolInfo[] | null {
  if (!cachedEntry) return null;
  if (Date.now() - cachedEntry.fetchedAtMs > CACHE_TTL_MS) return null;
  return cachedEntry.symbols;
}

export function resetVestCatalogCache(): void {
  cachedEntry = null;
  inFlightPromise = null;
}

/**
 * Fetch and cache the full Vest Markets perpetual catalog from `/v3/exchangeInfo`
 * (falling back to `/v2/exchangeInfo`, and finally to `STATIC_VEST_SYMBOLS` if offline).
 */
export async function loadVestCatalog(options?: {
  force?: boolean;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<VestCatalogLoadResult> {
  const force = Boolean(options?.force);
  if (!force && cachedEntry && Date.now() - cachedEntry.fetchedAtMs <= CACHE_TTL_MS) {
    return { symbols: cachedEntry.symbols, source: "cache" };
  }
  if (!force && inFlightPromise && !options?.fetchImpl) {
    return inFlightPromise;
  }

  const run = (async (): Promise<VestCatalogLoadResult> => {
    try {
      let symbols = await fetchVestExchangeInfo({
        useV3: true,
        signal: options?.signal,
        fetchImpl: options?.fetchImpl,
      });
      if (symbols.length === 0) {
        symbols = await fetchVestExchangeInfo({
          useV3: false,
          signal: options?.signal,
          fetchImpl: options?.fetchImpl,
        });
      }
      if (symbols.length > 0) {
        cachedEntry = { symbols, fetchedAtMs: Date.now(), source: "live" };
        mergeCatalogWithVestSymbols(SYMBOL_CATALOG, symbols);
        return { symbols, source: "live" };
      }
    } catch {
      try {
        const v2Symbols = await fetchVestExchangeInfo({
          useV3: false,
          signal: options?.signal,
          fetchImpl: options?.fetchImpl,
        });
        if (v2Symbols.length > 0) {
          cachedEntry = { symbols: v2Symbols, fetchedAtMs: Date.now(), source: "live" };
          mergeCatalogWithVestSymbols(SYMBOL_CATALOG, v2Symbols);
          return { symbols: v2Symbols, source: "live" };
        }
      } catch {
        // Offline or network error — fall back cleanly to static Vest catalog.
      }
    }

    const fallbackSymbols = cachedEntry?.symbols ?? STATIC_VEST_SYMBOLS;
    mergeCatalogWithVestSymbols(SYMBOL_CATALOG, fallbackSymbols);
    return { symbols: fallbackSymbols, source: "fallback" };
  })();

  if (!options?.fetchImpl) {
    inFlightPromise = run;
    void run.finally(() => {
      if (inFlightPromise === run) inFlightPromise = null;
    });
  }

  return run;
}
