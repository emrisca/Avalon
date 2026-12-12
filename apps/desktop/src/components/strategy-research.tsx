import { useCallback, useEffect, useRef, useState } from "react";
import { timeframeBucketCloseSec, timeframeToSeconds, type HistoricalOhlcBar } from "@avalon/ipc-client";
import { UiButton, UiInput, UiSelect } from "@avalon/ui-chrome";

const STRATEGIES = {
  ema_cross: { name: "EMA crossover", first: "Fast lengths", column: "Fast", defaultLength: "9" },
  rsi_reversion: { name: "RSI mean reversion", first: "RSI lengths", column: "RSI length", defaultLength: "14" },
  donchian_breakout: { name: "Donchian breakout", first: "Channel lookbacks", column: "Lookback", defaultLength: "20" },
} as const;

type StrategyId = keyof typeof STRATEGIES;

interface Trial {
  forward?: {
    start_sec: number;
    end_sec: number;
    selected_pnl_micros: string;
    baseline_pnl_micros: string;
  };
  fast: number;
  slow: number;
  fills: number;
  ending_equity_micros: string;
  max_close_drawdown_micros: string;
}

interface RunResult {
  cancelled: boolean;
  is_forward: boolean;
  trials: Trial[];
}

interface SavedSweep extends RunResult {
  id: string;
  saved_at_sec: number;
  start_sec: number;
  end_sec: number;
  bar_count: number;
}

function stamp(sec: number) {
  return new Date(sec * 1000).toISOString().replace("T", " ").slice(0, 19);
}

function periods(text: string): number[] {
  const items = text.split(",").map((part) => Number(part.trim()));
  if (!items.length || items.some((n) => !Number.isSafeInteger(n) || n < 2))
    throw new Error("Enter comma-separated lengths of at least 2.");
  return [...new Set(items)];
}

function money(micros: string) {
  const value = BigInt(micros);
  const absolute = value < 0n ? -value : value;
  const cents = (absolute + 5_000n) / 10_000n;
  const whole = (cents / 100n).toLocaleString();
  return `${value < 0n ? "−" : ""}${whole}.${(cents % 100n).toString().padStart(2, "0")}`;
}

