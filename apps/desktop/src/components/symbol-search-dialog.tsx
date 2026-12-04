import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import type { VestSymbolInfo } from "@allegedly/ipc-client";
import {
  getMarketProviderMeta,
  isProviderConfigured,
  MARKET_DATA_PROVIDERS,
  type MarketProviderConfigMap,
  type MarketProviderId,
  useDraggableDialog,
} from "@allegedly/ui-chrome";
import {
  SYMBOL_CATALOG,
  formatDisplaySymbol,
  type SymbolAssetClass,
  type SymbolMeta,
  type SymbolProviderOption,
} from "../data/symbols";
import {
  getCachedVestCatalog,
  loadVestCatalog,
  mergeCatalogWithVestSymbols,
  STATIC_VEST_SYMBOLS,
} from "../data/vest-catalog";

export type SymbolSearchMode = "switch" | "watchlist";
export type ProviderFilterId = "all" | MarketProviderId;

export interface SymbolSearchDialogProps {
  open: boolean;
  initialQuery?: string;
  initialProvider?: ProviderFilterId;
  mode?: SymbolSearchMode;
  watchlistSymbols: readonly string[];
  providerConfigs: MarketProviderConfigMap;
  onOpenChange: (open: boolean) => void;
  onSelectSymbol: (symbol: string, providerId: MarketProviderId) => void;
  onToggleWatchlist: (symbol: string, providerId: MarketProviderId) => void;
  onConfigureProvider: (providerId: MarketProviderId) => void;
  /** Optional custom fetch implementation for Vest exchangeInfo (used in tests). */
  vestFetchImpl?: typeof fetch;
}

const CATEGORIES: readonly ("All" | SymbolAssetClass)[] = [
  "All",
  "Stocks",
  "Funds",
  "Futures",
  "Forex",
  "Crypto",
  "Indices",
  "Bonds",
  "Options",
];

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const idx = text.toUpperCase().indexOf(q.toUpperCase());
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <span className="text-[#2962ff] dark:text-[#5b9cf6]">{text.slice(idx, idx + q.length)}</span>
      {text.slice(idx + q.length)}
    </>
  );
}

