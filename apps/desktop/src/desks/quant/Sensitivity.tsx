import { useState } from "react";
import { UiButton } from "@avalon/ui-chrome";
import {
  Dialog,
  DialogContent,
  DialogBackdrop,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import type { SavedMcptRun } from "../../types/mcpt";

export function Sensitivity({
  runs,
  run,
}: {
  runs: SavedMcptRun[];
  run: SavedMcptRun;
}) {
  const [open, set] = useState(false);
  const comparable = runs.filter(
    (r) =>
      r.strategy === run.strategy &&
      r.dataset_name === run.dataset_name &&
      r.cost_bps === run.cost_bps &&
      r.metric === run.metric &&
      r.start_index === run.start_index &&
      r.params,
  );
  const keys = Object.keys(run.params ?? {}).filter(
    (k) =>
      comparable.every((r) => typeof r.params?.[k] === "number") &&
      new Set(comparable.map((r) => r.params?.[k])).size > 1,
  );
  if (!keys.length || keys.length > 2) return null;
  const [x, y] = keys;
  const fixed = comparable.filter((r) =>
    Object.keys({ ...run.params, ...r.params }).every(
      (k) =>
        keys.includes(k) ||
        JSON.stringify(r.params?.[k]) === JSON.stringify(run.params?.[k]),
    ),
  );
  const axis = (key: string) =>
    Array.from(new Set(fixed.map((r) => Number(r.params?.[key])))).sort(
      (a, b) => a - b,
    );
  if (!x || fixed.length < 2) return null;
  return (
    <>
      <UiButton size="xs" onClick={() => set(true)}>
        Parameter sensitivity
      </UiButton>
      <Dialog open={open} onOpenChange={set}>
        <DialogBackdrop className="terminal-shade" />
        <DialogContent className="terminal-palette">
          <DialogTitle>
            {run.metric.toUpperCase()} · {x}
            {y ? " × " + y : ""}
          </DialogTitle>
          <div style={{ overflow: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>{y}</th>
                  {axis(x).map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(y ? axis(y) : [0]).map((row) => (
                  <tr key={row}>
                    <th>{y ? row : "Score"}</th>
                    {axis(x).map((col) => {
                      const score = fixed.find(
                        (r) =>
                          r.params?.[x] === col &&
                          (!y || r.params?.[y] === row),
                      )?.real_score;
                      return (
                        <td
                          key={col}
                          style={{
                            padding: 9,
                            background:
                              score == null
                                ? "transparent"
                                : score >= (run.metric === "pf" ? 1 : 0)
                                  ? "#10b98133"
                                  : "#f43f5e33",
                          }}
                        >
                          {score?.toFixed(3) ?? "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <UiButton onClick={() => set(false)}>Close</UiButton>
        </DialogContent>
      </Dialog>
    </>
  );
}
