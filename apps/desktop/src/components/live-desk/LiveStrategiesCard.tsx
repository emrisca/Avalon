import { Telemetry } from "../../desks/live/Telemetry";
import type { ClosedTrade, OpenPosition } from "../../types/mcpt";
import { useEffect, useRef, useState } from "react";
import { UiButton, UiInput, UiSwitch } from "@avalon/ui-chrome";
import type { LiveStrategy } from "../../types/mcpt";
import { message, signed, strategyName } from "./live-client";

type Patch = {
  enabled?: boolean;
  symbols?: string[];
  params?: Record<string, unknown>;
  auto_reload: boolean;
};

function LiveStrategyRow({
  trades,
  positions,
  strategy,
  onPatch,
  onRollback,
  highlighted,
}: {
  trades: ClosedTrade[];
  positions: OpenPosition[];
  strategy: LiveStrategy;
  highlighted: boolean;
  onPatch: (id: string, patch: Patch) => Promise<void>;
  onRollback: (id: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [symbols, setSymbols] = useState("");
  const [params, setParams] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rollbackConfirm, setRollbackConfirm] = useState(false);
  const [feedback, setFeedback] = useState("");
  const name = strategy.name || strategyName(strategy.id);
  const row = useRef<HTMLElement>(null);
  const hasBackups = !!strategy.promoted_at && (strategy.backup_count ?? 0) > 0;
  useEffect(() => {
    if (highlighted) row.current?.scrollIntoView?.({ block: "nearest" });
  }, [highlighted]);

  useEffect(() => {
    if (!rollbackConfirm) return;
    const timer = setTimeout(() => setRollbackConfirm(false), 5000);
    return () => clearTimeout(timer);
  }, [rollbackConfirm]);

  async function rollback() {
    if (!rollbackConfirm) {
      setRollbackConfirm(true);
      return;
    }
    setRollbackConfirm(false);
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      await onRollback(strategy.id);
      setEditing(false);
      setFeedback("Previous strategy restored.");
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function save(patch: Patch) {
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      await onPatch(strategy.id, patch);
      setEditing(false);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  function edit() {
    setError("");
    setSymbols(strategy.symbols.join(", "));
    setParams(JSON.stringify(strategy.params, null, 2));
    setEditing(true);
  }

  return (
    <article
      data-strategy={strategy.id}
      className="live-strategy"
      ref={row}
      data-highlighted={highlighted || undefined}
    >
      <div className="live-strategy-title">
        <h3 title={strategy.id}>{name}</h3>
        {strategy.version && (
          <span className="live-chip">{strategy.version}</span>
        )}
        <UiSwitch
          className="live-strategy-switch"
          aria-label={`Enable ${name}`}
          checked={strategy.enabled}
          disabled={busy}
          onCheckedChange={(enabled) =>
            void save({ enabled, auto_reload: true })
          }
        />
      </div>
      <Telemetry trades={trades} rule={strategy} />
      <div className="live-symbols">
        {strategy.symbols.map((symbol) => (
          <span className="live-chip" key={symbol}>
            {positions.some(
              (p) => p.strategy === strategy.id && p.symbol === symbol,
            ) && <span className="ql-pass">● </span>}
            {symbol}
          </span>
        ))}
        {!strategy.symbols.length && (
          <span className="ql-muted">No symbols configured</span>
        )}
        <UiButton
          size="xs"
          variant="ghost"
          className="live-link"
          disabled={busy}
          onClick={() => (editing ? setEditing(false) : edit())}
        >
          {editing ? "Close editor" : "Edit"}
        </UiButton>
        {hasBackups && (
          <UiButton
            size="xs"
            variant="ghost"
            className={`live-link ${rollbackConfirm ? "live-rollback-confirm" : ""}`}
            disabled={busy}
            title={`${strategy.backup_count} backup(s) available`}
            onClick={() => void rollback()}
          >
            {rollbackConfirm ? "Restore Prev?" : "Rollback"}
          </UiButton>
        )}
      </div>
      {editing && (
        <form
          className="live-strategy-form"
          onSubmit={(event) => {
            event.preventDefault();
            try {
              const parsed: unknown = JSON.parse(params);
              if (
                !parsed ||
                Array.isArray(parsed) ||
                typeof parsed !== "object"
              )
                throw new Error("Parameters must be a JSON object.");
              void save({
                symbols: [...new Set(symbols.split(/[\s,]+/).filter(Boolean))],
                params: parsed as Record<string, unknown>,
                auto_reload: true,
              });
            } catch (cause) {
              setError(message(cause));
            }
          }}
        >
          <label>
            Symbols (comma-separated)
            <UiInput
              value={symbols}
              onChange={(event) => setSymbols(event.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            Parameters (JSON)
            <textarea
              value={params}
              onChange={(event) => setParams(event.target.value)}
              disabled={busy}
              spellCheck={false}
            />
          </label>
          <UiButton type="submit" className="ql-primary" disabled={busy}>
            {busy ? "Reloading…" : "Save & Reload"}
          </UiButton>
        </form>
      )}
      {error && (
        <p className="ql-fail" role="alert">
          {error}
        </p>
      )}
      {feedback && (
        <p className="ql-pass" role="status">
          {feedback}
        </p>
      )}
      <div className="live-strategy-stats">
        <span>Open: {strategy.open_positions}</span>
        <span>Trades: {strategy.total_trades}</span>
        <span>
          Win:{" "}
          {strategy.win_rate == null
            ? "—"
            : `${(100 * strategy.win_rate).toFixed(1)}%`}
        </span>
        <span>Net: {signed(strategy.realized_r, "R")}</span>
      </div>
    </article>
  );
}

export function LiveStrategiesCard({
  trades,
  positions,
  strategies,
  onPatch,
  onRollback,
  focusStrategy,
}: {
  trades: ClosedTrade[];
  positions: OpenPosition[];
  strategies: LiveStrategy[];
  focusStrategy?: string;
  onPatch: (id: string, patch: Patch) => Promise<void>;
  onRollback: (id: string) => Promise<void>;
}) {
  return (
    <section className="ql-card live-card">
      <header>
        <h2>24/7 Shadow Strategies</h2>
        <span className="live-chip">{strategies.length}</span>
      </header>
      <div className="live-scroll">
        {strategies.map((strategy) => (
          <LiveStrategyRow
            trades={trades}
            positions={positions}
            key={strategy.id}
            strategy={strategy}
            highlighted={strategy.id === focusStrategy}
            onPatch={onPatch}
            onRollback={onRollback}
          />
        ))}
      </div>
    </section>
  );
}
