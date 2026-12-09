import { useEffect, useMemo, useState } from "react";
import {
  decodeFrameHeader,
  decodeLiveL2BookBatch,
  decodeLiveTradeBatch,
  FrameType,
  unpackTradeFlags,
  type TransportAdapter,
} from "@avalon/ipc-client";
import { UiButton, UiInput, UiSelect } from "@avalon/ui-chrome";
import { formatDisplaySymbol } from "../data/symbols";
import {
  fetchDeribitOptionsSnapshot,
  resolveDeribitCurrency,
  type DeribitOptionsSnapshot,
} from "../data/deribit-options";
import {
  TERMINAL_WIDGET_CATALOG,
  type TerminalWidgetItem,
  type TerminalWidgetKind,
} from "../workspaces/workspace-store";

export interface WidgetsPanelProps {
  symbol: string;
  transport: TransportAdapter;
  widgets: readonly TerminalWidgetItem[];
  onWidgetsChange: (next: TerminalWidgetItem[]) => void;
  onCollapse?: () => void;
}

interface LiveBookLevel {
  price: number;
  qty: number;
}

interface LiveTapePrint {
  id: number;
  tsMs: number;
  price: number;
  qty: number;
  side: "buy" | "sell";
}

function fmtCompact(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  if (abs >= 100) return v.toFixed(0);
  if (abs >= 1) return v.toFixed(2);
  return v.toFixed(4);
}