export function SymbolSearchDialog({
  open,
  initialQuery = "",
  initialProvider = "all",
  mode = "switch",
  watchlistSymbols,
  providerConfigs,
  onOpenChange,
  onSelectSymbol,
  onToggleWatchlist,
  onConfigureProvider,
  vestFetchImpl,
}: SymbolSearchDialogProps) {
  const [query, setQuery] = useState(initialQuery);
  const [providerFilter, setProviderFilter] = useState<ProviderFilterId>(initialProvider);
  const [category, setCategory] = useState<"All" | SymbolAssetClass>("All");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);
  const [vestSymbols, setVestSymbols] = useState<readonly VestSymbolInfo[]>(
    () => getCachedVestCatalog() ?? STATIC_VEST_SYMBOLS,
  );
  const [vestLoading, setVestLoading] = useState(false);
  const [subPrompt, setSubPrompt] = useState<{
    symbol: string;
    providerId: MarketProviderId;
    addToWatchlistOnly: boolean;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery(initialQuery);
      setProviderFilter(initialProvider);
      setCategory("All");
      setSelectedIndex(0);
      setExpandedSymbol(null);
      setSubPrompt(null);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (el) {
          el.focus();
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      });
    }
  }, [open, initialQuery, initialProvider]);

  useEffect(() => {
    if (!open) return;
    const cached = getCachedVestCatalog();
    if (cached && !vestFetchImpl) {
      setVestSymbols(cached);
      setVestLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setVestLoading(true);

    void loadVestCatalog({
      signal: controller.signal,
      fetchImpl: vestFetchImpl,
      force: Boolean(vestFetchImpl),
    }).then((result) => {
      if (cancelled) return;
      setVestSymbols(result.symbols);
      setVestLoading(false);
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, vestFetchImpl]);

  const fullCatalog = useMemo(
    () => mergeCatalogWithVestSymbols(SYMBOL_CATALOG, vestSymbols),
    [vestSymbols],
  );

  const providerCounts = useMemo(() => {
    const counts: Record<ProviderFilterId, number> = {
      all: fullCatalog.length,
      paper_sim: 0,
      vest_ws: 0,
      kraken_ws_v2: 0,
      coinbase_ws: 0,
      databento: 0,
      polygon: 0,
      tradovate: 0,
      ibkr: 0,
      alpaca: 0,
      dxfeed: 0,
      binance: 0,
      bybit: 0,
      oanda: 0,
    };
    for (const item of fullCatalog) {
      for (const opt of item.providers) {
        counts[opt.providerId] = (counts[opt.providerId] ?? 0) + 1;
      }
    }
    return counts;
  }, [fullCatalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fullCatalog.filter((item) => {
      if (
        providerFilter !== "all" &&
        !item.providers.some((p) => p.providerId === providerFilter)
      ) {
        return false;
      }
      if (category !== "All" && item.assetClass !== category) return false;
      if (!q) return true;
      if (item.symbol.toLowerCase().includes(q)) return true;
      if (formatDisplaySymbol(item.symbol).toLowerCase().includes(q)) return true;
      if (item.name.toLowerCase().includes(q)) return true;
      if (item.exchange.toLowerCase().includes(q)) return true;
      if (item.assetClass.toLowerCase().includes(q)) return true;
      if (item.assetBadge.toLowerCase().includes(q)) return true;
      return item.providers.some((p) => {
        const pm = getMarketProviderMeta(p.providerId);
        return (
          pm.name.toLowerCase().includes(q) ||
          pm.shortTag.toLowerCase().includes(q) ||
          p.exchange.toLowerCase().includes(q) ||
          (p.feedSymbol ? p.feedSymbol.toLowerCase().includes(q) : false)
        );
      });
    });
  }, [fullCatalog, providerFilter, query, category]);

  useEffect(() => {
    setSelectedIndex(0);
    setExpandedSymbol(null);
  }, [query, category, providerFilter]);

  const resolveRowProvider = (item: SymbolMeta): SymbolProviderOption => {
    if (providerFilter !== "all") {
      const matched = item.providers.find((p) => p.providerId === providerFilter);
      if (matched) return matched;
    }
    return item.providers[0];
  };

  const handleActivate = (
    item: SymbolMeta,
    providerId: MarketProviderId,
    addToWatchlistOnly = false,
  ) => {
    const prov = getMarketProviderMeta(providerId);
    const ready = isProviderConfigured(providerId, providerConfigs);
    if (prov.requiresSubscription && !ready) {
      setSubPrompt({
        symbol: item.symbol,
        providerId,
        addToWatchlistOnly,
      });
      return;
    }
    if (addToWatchlistOnly || mode === "watchlist") {
      onToggleWatchlist(item.symbol, providerId);
      if (mode === "watchlist") return;
    }
    onSelectSymbol(item.symbol, providerId);
    onOpenChange(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (subPrompt) {
      if (e.key === "Escape") {
        e.preventDefault();
        setSubPrompt(null);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(Math.max(0, filtered.length - 1), prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === "Enter" && filtered[selectedIndex]) {
      e.preventDefault();
      const row = filtered[selectedIndex];
      const activeProvider =
        providerFilter !== "all" ? providerFilter : row.defaultProvider;
      handleActivate(row, activeProvider, mode === "watchlist");
    } else if (e.key === "Escape") {
      e.preventDefault();
      onOpenChange(false);
    }
  };

  const activeProviderMeta =
    providerFilter === "all" ? null : getMarketProviderMeta(providerFilter);
  const dialogDrag = useDraggableDialog(open);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="fixed inset-0 z-50 bg-transparent" />
      <DialogContent
        onKeyDown={handleKeyDown}
        style={dialogDrag.dialogStyle}
        className="fixed left-1/2 top-[8vh] z-50 flex max-h-[82vh] w-[min(800px,94vw)] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#14161c)] text-[var(--app-text,#d1d4dc)] shadow-[0_28px_72px_rgba(0,0,0,0.58)]"
      >
        <DialogTitle className="sr-only">
          {mode === "watchlist" ? "Add Symbol to Watchlist" : "Symbol Search"}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Search symbols across Crypto, Futures, Stocks, ETFs, Forex, Indices, Bonds, and Options with market data provider filter tabs.
        </DialogDescription>

        {/* Search Input Row (drag handle on empty bar area) */}
        <div
          {...dialogDrag.dragHandleProps}
          className="flex h-14 shrink-0 items-center gap-3 border-b border-[var(--app-border,#262a34)] px-4"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="h-[18px] w-[18px] shrink-0 text-[var(--app-muted,#868993)]"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <circle cx="9" cy="9" r="5.5" />
            <path d="m13.2 13.2 3.8 3.8" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search symbol or provider"
            placeholder={
              activeProviderMeta
                ? `Search ${activeProviderMeta.name} symbols...`
                : mode === "watchlist"
                  ? "Add symbol to watchlist (e.g. NQ1!, NVDA, BTC/USD)..."
                  : "Search symbol, company, or provider (e.g. MNQ, NVDA, Vest, Kraken, CME)..."
            }
            className="min-w-0 flex-1 !border-0 !bg-transparent text-[15px] font-medium text-[var(--app-text-strong,#f0f3fa)] placeholder:text-[var(--app-muted,#6c717e)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="rounded px-2 py-1 text-[12px] font-medium text-[var(--app-muted,#9598a1)] hover:bg-[var(--app-hover-bg,#232733)] hover:text-[var(--app-text-strong,#f0f3fa)]"
            >
              Clear
            </button>
          )}
          <span className="h-5 w-px bg-[var(--app-border,#262a34)]" aria-hidden="true" />
          <button
            type="button"
            aria-label="Close symbol search"
            onClick={() => onOpenChange(false)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--app-muted,#868993)] hover:bg-[var(--app-hover-bg,#232733)] hover:text-[var(--app-text-strong,#f0f3fa)]"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Data Provider Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter by data provider"
          className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--app-border,#23262f)] bg-[var(--app-panel-bg,#101218)] px-4 py-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={providerFilter === "all"}
            onClick={() => setProviderFilter("all")}
            className={
              providerFilter === "all"
                ? "flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2962ff] px-2.5 py-1 text-[12px] font-semibold text-white shadow-xs transition-colors"
                : "flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#1c202a)] px-2.5 py-1 text-[12px] font-medium text-[var(--app-text,#b2b5be)] transition-colors hover:bg-[var(--app-hover-bg,#262b38)] hover:text-[var(--app-text-strong,#f0f3fa)]"
            }
          >
            All
            <span
              className={
                providerFilter === "all"
                  ? "rounded-full bg-white/20 px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums text-white"
                  : "rounded-full bg-[var(--app-hover-bg,#262b38)] px-1.5 py-0.2 font-mono text-[10px] font-medium tabular-nums text-[var(--app-muted,#868993)]"
              }
            >
              {providerCounts.all}
            </span>
          </button>

          {MARKET_DATA_PROVIDERS.map((prov) => {
            const active = providerFilter === prov.id;
            const count = providerCounts[prov.id] ?? 0;
            const isLoadingThis = prov.id === "vest_ws" && vestLoading;
            return (
              <button
                key={prov.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setProviderFilter(prov.id)}
                className={
                  active
                    ? "flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2962ff] px-2.5 py-1 text-[12px] font-semibold text-white shadow-xs transition-colors"
                    : "flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#1c202a)] px-2.5 py-1 text-[12px] font-medium text-[var(--app-text,#b2b5be)] transition-colors hover:bg-[var(--app-hover-bg,#262b38)] hover:text-[var(--app-text-strong,#f0f3fa)]"
                }
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: active ? "#ffffff" : prov.badgeColor }}
                />
                {prov.name}
                <span
                  aria-label={isLoadingThis ? "Loading catalog" : undefined}
                  className={
                    active
                      ? "rounded-full bg-white/20 px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums text-white"
                      : "rounded-full bg-[var(--app-hover-bg,#262b38)] px-1.5 py-0.2 font-mono text-[10px] font-medium tabular-nums text-[var(--app-muted,#868993)]"
                  }
                >
                  {isLoadingThis ? "…" : count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Asset Category Filter Pills */}
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--app-border,#23262f)] px-4 py-2">
          {category !== "All" ? (
            <>
              <button
                type="button"
                onClick={() => setCategory("All")}
                className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#2962ff] px-3 py-1 text-[12px] font-semibold text-white"
              >
                <span>{category}</span>
                <span aria-hidden="true" className="text-[11px] opacity-85">×</span>
              </button>
              <span className="mx-1 h-4 w-px bg-[var(--app-border,#2c303a)]" aria-hidden="true" />
              {CATEGORIES.filter((c) => c !== "All" && c !== category).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className="shrink-0 rounded-full border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#1c202a)] px-3 py-1 text-[12px] font-medium text-[var(--app-text,#b2b5be)] hover:bg-[var(--app-hover-bg,#262b38)] hover:text-[var(--app-text-strong,#f0f3fa)]"
                >
                  {cat}
                </button>
              ))}
            </>
          ) : (
            CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={
                    active
                      ? "shrink-0 rounded-full bg-[#2962ff] px-3 py-1 text-[12px] font-semibold text-white"
                      : "shrink-0 rounded-full border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#1c202a)] px-3 py-1 text-[12px] font-medium text-[var(--app-text,#b2b5be)] hover:bg-[var(--app-hover-bg,#262b38)] hover:text-[var(--app-text-strong,#f0f3fa)]"
                  }
                >
                  {cat}
                </button>
              );
            })
          )}
        </div>

        {/* Subscription Required Inline Modal Banner */}
        {subPrompt && (() => {
          const prov = getMarketProviderMeta(subPrompt.providerId);
          return (
            <div
              role="alertdialog"
              aria-label="Subscription required"
              className="mx-4 mt-3 flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-[12px]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-amber-500 dark:text-amber-300">
                    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <rect x="3.5" y="7" width="9" height="6.5" rx="1.2" />
                      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
                    </svg>
                    <span>
                      {prov.name} subscription / API key required for live {subPrompt.symbol}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--app-text,#d1c7b0)]">
                    {prov.subscriptionNote}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss subscription notice"
                  onClick={() => setSubPrompt(null)}
                  className="text-[var(--app-muted,#9598a1)] hover:text-[var(--app-text-strong,#f0f3fa)]"
                >
                  ×
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const pid = subPrompt.providerId;
                    setSubPrompt(null);
                    onOpenChange(false);
                    onConfigureProvider(pid);
                  }}
                  className="h-8 rounded-md bg-[#2962ff] px-3.5 text-[12px] font-semibold text-white hover:bg-[#1e53e5]"
                >
                  Configure {prov.name} Key
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sym = subPrompt.symbol;
                    const wlOnly = subPrompt.addToWatchlistOnly;
                    setSubPrompt(null);
                    if (wlOnly || mode === "watchlist") {
                      onToggleWatchlist(sym, "paper_sim");
                    }
                    if (!wlOnly && mode !== "watchlist") {
                      onSelectSymbol(sym, "paper_sim");
                      onOpenChange(false);
                    }
                  }}
                  className="h-8 rounded-md border border-[var(--app-border,#363a45)] bg-[var(--app-panel-bg,#1e222d)] px-3.5 text-[12px] font-medium text-[var(--app-text-strong,#e6e8ee)] hover:bg-[var(--app-hover-bg,#2a2e39)]"
                >
                  Open in Paper Sim (Free)
                </button>
              </div>
            </div>
          );
        })()}

        {/* Results List */}
        <div className="min-h-[260px] flex-1 overflow-y-auto px-2 py-2">
          {filtered.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center gap-1.5 text-center">
              <div className="text-[13px] font-medium text-[var(--app-text,#b2b5be)]">
                {query.trim()
                  ? `No symbols match "${query}"${activeProviderMeta ? ` in ${activeProviderMeta.name}` : ""}`
                  : activeProviderMeta
                    ? `No ${category !== "All" ? `${category} ` : ""}symbols available for ${activeProviderMeta.name}`
                    : "No symbols match the current filters"}
              </div>
              <div className="text-[11px] text-[var(--app-muted,#787b86)]">
                Try BTC, NQ1!, MNQ1!, ES1!, NVDA, AAPL, SPY, EUR/USD, Vest, Kraken, or CME
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              {filtered.map((item, idx) => {
                const isSelected = idx === selectedIndex;
                const inWatchlist = watchlistSymbols.includes(item.symbol);
                const activeOpt = resolveRowProvider(item);
                const primaryProv = getMarketProviderMeta(activeOpt.providerId);
                const primaryConfigured = isProviderConfigured(activeOpt.providerId, providerConfigs);
                const extraCount = Math.max(0, item.providers.length - 1);
                const isExpanded = expandedSymbol === item.symbol;
                const displaySym = formatDisplaySymbol(item.symbol);
                const showFeedSymbol =
                  providerFilter !== "all" &&
                  activeOpt.feedSymbol &&
                  activeOpt.feedSymbol.toUpperCase() !== displaySym.toUpperCase();

                return (
                  <div
                    key={item.symbol}
                    className={
                      isSelected
                        ? "rounded-xl bg-[var(--app-active-bg,#222734)]"
                        : "rounded-xl hover:bg-[var(--app-hover-bg,#1c202b)]"
                    }
                  >
                    <div className="flex items-center justify-between gap-3 px-3 py-2">
                      <button
                        type="button"
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => handleActivate(item, activeOpt.providerId, false)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: item.badgeColor, color: item.badgeText }}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                        >
                          {item.shortLabel.slice(0, 3)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-semibold text-[var(--app-text-strong,#f0f3fa)]">
                              <HighlightMatch text={formatDisplaySymbol(item.symbol)} query={query} />
                            </span>
                            {showFeedSymbol && (
                              <span className="rounded border border-[var(--app-border,#2c303a)] px-1.5 py-0.5 font-mono text-[9px] font-medium text-[var(--app-muted,#9aa1b2)]">
                                <HighlightMatch text={activeOpt.feedSymbol!} query={query} />
                              </span>
                            )}
                            <span className="rounded bg-[var(--app-hover-bg,#262b38)] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide text-[var(--app-muted,#9aa1b2)]">
                              {item.assetBadge}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-[var(--app-muted,#868993)]">
                            <HighlightMatch text={item.name} query={query} />
                          </div>
                        </div>
                      </button>

                      {/* Right Cluster: Provider + Subscription Badge + Multi-provider Expander + Watchlist + */}
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-medium text-[var(--app-muted,#b2b5be)]">
                            {activeOpt.exchange}
                          </span>
                          <span
                            className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                            style={{
                              backgroundColor: `${primaryProv.badgeColor}26`,
                              color: "var(--app-text-strong, #e6e8ee)",
                              border: `1px solid ${primaryProv.badgeColor}66`,
                            }}
                          >
                            {primaryProv.shortTag}
                          </span>
                          {primaryProv.requiresSubscription && !primaryConfigured ? (
                            <span
                              title="Subscription or API key required"
                              className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-500 dark:text-amber-300"
                            >
                              Sub
                            </span>
                          ) : (
                            <span
                              title={primaryProv.requiresSubscription ? "Provider configured" : "Free built-in feed"}
                              className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-400"
                            >
                              {primaryProv.requiresSubscription ? "Ready" : "Free"}
                            </span>
                          )}
                        </div>

                        {extraCount > 0 && (
                          <button
                            type="button"
                            aria-label={`Show ${extraCount} more providers for ${item.symbol}`}
                            aria-expanded={isExpanded}
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedSymbol((curr) => (curr === item.symbol ? null : item.symbol));
                            }}
                            className="flex h-6 items-center gap-0.5 rounded-full border border-[var(--app-border,#343946)] bg-[var(--app-panel-bg,#1a1e28)] px-2 text-[11px] font-medium text-[var(--app-text,#d1d4dc)] hover:bg-[var(--app-hover-bg,#262b38)] hover:text-[var(--app-text-strong,#f0f3fa)]"
                          >
                            <span>+{extraCount}</span>
                            <span className="text-[9px]">{isExpanded ? "▴" : "▾"}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          title={inWatchlist ? "Remove from Watchlist" : "Add to Watchlist"}
                          aria-label={inWatchlist ? `Remove ${item.symbol} from watchlist` : `Add ${item.symbol} to watchlist`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleWatchlist(item.symbol, activeOpt.providerId);
                          }}
                          className={
                            inWatchlist
                              ? "flex h-7 w-7 items-center justify-center rounded-md bg-[#2962ff]/20 text-[#2962ff] dark:text-[#5b9cf6] hover:bg-[#2962ff]/30"
                              : "flex h-7 w-7 items-center justify-center rounded-md text-[var(--app-muted,#868993)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-[var(--app-text-strong,#f0f3fa)]"
                          }
                        >
                          {inWatchlist ? (
                            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : (
                            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M8 3.5v9M3.5 8h9" strokeLinecap="round" />
                            </svg>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expanded Multi-Provider Picker */}
                    {isExpanded && (
                      <div className="border-t border-[var(--app-border,#262b38)] bg-[var(--app-panel-bg,#11141b)] px-3 py-2">
                        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--app-muted,#787b86)]">
                          Available Providers for {item.symbol}
                        </div>
                        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                          {item.providers.map((opt) => {
                            const pm = getMarketProviderMeta(opt.providerId);
                            const ready = isProviderConfigured(opt.providerId, providerConfigs);
                            return (
                              <button
                                key={opt.providerId}
                                type="button"
                                onClick={() => handleActivate(item, opt.providerId, false)}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--app-border,#262a34)] bg-[var(--app-surface-bg,#171a22)] px-2.5 py-1.5 text-left hover:bg-[var(--app-hover-bg,#1e222d)]"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: pm.badgeColor }}
                                  />
                                  <div className="min-w-0">
                                    <div className="truncate text-[12px] font-medium text-[var(--app-text-strong,#f0f3fa)]">
                                      {pm.name}
                                    </div>
                                    <div className="truncate text-[10px] text-[var(--app-muted,#787b86)]">
                                      {opt.exchange}{opt.feedSymbol ? ` · ${opt.feedSymbol}` : ""}
                                    </div>
                                  </div>
                                </div>
                                {pm.requiresSubscription && !ready ? (
                                  <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-500 dark:text-amber-300">
                                    Sub req
                                  </span>
                                ) : (
                                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-400">
                                    {pm.requiresSubscription ? "Connected" : "Free"}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex h-9 shrink-0 items-center justify-between border-t border-[var(--app-border,#23262f)] bg-[var(--app-panel-bg,#101218)] px-4 text-[11px] text-[var(--app-muted,#787b86)]">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
            <span>Esc Close</span>
          </div>
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onConfigureProvider("databento");
            }}
            className="font-medium text-[#2962ff] hover:underline dark:text-[#5b9cf6]"
          >
            Manage Data Providers &amp; API Keys →
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
