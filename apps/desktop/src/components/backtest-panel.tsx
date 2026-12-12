import { ReplayAnalytics } from "./replay-analytics";
import { StrategyResearch } from "./strategy-research";
import { isTauriRuntime, type HistoricalOhlcBar } from "@avalon/ipc-client";
import { useState } from "react";
import { UiButton, UiSelect } from "@avalon/ui-chrome";
import { formatDisplaySymbol } from "../data/symbols";
import {
  DEFAULT_STRATEGY_PARAMS,
  type BacktestConfig,
  type BacktestState,
  type BacktestSummary,
  type BuiltinStrategyId,
  type BuiltinStrategyParams,
} from "../replay/backtest-engine";
import {
  DEFAULT_STRATEGY_SCRIPT,
  STRATEGY_SCRIPT_TEMPLATES,
} from "../replay/strategy-script";

const SCRIPT_STORAGE_KEY = "avalon.backtest.script.v1";

function loadSavedScript(): string {
  try {
    const saved = localStorage.getItem(SCRIPT_STORAGE_KEY);
    if (saved && saved.trim().length > 0) return saved;
  } catch {
    // ignore
  }
  return DEFAULT_STRATEGY_SCRIPT;
}

export interface BacktestPanelProps {
  tickSizeE9: bigint;
  symbol: string;
  timeframe: string;
  sourceLabel: string;
  barCount: number;
  bars: readonly HistoricalOhlcBar[];
  state: BacktestState;
  summary: BacktestSummary;
  onResetAccount: (config?: Partial<BacktestConfig>) => void;
  onUpdateBracket: (stopLoss?: number, takeProfit?: number) => void;
  onRunStrategy: (params: BuiltinStrategyParams, config: Partial<BacktestConfig>) => void;
  onRunScript: (script: string, config: Partial<BacktestConfig>) => { ok: true } | { ok: false; error: string };
  onClose: () => void;
}

type DrawerTab = "overview" | "trades" | "strategy" | "script" | "research" | "analysis";

function formatUsd(val: number, signed = false): string {
  const abs = Math.abs(val).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (val < 0) return `-$${abs}`;
  return signed && val > 0 ? `+$${abs}` : `$${abs}`;
}

function formatDateShort(sec: number): string {
  return new Date(sec * 1000).toISOString().slice(5, 16).replace("T", " ");
}

