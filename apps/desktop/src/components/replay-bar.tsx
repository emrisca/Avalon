import type { ReplayControlAction, ReplaySpeed, ReplayStatusSnapshot } from "@avalon/ipc-client";
import { Button } from "@ui-sdk/react/button";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar } from "@ui-sdk/react/toolbar";
import type { BacktestPosition, BacktestSummary } from "../replay/backtest-engine";

export interface ReplayBarProps {
  status: ReplayStatusSnapshot;
  onControl: (action: ReplayControlAction) => void;
  onClose?: () => void;
  /** Real Vest/Coinbase market replay enhancements (optional for backward compatibility) */
  sourceLabel?: string;
  currentBarTimeSec?: number | null;
  currentBarClose?: number | null;
  cutMode?: boolean;
  onToggleCutMode?: () => void;
  onStepBack?: () => void;
  onJumpToDate?: (isoDate: string) => void;
  qty?: number;
  onQtyChange?: (qty: number) => void;
  onBuy?: () => void;
  onSell?: () => void;
  onFlatten?: () => void;
  position?: BacktestPosition | null;
  summary?: BacktestSummary | null;
  backtestDrawerOpen?: boolean;
  onToggleBacktestDrawer?: () => void;
}

const SPEEDS: ReadonlyArray<{ value: ReplaySpeed; label: string }> = [
  { value: "1x", label: "1x" },
  { value: "5x", label: "5x" },
  { value: "50x", label: "50x" },
  { value: "max", label: "Max" },
];

function formatReplayTimestamp(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec)) return "";
  const d = new Date(sec * 1000);
  return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function toIsoDate(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec)) return "";
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

