import { useMemo, useState } from "react";
import { timeframeToSeconds, type HistoricalOhlcBar } from "@avalon/ipc-client";
import { UiButton, UiInput } from "@avalon/ui-chrome";
import { loadStoredTradingSessionsConfig, isIntradayTimeframe } from "../indicators/trading-sessions";
import { replayReport, type PreEntryOrderflowSnapshot } from "../lib/backtest-analytics";
import type { BacktestTrade } from "../replay/backtest-engine";

function money(micros: bigint): string {
  const abs = micros < 0n ? -micros : micros;
  const cents = (abs + 5_000n) / 10_000n;
  return `${micros < 0n ? "−" : ""}${(cents / 100n).toLocaleString()}.${(cents % 100n).toString().padStart(2, "0")}`;
}

function rate(wins: number, count: number) {
  return count ? `${(100 * wins / count).toFixed(1)}%` : "—";
}

function Breakdown({ label, entries }: {
  label: string;
  entries: readonly (readonly [string, ReturnType<typeof replayReport>["total"]])[];
}) {
  return <table className="w-full text-right text-xs tabular-nums">
    <caption className="pb-1 text-left font-semibold">{label}</caption>
    <thead><tr>
      <th scope="col" className="text-left">Group</th><th scope="col">Trades</th><th scope="col">Win rate</th><th scope="col">Net P&L</th>
    </tr></thead>
    <tbody>{entries.map(([name, row]) => <tr className="border-t border-[var(--app-border)]" key={name}>
      <th scope="row" className="py-1.5 text-left font-normal">{name}</th>
      <td>{row.trades}</td><td>{rate(row.wins, row.trades)}</td><td>{row.trades ? money(row.netMicros) : "—"}</td>
    </tr>)}</tbody>
  </table>;
}

