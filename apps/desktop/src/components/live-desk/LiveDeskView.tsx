import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UiButton } from "@avalon/ui-chrome";
import type { TransportAdapter } from "@avalon/ipc-client";
import type {
  ClosedTrade,
  LiveStatus,
  LiveStrategy,
  OpenPosition,
} from "../../types/mcpt";
import {
  LiveConnectionForm,
  LiveConnectionPopover,
} from "./LiveConnectionControl";
import { LiveStrategiesCard } from "./LiveStrategiesCard";
import { OpenPositionsTable } from "./OpenPositionsTable";
import { SqlExplorerView } from "./SqlExplorerView";
import { TradeLedgerView } from "./TradeLedgerView";
import {
  duration,
  liveRequest,
  message,
  signed,
  tone,
  type LiveConnection,
} from "./live-client";
import "./live-desk.css";

const SUBVIEWS = [
  "Overview & Strategies",
  "Trade Ledger",
  "SQL Explorer",
] as const;
const SERVICE_COMMANDS =
  "systemctl --user status avalon-control.service\nsystemctl --user start avalon-control.service";

type Props = {
  active: boolean;
  connection: LiveConnection;
  transport: TransportAdapter;
  onConnect: (connection: LiveConnection) => void;
  onStatus: (count: number | null) => void;
  focusStrategy?: { id: string };
};