export function ReplayBar({
  status,
  onControl,
  onClose,
  sourceLabel,
  currentBarTimeSec,
  cutMode = false,
  onToggleCutMode,
  onStepBack,
  onJumpToDate,
  qty = 0.1,
  onQtyChange,
  onBuy,
  onSell,
  onFlatten,
  position,
  summary,
  backtestDrawerOpen = false,
  onToggleBacktestDrawer,
}: ReplayBarProps) {
  const totalBars = Math.max(1, status.total_ticks);
  const currentBar = Math.min(totalBars, status.cursor + 1);

  return (
    <Toolbar
      aria-label="Bar replay controls"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border,#2a2e39)] bg-[var(--app-chrome-bg,#131722)] px-3 py-1.5 text-xs text-[var(--app-text,#d1d4dc)]"
    >
      {/* Left: Cut / Date / Playback / Speed */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold tracking-wide text-[#2962ff]">
          Replay
        </span>
        {sourceLabel && (
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[var(--app-muted,#9aa1b2)]">
            {sourceLabel}
          </span>
        )}
        <span className="mx-0.5 h-4 w-px bg-[var(--app-border,#2a2e39)]" aria-hidden="true" />

        {onToggleCutMode && (
          <Toggle
            pressed={cutMode}
            onPressedChange={() => onToggleCutMode()}
            aria-label="Jump to bar on chart"
            title="Click a candle on the chart to start replay there"
            className="h-7 rounded px-2 text-[11px] text-[var(--app-text,#d1d4dc)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-white data-pressed:bg-[#2962ff]/20 data-pressed:text-[#5b8cff] focus-visible:outline-2 focus-visible:outline-[#2962ff]"
          >
            Jump to bar
          </Toggle>
        )}

        {onJumpToDate && (
          <input
            type="date"
            aria-label="Jump replay to date"
            value={toIsoDate(currentBarTimeSec)}
            onChange={(e) => {
              if (e.target.value) onJumpToDate(e.target.value);
            }}
            className="h-7 rounded border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#181c27)] px-1.5 font-mono text-[11px] text-[var(--app-text,#d1d4dc)] outline-none focus:border-[#2962ff]"
          />
        )}

        <Button
          onClick={() => onControl({ action: status.playing ? "pause" : "play" })}
          aria-label={status.playing ? "Pause replay" : "Play replay"}
          className="h-7 rounded bg-[#2962ff] px-2.5 text-[11px] font-medium text-white hover:bg-[#1e53e5] focus-visible:outline-2 focus-visible:outline-[#2962ff]"
        >
          {status.playing ? "Pause" : "Play"}
        </Button>

        {onStepBack && (
          <Button
            onClick={onStepBack}
            aria-label="Step replay back"
            title="Step back 1 bar"
            className="h-7 rounded px-2 text-[11px] text-[var(--app-text,#d1d4dc)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-[var(--app-text-strong,#ffffff)] focus-visible:outline-2 focus-visible:outline-[#2962ff]"
          >
            ‹
          </Button>
        )}

        <Button
          onClick={() => onControl({ action: "step" })}
          aria-label="Step replay forward"
          title="Step forward 1 bar"
          className="h-7 rounded px-2 text-[11px] text-[var(--app-text,#d1d4dc)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-[var(--app-text-strong,#ffffff)] focus-visible:outline-2 focus-visible:outline-[#2962ff]"
        >
          Step
        </Button>

        <Button
          onClick={() => onControl({ action: "reset" })}
          aria-label="Reset replay cursor"
          className="h-7 rounded px-2 text-[11px] text-[var(--app-text,#d1d4dc)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-[var(--app-text-strong,#ffffff)] focus-visible:outline-2 focus-visible:outline-[#2962ff]"
        >
          Reset
        </Button>

        <span className="mx-0.5 h-4 w-px bg-[var(--app-border,#2a2e39)]" aria-hidden="true" />
        <div className="flex items-center gap-0.5" role="group" aria-label="Replay speed">
          {SPEEDS.map((sp) => (
            <Toggle
              key={sp.value}
              pressed={status.speed === sp.value}
              onPressedChange={() => onControl({ action: "set_speed", speed: sp.value })}
              aria-label={`Set replay speed ${sp.label}`}
              className="h-7 rounded px-2 text-[11px] text-[var(--app-muted,#787b86)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-[var(--app-text-strong,#ffffff)] data-pressed:bg-[#2962ff]/15 data-pressed:text-[#2962ff] focus-visible:outline-2 focus-visible:outline-[#2962ff]"
            >
              {sp.label}
            </Toggle>
          ))}
        </div>
      </div>

      {/* Center: Scrubber & bar info */}
      <div className="flex min-w-0 flex-[1_1_min(100%,20rem)] flex-wrap items-center gap-x-2.5 gap-y-1 px-2">
        <input
          type="range"
          min={0}
          max={Math.max(1, status.total_ticks - 1)}
          value={Math.min(Math.max(0, status.cursor), Math.max(1, status.total_ticks - 1))}
          aria-label="Replay tick scrubber"
          onChange={(e) =>
            onControl({ action: "seek", cursor: Number.parseInt(e.target.value, 10) || 0 })
          }
          className="h-1 min-w-16 flex-[1_1_4rem] cursor-pointer accent-[#2962ff]"
        />
        <span className="whitespace-nowrap font-mono text-[11px] tabular-nums text-[var(--app-muted,#787b86)]">
          {currentBarTimeSec
            ? `${formatReplayTimestamp(currentBarTimeSec)} · ${currentBar}/${totalBars}`
            : `${status.bars_sealed} bars`}
        </span>
      </div>

      {/* Right: Quick Backtest Trade buttons + Stats drawer toggle + Close */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {onBuy && onSell && (
          <>
            {onQtyChange && (
              <input
                type="number"
                min={0.001}
                step={0.1}
                aria-label="Replay order quantity"
                value={qty}
                onChange={(e) => {
                  const v = Number.parseFloat(e.target.value);
                  if (Number.isFinite(v) && v > 0) onQtyChange(v);
                }}
                className="h-7 w-16 rounded border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#181c27)] px-1.5 font-mono text-[11px] text-[var(--app-text,#d1d4dc)] outline-none focus:border-[#2962ff]"
              />
            )}
            <Button
              onClick={onBuy}
              aria-label="Replay market buy"
              className="h-7 rounded bg-[#089981] px-2.5 text-[11px] font-medium text-white hover:bg-[#07806c] focus-visible:outline-2 focus-visible:outline-[#089981]"
            >
              Buy
            </Button>
            <Button
              onClick={onSell}
              aria-label="Replay market sell"
              className="h-7 rounded bg-[#f23645] px-2.5 text-[11px] font-medium text-white hover:bg-[#d92d3b] focus-visible:outline-2 focus-visible:outline-[#f23645]"
            >
              Sell
            </Button>
            {position && onFlatten && (
              <Button
                onClick={onFlatten}
                aria-label="Flatten replay position"
                className="h-7 rounded border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#181c27)] px-2 text-[11px] text-[var(--app-text,#d1d4dc)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-white"
              >
                Flatten
              </Button>
            )}
          </>
        )}

        {summary && (
          <div
            data-testid="replay-balance-pnl"
            className="flex items-center gap-1.5 rounded border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#181c27)] px-2 py-0.5 font-mono text-[11px] tabular-nums"
          >
            <span className="text-[var(--app-muted,#8c93a4)]">Bal</span>
            <span className="font-semibold text-[var(--app-text-strong,#f1f3f8)]">
              ${summary.equity.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            {position && (
              <>
                <span className="text-[var(--app-border,#2a2e39)]">|</span>
                <span className="text-[var(--app-muted,#8c93a4)]">Open</span>
                <span
                  className={`font-semibold ${
                    summary.unrealizedPnl >= 0 ? "text-[#22c55e]" : "text-[#f87171]"
                  }`}
                >
                  {summary.unrealizedPnl >= 0 ? "+" : "-"}$
                  {Math.abs(summary.unrealizedPnl).toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </>
            )}
            <span className="text-[var(--app-border,#2a2e39)]">|</span>
            <span className="text-[var(--app-muted,#8c93a4)]">PnL</span>
            <span
              className={`font-semibold ${
                summary.equity - summary.initialCapital >= 0 ? "text-[#22c55e]" : "text-[#f87171]"
              }`}
            >
              {summary.equity - summary.initialCapital >= 0 ? "+" : "-"}$
              {Math.abs(summary.equity - summary.initialCapital).toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{" "}
              ({summary.totalReturnPct >= 0 ? "+" : ""}
              {summary.totalReturnPct.toFixed(2)}%)
            </span>
          </div>
        )}

        {onToggleBacktestDrawer && (
          <Toggle
            pressed={backtestDrawerOpen}
            onPressedChange={() => onToggleBacktestDrawer()}
            aria-label="Toggle backtest performance panel"
            className="h-7 rounded px-2 text-[11px] text-[var(--app-text,#d1d4dc)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-white data-pressed:bg-[#2962ff]/20 data-pressed:text-[#5b8cff] focus-visible:outline-2 focus-visible:outline-[#2962ff]"
          >
            Backtest
          </Toggle>
        )}

        {onClose && (
          <Button
            onClick={onClose}
            aria-label="Close replay bar"
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--app-muted,#787b86)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-[var(--app-text-strong,#ffffff)] focus-visible:outline-2 focus-visible:outline-[#2962ff]"
          >
            ✕
          </Button>
        )}
      </div>
    </Toolbar>
  );
}
