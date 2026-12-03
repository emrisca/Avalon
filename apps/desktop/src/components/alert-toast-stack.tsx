import { useEffect, useState } from "react";

export interface AlertToastItem {
  id: string;
  symbol: string;
  conditionLabel: string;
  targetPrice: string;
  triggerPrice: string;
  triggeredAt: number;
  customMessage?: string;
  isTest?: boolean;
  soundPlayed?: boolean;
  /** Auto-dismiss timeout in milliseconds (0 disables auto-dismiss). Defaults to 8000ms. */
  autoDismissMs?: number;
}

export interface AlertToastStackProps {
  toasts: readonly AlertToastItem[];
  onDismiss: (id: string) => void;
  onFocusSymbol?: (symbol: string) => void;
}

function formatToastTime(ts: number): string {
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function conditionTone(conditionLabel: string): {
  accentBar: string;
  badgeClass: string;
  arrow: string;
} {
  const lower = conditionLabel.toLowerCase();
  if (lower.includes("up") || lower.includes("greater")) {
    return {
      accentBar: "bg-emerald-500",
      badgeClass: "bg-emerald-500/15 text-emerald-500 border-emerald-500/25",
      arrow: "▲",
    };
  }
  if (lower.includes("down") || lower.includes("less")) {
    return {
      accentBar: "bg-rose-500",
      badgeClass: "bg-rose-500/15 text-rose-500 border-rose-500/25",
      arrow: "▼",
    };
  }
  return {
    accentBar: "bg-amber-500",
    badgeClass: "bg-amber-500/15 text-amber-500 border-amber-500/25",
    arrow: "◆",
  };
}

function AlertToastCard({
  toast,
  onDismiss,
  onFocusSymbol,
}: {
  toast: AlertToastItem;
  onDismiss: (id: string) => void;
  onFocusSymbol?: (symbol: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const autoMs = toast.autoDismissMs ?? 8000;
  const tone = conditionTone(toast.conditionLabel);

  useEffect(() => {
    if (autoMs <= 0 || paused) return;
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, autoMs);
    return () => window.clearTimeout(timer);
  }, [autoMs, paused, onDismiss, toast.id]);

  return (
    <div
      role="status"
      data-testid="alert-toast-card"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto relative overflow-hidden rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#1e222d)] text-[var(--app-text,#e6e8ee)] shadow-[0_12px_32px_rgba(0,0,0,0.32)] backdrop-blur-md transition-all"
    >
      {/* Directional accent strip */}
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${tone.accentBar}`} />

      <div className="py-2.5 pl-3.5 pr-2.5">
        {/* Header row: Symbol + Condition badge + Timestamp + Dismiss */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {onFocusSymbol ? (
              <button
                type="button"
                onClick={() => onFocusSymbol(toast.symbol)}
                title={`Focus ${toast.symbol}`}
                className="truncate rounded px-1 py-0.5 font-mono text-[12px] font-bold text-[var(--app-text-strong,#f0f3fa)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:underline"
              >
                {toast.symbol}
              </button>
            ) : (
              <span className="truncate font-mono text-[12px] font-bold text-[var(--app-text-strong,#f0f3fa)]">
                {toast.symbol}
              </span>
            )}
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tone.badgeClass}`}
            >
              <span aria-hidden="true" className="text-[8px] leading-none">
                {tone.arrow}
              </span>
              <span>{toast.conditionLabel}</span>
            </span>
            {toast.isTest && (
              <span className="shrink-0 rounded bg-[var(--app-active-bg,#262933)] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--app-muted,#868c9b)]">
                Test
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <span className="font-mono text-[10px] text-[var(--app-muted,#868c9b)]">
              {formatToastTime(toast.triggeredAt)}
            </span>
            <button
              type="button"
              aria-label={`Dismiss ${toast.symbol} alert toast`}
              onClick={() => onDismiss(toast.id)}
              className="flex h-5 w-5 items-center justify-center rounded text-[var(--app-muted,#868c9b)] hover:bg-[var(--app-hover-bg,#2a2e39)] hover:text-[var(--app-text-strong,#ffffff)]"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>

        {/* Prices row */}
        <div className="mt-1.5 flex items-center gap-3 font-mono text-[11px] tabular-nums">
          <div className="flex items-center gap-1">
            <span className="text-[var(--app-muted,#868c9b)]">Target:</span>
            <span className="font-medium text-[var(--app-text-strong,#f0f3fa)]">{toast.targetPrice}</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[var(--app-muted,#868c9b)]">Trigger:</span>
            <span className="font-semibold text-[var(--app-text-strong,#f0f3fa)]">{toast.triggerPrice}</span>
          </div>
        </div>

        {/* Optional custom message */}
        {toast.customMessage && toast.customMessage.trim().length > 0 && (
          <div className="mt-1 line-clamp-2 text-[11px] leading-snug text-[var(--app-text,#d1d4dc)]">
            {toast.customMessage}
          </div>
        )}
      </div>
    </div>
  );
}

export function AlertToastStack({
  toasts,
  onDismiss,
  onFocusSymbol,
}: AlertToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Triggered price alerts"
      aria-live="polite"
      className="pointer-events-none fixed bottom-12 right-4 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.slice(0, 5).map((toast) => (
        <AlertToastCard
          key={toast.id}
          toast={toast}
          onDismiss={onDismiss}
          onFocusSymbol={onFocusSymbol}
        />
      ))}
    </div>
  );
}
