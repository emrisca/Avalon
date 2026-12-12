import { Compare, family } from "../../desks/quant/Research";
import { useState } from "react";
import { UiButton } from "@avalon/ui-chrome";
import type { SavedMcptRun } from "../../types/mcpt";
import { formatNumber, formatPercent, pTone } from "./mcpt-client";

export function PBadge({ value }: { value: number }) {
  return (
    <span className={`ql-p-badge ql-${pTone(value)}`}>
      {formatPercent(value, 2)}
    </span>
  );
}

export function RunHistoryTable({
  runs,
  selected,
  disabled,
  onSelect,
  onDelete,
}: {
  runs: SavedMcptRun[];
  selected?: string;
  disabled: boolean;
  onSelect: (run: SavedMcptRun) => void;
  onDelete: (id: string) => Promise<void>;
}) {
  const [ids, mark] = useState<string[]>([]);
  const [offset, scroll] = useState(0);
  const first = Math.max(
    0,
    Math.min(runs.length - 16, Math.floor(offset / 28) - 4),
  );
  const [open, setOpen] = useState(true);
  const [confirm, setConfirm] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  return (
    <section className="ql-history" data-open={open}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <Compare
          items={runs.filter((r) => ids.includes(r.run_id))}
          clear={() => mark([])}
        />
        <UiButton
          variant="ghost"
          className="ql-history-toggle"
          aria-expanded={open}
          aria-controls="ql-history-body"
          onClick={() => setOpen(!open)}
        >
          <span>Saved runs ({runs.length})</span>
          <span aria-hidden="true">{open ? "⌄" : "›"}</span>
        </UiButton>
      </div>
      <div
        onScroll={(e) => scroll(e.currentTarget.scrollTop)}
        id="ql-history-body"
        className="ql-history-body"
        hidden={!open}
      >
        <table>
          <thead>
            <tr>
              {[
                "Pick",
                "Timestamp (UTC)",
                "Strategy",
                "Dataset",
                "Mode",
                "Perms",
                "Real PF",
                "Perm Mean",
                "p-value",
                "Trades",
                "Win%",
                "MaxDD",
                "Delete",
              ].map((label) => (
                <th scope="col" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {first > 0 && (
              <tr style={{ height: first * 28 }}>
                <td colSpan={13} />
              </tr>
            )}
            {runs.slice(first, first + 20).map((run) => (
              <tr
                key={run.run_id}
                data-selected={selected === run.run_id}
                onClick={() => {
                  if (!disabled) onSelect(run);
                }}
              >
                <td onClick={(e) => e.stopPropagation()}>
                  <UiButton
                    size="xs"
                    aria-label="Compare run"
                    aria-pressed={ids.includes(run.run_id)}
                    disabled={ids.length >= 4 && !ids.includes(run.run_id)}
                    onClick={() =>
                      mark(
                        ids.includes(run.run_id)
                          ? ids.filter((id) => id !== run.run_id)
                          : [...ids, run.run_id],
                      )
                    }
                  >
                    {ids.includes(run.run_id) ? "✓" : "+"}
                  </UiButton>
                </td>
                <td>
                  <UiButton
                    className="ql-history-link"
                    variant="ghost"
                    disabled={disabled}
                    aria-pressed={selected === run.run_id}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(run);
                    }}
                  >
                    {run.created_at.slice(0, 19).replace("T", " ")}
                  </UiButton>
                </td>
                <td>{run.strategy}</td>
                <td>{run.dataset_name}</td>
                <td>
                  {run.start_index
                    ? `WF@${run.start_index}${(run.is_diagnostic ?? runs.some((r) => r.start_index && r.strategy === run.strategy && family(r.dataset_name) === family(run.dataset_name) && r.created_at < run.created_at)) ? " DIAGNOSTIC" : ""}`
                    : "IS"}
                </td>
                <td>{run.total.toLocaleString()}</td>
                <td>{formatNumber(run.profit_factor)}</td>
                <td title={run.metric === "pf" ? "Profit Factor" : "Sharpe"}>
                  {formatNumber(run.perm_mean)}
                </td>
                <td>
                  <PBadge value={run.current_p_value} />
                </td>
                <td>{run.trades.toLocaleString()}</td>
                <td>{formatPercent(run.win_rate)}</td>
                <td>{formatPercent(-Math.abs(run.max_drawdown))}</td>
                <td onClick={(event) => event.stopPropagation()}>
                  {run.start_index > 0 ? <span title="Walk-Forward run retained for holdout tracking">Locked</span> : confirm === run.run_id ? (
                    <>
                      <UiButton
                        variant="destructive"
                        size="xs"
                        disabled={deleting}
                        onClick={async () => {
                          setDeleting(true);
                          try {
                            await onDelete(run.run_id);
                            setConfirm(undefined);
                          } finally {
                            setDeleting(false);
                          }
                        }}
                      >
                        Delete
                      </UiButton>
                      <UiButton
                        variant="ghost"
                        size="xs"
                        onClick={() => setConfirm(undefined)}
                      >
                        Keep
                      </UiButton>
                    </>
                  ) : (
                    <UiButton
                      variant="ghost"
                      size="xs"
                      aria-label={`Delete run ${run.created_at}`}
                      title="Delete saved run"
                      onClick={() => setConfirm(run.run_id)}
                    >
                      ×
                    </UiButton>
                  )}
                </td>
              </tr>
            ))}
            {runs.length > first + 20 && (
              <tr style={{ height: (runs.length - first - 20) * 28 }}>
                <td colSpan={13} />
              </tr>
            )}
          </tbody>
        </table>
        {!runs.length && <div className="ql-empty">No saved runs</div>}
      </div>
    </section>
  );
}