export function ReplayAnalytics({ trades, bars, timeframe, symbol, source, tickSizeE9 }: {
  trades: readonly BacktestTrade[];
  bars: readonly HistoricalOhlcBar[];
  timeframe: string;
  symbol: string;
  source: string;
  tickSizeE9: bigint;
}) {
  const [config] = useState(loadStoredTradingSessionsConfig);
  const [notice, setNotice] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archive, setArchive] = useState("");
  const [instrument, setInstrument] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState<{
    trades: readonly BacktestTrade[];
    snapshots: Map<string, PreEntryOrderflowSnapshot>;
    archiveName: string;
    instrumentId: number;
  } | null>(null);
  const archiveResult = loaded?.trades === trades ? loaded : null;
  const interval = timeframeToSeconds(timeframe);
  const intradayInterval = isIntradayTimeframe(timeframe) && interval < 86_400 ? interval : undefined;
  const desktop = window.__TAURI_INTERNALS__;
  const report = useMemo(() => replayReport(
    trades, bars, config, intradayInterval, archiveResult?.snapshots,
  ), [trades, bars, config, intradayInterval, archiveResult]);

  async function loadArchive() {
    if (!desktop || !intradayInterval || loading) return;
    const instrumentId = Number(instrument);
    if (!/^\d+$/.test(instrument) || instrumentId > 0xffff_ffff) {
      setNotice("Enter the instrument ID from the recording.");
      return;
    }
    setLoading(true);
    setNotice("");
    setLoaded(null);
    try {
      const path = archive.trim();
      const results = await desktop.invoke<PreEntryOrderflowSnapshot[]>("replay_pre_entry_orderflow", {
        archive: path, instrumentId, entriesSec: trades.map((trade) => trade.entryTime),
        intervalSec: intradayInterval, tickSizeE9: tickSizeE9.toString(),
      });
      const snapshots = new Map(trades.map((trade, index) => [trade.id, results[index]]));
      setLoaded({ trades, snapshots, archiveName: path.split(/[\\/]/).at(-1) ?? "", instrumentId });
      const covered = results.filter((result) => result.status === "available").length;
      setNotice(`Exact recorded ticks for ${covered} of ${trades.length} trade entries.`);
    } catch (error) {
      setNotice(typeof error === "string" ? error : "Could not analyze the recording.");
    } finally {
      setLoading(false);
    }
  }
  const total = report.total;
  const timezone = {
    "America/New_York": "Eastern time", "America/Los_Angeles": "Pacific time",
    "America/Chicago": "Central time", "Etc/UTC": "UTC",
  }[config.timezone];

  function reportJson() {
    const data = {
      version: 1, symbol, source, timeframe,
      methodology: { pnl: "closed-trade net micros", atr: "Wilder 14, prior 60 values",
        vwap: "completed OHLCV bars, session typical-price volume-weighted deviation",
        volume: "previous five bars vs. preceding 20, basis-point ratio",
        orderflow: "exact venue-reported aggressor ticks over prior 5 bars when recorded; never inferred from bar OHLCV",
        sharpeSortino: "per-trade realized P&L ratios (mean / stdev and mean / downside deviation)" },
      recording: archiveResult && {
        file: archiveResult.archiveName, instrumentId: archiveResult.instrumentId, tickSizeE9,
      },
      ...report,
    };
    return JSON.stringify(data, (_, value) => typeof value === "bigint" ? value.toString() : value, 2);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(reportJson());
      setNotice("Copied post-mortem JSON.");
    } catch {
      setNotice("Avalon could not write to the clipboard.");
    }
  }

  async function saveForMcp() {
    if (!desktop || saving) return;
    setSaving(true);
    try {
      await desktop.invoke("save_mcp_postmortem", { report: reportJson() });
      setNotice("Saved the latest post-mortem for local MCP.");
    } catch (error) {
      setNotice(typeof error === "string" ? error : "Could not save the post-mortem.");
    } finally {
      setSaving(false);
    }
  }

  if (!total.trades) return <p>Close a replay trade or run a backtest to see the breakdown.</p>;
  const ratio = total.grossLossMicros ? Number(total.grossProfitMicros * 100n / total.grossLossMicros) / 100 : undefined;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p>Closed trades · {timezone}</p>
      <div className="flex flex-wrap gap-2">
        {desktop && intradayInterval !== undefined && (
          <UiButton aria-expanded={archiveOpen} onClick={() => setArchiveOpen(!archiveOpen)}>Recorded ticks</UiButton>
        )}
        <UiButton disabled={loading} onClick={() => void copy()}>Copy post-mortem JSON</UiButton>
        {desktop && (
          <UiButton disabled={loading || saving} onClick={() => void saveForMcp()}>
            {saving ? "Saving…" : "Save for local MCP"}
          </UiButton>
        )}
      </div>
    </div>
    {archiveOpen && (
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        void loadArchive();
      }}>
        <label className="grid min-w-60 flex-1 gap-1">
          Recording for {symbol}
          <UiInput value={archive} onChange={(event) => setArchive(event.target.value)}
            placeholder="Absolute path to an .atvault file" disabled={loading} required />
        </label>
        <label className="grid w-32 gap-1">
          Instrument ID
          <UiInput value={instrument} onChange={(event) => setInstrument(event.target.value)}
            inputMode="numeric" disabled={loading} required />
        </label>
        <UiButton type="submit" disabled={loading}>{loading ? "Analyzing…" : "Analyze ticks"}</UiButton>
      </form>
    )}
    {notice && <p role="status">{notice}</p>}
    <dl className="flex flex-wrap gap-x-5 gap-y-2 tabular-nums">
      {[
        ["Net P&L", money(total.netMicros)], ["Win rate", rate(total.wins, total.trades)],
        ["Profit factor", ratio?.toFixed(2) ?? (total.grossProfitMicros > 0n ? "∞" : "—")],
        ["Closed-trade drawdown", money(total.maxDrawdownMicros)],
        ["Expectancy", money(total.netMicros / BigInt(total.trades))],
        ["Sharpe", report.sharpe !== null ? report.sharpe.toFixed(2) : "—"],
        ["Sortino", report.sortino !== null ? report.sortino.toFixed(2) : "—"],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}
    </dl>
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <Breakdown label="Entry session" entries={report.bySession} />
      <Breakdown label="Entry volatility" entries={report.byRegime} />
      <Breakdown label="Session VWAP at entry" entries={report.byVwap} />
      <Breakdown label="Pre-entry orderflow alignment" entries={report.byOrderflow} />
    </div>
    <p>Volatility and VWAP use completed intraday bars. NY Open covers the first 150 minutes of the configured New York session. Pre-entry orderflow uses five completed bars of exact aggressor ticks from the selected recording.</p>
  </div>;
}
