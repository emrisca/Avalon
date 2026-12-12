import { Explorer, Score } from "../../desks/quant/Research";
import type { LiveConnection } from "../live-desk/live-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { UiButton, UiInput, UiSelect } from "@avalon/ui-chrome";
import type { TransportAdapter } from "@avalon/ipc-client";
import type {
  HealthResponse,
  McptInitPayload,
  McptMetric,
  McptProgressPayload,
  SavedMcptRun,
} from "../../types/mcpt";
import { EquityCurveChart } from "./EquityCurveChart";
import { DatasetManagerPopover } from "./DatasetManagerPopover";
import { StrategyStudioDrawer } from "./StrategyStudioDrawer";
import { McptHistogram } from "./McptHistogram";
import { PBadge, RunHistoryTable } from "./RunHistoryTable";
import {
  formatNumber,
  formatPercent,
  MCPT_URL,
  mcptPost,
  mcptRequest,
  utcDate,
} from "./mcpt-client";
import "./quant-lab.css";

const MANUAL_COMMAND =
  "cd ~/Documents/Obsidian/avalon-shadow && .venv-mcpt/bin/uvicorn research.mcpt.server:app --host 127.0.0.1 --port 8765";
const DEFAULT_PERMS = 500;

export function McptStatusPill({ cores }: { cores: number | null }) {
  return (
    <span className="ql-server-status" data-online={cores !== null}>
      <span aria-hidden="true" />
      {cores === null ? "MCPT Offline" : `MCPT · ${cores} cores`}
    </span>
  );
}

