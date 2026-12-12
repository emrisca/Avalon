import { useEffect, useState } from "react";
import { UiButton } from "@avalon/ui-chrome";
import type { SqlResult } from "../../types/mcpt";
import { message, type LiveRequest } from "./live-client";

const QUERIES = {
  "Daily net R": "SELECT date(exit_ts) AS day, SUM(r_multiple) AS net_r FROM paper_trades WHERE exit_ts IS NOT NULL GROUP BY day ORDER BY day DESC",
  "Open risk": "SELECT symbol, strategy_id, entry_price, stop_price, ABS(entry_price-stop_price) AS unit_risk FROM paper_trades WHERE exit_ts IS NULL",
  "Slippage by symbol": "SELECT symbol, AVG(json_extract(context_json, '$.slippage_bps')) AS avg_bps FROM paper_trades WHERE json_valid(context_json) GROUP BY symbol",
  "Recent 50 Trades": "SELECT * FROM paper_trades WHERE exit_ts IS NOT NULL ORDER BY exit_ts DESC LIMIT 50",
  "Open Positions": "SELECT * FROM paper_trades WHERE exit_ts IS NULL ORDER BY entry_ts DESC",
  "Strategy Summary": "SELECT strategy_id, COUNT(*) AS trades, ROUND(SUM(r_multiple), 2) AS net_r\nFROM paper_trades WHERE exit_ts IS NOT NULL GROUP BY strategy_id",
  "MFE/MAE by Exit": "SELECT exit_reason, COUNT(*) AS trades, ROUND(AVG(mfe_pct), 2) AS avg_mfe, ROUND(AVG(mae_pct), 2) AS avg_mae\nFROM paper_trades WHERE exit_ts IS NOT NULL GROUP BY exit_reason",
  "Tables Schema": "SELECT name, sql FROM sqlite_schema WHERE type = 'table' ORDER BY name",
};

function cellText(value: unknown) {
  if (value == null) return "NULL";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function SqlExplorerView({ request }: { request: LiveRequest }) {
  const [sql, setSql] = useState(QUERIES["Recent 50 Trades"]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SqlResult>();
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  useEffect(() => {
    if (!copyStatus) return;
    const timer = setTimeout(() => setCopyStatus(""), 1800);
    return () => clearTimeout(timer);
  }, [copyStatus]);

  async function runQuery() {
    if (!sql.trim() || busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    setCopyStatus("");
    try {
      setResult(await request<SqlResult>("sql", { body: { sql } }));
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: unknown) {
    try {
      await navigator.clipboard.writeText(cellText(value));
      setCopyStatus("Cell copied");
    } catch {
      setCopyStatus("Could not copy the cell");
    }
  }

  return <section className="ql-card live-card live-sql">
    <div className="live-filter-bar" aria-label="Quick queries" role="group">
      {Object.entries(QUERIES).map(([name, query]) =>
        <UiButton key={name} size="xs" aria-pressed={sql === query} onClick={() => setSql(query)}>{name}</UiButton>)}
    </div>
    <form className="live-query-form" onSubmit={event => { event.preventDefault(); void runQuery(); }}>
      <textarea aria-label="SQL query" spellCheck={false} value={sql} onChange={event => setSql(event.target.value)}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            void runQuery();
          }
        }} />
      <div>
        <UiButton type="submit" className="ql-primary" disabled={busy || !sql.trim()}>
          {busy ? "Running…" : "Run Read-Only SQL"}
        </UiButton>
        {result && <span>{Math.round(result.elapsed_ms)} ms · {result.rows.length} rows</span>}
        <span role="status">{copyStatus}</span>
      </div>
    </form>
    {error && <div className="live-alert ql-fail" role="alert">{error}</div>}
    <div className="live-scroll">
      {result ? <table className="live-table live-sql-results" aria-label="SQL query results">
        <thead><tr>{result.columns.map((column, index) => <th key={`${index}-${column}`} scope="col">{column}</th>)}</tr></thead>
        <tbody>{result.rows.map((row, rowIndex) => <tr key={rowIndex}>
          {row.map((value, index) => <td key={index}><UiButton className="live-sql-cell" variant="ghost" size="xs"
            title={cellText(value)} onClick={() => void copy(value)}>{cellText(value)}</UiButton></td>)}
        </tr>)}</tbody>
      </table> : !error && <div className="ql-empty">{busy ? "Running query…" : "Run a read-only query to see results"}</div>}
    </div>
  </section>;
}