export function WidgetsPanel({
  symbol,
  transport,
  widgets,
  onWidgetsChange,
  onCollapse,
}: WidgetsPanelProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [bids, setBids] = useState<LiveBookLevel[]>([]);
  const [asks, setAsks] = useState<LiveBookLevel[]>([]);
  const [obDelta, setObDelta] = useState<{ bidAdded: number; askAdded: number }>({
    bidAdded: 0,
    askAdded: 0,
  });
  const [volStats, setVolStats] = useState<{ buy: number; sell: number }>({ buy: 0, sell: 0 });
  const [prints, setPrints] = useState<LiveTapePrint[]>([]);
  const [tradesPerSec, setTradesPerSec] = useState<number>(0);
  const [optionsSnap, setOptionsSnap] = useState<DeribitOptionsSnapshot | null>(null);

  const hasOptionsWidget = widgets.some((w) => w.kind === "options_dashboard");
  useEffect(() => {
    if (!hasOptionsWidget) return;
    const ccy = resolveDeribitCurrency(symbol) ?? "BTC";
    const abort = new AbortController();
    const pull = () => {
      void fetchDeribitOptionsSnapshot(ccy, abort.signal).then((snap) => {
        if (!abort.signal.aborted && snap) setOptionsSnap(snap);
      });
    };
    pull();
    const timer = window.setInterval(pull, 60_000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [hasOptionsWidget, symbol]);

  // Subscribe to live transport frames for the widget grid
  useEffect(() => {
    const bidMap = new Map<number, number>();
    const askMap = new Map<number, number>();
    let seqId = 1;
    let buySum = 0;
    let sellSum = 0;
    let bidDeltaAcc = 0;
    let askDeltaAcc = 0;
    const recent: LiveTapePrint[] = [];
    let dirty = false;

    const unsub = transport.subscribeBinary(1, (buf) => {
      const hdr = decodeFrameHeader(buf);
      if (hdr.frameType === FrameType.LIVE_L2_BOOK_BATCH) {
        const { levels } = decodeLiveL2BookBatch(buf);
        for (const u of levels) {
          const px = Number(u.priceE9) / 1e9;
          const qty = Number(u.qtyE9) / 1e9;
          if (!Number.isFinite(px) || px <= 0) continue;
          const isBid = (u.sideActionFlags & 0x01) === 0;
          const target = isBid ? bidMap : askMap;
          const prev = target.get(px) ?? 0;
          const diff = qty - prev;
          if (isBid) bidDeltaAcc += diff;
          else askDeltaAcc += diff;
          if (qty <= 0) target.delete(px);
          else target.set(px, qty);
        }
        dirty = true;
      } else if (hdr.frameType === FrameType.LIVE_TRADE_BATCH) {
        const { trades } = decodeLiveTradeBatch(buf);
        for (const t of trades) {
          const px = Number(t.priceE9) / 1e9;
          const qty = Number(t.qtyE9) / 1e9;
          if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
          const { side } = unpackTradeFlags(t.flags);
          const isBuy = side !== 2;
          if (isBuy) buySum += qty;
          else sellSum += qty;
          recent.unshift({
            id: seqId++,
            tsMs: t.tsNs > 0n ? Number(t.tsNs / 1_000_000n) : Date.now(),
            price: px,
            qty,
            side: isBuy ? "buy" : "sell",
          });
        }
        if (recent.length > 80) recent.length = 80;
        dirty = true;
      }
    });

    const flush = window.setInterval(() => {
      if (!dirty) return;
      dirty = false;
      const sortedBids = [...bidMap.entries()]
        .map(([price, qty]) => ({ price, qty }))
        .sort((a, b) => b.price - a.price)
        .slice(0, 12);
      const sortedAsks = [...askMap.entries()]
        .map(([price, qty]) => ({ price, qty }))
        .sort((a, b) => a.price - b.price)
        .slice(0, 12);
      setBids(sortedBids);
      setAsks(sortedAsks);
      setObDelta({ bidAdded: bidDeltaAcc, askAdded: askDeltaAcc });
      setVolStats({ buy: buySum, sell: sellSum });
      setPrints([...recent]);
      const cutoff = Date.now() - 10_000;
      const recentCount = recent.filter((r) => r.tsMs >= cutoff).length;
      setTradesPerSec(recentCount / 10);
    }, 350);

    return () => {
      unsub();
      window.clearInterval(flush);
    };
  }, [transport, symbol]);

  const liquidityWithin25 = useMemo(() => {
    const bestBid = bids[0]?.price ?? 0;
    const bestAsk = asks[0]?.price ?? 0;
    const mid = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : bestBid || bestAsk;
    if (mid <= 0) return { bidQty: 0, askQty: 0 };
    const lowBound = mid * 0.975;
    const highBound = mid * 1.025;
    const bidQty = bids.filter((b) => b.price >= lowBound).reduce((s, b) => s + b.qty, 0);
    const askQty = asks.filter((a) => a.price <= highBound).reduce((s, a) => s + a.qty, 0);
    return { bidQty, askQty };
  }, [bids, asks]);

  const addWidget = (kind: TerminalWidgetKind) => {
    const item: TerminalWidgetItem = {
      id: `w-${kind}-${Date.now().toString(36)}`,
      kind,
      tapeSide: kind === "whale_tape" ? "all" : undefined,
      tapeMinQty: kind === "whale_tape" ? 0 : undefined,
      unit: kind === "orderbook" ? "coin" : undefined,
    };
    onWidgetsChange([...widgets, item]);
    setAddMenuOpen(false);
  };

  const duplicateWidget = (idx: number) => {
    const src = widgets[idx];
    if (!src) return;
    const copy: TerminalWidgetItem = {
      ...src,
      id: `w-${src.kind}-${Date.now().toString(36)}`,
    };
    const next = [...widgets];
    next.splice(idx + 1, 0, copy);
    onWidgetsChange(next);
  };

  const moveWidget = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= widgets.length) return;
    const next = [...widgets];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    onWidgetsChange(next);
  };

  const removeWidget = (id: string) => {
    onWidgetsChange(widgets.filter((w) => w.id !== id));
  };

  const updateWidget = (id: string, patch: Partial<TerminalWidgetItem>) => {
    onWidgetsChange(widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  };

  const activeKinds = new Set(widgets.map((w) => w.kind));

  return (
    <section
      aria-label="Composable Terminal Widget Grid"
      className="flex h-full w-full flex-col bg-[var(--app-panel-bg,#12141a)] text-xs text-[var(--app-text,#d1d4dc)] select-none"
    >
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--app-border,#2a2e39)] px-3">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold text-[var(--app-text-strong,#f0f3fa)]">
            Workspace Widgets
          </span>
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[var(--app-muted,#868c9b)]">
            {widgets.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {widgets.length > 0 && (
            <button
              type="button"
              onClick={() => onWidgetsChange([])}
              className="rounded px-1.5 py-0.5 text-[10px] text-[var(--app-muted,#868c9b)] hover:bg-white/[0.06] hover:text-rose-400"
            >
              Clear all
            </button>
          )}
          {onCollapse && (
            <button
              type="button"
              aria-label="Collapse widgets panel"
              onClick={onCollapse}
              className="flex h-6 w-6 items-center justify-center rounded text-[var(--app-muted,#868c9b)] hover:bg-white/[0.06] hover:text-white"
            >
              ×
            </button>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {widgets.length === 0 && (
          <div className="rounded-lg border border-dashed border-[var(--app-border,#2a2e39)] p-4 text-center text-[11px] text-[var(--app-muted,#787b86)]">
            No widgets docked. Click <strong>+ Add Widget</strong> below to build your order-flow desk.
          </div>
        )}

        {widgets.map((w, idx) => {
          const meta = TERMINAL_WIDGET_CATALOG.find((c) => c.kind === w.kind);
          const displaySym = formatDisplaySymbol(w.pinnedSymbol || symbol);

          return (
            <div
              key={w.id}
              className="overflow-hidden rounded-lg border border-[var(--app-border,#252830)] bg-[var(--app-surface-bg,#16181f)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--app-border,#252830)] px-2.5 py-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-[11px] font-semibold text-[var(--app-text-strong,#f4f4f5)]">
                    {meta?.name ?? w.kind}
                  </span>
                  <span className="rounded bg-white/[0.06] px-1 py-0.2 text-[9px] font-mono text-[var(--app-muted,#868c9b)]">
                    {displaySym}
                  </span>
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveWidget(idx, -1)}
                    title="Move up"
                    className="rounded px-1 text-[10px] text-[var(--app-muted,#868c9b)] hover:bg-white/[0.06] disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={idx === widgets.length - 1}
                    onClick={() => moveWidget(idx, 1)}
                    title="Move down"
                    className="rounded px-1 text-[10px] text-[var(--app-muted,#868c9b)] hover:bg-white/[0.06] disabled:opacity-30"
                  >
                    ↓
                  </button>
                  {meta?.allowMultiple && (
                    <button
                      type="button"
                      onClick={() => duplicateWidget(idx)}
                      title="Duplicate widget"
                      className="rounded px-1 text-[10px] text-[var(--app-muted,#868c9b)] hover:bg-white/[0.06]"
                    >
                      Dup
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeWidget(w.id)}
                    title="Remove widget"
                    className="rounded px-1 text-[10px] text-[var(--app-muted,#868c9b)] hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    ×
                  </button>
                </div>
              </div>

              <div className="p-2.5 text-[11px]">
                {w.kind === "volume_stats" && (() => {
                  const total = volStats.buy + volStats.sell;
                  const buyPct = total > 0 ? (volStats.buy / total) * 100 : 50;
                  const delta = volStats.buy - volStats.sell;
                  return (
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono text-[10px]">
                        <span className="text-emerald-400">Buy {fmtCompact(volStats.buy)}</span>
                        <span className={delta >= 0 ? "text-emerald-300" : "text-rose-400"}>
                          Δ {delta >= 0 ? "+" : ""}{fmtCompact(delta)}
                        </span>
                        <span className="text-rose-400">Sell {fmtCompact(volStats.sell)}</span>
                      </div>
                      <div className="flex h-2 overflow-hidden rounded-full bg-rose-500/40">
                        <div
                          className="h-full bg-emerald-500/80 transition-all"
                          style={{ width: `${buyPct.toFixed(1)}%` }}
                        />
                      </div>
                    </div>
                  );
                })()}

                {w.kind === "liquidity_stats" && (() => {
                  const total = liquidityWithin25.bidQty + liquidityWithin25.askQty;
                  const bidPct = total > 0 ? (liquidityWithin25.bidQty / total) * 100 : 50;
                  return (
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono text-[10px]">
                        <span className="text-emerald-400">
                          Bids ±2.5%: {fmtCompact(liquidityWithin25.bidQty)}
                        </span>
                        <span className="text-rose-400">
                          Asks ±2.5%: {fmtCompact(liquidityWithin25.askQty)}
                        </span>
                      </div>
                      <div className="flex h-2 overflow-hidden rounded-full bg-rose-500/40">
                        <div
                          className="h-full bg-emerald-500/80 transition-all"
                          style={{ width: `${bidPct.toFixed(1)}%` }}
                        />
                      </div>
                    </div>
                  );
                })()}

                {w.kind === "ob_delta" && (() => {
                  const net = obDelta.bidAdded - obDelta.askAdded;
                  return (
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                      <div className="rounded bg-emerald-500/10 px-1.5 py-1 text-emerald-300">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Bid Δ</div>
                        <div>{obDelta.bidAdded >= 0 ? "+" : ""}{fmtCompact(obDelta.bidAdded)}</div>
                      </div>
                      <div className="rounded bg-rose-500/10 px-1.5 py-1 text-rose-300">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Ask Δ</div>
                        <div>{obDelta.askAdded >= 0 ? "+" : ""}{fmtCompact(obDelta.askAdded)}</div>
                      </div>
                      <div className="rounded bg-white/[0.04] px-1.5 py-1">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Net</div>
                        <div className={net >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {net >= 0 ? "+" : ""}{fmtCompact(net)}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {w.kind === "orderbook" && (() => {
                  const topAsks = asks.slice(0, 5).reverse();
                  const topBids = bids.slice(0, 5);
                  const maxQ = Math.max(
                    1e-9,
                    ...topAsks.map((a) => a.qty),
                    ...topBids.map((b) => b.qty),
                  );
                  return (
                    <div className="space-y-1 font-mono text-[10px]">
                      {topAsks.map((a) => (
                        <div key={`a-${a.price}`} className="relative flex justify-between px-1 py-0.5">
                          <div
                            className="absolute inset-y-0 right-0 bg-rose-500/15"
                            style={{ width: `${Math.min(100, (a.qty / maxQ) * 100)}%` }}
                          />
                          <span className="relative text-rose-400">{a.price.toFixed(2)}</span>
                          <span className="relative">{fmtCompact(w.unit === "usd" ? a.qty * a.price : a.qty)}</span>
                        </div>
                      ))}
                      <div className="border-y border-[var(--app-border,#252830)] py-0.5 text-center text-[9px] text-[var(--app-muted,#868c9b)]">
                        Spread: {asks[0] && bids[0] ? (asks[0].price - bids[0].price).toFixed(2) : "—"}
                      </div>
                      {topBids.map((b) => (
                        <div key={`b-${b.price}`} className="relative flex justify-between px-1 py-0.5">
                          <div
                            className="absolute inset-y-0 right-0 bg-emerald-500/15"
                            style={{ width: `${Math.min(100, (b.qty / maxQ) * 100)}%` }}
                          />
                          <span className="relative text-emerald-400">{b.price.toFixed(2)}</span>
                          <span className="relative">{fmtCompact(w.unit === "usd" ? b.qty * b.price : b.qty)}</span>
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {w.kind === "market_stats" && (() => {
                  const bestBid = bids[0]?.price ?? 0;
                  const bestAsk = asks[0]?.price ?? 0;
                  const mid = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : 0;
                  const spreadBps = mid > 0 ? ((bestAsk - bestBid) / mid) * 10_000 : 0;
                  const totLiq = liquidityWithin25.bidQty + liquidityWithin25.askQty;
                  const imbPct = totLiq > 0 ? ((liquidityWithin25.bidQty - liquidityWithin25.askQty) / totLiq) * 100 : 0;
                  return (
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                      <div className="rounded bg-white/[0.04] px-1.5 py-1">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Rate</div>
                        <div>{tradesPerSec.toFixed(1)}/s</div>
                      </div>
                      <div className="rounded bg-white/[0.04] px-1.5 py-1">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Spread</div>
                        <div>{spreadBps.toFixed(2)} bp</div>
                      </div>
                      <div className="rounded bg-white/[0.04] px-1.5 py-1">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Book Imb</div>
                        <div className={imbPct >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {imbPct >= 0 ? "+" : ""}{imbPct.toFixed(0)}%
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {w.kind === "options_dashboard" && (
                  optionsSnap ? (
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                      <div className="rounded bg-white/[0.04] px-1.5 py-1">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Net GEX ({optionsSnap.currency})</div>
                        <div className={optionsSnap.netGexUsd >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {optionsSnap.netGexUsd >= 0 ? "+" : "-"}${fmtCompact(Math.abs(optionsSnap.netGexUsd))}
                        </div>
                      </div>
                      <div className="rounded bg-white/[0.04] px-1.5 py-1">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Gamma Flip</div>
                        <div className="text-amber-300">
                          {optionsSnap.gammaFlip ? Math.round(optionsSnap.gammaFlip).toLocaleString("en-US") : "—"}
                        </div>
                      </div>
                      <div className="rounded bg-emerald-500/10 px-1.5 py-1 text-emerald-300">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Call Wall</div>
                        <div>{optionsSnap.callWall ? Math.round(optionsSnap.callWall).toLocaleString("en-US") : "—"}</div>
                      </div>
                      <div className="rounded bg-rose-500/10 px-1.5 py-1 text-rose-300">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Put Wall</div>
                        <div>{optionsSnap.putWall ? Math.round(optionsSnap.putWall).toLocaleString("en-US") : "—"}</div>
                      </div>
                      <div className="rounded bg-white/[0.04] px-1.5 py-1">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Front ATM IV</div>
                        <div>{optionsSnap.frontAtmIvPct !== null ? `${optionsSnap.frontAtmIvPct.toFixed(1)}%` : "—"}</div>
                      </div>
                      <div className="rounded bg-indigo-500/10 px-1.5 py-1 text-indigo-300">
                        <div className="text-[9px] text-[var(--app-muted,#868c9b)]">Expected Move</div>
                        <div>{optionsSnap.frontExpectedMovePct !== null ? `±${optionsSnap.frontExpectedMovePct.toFixed(1)}%` : "—"}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="py-2 text-center text-[10px] text-[var(--app-muted,#787b86)]">
                      Loading Deribit options chain…
                    </div>
                  )
                )}

                {w.kind === "whale_tape" && (() => {
                  const sideFilter = w.tapeSide ?? "all";
                  const minQty = w.tapeMinQty ?? 0;
                  const filtered = prints
                    .filter((p) => (sideFilter === "all" || p.side === sideFilter) && p.qty >= minQty)
                    .slice(0, 12);
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <UiSelect
                          aria-label="Tape side filter"
                          value={sideFilter}
                          onChange={(e) =>
                            updateWidget(w.id, { tapeSide: e.target.value as "all" | "buy" | "sell" })
                          }
                          className="h-6 w-20 text-[10px]"
                        >
                          <option value="all">All</option>
                          <option value="buy">Buy</option>
                          <option value="sell">Sell</option>
                        </UiSelect>
                        <UiInput
                          aria-label="Min print size"
                          type="number"
                          min={0}
                          step="any"
                          value={String(minQty)}
                          onChange={(e) =>
                            updateWidget(w.id, { tapeMinQty: Math.max(0, Number(e.target.value) || 0) })
                          }
                          placeholder="Min qty"
                          className="h-6 flex-1 text-[10px]"
                        />
                      </div>
                      <div className="max-h-36 space-y-0.5 overflow-y-auto font-mono text-[10px]">
                        {filtered.length === 0 ? (
                          <div className="py-2 text-center text-[10px] text-[var(--app-muted,#787b86)]">
                            Waiting for live prints…
                          </div>
                        ) : (
                          filtered.map((p) => (
                            <div
                              key={p.id}
                              className={`flex justify-between rounded px-1 py-0.5 ${
                                p.side === "buy" ? "text-emerald-300" : "text-rose-300"
                              }`}
                            >
                              <span>{p.price.toFixed(2)}</span>
                              <span>{fmtCompact(p.qty)}</span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Widget Picker Bar */}
      <div className="relative border-t border-[var(--app-border,#2a2e39)] p-2">
        {addMenuOpen && (
          <div className="absolute bottom-full left-2 right-2 mb-1 space-y-1 rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] p-1.5 shadow-2xl">
            {TERMINAL_WIDGET_CATALOG.map((cat) => {
              const disabled = !cat.allowMultiple && activeKinds.has(cat.kind);
              return (
                <button
                  key={cat.kind}
                  type="button"
                  disabled={disabled}
                  onClick={() => addWidget(cat.kind)}
                  className="flex w-full flex-col rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="text-[11px] font-medium text-[var(--app-text-strong,#f4f4f5)]">
                    {cat.name}
                  </span>
                  <span className="text-[10px] text-[var(--app-muted,#868c9b)]">
                    {cat.description}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <UiButton
          variant="secondary"
          className="w-full justify-center text-[11px]"
          onClick={() => setAddMenuOpen((v) => !v)}
        >
          {addMenuOpen ? "Close Widget Picker" : "+ Add Widget"}
        </UiButton>
      </div>
    </section>
  );
}