export function QuantLabView({
  active,
  transport,
  onStatus,
  live,
  onOpenLiveDesk,
}: {
  active: boolean;
  transport: TransportAdapter;
  live: LiveConnection;
  onOpenLiveDesk: (id: string) => void;
  onStatus: (cores: number | null) => void;
}) {
  const [health, setHealth] = useState<HealthResponse | null>();
  const [datasetPath, setDatasetPath] = useState("");
  const [strategyId, setStrategyId] = useState("");
  const [portfolio, setPortfolio] = useState(false);
  const [walkForward, setWalkForward] = useState(false);
  const [splitIndex, setSplitIndex] = useState("");
  const [perms, setPerms] = useState(String(DEFAULT_PERMS));
  const [metric, setMetric] = useState<McptMetric>("pf");
  const [workers, setWorkers] = useState("");
  const [runs, setRuns] = useState<SavedMcptRun[]>([]);
  const [selected, setSelected] = useState<string>();
  const [result, setResult] = useState<McptInitPayload>();
  const [progress, setProgress] = useState<McptProgressPayload>();
  const [displayMetric, setDisplayMetric] = useState<McptMetric>("pf");
  const [runId, setRunId] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [serverLog, setServerLog] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [cost, setCost] = useState("5");
  const [explore, toggleExplore] = useState(true);
  const [parameters, setParameters] = useState("{}");
  const streamRef = useRef<EventSource>(null);

  const dataset =
    health?.datasets.find((item) => item.path === datasetPath) ??
    health?.datasets[0];
  const strategy = health?.strategies.includes(strategyId)
    ? strategyId
    : (health?.strategies[0] ?? "");
  const portfolioAvailable =
    strategy === "donchian_hawkes_4h_exit" &&
    /^(btc|eth|sol)_4h_4y(?:_is75)?\.csv$/.test(dataset?.name ?? "");
  const portfolioActive = portfolio && portfolioAvailable;
  const workerDefault = Math.max(1, (health?.cpu_count ?? 1) - 1);
  const start = walkForward ? Number(splitIndex) : 0;
  const running = submitting || !!runId;

  function selectStrategy(id: string) {
    setStrategyId(id);
    setParameters("{}");
  }
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("avalon-job", {
        detail: running && progress ? progress.completed / progress.total : 0,
      }),
    );
  }, [running, progress]);
  const current = runs.find((r) => r.run_id === selected);
  type Holdout = { strategy_id: string; dataset_path: string; start_index: number; locked: boolean };
  const [holdouts, setHoldouts] = useState<Holdout[]>([]);
  const paths = portfolioActive && dataset
    ? ["btc", "eth", "sol"].map(asset => dataset.path.slice(0, -dataset.name.length) + asset + dataset.name.slice(3))
    : [dataset?.path];
  const spent = holdouts.some(h => h.locked && h.strategy_id === strategy &&
    h.start_index === start && paths.includes(h.dataset_path));
  const refreshHealth = useCallback(async () => {
    try {
      const next = await mcptRequest<HealthResponse>("/api/health");
      setHealth(next);
      onStatus(next.cpu_count);
      return true;
    } catch {
      setHealth(null);
      onStatus(null);
      return false;
    }
  }, [onStatus]);

  const refreshHistory = useCallback(async () => {
    try {
      const [records, locks] = await Promise.all([
        mcptRequest<SavedMcptRun[]>("/api/mcpt/runs"),
        mcptRequest<Holdout[]>("/api/mcpt/holdouts"),
      ]);
      setRuns(records);
      setHoldouts(locks);
    } catch (cause) {
      setError(String(cause));
    }
  }, []);

  const online = !!health;

  useEffect(() => {
    if (!active && !starting) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await refreshHealth();
      if (!disposed) timer = setTimeout(poll, starting ? 350 : 5000);
    }
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [active, starting, refreshHealth]);

  useEffect(() => {
    if (active && online) void refreshHistory();
  }, [active, online, refreshHistory]);

  useEffect(() => {
    if (online) setStarting(false);
  }, [online]);

  useEffect(() => () => streamRef.current?.close(), []);

  useEffect(() => {
    if (!starting) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 30_000;
    async function pollLogs() {
      try {
        const state = await transport.invokeJson<
          null,
          { running: boolean; lines: string[] }
        >("mcpt_server_logs", null);
        if (disposed) return;
        setServerLog(state.lines);
        if (!state.running || Date.now() >= deadline) {
          setError(
            state.running
              ? "The engine did not become ready within 30 seconds."
              : "The engine stopped before it became ready.",
          );
          setStarting(false);
          return;
        }
        timer = setTimeout(pollLogs, 350);
      } catch (cause) {
        if (!disposed) {
          setError(String(cause));
          setStarting(false);
        }
      }
    }
    timer = setTimeout(pollLogs, 350);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [starting, transport]);

  const onFetched = useCallback(
    async (path: string) => {
      if (!(await refreshHealth()))
        throw new Error(
          "Dataset downloaded. Reconnect to the engine to select it.",
        );
      setDatasetPath(path);
    },
    [refreshHealth],
  );

  const onDatasetRemoved = useCallback(
    async (path: string) => {
      const previous = health?.datasets ?? [];
      const index = previous.findIndex((dataset) => dataset.path === path);
      const next = previous[index + 1] ?? previous[index - 1];
      if (!(await refreshHealth()))
        throw new Error("CSV deleted. Reconnect to refresh the dataset list.");
      setDatasetPath((selected) =>
        selected === path ? (next?.path ?? "") : selected,
      );
    },
    [health, refreshHealth],
  );

  async function startServer() {
    setError("");
    setServerLog([]);
    setStarting(true);
    try {
      await transport.invokeJson<null, number>("start_mcpt_server", null);
      await refreshHealth();
    } catch (cause) {
      setError(String(cause));
      setStarting(false);
    }
  }

  function subscribe(id: string) {
    streamRef.current?.close();
    const stream = new EventSource(
      `${MCPT_URL}/api/mcpt/${portfolioActive ? "portfolio/" : ""}stream/${encodeURIComponent(id)}`,
    );
    streamRef.current = stream;
    let retries = 0;
    function finish() {
      stream.close();
      streamRef.current = null;
      setCancelling(false);
      setRunId(undefined);
    }
    stream.onopen = () => {
      retries = 0;
    };
    stream.addEventListener("init", (event) =>
      setResult(JSON.parse(event.data) as McptInitPayload),
    );
    stream.addEventListener("progress", (event) =>
      setProgress(JSON.parse(event.data) as McptProgressPayload),
    );
    stream.addEventListener("done", (event) => {
      const saved = JSON.parse(event.data) as SavedMcptRun;
      setResult(saved);
      setProgress(saved);
      setSelected(saved.run_id);
      setError("");
      finish();
      void refreshHistory();
    });
    for (const type of ["failed", "cancelled"]) {
      stream.addEventListener(type, (event) => {
        const payload = JSON.parse(event.data) as { error?: string };
        setError(
          payload.error ||
            (type === "cancelled" ? "Run cancelled." : "The MCPT run failed."),
        );
        finish();
      });
    }
    stream.onerror = () => {
      if (++retries >= 5 || stream.readyState === EventSource.CLOSED) {
        setError(
          "The progress stream disconnected. Check Saved Runs for the result.",
        );
        finish();
      }
    };
  }

  async function run() {
    if (!dataset || !strategy) return;
    if (
      walkForward &&
      !window.confirm(
        spent
          ? "Holdout Locked · DIAGNOSTIC reuse. Continue?"
          : "Holdout Locked · This spends the holdout. Continue?",
      )
    )
      return;
    setError("");
    setSubmitting(true);
    try {
      const endpoint = portfolioActive ? "/api/mcpt/portfolio/run" : "/api/mcpt/run";
      const job = await mcptPost<{ run_id: string }>(endpoint, {
        ...(portfolioActive ? { csv_paths: paths, strategy_id: strategy } : { csv_path: dataset.path, strategy }),
        cost_bps: Number(cost),
        params: JSON.parse(parameters),
        perms: Number(perms),
        start_index: start,
        metric,

        workers: workers === "" ? workerDefault : Number(workers),
        seed: 42,
      });

      setSelected(undefined);
      setResult(undefined);
      setProgress(undefined);
      setDisplayMetric(metric);
      setRunId(job.run_id);
      subscribe(job.run_id);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setSubmitting(false);
    }
  }

  async function cancel() {
    if (!runId) return;
    setCancelling(true);
    try {
      await mcptPost(`/api/mcpt/cancel/${encodeURIComponent(runId)}`);
    } catch (cause) {
      setError(String(cause));
      setCancelling(false);
    }
  }

  function selectRun(saved: SavedMcptRun) {
    const file = health?.datasets.find(
      (d) => d.path === saved.csv_path || d.name === saved.dataset_name,
    );
    if (file && health?.strategies.includes(saved.strategy)) {
      setDatasetPath(file.path);
      setStrategyId(saved.strategy);
      setPortfolio(!!saved.portfolio_symbols);
      setMetric(saved.metric);
      setCost(String(saved.cost_bps ?? 5));
      setWalkForward(saved.start_index > 0);
      setSplitIndex(String(saved.start_index));
      setPerms(String(saved.total));
      setParameters(JSON.stringify(saved.params ?? {}));
    }
    setSelected(saved.run_id);
    setResult(saved);
    setProgress(saved);
    setDisplayMetric(saved.metric);
    setError("");
  }

  async function deleteRun(id: string) {
    try {
      const removed = runs.find((r) => r.run_id === id);
      if (removed?.start_index) return;
      await mcptRequest(`/api/mcpt/runs/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (selected === id) {
        setSelected(undefined);
        setResult(undefined);
        setProgress(undefined);
      }
      await refreshHistory();
    } catch (cause) {
      setError(String(cause));
    }
  }

  if (!health) {
    return (
      <div className="quant-lab-root ql-offline">
        {health === undefined ? (
          <div role="status">Checking the local MCPT engine…</div>
        ) : (
          <section className="ql-offline-card">
            <h1>Local MCPT Engine Offline</h1>
            <p>
              Start the Python permutation server on 127.0.0.1:8765 to run
              backtests and Monte Carlo sweeps.
            </p>
            <UiButton onClick={() => void refreshHealth()}>Retry</UiButton>
            <UiButton
              className="ql-primary"
              disabled={starting}
              onClick={() => void startServer()}
            >
              {starting && <span className="ql-spinner" aria-hidden="true" />}
              {starting ? "Starting MCPT Server…" : "Start MCPT Server"}
            </UiButton>
            {(starting || serverLog.length > 0) && (
              <pre className="ql-logs" role="log">
                {serverLog.join("\n") || "Waiting for server logs…"}
              </pre>
            )}
            {error && (
              <p role="alert" className="ql-fail">
                {error}
              </p>
            )}
            <div className="ql-manual">
              <code>{MANUAL_COMMAND}</code>
              <UiButton
                size="xs"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(MANUAL_COMMAND);
                    setCopied(true);
                  } catch {
                    setError(
                      "Could not copy the command. Select the command to copy it.",
                    );
                  }
                }}
              >
                {copied ? "Copied" : "Copy"}
              </UiButton>
            </div>
          </section>
        )}
      </div>
    );
  }

  const valid =
    cost !== "" &&
    Number.isFinite(Number(cost)) &&
    Number(cost) >= 0 &&
    dataset &&
    dataset.rows >= 2 &&
    strategy &&
    Number.isSafeInteger(start) &&
    (!walkForward || (start >= 1 && start <= dataset.rows - 2));
  const metricLabel =
    (result ? displayMetric : metric) === "pf" ? "PF" : "Sharpe";

  return (
    <div className="quant-lab-root">
      <form
        className="ql-controls"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !running) void run();
        }}
      >
        <UiSelect
          className="ql-dataset"
          aria-label="Dataset"
          value={dataset?.path ?? ""}
          onChange={(e) => setDatasetPath(e.target.value)}
        >
          {!dataset && <option value="">No datasets</option>}
          {health.datasets.map((item) => (
            <option
              key={item.path}
              value={item.path}
            >{`${item.name} (${item.rows.toLocaleString()} bars · ${utcDate(item.start_ts)}→${utcDate(item.end_ts)})`}</option>
          ))}
        </UiSelect>
        <DatasetManagerPopover
          datasets={health.datasets}
          selected={dataset?.path}
          onSelect={setDatasetPath}
          onFetched={onFetched}
          onRemoved={onDatasetRemoved}
        />
        <UiSelect
          className="ql-strategy"
          aria-label="Strategy"
          value={strategy}
          onChange={(e) => selectStrategy(e.target.value)}
        >
          {health.strategies.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </UiSelect>
        <StrategyStudioDrawer
          active={active}
          selected={strategy}
          onChange={refreshHealth}
          onSelect={selectStrategy}
          live={live}
          transport={transport}
          onOpenLiveDesk={onOpenLiveDesk}
        />
        <div className="ql-segments" role="group" aria-label="Asset scope">
          <UiButton
            aria-pressed={portfolioActive}
            disabled={!portfolioAvailable || running}
            title={
              portfolioAvailable
                ? "Combine equal-weight BTC, ETH, and SOL with synchronized permutations"
                : "Select 4H Donchian/Hawkes and a synchronized 4H dataset"
            }
            onClick={() => setPortfolio((value) => !value)}
          >
            Portfolio
          </UiButton>
        </div>
        <div className="ql-segments" role="group" aria-label="Evaluation mode">
          <UiButton
            aria-pressed={!walkForward}
            onClick={() => setWalkForward(false)}
          >
            In-Sample
          </UiButton>
          <UiButton
            aria-pressed={walkForward}
            onClick={() => setWalkForward(true)}
          >
            Walk-Forward
          </UiButton>
        </div>
        {walkForward && (
          <div className="ql-inline-group">
            <UiInput
              type="number"
              className="ql-split"
              aria-label="Split idx"
              placeholder="Split idx"
              title="Split idx"
              required
              min={1}
              max={dataset && dataset.rows - 2}
              value={splitIndex}
              onChange={(e) => setSplitIndex(e.target.value)}
            />
            <UiButton
              size="xs"
              disabled={!dataset || dataset.rows < 3}
              onClick={() => {
                if (dataset)
                  setSplitIndex(String(Math.floor(dataset.rows * 0.75) - 1));
              }}
            >
              75/25
            </UiButton>
          </div>
        )}
        <div className="ql-segments" role="group" aria-label="Permutations">
          {[100, 500, 1000].map((value) => (
            <UiButton
              key={value}
              aria-pressed={Number(perms) === value}
              onClick={() => setPerms(String(value))}
            >
              {value}
            </UiButton>
          ))}
          <UiInput
            type="number"
            className="ql-perms"
            aria-label="Permutation count"
            min={1}
            required
            value={perms}
            onChange={(e) => setPerms(e.target.value)}
          />
        </div>
        <div className="ql-segments" role="group" aria-label="Score metric">
          <UiButton
            aria-pressed={metric === "pf"}
            onClick={() => setMetric("pf")}
          >
            PF
          </UiButton>
          <UiButton
            aria-pressed={metric === "sharpe"}
            onClick={() => setMetric("sharpe")}
          >
            Sharpe
          </UiButton>
        </div>
        <label className="ql-worker-label">
          Workers
          <UiInput
            type="number"
            className="ql-workers"
            min={1}
            max={health.cpu_count}
            value={workers || workerDefault}
            onChange={(e) => setWorkers(e.target.value)}
          />
        </label>
        <div className="ql-actions">
          {running && (
            <span className="ql-counter">
              {progress?.completed ?? 0}/{progress?.total ?? perms} ·{" "}
              {(progress?.it_per_sec ?? 0).toFixed(1)} it/s
            </span>
          )}
          {running ? (
            <UiButton
              variant="destructive"
              className="ql-cancel"
              disabled={!runId || cancelling}
              onClick={() => void cancel()}
            >
              {cancelling ? "Cancelling…" : "Cancel"}
            </UiButton>
          ) : (
            <UiButton className="ql-primary" type="submit" disabled={!valid}>
              Run MCPT
            </UiButton>
          )}
        </div>
      </form>
      {error && (
        <div className="ql-run-message" role="status">
          {error}
        </div>
      )}
      <div className="research-line">
        <UiButton
          size="xs"
          aria-pressed={explore}
          onClick={() => toggleExplore(!explore)}
        >
          Explorer
        </UiButton>
        {dataset && (
          <span>
            {dataset.rows.toLocaleString()} bars · {utcDate(dataset.start_ts)} →{" "}
            {utcDate(dataset.end_ts)} ·{" "}
            {dataset.name.includes("_is75")
              ? "IS75"
              : walkForward
                ? "WF"
                : "Full"}
          </span>
        )}
        Cost / side{" "}
        {["0", "1.5", "5"].map((c) => (
          <UiButton
            key={c}
            size="xs"
            aria-pressed={cost === c}
            onClick={() => setCost(c)}
          >
            {c} bp
          </UiButton>
        ))}
        <UiInput
          aria-label="Custom bps"
          type="number"
          min="0"
          step="any"
          value={cost}
          onChange={(e) => setCost(e.target.value)}
        />
        Parameters{" "}
        <UiInput
          aria-label="Parameter overrides JSON"
          style={{ width: 155 }}
          value={parameters}
          onChange={(e) => setParameters(e.target.value)}
        />
        {walkForward && (
          <span className="ql-caution">
            Holdout Locked {spent ? "· DIAGNOSTIC" : ""}
          </span>
        )}
      </div>
      <div className="ql-kpis">
        {[
          [
            "Quasi p-value",
            progress ? <PBadge value={progress.current_p_value} /> : "—",
          ],
          [
            `${result?.portfolio_symbols ? "Portfolio" : "Real Score"} · ${metricLabel}`,
            formatNumber(result?.real_score),
          ],
          [
            "Perm Mean / Med",
            progress
              ? `${formatNumber(progress.perm_mean)} / ${formatNumber(progress.perm_median)}`
              : "—",
          ],
          [
            "Better Count",
            progress
              ? `${progress.better_count.toLocaleString()} / ${progress.completed.toLocaleString()}`
              : "—",
          ],
          ["Trades", result?.trades.toLocaleString() ?? "—"],
          ["Win Rate", formatPercent(result?.win_rate)],
          ["Profit Factor", formatNumber(result?.profit_factor)],
          [
            "Max Drawdown",
            <span className="ql-fail">
              {formatPercent(result && -Math.abs(result.max_drawdown))}
            </span>,
          ],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="ql-workspace">
        {explore && (
          <Explorer
            names={health.strategies}
            runs={runs}
            selected={strategy}
            select={selectStrategy}
          />
        )}
        <McptHistogram
          result={result}
          progress={progress}
          metric={result ? displayMetric : metric}
        />
        <EquityCurveChart result={result} />
        {current && <Score run={current} runs={runs} />}
      </div>
      <RunHistoryTable
        runs={runs}
        selected={selected}
        disabled={running}
        onSelect={selectRun}
        onDelete={deleteRun}
      />
    </div>
  );
}