export function LiveDeskView({
  active,
  connection,
  transport,
  onConnect,
  onStatus,
  focusStrategy,
}: Props) {
  const [view, setView] = useState<(typeof SUBVIEWS)[number]>(SUBVIEWS[0]);
  const [status, setStatus] = useState<LiveStatus | null>();
  const [strategies, setStrategies] = useState<LiveStrategy[]>([]);
  const [recent, setRecent] = useState<ClosedTrade[]>([]);
  const [positions, setPositions] = useState<OpenPosition[]>([]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [copied, setCopied] = useState(false);
  const request = useMemo(
    () => liveRequest(connection, transport),
    [connection, transport],
  );
  const generation = useRef(0);

  const refresh = useCallback(
    async (manual = false) => {
      const sequence = ++generation.current;
      if (manual) setRefreshing(true);
      try {
        const next = await request<LiveStatus>("status");
        if (sequence !== generation.current) return;
        setStatus(next);
        onStatus(next.active_strategy_count);
        const [rules, open, ledger] = await Promise.allSettled([
          request<LiveStrategy[]>("strategies"),
          request<OpenPosition[]>("positions"),
          request<{ trades: ClosedTrade[] }>("trades", {
            query: { limit: "100" },
          }),
        ]);
        if (sequence !== generation.current) return;
        setRecent(ledger.status === "fulfilled" ? ledger.value.trades : []);
        if (rules.status === "fulfilled") {
          const enriched = await Promise.all(rules.value.map(async rule => {
            if (!rule.promoted_at) return rule;
            const parity = await request<LiveStrategy["parity"]>("parity", { strategy: rule.id })
              .catch(() => undefined);
            return { ...rule, parity };
          }));
          if (sequence !== generation.current) return;
          setStrategies(enriched);
        }
        if (open.status === "fulfilled") setPositions(open.value);
        const failed = [rules, open].find(
          (result) => result.status === "rejected",
        );
        if (failed?.status === "rejected") {
          setError(message(failed.reason));
        } else {
          setError("");
        }
      } catch (cause) {
        if (sequence !== generation.current) return;
        setStatus(null);
        setError(message(cause));
        onStatus(null);
      } finally {
        if (sequence === generation.current) {
          setRefreshing(false);
          if (manual) setRevision((value) => value + 1);
        }
      }
    },
    [request, onStatus],
  );

  useEffect(() => {
    if (focusStrategy) setView(SUBVIEWS[0]);
  }, [focusStrategy]);

  useEffect(() => {
    setStatus(undefined);
    setStrategies([]);
    setPositions([]);
    setRecent([]);
    setError("");
  }, [request]);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await refresh();
      if (!disposed) timer = setTimeout(poll, 10_000);
    }
    void poll();
    return () => {
      disposed = true;
      generation.current++;
      clearTimeout(timer);
    };
  }, [active, refresh]);

  useEffect(() => {
    if (!confirmRestart) return;
    const timeout = setTimeout(() => setConfirmRestart(false), 5000);
    return () => clearTimeout(timeout);
  }, [confirmRestart]);

  async function restart() {
    if (!confirmRestart) {
      setConfirmRestart(true);
      return;
    }
    setConfirmRestart(false);
    setRestarting(true);
    setError("");
    try {
      await request<LiveStatus>("restart", { body: { confirm: true } });
      await refresh(true);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setRestarting(false);
    }
  }

  if (status == null) {
    return (
      <div className="quant-lab-root live-desk-root ql-offline">
        {status === undefined ? (
          <div role="status">Checking the Compaq API…</div>
        ) : (
          <section className="ql-offline-card">
            <h1>Compaq Live Desk Unreachable</h1>
            <LiveConnectionForm
              key={connection.url}
              connection={connection}
              onConnect={onConnect}
            />
            {error && (
              <p role="alert" className="ql-fail">
                {error}
              </p>
            )}
            <div className="ql-manual">
              <code>{SERVICE_COMMANDS}</code>
              <UiButton
                size="xs"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(SERVICE_COMMANDS);
                    setCopied(true);
                  } catch {
                    setError(
                      "Could not copy the commands. Select the commands to copy them.",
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

  const trades = strategies.reduce(
    (total, strategy) => total + strategy.total_trades,
    0,
  );
  const wins = strategies.reduce(
    (total, strategy) =>
      total + (strategy.win_rate ?? 0) * strategy.total_trades,
    0,
  );
  const realized = strategies.reduce(
    (total, strategy) => total + strategy.realized_r,
    0,
  );
  const unrealized = positions.some((position) => position.unrealized_r == null)
    ? null
    : positions.reduce(
        (total, position) => total + (position.unrealized_r ?? 0),
        0,
      );
  const kpis = [
    {
      label: "Active Strategies",
      value: `${status.active_strategy_count} / ${strategies.length}`,
    },
    {
      label: "Open Positions",
      value: positions.length.toLocaleString(),
      color: positions.length ? "live-blue" : "",
    },
    {
      label: "Unrealized PnL",
      value: signed(unrealized, "R"),
      color: tone(unrealized),
    },
    { label: "Closed Trades (All)", value: trades.toLocaleString() },
    {
      label: "Live Win Rate",
      value: trades ? `${((100 * wins) / trades).toFixed(1)}%` : "—",
    },
    {
      label: "Cumulative Realized R",
      value: signed(realized, "R"),
      color: tone(realized),
    },
  ];
  const lastBar =
    status.last_bar_ts == null
      ? "—"
      : duration(Math.max(0, Date.now() / 1000 - status.last_bar_ts)) + " ago";
  const dbSize =
    status.db_size_bytes == null
      ? "—"
      : `${(status.db_size_bytes / 1_000_000).toFixed(1)} MB`;

  return (
    <div className="quant-lab-root live-desk-root">
      <div className="live-control-strip">
        <div className="ql-segments" role="group" aria-label="Live Desk view">
          {SUBVIEWS.map((item) => (
            <UiButton
              key={item}
              aria-pressed={view === item}
              onClick={() => setView(item)}
            >
              {item}
            </UiButton>
          ))}
        </div>
        <div className="live-telemetry">
          <span>
            Service:{" "}
            <strong
              className={
                status.active === null
                  ? "ql-muted"
                  : status.active
                    ? "ql-pass"
                    : "ql-fail"
              }
            >
              {status.service_state.toUpperCase()}
            </strong>
          </span>
          <span>Uptime: {duration(status.uptime_seconds)}</span>
          <span>Last Bar: {lastBar}</span>
          <span>DB: {dbSize}</span>
        </div>
        <div className="live-actions">
          <UiButton
            size="xs"
            variant="outline"
            disabled={
              pausing || refreshing || !strategies.some((r) => r.enabled)
            }
            onClick={async () => {
              const enabled = strategies.filter((r) => r.enabled);
              if (
                !window.confirm(
                  "Pause all " +
                    enabled.length +
                    " enabled paper strategies? This will reload the service. Review open positions first.",
                )
              )
                return;
              setPausing(true);
              try {
                await request("pause_all");
                await refresh(true);
              } catch (e) {
                setError(
                  "Verify strategy states and service reload. " + message(e),
                );
              } finally {
                setPausing(false);
              }
            }}
          >
            {pausing ? "Pausing…" : "Pause All Strategies"}
          </UiButton>
          <UiButton
            size="icon-sm"
            variant="ghost"
            aria-label="Refresh Live Desk"
            title="Refresh"
            disabled={refreshing}
            onClick={() => void refresh(true)}
          >
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M20 7v5h-5M4 17v-5h5m11 0a8 8 0 0 0-14-5m-2 5a8 8 0 0 0 14 5"
              />
            </svg>
          </UiButton>
          <UiButton
            size="xs"
            variant={confirmRestart ? "destructive" : "outline"}
            disabled={restarting}
            onClick={() => void restart()}
          >
            {restarting
              ? "Restarting…"
              : confirmRestart
                ? "Confirm Restart?"
                : "Restart Service"}
          </UiButton>
          <LiveConnectionPopover
            connection={connection}
            onConnect={onConnect}
          />
        </div>
      </div>
      <div className="ql-kpis live-kpis">
        {kpis.map((kpi) => (
          <div key={kpi.label}>
            <span>{kpi.label}</span>
            <strong className={kpi.color}>{kpi.value}</strong>
          </div>
        ))}
      </div>
      {error && (
        <div className="live-alert ql-fail" role="alert">
          {error}
        </div>
      )}
      <main className="live-workspace" key={connection.url}>
        {view === "Overview & Strategies" && (
          <div className="live-overview">
            <LiveStrategiesCard
              trades={recent}
              positions={positions}
              strategies={strategies}
              focusStrategy={focusStrategy?.id}
              onPatch={async (id, patch) => {
                await request("strategy", { strategy: id, body: patch });
                await refresh(true);
              }}
              onRollback={async (id) => {
                await request("rollback", { strategy: id });
                await refresh(true);
              }}
            />
            <OpenPositionsTable positions={positions} loading={refreshing} />
          </div>
        )}
        {view === "Trade Ledger" && (
          <TradeLedgerView
            request={request}
            strategies={strategies}
            revision={revision}
          />
        )}
        {view === "SQL Explorer" && <SqlExplorerView request={request} />}
      </main>
    </div>
  );
}
