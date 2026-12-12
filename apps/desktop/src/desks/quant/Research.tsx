import { Sensitivity } from "./Sensitivity";
import { useState } from "react";
import { UiButton, UiInput } from "@avalon/ui-chrome";
import {
  Dialog,
  DialogContent,
  DialogBackdrop,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import type { SavedMcptRun as Run, McptInitPayload } from "../../types/mcpt";
import {
  mcptRequest,
  formatNumber as num,
  formatPercent as pct,
} from "../../components/quant-lab/mcpt-client";
const colors = ["#38bdf8", "#10b981", "#f59e0b", "#c084fc"];
export function family(name: string) {
  return name.replace(/_is75(?=\.csv$)| \b(?:IS75|full)\)/, "").toLowerCase();
}
export function Curve({
  items,
  underwater = false,
}: {
  items: McptInitPayload[];
  underwater?: boolean;
}) {
  const lines = items.map((item) => {
    let high = 0;
    const start = item.split_ts ? Date.parse(item.split_ts) : 0;
    return item.equity_curve
      .filter((p) => Date.parse(p.ts) >= start)
      .map(({ equity }, i, arr) => {
        high = Math.max(high, equity);
        return underwater ? equity / high - 1 : equity / (arr[0]?.equity || 1);
      });
  });
  const min = Math.min(underwater ? -0.001 : 1, ...lines.flat()),
    max = Math.max(underwater ? 0 : 1, ...lines.flat());
  return (
    <svg
      viewBox="0 0 480 84"
      preserveAspectRatio="none"
      width="100%"
      height="100%"
      aria-label={
        underwater ? "Sampled underwater drawdown" : "Normalized equity"
      }
    >
      {lines.map((line, i) => (
        <polyline
          key={i}
          points={line
            .map((v, j) =>
              [
                (j * 480) / Math.max(1, line.length - 1),
                2 + (80 * (max - v)) / (max - min || 1),
              ].join(","),
            )
            .join(" ")}
          fill="none"
          stroke={items.length === 1 ? "var(--loss)" : colors[i]}
          strokeWidth="1.6"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
export function Compare({ items, clear }: { items: Run[]; clear: () => void }) {
  const [open, set] = useState(false);
  return (
    <>
      <UiButton size="xs" disabled={items.length < 2} onClick={() => set(true)}>
        Compare {items.length}/4
      </UiButton>
      {!!items.length && (
        <UiButton size="xs" onClick={clear}>
          Clear
        </UiButton>
      )}
      <Dialog open={open} onOpenChange={set}>
        <DialogBackdrop className="terminal-shade" />
        <DialogContent className="terminal-palette compare-runs">
          <DialogTitle>Run comparison · normalized elapsed time</DialogTitle>
          {items.map((r, i) => (
            <p key={r.run_id} style={{ color: colors[i] }}>
              {r.strategy} · {r.dataset_name} · {r.start_index ? "WF" : "IS"} ·{" "}
              {r.cost_bps ?? "—"} bps
              <br />
              PF {num(r.profit_factor)}　p {pct(r.current_p_value, 2)}　Sharpe{" "}
              {num(r.sharpe)}　Win {pct(r.win_rate)}　DD {pct(r.max_drawdown)}
              　L/S {r.long_trades}/{r.short_trades}
            </p>
          ))}
          Equity ×<Curve items={items} />
          Drawdown · sampled
          <Curve items={items} underwater />
          <UiButton onClick={() => set(false)}>Close</UiButton>
        </DialogContent>
      </Dialog>
    </>
  );
}
export function Explorer({
  names,
  selected,
  select,
  runs,
}: {
  names: string[];
  selected: string;
  select: (s: string) => void;
  runs: Run[];
}) {
  const [query, set] = useState("");
  return (
    <aside className="research-rail">
      <strong>STRATEGIES</strong>
      <UiInput
        placeholder="Find strategy"
        value={query}
        onChange={(e) => set(e.target.value)}
      />
      {names
        .filter((n) => n.toLowerCase().includes(query.toLowerCase()))
        .map((n) => {
          const r = runs.find((x) => x.strategy === n);
          return (
            <UiButton
              key={n}
              variant="ghost"
              aria-pressed={selected === n}
              onClick={() => select(n)}
            >
              {n.replaceAll("_", " ")}
              <small
                style={{
                  color: r
                    ? r.current_p_value <= 0.05
                      ? "var(--gain)"
                      : "var(--loss)"
                    : "var(--app-muted)",
                }}
              >
                {r ? "p " + pct(r.current_p_value, 2) : "Untested"}
              </small>
            </UiButton>
          );
        })}
    </aside>
  );
}
export function Score({ run, runs }: { run: Run; runs: Run[] }) {
  const [message, set] = useState("");
  const peers = runs.filter(
    (r) =>
      r.strategy === run.strategy &&
      family(r.dataset_name) === family(run.dataset_name) &&
      r.cost_bps === run.cost_bps &&
      r.metric === run.metric &&
      JSON.stringify(r.params ?? {}) === JSON.stringify(run.params ?? {}) &&
      r.created_at <= run.created_at,
  );
  const checks = [
    ["IS p ≤ 5%", peers.find((r) => !r.start_index)?.current_p_value],
    ["WF p ≤ 5%", peers.find((r) => r.start_index)?.current_p_value],
  ] as const;
  return (
    <aside className="research-rail">
      <strong>VALIDATION</strong>
      <span style={{ overflowWrap: "anywhere" }}>
        {run.strategy} · {run.dataset_name}
      </span>
      <Sensitivity run={run} runs={runs} />
      {checks.map(([label, p]) => (
        <span
          key={label}
          style={{
            color:
              p == null ? "inherit" : p <= 0.05 ? "var(--gain)" : "var(--loss)",
          }}
        >
          {label}　{p == null ? "—" : pct(p, 2)}
        </span>
      ))}
      <span
        style={{
          color:
            (run.profit_factor ?? 0) >= 1.1 ? "var(--gain)" : "var(--loss)",
        }}
      >
        Net PF ≥ 1.10　{num(run.profit_factor)}
      </span>
      <span style={{ color: run.trades >= 25 ? "var(--gain)" : "var(--loss)" }}>
        Trades ≥ 25　{run.trades}
      </span>
      <strong>EXECUTION COST</strong>
      <span>{run.cost_bps ?? "—"} bps / side</span>
      <span>Gross PF {num(run.gross_profit_factor)}</span>
      <span>
        Δ PF{" "}
        {run.gross_profit_factor != null && run.profit_factor != null
          ? num(run.profit_factor - run.gross_profit_factor)
          : "—"}
      </span>
      {run.portfolio_symbols && run.contributions && (
        <>
          <strong>NET LOG RETURN · CORRELATION</strong>
          {run.portfolio_symbols.map((s, i) => (
            <span key={s}>
              {s} {pct(run.contributions?.[i])}
              <br />
              {run.correlations?.[i]
                ?.map((x) => (x == null ? "—" : x.toFixed(2)))
                .join(" ")}
            </span>
          ))}
        </>
      )}
      <UiButton
        size="xs"
        disabled={!run.has_chart}
        title={
          run.has_chart ? "Open frozen bars" : "Legacy run has no snapshot"
        }
        onClick={async () => {
          try {
            const path = "/api/mcpt/runs/" + encodeURIComponent(run.run_id) + "/replay";
            const detail = await Promise.all((run.portfolio_symbols ?? [""]).map(asset =>
              mcptRequest<import("../chart/Inspector").Snapshot>(path + (asset ? "?asset=" + encodeURIComponent(asset) : ""))
            ));
            window.dispatchEvent(new CustomEvent("inspect-chart", { detail }));
          } catch (e) {
            set(String(e));
          }
        }}
      >
        Inspect Trades on Chart
      </UiButton>
      <UiButton
        size="xs"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(
              "| " +
                [
                  run.created_at.slice(0, 10),
                  run.strategy,
                  run.dataset_name,
                  run.start_index ? "WF@" + run.start_index : "IS",
                  run.total,
                  run.cost_bps,
                  num(run.profit_factor),
                  pct(run.current_p_value, 2),
                  run.trades,
                  pct(run.win_rate),
                  pct(run.max_drawdown),
                ].join(" | ") +
                " |",
            );
            set("Copied");
          } catch {
            set("Clipboard unavailable");
          }
        }}
      >
        Copy Markdown Log Row
      </UiButton>
      {message}
    </aside>
  );
}
