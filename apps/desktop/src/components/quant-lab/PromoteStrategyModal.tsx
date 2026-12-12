import { useEffect, useMemo, useState } from "react";
import { UiButton, useDraggableDialog } from "@avalon/ui-chrome";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import type { TransportAdapter } from "@avalon/ipc-client";
import type { LiveStrategy, SavedMcptRun, StrategyInfo } from "../../types/mcpt";
import { liveRequest, message, type LiveConnection } from "../live-desk/live-client";
import { mcptRequest } from "./mcpt-client";

const SYMBOLS = ["BTC/USD", "ETH/USD", "SOL/USD"];
type Promotion = { status: "promoted"; enabled: boolean; service_active: boolean };
type Evidence = { inSample?: SavedMcptRun; walkForward?: SavedMcptRun; unavailable?: boolean };
type Target = { existing: boolean; error?: string };

function latestRuns(runs: SavedMcptRun[], identifier: string): Evidence {
  let inSample: SavedMcptRun | undefined;
  let walkForward: SavedMcptRun | undefined;
  for (const run of runs) {
    if (run.strategy !== identifier) continue;
    const savedAt = Date.parse(run.created_at);
    if (run.start_index === 0 && (!inSample || savedAt > Date.parse(inSample.created_at))) {
      inSample = run;
    } else if (run.start_index > 0 && (!walkForward || savedAt > Date.parse(walkForward.created_at))) {
      walkForward = run;
    }
  }
  return { inSample, walkForward };
}

function EvidenceRow({ walkForward = false, run, unavailable, pending }: {
  walkForward?: boolean;
  run?: SavedMcptRun;
  unavailable?: boolean;
  pending: boolean;
}) {
  const p = run?.current_p_value;
  const color = p === undefined ? "fail"
    : walkForward ? p < 0.05 ? "pass" : p <= 0.10 ? "caution" : "fail"
      : p < 0.01 ? "pass" : p <= 0.05 ? "caution" : "fail";
  return <div className="ql-promotion-evidence-row">
    <span>{walkForward ? "Walk-Forward MCPT" : "In-Sample MCPT"}</span>
    <div>
      {pending ? <span className="ql-promo-unset">Checking…</span>
        : <span className={`ql-p-badge ql-${color}`}>{p !== undefined ? `p = ${(p * 100).toFixed(2)}%` : unavailable ? "Unavailable" : "Not run"}</span>}
      {run && <span className="ql-promo-evidence-detail" title={run.dataset_name}>
        ({run.total.toLocaleString()} perms · {run.dataset_name})
      </span>}
    </div>
  </div>;
}

function evidenceMeta({ inSample, walkForward }: Evidence) {
  const primary = walkForward ?? inSample;
  function details(run?: SavedMcptRun) {
    return run ? { run_id: run.run_id, win_rate:run.win_rate, bar_pf:run.profit_factor, cost_bps:run.cost_bps, dataset: run.dataset_name, perms: run.total } : null;
  }
  return {
    is_p_value: inSample?.current_p_value ?? null,
    wf_p_value: walkForward?.current_p_value ?? null,
    dataset: primary?.dataset_name ?? null,
    perms: primary?.total ?? null,
    in_sample: details(inSample),
    walk_forward: details(walkForward),
  };
}