export function StrategyResearch({ bars, timeframe, symbol, source }: {
  bars: readonly HistoricalOhlcBar[];
  timeframe: string;
  symbol: string;
  source: string;
}) {
  const [strategy, setStrategy] = useState<StrategyId>("ema_cross");
  const definition = STRATEGIES[strategy];
  const isEma = strategy === "ema_cross";
  const [fast, setFast] = useState("9");
  const [slow, setSlow] = useState("21");
  const [quantity, setQuantity] = useState("0.1");
  const [capital, setCapital] = useState("10000");
  const [fees, setFees] = useState("4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<Trial[]>([]);
  const running = useRef(false);
  const [mode, setMode] = useState<"sweep" | "forward">();
  const [sweepId, setSweepId] = useState<string>();
  const [cancelling, setCancelling] = useState(false);
  const [status, setStatus] = useState("");
  const [history, setHistory] = useState<SavedSweep[]>([]);
  const [selected, setSelected] = useState("");
  const [resultId, setResultId] = useState("");
  const [trialIndex, setTrialIndex] = useState<number>();

  const historyRequest = useRef(0);
  const loadHistory = useCallback(async () => {
    const desktop = window.__TAURI_INTERNALS__;
    if (!desktop) return;
    const request = ++historyRequest.current;
    try {
      const items = await desktop.invoke<SavedSweep[]>("list_research_sweeps", {
        context: { symbol, source, timeframe, strategy },
      });
      if (request === historyRequest.current) setHistory(items);
    } catch (err) {
      if (request === historyRequest.current) setError(err instanceof Error ? err.message : String(err));
    }
  }, [symbol, source, timeframe, strategy]);

  useEffect(() => { void loadHistory(); }, [loadHistory]);

  function clearResult() {
    setRows([]);
    setError("");
    setStatus("");
    setSelected("");
    setResultId("");
    setTrialIndex(undefined);
  }

  function selectStrategy(id: StrategyId) {
    historyRequest.current += 1;
    setHistory([]);
    clearResult();
    setStrategy(id);
    setFast(STRATEGIES[id].defaultLength);
  }

  function chooseSaved(id: string) {
    setSelected(id);
    setResultId(id);
    setTrialIndex(undefined);
    setError("");
    const saved = history.find(item => item.id === id);
    setRows(saved?.trials ?? []);
    setStatus(saved
      ? `${saved.cancelled ? "Cancelled" : "Saved"} ${saved.is_forward ? "walk-forward run" : "sweep"} · ${saved.bar_count} bars · ${stamp(saved.start_sec)} to ${stamp(saved.end_sec)} UTC`
      : "");
  }


  async function cancel() {
    if (!sweepId || cancelling) return;
    setCancelling(true);
    try {
      await window.__TAURI_INTERNALS__?.invoke("cancel_research_sweep", { runId: sweepId });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setCancelling(false);
    }
  }

  async function run(forward: boolean) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMode(forward ? "forward" : "sweep");
    clearResult();
    try {
      if (!window.__TAURI_INTERNALS__) throw new Error("Open the desktop app to run local research.");
      if (!/^(?:\d+[smh]|\d*[DWM])$/.test(timeframe)) throw new Error("Select a time-based chart for strategy research.");
      const duration = timeframeToSeconds(timeframe);
      const now = Date.now() / 1000;
      const data = bars.map(b => ({
        open_sec: b.time, close_sec: duration < 60 ? b.time + duration : timeframeBucketCloseSec(b.time, timeframe),
        open: b.open.toFixed(9), close: b.close.toFixed(9),
        ...(strategy === "donchian_breakout" ? { high: b.high.toFixed(9), low: b.low.toFixed(9) } : {}),
      })).filter(b => b.close_sec <= now);
      const fastValues = periods(fast);
      const slowValues = isEma ? periods(slow) : [0];
      const pairs = fastValues.flatMap(f => slowValues.filter(s => !isEma || s > f).map(s => [f, s]));
      if (!pairs.length) throw new Error("Choose a slow EMA length above the fast length.");
      if (pairs.length > 64) throw new Error("Choose at most 64 settings.");
      const lookback = Math.max(...pairs.map(([f, s]) => Math.max(f, s)));
      if (lookback >= data.length) throw new Error("Choose lengths below the completed bar count.");
      const feeBps = Number(fees);
      if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000) {
        throw new Error("Enter a whole-number fee between 0 and 10,000 basis points.");
      }
      const runId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      const args = { bars: data, quantity, capital, feeBps, runId, context: { symbol, source, timeframe, strategy } };
      let result: RunResult;
      if (forward) {
        const baseline = [Number(definition.defaultLength), isEma ? 21 : 0];
        const embargo = Math.max(lookback, ...baseline);
        const training = Math.floor(data.length / 2);
        const windowSize = Math.floor((data.length - training - embargo) / 3);
        if (windowSize <= embargo) throw new Error("Load more history or reduce the longest lookback to fit three forward windows.");
        setSweepId(runId);
        result = await window.__TAURI_INTERNALS__.invoke<RunResult>("research_forward", {
          ...args,
          schedule: { initial_training_bars: training, embargo_bars: embargo, forward_bars: windowSize, periods: pairs, baseline },
        });
      } else {
        setSweepId(runId);
        result = await window.__TAURI_INTERNALS__.invoke<RunResult>("research_sweep", { ...args, periods: pairs });
      }
      setRows(result.trials);
      setResultId(runId);
      const count = result.trials.length;
      const unit = forward ? "window" : "trial";
      setStatus(`${result.cancelled ? "Cancelled · " : ""}${count} ${unit}${count === 1 ? "" : "s"} saved locally.`);
      void loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
      setMode(undefined);
      setSweepId(undefined);
      setCancelling(false);
    }
  }
  const fields = [
    [definition.first, fast, setFast],
    ...(isEma ? [["Slow lengths", slow, setSlow] as const] : []),
    ["Quantity", quantity, setQuantity],
    ["Starting capital", capital, setCapital],
    ["Fee per side (bps)", fees, setFees],
  ] as const;
  const isForward = Boolean(rows[0]?.forward);
  const total = (key: "selected_pnl_micros" | "baseline_pnl_micros") =>
    money(rows.reduce((sum, row) => sum + BigInt(row.forward?.[key] ?? 0), 0n).toString());
  const trialLabel = (row: Trial) => `${definition.name} ${isEma ? `${row.fast} / ${row.slow}` : row.fast}`;
  const columns = [
    definition.column, ...(isEma ? ["Slow"] : []), "Fills",
    ...(isForward ? ["Selected P&L", "Default P&L"] : ["Final equity", "Close drawdown"]),
  ];
  return (
    <div className="space-y-3">
      <p>Signal on close, fill at next open. Final equity includes the open position.</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        void run(submitter?.getAttribute("value") === "forward");
      }}>
        <label className="flex flex-col gap-1">
          Strategy
          <UiSelect className="after:content-none!" aria-label="Research strategy" disabled={busy} value={strategy}
            onChange={event => selectStrategy(event.target.value as StrategyId)}>
            {Object.entries(STRATEGIES).map(([id, option]) => (
              <option key={id} value={id}>{option.name}</option>
            ))}
          </UiSelect>
        </label>
        {fields.map(([label, value, set]) => (
          <label key={label} className="flex flex-col gap-1">
            {label}
            <UiInput required disabled={busy} className="w-28" value={value} onChange={e => {
              set(e.target.value);
              clearResult();
            }} />
          </label>
        ))}
        <UiButton type="submit" disabled={busy}>{mode === "sweep" ? "Running…" : "Compare settings"}</UiButton>
        <UiButton type="submit" value="forward" disabled={busy}>{mode === "forward" ? "Running…" : "Walk forward"}</UiButton>
        {sweepId && (
          <UiButton type="button" disabled={cancelling} onClick={() => void cancel()}>
            {cancelling ? "Cancelling…" : "Cancel run"}
          </UiButton>
        )}
      </form>
      <p>Walk forward uses earlier bars to pick settings and skips the longest lookback before each test. Tests start flat.</p>
      {history.length > 0 && (
        <label className="flex w-fit flex-col gap-1">
          Saved runs
          <UiSelect className="after:content-none!" aria-label="Saved runs" disabled={busy} value={selected} onChange={event => chooseSaved(event.target.value)}>
            <option value="">Choose a run</option>
            {history.map(item => (
              <option key={item.id} value={item.id}>
                {`${stamp(item.saved_at_sec)} UTC · ${item.is_forward ? "Walk forward" : "Sweep"} · ${item.trials.length}${item.cancelled ? " · cancelled" : ""}`}
              </option>
            ))}
          </UiSelect>
        </label>
      )}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      {isForward && (
        <p>Combined window P&L · Selected {total("selected_pnl_micros")} · Default {total("baseline_pnl_micros")}
          {" "}(lookback {definition.defaultLength}{isEma ? " / 21" : ""})</p>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right text-xs leading-7 tabular-nums">
            <caption className="text-left text-sm">
              {isForward ? "Forward results · independent windows" : "In-sample results"} · bar fills · zero slippage
            </caption>
            <thead><tr>
              {isForward && <th scope="col" className="text-left">Forward window (UTC)</th>}
              {columns.map(label => (
                <th scope="col" className="px-2" key={label}>{label}</th>
              ))}
              {resultId && <th scope="col"><span className="sr-only">Details</span></th>}
            </tr></thead>
            <tbody>{rows.map((row, index) => (
              <tr key={row.forward?.start_sec ?? `${row.fast}-${row.slow}`}>
                {row.forward && <td className="text-left">{stamp(row.forward.start_sec)} – {stamp(row.forward.end_sec)}</td>}
                <td className="px-2">{row.fast}</td>
                {isEma && <td className="px-2">{row.slow}</td>}
                <td className="px-2">{row.fills}</td>
                <td className="px-2">{money(row.forward?.selected_pnl_micros ?? row.ending_equity_micros)}</td>
                <td className="px-2">{money(row.forward?.baseline_pnl_micros ?? row.max_close_drawdown_micros)}</td>
                {resultId && (
                  <td className="pl-2">
                    <UiButton aria-label={`Fills for ${trialLabel(row)}`}
                      aria-expanded={trialIndex === index}
                      onClick={() => setTrialIndex(trialIndex === index ? undefined : index)}>
                      Fills
                    </UiButton>
                  </td>
                )}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {resultId && trialIndex !== undefined && (
        <TrialFills key={`${resultId}/${trialIndex}`} runId={resultId} index={trialIndex} label={trialLabel(rows[trialIndex])} />
      )}
    </div>
  );
}

interface FillPage {
  total: number;
  fills: {
    signal_sec: number;
    fill_sec: number;
    side: "Buy" | "Sell";
    price_e9: string;
    qty_e9: string;
    fee_micros: string;
  }[];
}

function decimalUnits(value: string, decimals: number) {
  const magnitude = value.padStart(decimals + 1, "0");
  const whole = magnitude.slice(0, -decimals);
  const fractional = magnitude.slice(-decimals).replace(/0+$/, "");
  return fractional ? `${whole}.${fractional}` : whole;
}

function TrialFills({ runId, index, label }: { runId: string; index: number; label: string }) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<FillPage>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    const desktop = window.__TAURI_INTERNALS__;
    if (!desktop) return;
    void desktop.invoke<FillPage>("read_research_fills", { runId, index, offset }).then(page => {
      if (current) setPage(page);
    }).catch(err => {
      if (current) setError(err instanceof Error ? err.message : String(err));
    });
    return () => { current = false; };
  }, [runId, index, offset]);

  function go(to: number) {
    setPage(undefined);
    setError("");
    setOffset(to);
  }

  return (
    <section aria-label={`Fills for ${label}`} className="space-y-2">
      {error && <p role="alert">{error}</p>}
      {!page && !error && <p role="status">Loading fills…</p>}
      {page?.total === 0 && <p>This trial had no fills.</p>}
      {page && page.total > 0 && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-xs leading-7 tabular-nums">
              <caption className="text-left text-sm">{label} fills · UTC</caption>
              <thead><tr>
                {["Signal", "Fill", "Side", "Price", "Quantity", "Fee"].map(label => (
                  <th scope="col" className="pr-3 text-left" key={label}>{label}</th>
                ))}
              </tr></thead>
              <tbody>{page.fills.map((fill, row) => (
                <tr key={row}>
                  <td className="pr-3">{stamp(fill.signal_sec)}</td>
                  <td className="pr-3">{stamp(fill.fill_sec)}</td>
                  <td className="pr-3">{fill.side}</td>
                  <td className="pr-3">{decimalUnits(fill.price_e9, 9)}</td>
                  <td className="pr-3">{decimalUnits(fill.qty_e9, 9)}</td>
                  <td>{decimalUnits(fill.fee_micros, 6)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {page.total > 50 && <div className="flex flex-wrap items-center gap-2">
            <UiButton disabled={offset === 0} onClick={() => go(offset - 50)}>Previous</UiButton>
            <span>{offset + 1}–{offset + page.fills.length} of {page.total}</span>
            <UiButton disabled={offset + page.fills.length >= page.total} onClick={() => go(offset + 50)}>Next</UiButton>
          </div>}
        </>
      )}
    </section>
  );
}
