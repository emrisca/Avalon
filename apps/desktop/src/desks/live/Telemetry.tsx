import type { ClosedTrade, LiveStrategy } from "../../types/mcpt";

export function Telemetry({
  trades,
  rule,
}: {
  trades: ClosedTrade[];
  rule: LiveStrategy;
}) {
  const rows = trades.filter((t) => t.strategy_id === rule.id).reverse();
  let cumulative = 0,
    peak = 0,
    dd = 0,
    gain = 0,
    loss = 0;
  const values = [0],
    slippage: number[] = [];
  for (const t of rows) {
    cumulative += t.realized_r ?? 0;
    peak = Math.max(peak, cumulative);
    dd = Math.max(dd, peak - cumulative);
    values.push(cumulative);
    const pnl = t.realized_pnl_pct ?? 0;
    if (pnl > 0) gain += pnl;
    else loss -= pnl;
    try {
      const bps = JSON.parse(t.context_json ?? "{}")?.slippage_bps;
      if (Number.isFinite(bps)) slippage.push(bps);
    } catch {
      /* Older records may lack JSON. */
    }
  }
  const min = Math.min(...values),
    span = Math.max(...values) - min || 1;
  const baseline = rule.mcpt_meta?.walk_forward ?? rule.mcpt_meta?.in_sample;
  const parity = rule.parity;
  const delta = parity?.baseline_deltas;
  return (
    <div className="research-line">
      <progress max={30} value={parity ? parity.progress_ratio * 30 : Math.min(30, rule.total_trades)} />
      {parity?.live_trade_count ?? rule.total_trades} / 30 trades
      {!!rows.length && (
        <>
          <svg width="85" height="22" aria-label="Cumulative R">
            <polyline
              fill="none"
              stroke={cumulative >= 0 ? "var(--gain)" : "var(--loss)"}
              strokeWidth="1.5"
              points={values
                .map((v, i) =>
                  [(i * 84) / rows.length, 20 - (18 * (v - min)) / span].join(
                    ",",
                  ),
                )
                .join(" ")}
            />
          </svg>
          <span>
            DD {dd.toFixed(2)}R · {rows.length} trades
          </span>
        </>
      )}
      {rule.promoted_at && (
        <span>
          Paper trade PF {parity ? parity.live_trade_pf?.toFixed(2) ?? "—" : loss ? (gain / loss).toFixed(2) : "—"} · Modeled slip{" "}
          {parity ? (parity.avg_slippage_bps == null ? "—" : parity.avg_slippage_bps.toFixed(2) + " bp") : slippage.length
            ? (slippage.reduce((a, b) => a + b, 0) / slippage.length).toFixed(
                2,
              ) + " bp"
            : "—"}{" "}
          · Backtest bar PF{" "}
          {baseline?.bar_pf == null ? "—" : baseline.bar_pf.toFixed(3)} · Win{" "}
          {baseline?.win_rate == null
            ? "—"
            : (baseline.win_rate * 100).toFixed(1) + "%"}
          {delta?.win_rate != null && ` · Δ Win ${(delta.win_rate * 100).toFixed(1)} pp`}
          {delta?.trade_pf != null && ` · Δ PF ${delta.trade_pf.toFixed(2)}`}
          {delta?.slippage_bps != null && ` · Δ Slip ${delta.slippage_bps.toFixed(2)} bp`}
        </span>
      )}
    </div>
  );
}