function EquityCurveSvg({ points, initialCapital }: { points: BacktestState["equityCurve"]; initialCapital: number }) {
  if (points.length < 2) {
    return (
      <div className="flex h-24 items-center justify-center rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] text-[11px] text-[var(--app-muted,#787b86)]">
        Step through bars or run a strategy to build the equity curve
      </div>
    );
  }
  const width = 460;
  const height = 92;
  const pad = 6;
  const values = points.map((p) => p.equity);
  const minV = Math.min(initialCapital, ...values);
  const maxV = Math.max(initialCapital, ...values);
  const span = Math.max(1e-6, maxV - minV);
  const toX = (i: number) => pad + (i / (points.length - 1)) * (width - pad * 2);
  const toY = (v: number) => height - pad - ((v - minV) / span) * (height - pad * 2);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.equity).toFixed(1)}`).join(" ");
  const baselineY = toY(initialCapital);
  const lastEquity = values[values.length - 1];
  const stroke = lastEquity >= initialCapital ? "#089981" : "#f23645";

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-24 w-full rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)]"
      role="img"
      aria-label="Backtest equity curve"
    >
      <line
        x1={pad}
        x2={width - pad}
        y1={baselineY}
        y2={baselineY}
        stroke="rgba(148,163,184,0.28)"
        strokeDasharray="3 3"
        strokeWidth="1"
      />
      <path d={path} fill="none" stroke={stroke} strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  );
}

export function BacktestPanel({
  tickSizeE9,
  symbol,
  timeframe,
  sourceLabel,
  barCount,
  bars,
  state,
  summary,
  onResetAccount,
  onUpdateBracket,
  onRunStrategy,
  onRunScript,
  onClose,
}: BacktestPanelProps) {
  const [tab, setTab] = useState<DrawerTab>("overview");
  const [strategyId, setStrategyId] = useState<BuiltinStrategyId>(DEFAULT_STRATEGY_PARAMS.id);
  const [fastPeriod, setFastPeriod] = useState<number>(DEFAULT_STRATEGY_PARAMS.fastPeriod);
  const [slowPeriod, setSlowPeriod] = useState<number>(DEFAULT_STRATEGY_PARAMS.slowPeriod);
  const [stratQty, setStratQty] = useState<number>(state.config.defaultQty);
  const [slPct, setSlPct] = useState<number>(DEFAULT_STRATEGY_PARAMS.stopLossPct ?? 2);
  const [tpPct, setTpPct] = useState<number>(DEFAULT_STRATEGY_PARAMS.takeProfitPct ?? 4);
  const [capital, setCapital] = useState<number>(state.config.initialCapital);
  const [feeBps, setFeeBps] = useState<number>(state.config.feeBps);
  const [slInput, setSlInput] = useState<string>(state.position?.stopLoss?.toString() ?? "");
  const [tpInput, setTpInput] = useState<string>(state.position?.takeProfit?.toString() ?? "");
  const [scriptText, setScriptText] = useState<string>(loadSavedScript);
  const [scriptError, setScriptError] = useState<string | null>(null);

  const pfLabel = Number.isFinite(summary.profitFactor)
    ? summary.profitFactor.toFixed(2)
    : summary.winningTrades > 0
      ? "∞"
      : "0.00";

  return (
    <section
      aria-label="Market Replay & Backtest Performance"
      className="flex min-h-0 flex-col border-t border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] text-xs text-[var(--app-text,#d1d4dc)]"
    >
      {/* Header + Tabs */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[var(--app-border,#2a2e39)] px-3 py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--app-text-strong,#ffffff)]">
            Strategy &amp; Replay Tester
          </span>
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[var(--app-muted,#9aa1b2)]">
            {formatDisplaySymbol(symbol)} · {timeframe} · {sourceLabel} ({barCount} bars)
          </span>
          <div className="flex min-w-0 flex-wrap items-center gap-1" role="tablist" aria-label="Backtest sections">
            {(
              [
                ["overview", "Overview"],
                ["trades", `Trades (${summary.totalTrades})`],
                ["strategy", "Auto Backtest"],
                ["script", "Script"],
                ["analysis", "Analysis"],
                ...(isTauriRuntime() ? [["research", "Research"] as const] : []),
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  tab === id
                    ? "bg-[#2962ff]/20 text-[#5b8cff]"
                    : "text-[var(--app-muted,#9aa1b2)] hover:bg-white/[0.05] hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <UiButton
            variant="ghost"
            onClick={() => onResetAccount({ initialCapital: capital, feeBps })}
            className="h-6 px-2 text-[11px]"
          >
            Reset Account
          </UiButton>
          <UiButton
            variant="ghost"
            aria-label="Close backtest panel"
            onClick={onClose}
            className="h-6 w-6 px-0 text-[11px]"
          >
            ✕
          </UiButton>
        </div>
      </div>

      {/* Body */}
      <div className={`min-h-0 overflow-y-auto px-3 py-2.5 ${(tab === "research" || tab === "analysis") ? "max-h-[min(30rem,58vh)]" : "max-h-56"}`}>
        {tab === "overview" && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(280px,1fr)]">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                {
                  label: "Net Equity",
                  value: formatUsd(summary.equity),
                  sub: `${summary.totalReturnPct >= 0 ? "+" : ""}${summary.totalReturnPct.toFixed(2)}%`,
                  tone: summary.totalReturnPct >= 0 ? "text-[#22c55e]" : "text-[#f87171]",
                },
                {
                  label: "Realized P&L",
                  value: formatUsd(summary.realizedPnl, true),
                  sub: `Fees ${formatUsd(summary.totalFees)}`,
                  tone: summary.realizedPnl >= 0 ? "text-[#22c55e]" : "text-[#f87171]",
                },
                {
                  label: "Win Rate",
                  value: `${summary.winRatePct.toFixed(1)}%`,
                  sub: `${summary.winningTrades}W / ${summary.losingTrades}L`,
                  tone: "text-[var(--app-text-strong,#ffffff)]",
                },
                {
                  label: "Profit Factor",
                  value: pfLabel,
                  sub: `Exp ${formatUsd(summary.expectancy, true)}`,
                  tone: "text-[var(--app-text-strong,#ffffff)]",
                },
                {
                  label: "Max Drawdown",
                  value: `${summary.maxDrawdownPct.toFixed(2)}%`,
                  sub: formatUsd(-summary.maxDrawdownUsd),
                  tone: summary.maxDrawdownPct > 0 ? "text-[#f87171]" : "text-[var(--app-muted,#9aa1b2)]",
                },
                {
                  label: "Open Position",
                  value: state.position
                    ? `${state.position.side.toUpperCase()} ${state.position.qty}`
                    : "Flat",
                  sub: state.position
                    ? `uPnL ${formatUsd(summary.unrealizedPnl, true)}`
                    : "No open exposure",
                  tone:
                    summary.unrealizedPnl > 0
                      ? "text-[#22c55e]"
                      : summary.unrealizedPnl < 0
                        ? "text-[#f87171]"
                        : "text-[var(--app-muted,#9aa1b2)]",
                },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2.5 py-1.5"
                >
                  <div className="text-[10px] uppercase tracking-wider text-[var(--app-muted,#787b86)]">
                    {m.label}
                  </div>
                  <div className={`font-mono text-[13px] font-semibold tabular-nums ${m.tone}`}>
                    {m.value}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--app-muted,#9aa1b2)]">{m.sub}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2">
              <EquityCurveSvg points={state.equityCurve} initialCapital={state.config.initialCapital} />
              {state.position && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2.5 py-1.5 text-[11px]">
                  <span className="text-[var(--app-muted,#9aa1b2)]">Bracket:</span>
                  <input
                    type="number"
                    placeholder="Stop Loss"
                    aria-label="Replay stop loss price"
                    value={slInput}
                    onChange={(e) => setSlInput(e.target.value)}
                    className="h-6 w-24 rounded border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] px-1.5 font-mono text-[11px] text-white outline-none focus:border-[#f23645]"
                  />
                  <input
                    type="number"
                    placeholder="Take Profit"
                    aria-label="Replay take profit price"
                    value={tpInput}
                    onChange={(e) => setTpInput(e.target.value)}
                    className="h-6 w-24 rounded border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] px-1.5 font-mono text-[11px] text-white outline-none focus:border-[#089981]"
                  />
                  <UiButton
                    variant="secondary"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => {
                      const sl = Number.parseFloat(slInput);
                      const tp = Number.parseFloat(tpInput);
                      onUpdateBracket(
                        Number.isFinite(sl) && sl > 0 ? sl : undefined,
                        Number.isFinite(tp) && tp > 0 ? tp : undefined,
                      );
                    }}
                  >
                    Set SL/TP
                  </UiButton>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "trades" && (
          state.trades.length === 0 ? (
            <div className="py-6 text-center text-[11px] text-[var(--app-muted,#787b86)]">
              No closed trades yet. Use Buy / Sell in the Replay Bar or run an Auto Backtest.
            </div>
          ) : (
            <table className="w-full border-collapse font-mono text-[11px]">
              <thead>
                <tr className="border-b border-[var(--app-border,#2a2e39)] text-left text-[10px] uppercase text-[var(--app-muted,#787b86)]">
                  <th className="py-1 pr-2">#</th>
                  <th className="py-1 pr-2">Side</th>
                  <th className="py-1 pr-2">Entry</th>
                  <th className="py-1 pr-2">Exit</th>
                  <th className="py-1 pr-2">Qty</th>
                  <th className="py-1 pr-2 text-right">Net P&amp;L</th>
                  <th className="py-1 pr-2 text-right">Return</th>
                  <th className="py-1 text-right">Reason</th>
                </tr>
              </thead>
              <tbody>
                {[...state.trades].reverse().map((t, idx) => (
                  <tr
                    key={t.id}
                    className="border-b border-[var(--app-border,#2a2e39)]/50 hover:bg-white/[0.03]"
                  >
                    <td className="py-1 pr-2 text-[var(--app-muted,#787b86)]">
                      {state.trades.length - idx}
                    </td>
                    <td
                      className={`py-1 pr-2 font-semibold ${
                        t.side === "long" ? "text-[#22c55e]" : "text-[#f87171]"
                      }`}
                    >
                      {t.side.toUpperCase()}
                    </td>
                    <td className="py-1 pr-2">
                      {t.entryPrice.toFixed(2)}{" "}
                      <span className="text-[10px] text-[var(--app-muted,#787b86)]">
                        ({formatDateShort(t.entryTime)})
                      </span>
                    </td>
                    <td className="py-1 pr-2">
                      {t.exitPrice.toFixed(2)}{" "}
                      <span className="text-[10px] text-[var(--app-muted,#787b86)]">
                        ({formatDateShort(t.exitTime)})
                      </span>
                    </td>
                    <td className="py-1 pr-2">{t.qty}</td>
                    <td
                      className={`py-1 pr-2 text-right font-semibold ${
                        t.netPnl >= 0 ? "text-[#22c55e]" : "text-[#f87171]"
                      }`}
                    >
                      {formatUsd(t.netPnl, true)}
                    </td>
                    <td
                      className={`py-1 pr-2 text-right ${
                        t.returnPct >= 0 ? "text-[#22c55e]" : "text-[#f87171]"
                      }`}
                    >
                      {t.returnPct >= 0 ? "+" : ""}
                      {t.returnPct.toFixed(2)}%
                    </td>
                    <td className="py-1 text-right text-[10px] text-[var(--app-muted,#9aa1b2)]">
                      {t.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === "analysis" && <ReplayAnalytics key={JSON.stringify([symbol, timeframe, sourceLabel])}
          tickSizeE9={tickSizeE9} trades={state.trades} bars={bars}
          timeframe={timeframe} symbol={symbol} source={sourceLabel} />}
        {tab === "research" && (
          <StrategyResearch key={[symbol, timeframe, sourceLabel].join("/")}
            bars={bars} timeframe={timeframe} symbol={symbol} source={sourceLabel} />
        )}

        {tab === "strategy" && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-[var(--app-muted,#787b86)]">Strategy</span>
              <UiSelect
                aria-label="Backtest strategy"
                value={strategyId}
                onChange={(e) => setStrategyId(e.target.value as BuiltinStrategyId)}
                className="h-8 text-[12px]"
              >
                <option value="ema_cross">EMA Crossover</option>
                <option value="rsi_reversion">RSI Mean Reversion (30/70)</option>
                <option value="donchian_breakout">Donchian Channel Breakout</option>
              </UiSelect>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-[var(--app-muted,#787b86)]">
                {strategyId === "ema_cross" ? "Fast EMA" : strategyId === "rsi_reversion" ? "RSI Period" : "Lookback"}
              </span>
              <input
                type="number"
                min={2}
                max={200}
                value={fastPeriod}
                onChange={(e) => setFastPeriod(Math.max(2, Number.parseInt(e.target.value, 10) || 9))}
                className="h-8 w-20 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2 font-mono text-[12px] text-white outline-none focus:border-[#2962ff]"
              />
            </label>

            {strategyId === "ema_cross" && (
              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase text-[var(--app-muted,#787b86)]">Slow EMA</span>
                <input
                  type="number"
                  min={3}
                  max={400}
                  value={slowPeriod}
                  onChange={(e) => setSlowPeriod(Math.max(3, Number.parseInt(e.target.value, 10) || 21))}
                  className="h-8 w-20 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2 font-mono text-[12px] text-white outline-none focus:border-[#2962ff]"
                />
              </label>
            )}

            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-[var(--app-muted,#787b86)]">Qty</span>
              <input
                type="number"
                min={0.001}
                step={0.1}
                value={stratQty}
                onChange={(e) => setStratQty(Math.max(0.001, Number.parseFloat(e.target.value) || 0.1))}
                className="h-8 w-20 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2 font-mono text-[12px] text-white outline-none focus:border-[#2962ff]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-[var(--app-muted,#787b86)]">SL %</span>
              <input
                type="number"
                min={0}
                step={0.5}
                value={slPct}
                onChange={(e) => setSlPct(Math.max(0, Number.parseFloat(e.target.value) || 0))}
                className="h-8 w-16 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2 font-mono text-[12px] text-white outline-none focus:border-[#2962ff]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-[var(--app-muted,#787b86)]">TP %</span>
              <input
                type="number"
                min={0}
                step={0.5}
                value={tpPct}
                onChange={(e) => setTpPct(Math.max(0, Number.parseFloat(e.target.value) || 0))}
                className="h-8 w-16 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2 font-mono text-[12px] text-white outline-none focus:border-[#2962ff]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-[var(--app-muted,#787b86)]">Capital ($)</span>
              <input
                type="number"
                min={100}
                step={1000}
                value={capital}
                onChange={(e) => setCapital(Math.max(100, Number.parseFloat(e.target.value) || 10_000))}
                className="h-8 w-24 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2 font-mono text-[12px] text-white outline-none focus:border-[#2962ff]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-[var(--app-muted,#787b86)]">Fee (bps)</span>
              <input
                type="number"
                min={0}
                step={1}
                value={feeBps}
                onChange={(e) => setFeeBps(Math.max(0, Number.parseFloat(e.target.value) || 0))}
                className="h-8 w-16 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] px-2 font-mono text-[12px] text-white outline-none focus:border-[#2962ff]"
              />
            </label>

            <UiButton
              variant="default"
              className="h-8 px-3 text-[12px]"
              onClick={() => {
                onRunStrategy(
                  {
                    id: strategyId,
                    fastPeriod,
                    slowPeriod,
                    qty: stratQty,
                    stopLossPct: slPct,
                    takeProfitPct: tpPct,
                  },
                  { initialCapital: capital, feeBps, defaultQty: stratQty },
                );
                setTab("overview");
              }}
            >
              Run Backtest ({barCount} bars)
            </UiButton>
          </div>
        )}

        {tab === "script" && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <UiSelect
                  aria-label="Load strategy script template"
                  value=""
                  onChange={(e) => {
                    const tpl = STRATEGY_SCRIPT_TEMPLATES.find((t) => t.id === e.target.value);
                    if (tpl) {
                      setScriptText(tpl.code);
                      setScriptError(null);
                      try {
                        localStorage.setItem(SCRIPT_STORAGE_KEY, tpl.code);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  className="h-7 text-[11px]"
                >
                  <option value="" disabled>
                    Load template…
                  </option>
                  {STRATEGY_SCRIPT_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </UiSelect>
                <span className="font-mono text-[10px] text-[var(--app-muted,#787b86)]">
                  ema · sma · rsi · vwap · atr · highest · lowest · crossover · crossunder · buy(qty, sl=2%, tp=4%) · sell() · close()
                </span>
              </div>
              <UiButton
                variant="default"
                className="h-7 px-3 text-[11px]"
                onClick={() => {
                  try {
                    localStorage.setItem(SCRIPT_STORAGE_KEY, scriptText);
                  } catch {
                    // ignore
                  }
                  const res = onRunScript(scriptText, { initialCapital: capital, feeBps });
                  if (res.ok) {
                    setScriptError(null);
                    setTab("overview");
                  } else {
                    setScriptError(res.error);
                  }
                }}
              >
                Run Script ({barCount} bars)
              </UiButton>
            </div>
            <textarea
              aria-label="Strategy backtest script editor"
              value={scriptText}
              onChange={(e) => {
                setScriptText(e.target.value);
                if (scriptError) setScriptError(null);
              }}
              spellCheck={false}
              rows={7}
              className="w-full resize-y rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] p-2.5 font-mono text-[11.5px] leading-relaxed text-[var(--app-text-strong,#f1f5f9)] outline-none focus:border-[#2962ff]"
            />
            {scriptError && (
              <div
                role="alert"
                className="rounded border border-[#f23645]/40 bg-[#f23645]/10 px-2.5 py-1.5 font-mono text-[11px] text-[#f87171]"
              >
                {scriptError}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