export function PromoteStrategyModal({ strategy, connection, transport, triggerId, onClose, onOpenLiveDesk }: {
  strategy: StrategyInfo;
  connection: LiveConnection;
  transport: TransportAdapter;
  triggerId: string;
  onClose: () => void;
  onOpenLiveDesk: (id: string) => void;
}) {
  const [target, setTarget] = useState<Target>();
  const [evidence, setEvidence] = useState<Evidence>();
  const [symbols, setSymbols] = useState(SYMBOLS);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Promotion>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => liveRequest(connection, transport), [connection, transport]);
  const drag = useDraggableDialog(true);

  useEffect(() => {
    let active = true;
    setTarget(undefined);
    void request<LiveStrategy[]>("strategies").then(strategies => {
      if (active) setTarget({ existing: strategies.some(item => item.id === strategy.id) });
    }, cause => { if (active) setTarget({ existing: false, error: message(cause) }); });
    return () => { active = false; };
  }, [request, strategy.id, attempt]);

  useEffect(() => {
    let active = true;
    void mcptRequest<SavedMcptRun[]>("/api/mcpt/runs").then(runs => {
      if (active) setEvidence(latestRuns(runs, strategy.id));
    }, () => { if (active) setEvidence({ unavailable: true }); });
    return () => { active = false; };
  }, [strategy.id]);

  const connected = target !== undefined && !target.error;
  const warn = evidence && (evidence.walkForward?.current_p_value ?? 1) >= 0.05;

  async function promote() {
    if (!connected || !symbols.length || !evidence || busy || result) return;
    setBusy(true);
    setError("");
    try {
      const data = await request<Promotion>("promote", { body: {
        id: strategy.id, name: strategy.name, description: strategy.description, code: strategy.code,
        symbols, params: strategy.default_params, enabled, mcpt_meta: evidenceMeta(evidence),
      } });
      setResult(data);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open onOpenChange={next => { if (!next && !busy) onClose(); }}>
    <DialogBackdrop className="ql-promotion-backdrop" />
    <DialogContent className="ql-promotion-modal" style={drag.dialogStyle}
      initialFocus="content" finalFocus={() => document.getElementById(triggerId)}>
      <header className="ql-promotion-header" {...drag.dragHandleProps}>
        <div>
          <DialogTitle>Stage to Compaq</DialogTitle><code className="ql-promo-id" title={strategy.id}>{strategy.id}</code>
        </div>
        <div>
          <span className="ql-promo-connection" data-state={!target ? "pending" : connected ? "connected" : "offline"}>
            {!target ? "Checking…" : connected ? "Connected" : "Offline"}
          </span>
          <DialogClose className="ql-studio-close" disabled={busy} aria-label="Close promotion">×</DialogClose>
        </div>
      </header>
      <div className="ql-promotion-body">
        <div className="ql-promotion-target" data-overwrite={target?.existing || undefined} role="status">
          {!target ? "Checking strategies on Compaq…" : target.error ? <>
            <span>{`Could not verify Compaq at ${connection.url}. ${target.error}`}</span>
            <UiButton size="xs" onClick={() => setAttempt(value => value + 1)}>Retry</UiButton>
          </> : target.existing
            ? `Overwrites existing '${strategy.id}' on Compaq — previous version will be backed up automatically`
            : "New strategy on Compaq — will be registered in avalon-shadow"}
        </div>
        <section className="ql-promotion-evidence" aria-label="MCPT verification">
          <EvidenceRow run={evidence?.inSample} unavailable={evidence?.unavailable} pending={!evidence} />
          <EvidenceRow walkForward run={evidence?.walkForward} unavailable={evidence?.unavailable} pending={!evidence} />
        </section>
        {warn && <p className="ql-promo-warning">Walk-Forward MCPT not cleared — recommended to stage disabled or verify OOS first.</p>}
        <div className="ql-promotion-config"><strong>Paper execution only</strong>
          <div role="group" aria-label="Symbols" className="ql-promo-symbol-group">
            <span>Symbols</span>
            {SYMBOLS.map(symbol => <UiButton key={symbol} size="xs" aria-pressed={symbols.includes(symbol)}
              disabled={busy || !!result} onClick={() => setSymbols(previous => previous.includes(symbol)
                ? previous.filter(item => item !== symbol) : SYMBOLS.filter(item => item === symbol || previous.includes(item)))}>
              {symbol}
            </UiButton>)}
          </div>
          <div role="group" aria-label="Initial state" className="ql-segments ql-promo-initial">
            <UiButton aria-pressed={!enabled} onClick={() => setEnabled(false)} disabled={busy || !!result}>Stage Disabled (Safe)</UiButton>
            <UiButton aria-pressed={enabled} onClick={() => setEnabled(true)} disabled={busy || !!result}>Enable Immediately</UiButton>
          </div>
          <details className="ql-promotion-params">
            <summary>Parameters Preview</summary>
            <pre>{JSON.stringify(strategy.default_params, null, 2)}</pre>
          </details>
        </div>
        {busy && <div className="ql-promotion-operation" role="status">Running remote smoke test &amp; syncing...</div>}
        {error && <pre className="ql-promotion-operation ql-promo-error" role="alert">{error}</pre>}
        {result && <div className="ql-promotion-operation ql-promo-success">
          <span role="status">{result.enabled ? "Promoted and enabled." : "Promoted and staged disabled."}
            {!result.service_active && " The service is inactive."}</span>
          <UiButton size="xs" onClick={() => onOpenLiveDesk(strategy.id)}>Open in Live Desk →</UiButton>
        </div>}
      </div>
      <footer className="ql-promotion-footer">
        <UiButton onClick={onClose} disabled={busy}>{result ? "Close" : "Cancel"}</UiButton>
        {!result && <UiButton className="ql-primary" onClick={() => void promote()}
          disabled={!connected || !symbols.length || !evidence || busy}>
          {busy && <span className="ql-spinner" aria-hidden="true" />}Promote to Compaq
        </UiButton>}
      </footer>
    </DialogContent>
  </Dialog>;
}
