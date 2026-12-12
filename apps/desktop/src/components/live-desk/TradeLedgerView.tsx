import { Fragment, useEffect, useState } from "react";
import { UiButton, UiSelect } from "@avalon/ui-chrome";
import type { ClosedTrade, LiveStrategy } from "../../types/mcpt";
import {
  duration,
  message,
  price,
  signed,
  strategyName,
  tone,
  type LiveRequest,
} from "./live-client";

const LIMIT = 100;
type Ledger = { trades: ClosedTrade[]; total: number };

function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe =
    typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function exportCsv(trades: ClosedTrade[]) {
  const keys = [
    "exit_ts",
    "symbol",
    "strategy",
    "side",
    "entry_price",
    "exit_price",
    "realized_r",
    "realized_pnl_pct",
    "mfe_pct",
    "mae_pct",
    "exit_reason",
    "hold_seconds",
    "context_json",
  ] as const;
  const csv = [
    keys.join(","),
    ...trades.map((trade) => keys.map((key) => csvCell(trade[key])).join(",")),
  ].join("\r\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "avalon-shadow-trades.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function prettyContext(context: string | null) {
  if (!context) return "No recorded context.";
  try {
    return JSON.stringify(JSON.parse(context), null, 2);
  } catch {
    return context;
  }
}

function utcTimestamp(ts: string) {
  const time = Date.parse(ts);
  return Number.isNaN(time)
    ? ts
    : new Date(time).toISOString().slice(0, 19).replace("T", " ");
}

export function TradeLedgerView({
  request,
  strategies,
  revision,
}: {
  request: LiveRequest;
  strategies: LiveStrategy[];
  revision: number;
}) {
  const [strategy, setStrategy] = useState("");
  const [symbol, setSymbol] = useState("");
  const [reason, setReason] = useState("");
  const [offset, setOffset] = useState(0);
  const [ledger, setLedger] = useState<Ledger>();
  const [selected, setSelected] = useState<number>();
  const [error, setError] = useState("");
  const symbols = [
    ...new Set([
      "BTC/USD",
      "ETH/USD",
      "SOL/USD",
      ...strategies.flatMap((item) => item.symbols),
    ]),
  ];

  useEffect(() => {
    let disposed = false;
    setLedger(undefined);
    setError("");
    const query: Record<string, string> = {
      limit: String(LIMIT),
      offset: String(offset),
    };
    if (strategy) query.strategy = strategy;
    if (symbol) query.symbol = symbol;
    if (reason) query.exit_reason = reason;
    void request<Ledger>("trades", { query })
      .then((result) => {
        if (!disposed) setLedger(result);
      })
      .catch((cause) => {
        if (!disposed) setError(message(cause));
      });
    return () => {
      disposed = true;
    };
  }, [request, strategy, symbol, reason, offset, revision]);

  function filter(update: (value: string) => void, value: string) {
    update(value);
    setOffset(0);
    setSelected(undefined);
  }

  return (
    <section className="ql-card live-card live-ledger">
      <div className="live-filter-bar">
        <UiSelect
          aria-label="Filter strategy"
          value={strategy}
          onChange={(event) => filter(setStrategy, event.target.value)}
        >
          <option value="">All strategies</option>
          {strategies.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name || strategyName(item.id)}
            </option>
          ))}
        </UiSelect>
        <UiSelect
          aria-label="Filter symbol"
          value={symbol}
          onChange={(event) => filter(setSymbol, event.target.value)}
        >
          <option value="">All symbols</option>
          {symbols.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </UiSelect>
        <UiSelect
          aria-label="Filter exit reason"
          value={reason}
          onChange={(event) => filter(setReason, event.target.value)}
        >
          <option value="">All exits</option>
          {["TP", "SL", "TIME_STOP"].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </UiSelect>
        <UiButton
          disabled={!ledger?.trades.length}
          onClick={() =>
            navigator.clipboard
              .writeText(
                [
                  "| Symbol | Side | Exit | R |",
                  "|---|---|---|---|",
                  ...(ledger?.trades ?? []).map((t) =>
                    [t.symbol, t.side, t.exit_reason, t.realized_r].join(" | "),
                  ),
                ].join("\n"),
              )
              .catch(() => setError("Clipboard unavailable"))
          }
        >
          Copy Markdown
        </UiButton>
        <UiButton
          disabled={!ledger?.trades.length}
          onClick={() => exportCsv(ledger?.trades ?? [])}
        >
          Export CSV
        </UiButton>
      </div>
      {error && (
        <div className="live-alert ql-fail" role="alert">
          {error}
        </div>
      )}
      <div className="live-scroll">
        <table className="live-table" aria-label="Closed paper trades">
          <thead>
            <tr>
              {[
                "Closed (UTC)",
                "Symbol",
                "Strategy",
                "Side",
                "Entry → Exit",
                "Realized R",
                "PnL %",
                "MFE / MAE",
                "Exit Reason",
                "Hold",
              ].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ledger?.trades.map((trade) => {
              const expanded = selected === trade.id;
              const toggle = () => setSelected(expanded ? undefined : trade.id);
              return (
                <Fragment key={trade.id}>
                  <tr
                    data-selected={expanded}
                    onClick={toggle}
                    className="live-trade-row"
                  >
                    <td>
                      <UiButton
                        className="live-ledger-inspect"
                        size="xs"
                        variant="ghost"
                        aria-expanded={expanded}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggle();
                        }}
                      >
                        {utcTimestamp(trade.exit_ts)}
                      </UiButton>
                    </td>
                    <td>
                      <UiButton
                        size="xs"
                        title="View on Chart"
                        onClick={(e) => {
                          e.stopPropagation();
                          window.dispatchEvent(
                            new CustomEvent("inspect-chart", {
                              detail: {paper:trade},
                            }),
                          );
                        }}
                      >
                        {trade.symbol} ↗
                      </UiButton>
                    </td>
                    <td title={trade.strategy}>
                      {strategyName(trade.strategy)}
                    </td>
                    <td>
                      <span
                        className={`live-chip ${trade.side === "LONG" ? "ql-pass" : "ql-fail"}`}
                      >
                        {trade.side}
                      </span>
                    </td>
                    <td>
                      {price(trade.entry_price)} → {price(trade.exit_price)}
                    </td>
                    <td className={tone(trade.realized_r)}>
                      {signed(trade.realized_r, "R")}
                    </td>
                    <td className={tone(trade.realized_pnl_pct)}>
                      {signed(trade.realized_pnl_pct, "%")}
                    </td>
                    <td>
                      {signed(trade.mfe_pct, "%")} /{" "}
                      {signed(trade.mae_pct, "%")}
                    </td>
                    <td>
                      <span
                        className={`live-chip ${trade.exit_reason?.startsWith("TP") ? "ql-pass" : trade.exit_reason === "SL" || trade.exit_reason === "TRAIL" ? "ql-fail" : "ql-muted"}`}
                      >
                        {trade.exit_reason ?? "—"}
                      </span>
                    </td>
                    <td>{duration(trade.hold_seconds)}</td>
                  </tr>
                  {expanded && (
                    <tr>
                      <td colSpan={10}>
                        <pre className="live-context">
                          {prettyContext(trade.context_json)}
                        </pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!error && !ledger?.trades.length && (
          <div className="ql-empty">
            {ledger
              ? "No closed trades match these filters"
              : "Loading trades…"}
          </div>
        )}
      </div>
      {ledger && (
        <footer className="live-pagination">
          <span>
            {ledger.trades.length ? offset + 1 : 0}–
            {offset + ledger.trades.length} of {ledger.total.toLocaleString()}
          </span>
          <UiButton
            size="xs"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - LIMIT))}
          >
            Previous
          </UiButton>
          <UiButton
            size="xs"
            disabled={offset + LIMIT >= ledger.total}
            onClick={() => setOffset(offset + LIMIT)}
          >
            Next
          </UiButton>
        </footer>
      )}
    </section>
  );
}
