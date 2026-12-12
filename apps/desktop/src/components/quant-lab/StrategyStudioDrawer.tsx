import { python } from "@codemirror/lang-python";
import type { TransportAdapter } from "@avalon/ipc-client";
import type { LiveConnection } from "../live-desk/live-client";
import { PromoteStrategyModal } from "./PromoteStrategyModal";
import { useEffect, useId, lazy, Suspense, useState } from "react";
import { UiButton, UiInput, useDraggableDialog } from "@avalon/ui-chrome";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import type { StrategyInfo } from "../../types/mcpt";
import { mcptPost, mcptRequest } from "./mcpt-client";

const Editor = lazy(() => import("@uiw/react-codemirror"));
const extensions = [python()];
const starter = "def run(df, params):\n    return [0.0] * len(df), {}\n";
const blank = { id: "", name: "", description: "", code: starter };
type Draft = typeof blank;

export function StrategyStudioDrawer({
  active,
  selected,
  onChange,
  onSelect,
  live,
  transport,
  onOpenLiveDesk,
}: {
  active: boolean;
  selected?: string;
  onChange: () => Promise<boolean>;
  onSelect: (identifier: string) => void;
  live: LiveConnection;
  transport: TransportAdapter;
  onOpenLiveDesk: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [strategies, setStrategies] = useState<StrategyInfo[]>([]);
  const [current, setCurrent] = useState<StrategyInfo>();
  const [draft, setDraft] = useState<Draft>(blank);
  const [cloneFrom, setCloneFrom] = useState<StrategyInfo>();
  const [busy, setBusy] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const promoteTriggerId = useId();
  const drag = useDraggableDialog(open && active);

  function load(item?: StrategyInfo) {
    setCurrent(item);
    setPromoting(false);
    setDraft(item ?? blank);
    setCloneFrom(undefined);
    setConfirm(false);
    setFeedback(undefined);
  }

  useEffect(() => {
    if (!active) setOpen(false);
  }, [active]);

  useEffect(() => {
    if (!confirm) return;
    const timeout = setTimeout(() => setConfirm(false), 3000);
    return () => clearTimeout(timeout);
  }, [confirm]);

  async function openStudio(next: boolean) {
    if (busy) return;
    setOpen(next);
    if (!next) return;
    setBusy(true);
    load();
    try {
      const items = await mcptRequest<StrategyInfo[]>("/api/strategies");
      setStrategies(items);
      load(items.find((item) => item.id === selected) ?? items[0]);
    } catch (error) {
      setFeedback({ text: String(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  function beginClone() {
    if (!current) return;
    setCloneFrom(current);
    setDraft({ ...current, id: current.id.slice(0, 90) + "_custom" });
    setConfirm(false);
    setFeedback(undefined);
  }

  async function save(select: boolean) {
    if (!draft.id.trim() || !draft.name.trim()) {
      setFeedback({ text: "Enter a strategy ID and name.", error: true });
      return;
    }
    setBusy(true);
    try {
      let saved: StrategyInfo;
      const body = { ...draft, id: draft.id.trim(), name: draft.name.trim() };
      if (cloneFrom) {
        saved = await mcptPost(
          `/api/strategies/${encodeURIComponent(cloneFrom.id)}/clone`,
          { new_id: body.id },
        );
      } else if (current) {
        saved = await mcptRequest(
          `/api/strategies/${encodeURIComponent(current.id)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
        );
      } else {
        saved = await mcptPost("/api/strategies", {
          id: body.id,
          name: body.name,
          description: body.description,
          code: body.code,
        });
      }
      setStrategies((items) =>
        items.some((item) => item.id === saved.id)
          ? items.map((item) => (item.id === saved.id ? saved : item))
          : [...items, saved],
      );
      load(saved);
      const online = await onChange();
      if (!online) {
        setFeedback({
          text: "Saved. Quant Lab could not refresh its strategy list.",
          error: true,
        });
      } else if (select) {
        onSelect(saved.id);
        setOpen(false);
      } else {
        setFeedback({ text: "Saved & ready in Quant Lab" });
      }
    } catch (error) {
      setFeedback({ text: String(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!current || current.readonly) return;
    if (!confirm) {
      setConfirm(true);
      return;
    }
    setConfirm(false);
    setBusy(true);
    try {
      await mcptRequest(`/api/strategies/${encodeURIComponent(current.id)}`, {
        method: "DELETE",
      });
      const remaining = strategies.filter((item) => item.id !== current.id);
      setStrategies(remaining);
      load(remaining[0]);
      await onChange();
    } catch (error) {
      setFeedback({ text: String(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  const readonly = !!cloneFrom || !!current?.readonly;
  const promotionBlock =
    current?.readonly && !cloneFrom
      ? "Clone built-in to custom before promoting"
      : !current ||
          cloneFrom ||
          current.name !== draft.name ||
          current.description !== draft.description ||
          current.code !== draft.code
        ? "Save changes first"
        : undefined;
  const update = (key: keyof Draft, value: string) =>
    setDraft((previous) => ({ ...previous, [key]: value }));

  return (
    <Dialog
      open={open && active}
      onOpenChange={(next) => void openStudio(next)}
    >
      <DialogTrigger className="ql-fetch-trigger ql-studio-trigger">
        Strategies
      </DialogTrigger>
      <DialogBackdrop className="ql-studio-backdrop" />
      <DialogContent className="ql-studio" style={drag.dialogStyle}>
        <header className="ql-studio-header" {...drag.dragHandleProps}>
          <DialogTitle>Strategy Studio</DialogTitle>
          <div>
            <UiButton
              variant="default"
              size="xs"
              className="ql-primary"
              disabled={busy}
              onClick={() => load()}
            >
              + New Strategy
            </UiButton>
            <DialogClose
              className="ql-studio-close"
              aria-label="Close Strategy Studio"
            >
              ×
            </DialogClose>
          </div>
        </header>
        <div className="ql-studio-body">
          <aside aria-label="Research strategies">
            {strategies.map((item) => (
              <UiButton
                key={item.id}
                variant="ghost"
                className="ql-studio-item"
                aria-pressed={!cloneFrom && current?.id === item.id}
                title={item.id}
                disabled={busy}
                onClick={() => load(item)}
              >
                <span>{item.id}</span>
                <small data-custom={!item.readonly}>
                  {item.readonly ? "Built-in" : "Custom"}
                </small>
              </UiButton>
            ))}
          </aside>
          <section className="ql-studio-editor" aria-label="Strategy editor">
            <div className="ql-studio-meta">
              <div className="ql-studio-fields">
                <UiInput
                  aria-label="Strategy ID"
                  placeholder="strategy_id"
                  value={draft.id}
                  readOnly={!!current && !cloneFrom}
                  disabled={busy}
                  onChange={(event) => update("id", event.target.value)}
                />
                <UiInput
                  aria-label="Strategy name"
                  placeholder="Name"
                  value={draft.name}
                  readOnly={readonly}
                  disabled={busy}
                  onChange={(event) => update("name", event.target.value)}
                />
                <UiInput
                  aria-label="Strategy description"
                  placeholder="Description"
                  value={draft.description}
                  readOnly={readonly}
                  disabled={busy}
                  onChange={(event) =>
                    update("description", event.target.value)
                  }
                />
              </div>
              <div className="ql-studio-actions">
                {cloneFrom ? (
                  <UiButton
                    className="ql-primary"
                    disabled={busy}
                    onClick={() => void save(false)}
                  >
                    Create Clone
                  </UiButton>
                ) : current?.readonly ? (
                  <UiButton
                    className="ql-primary"
                    disabled={busy}
                    onClick={beginClone}
                  >
                    Clone to Custom
                  </UiButton>
                ) : (
                  <>
                    <UiButton
                      className="ql-save"
                      disabled={busy}
                      onClick={() => void save(false)}
                    >
                      Save
                    </UiButton>
                    {current && (
                      <>
                        <UiButton disabled={busy} onClick={beginClone}>
                          Clone
                        </UiButton>
                        <UiButton
                          variant="destructive"
                          disabled={busy}
                          onClick={() => void remove()}
                        >
                          {confirm ? "Delete?" : "Delete"}
                        </UiButton>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="research-line">
              <UiButton
                size="xs"
                disabled={
                  busy || !current || (!!promotionBlock && !current.readonly)
                }
                onClick={async () => {
                  if (!current) return;
                  setBusy(true);
                  try {
                    const test = await mcptPost<{
                      passed: boolean;
                      runtime_ms: number;
                      error: string | null;
                    }>("/api/strategies/" + current.id + "/validate", {});
                    setFeedback({
                      text: test.passed
                        ? `500/600 prefix matched · valid signals · ${test.runtime_ms.toFixed(1)} ms`
                        : test.error ?? "Prefix validation failed",
                      error: !test.passed,
                    });
                  } catch (error) {
                    setFeedback({ error: true, text: String(error) });
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Check saved prefixes
              </UiButton>
              {Object.entries({
                Breakout: "donchian_smoke",
                "Mean reversion": "kde_balance_sweep_reclaim",
                "Volatility regime": "donchian_hawkes_4h_exit",
                "Session ORB": "session_orb_15m",
              }).map(([label, id]) => {
                const template = strategies.find((s) => s.id === id);
                return (
                  template && (
                    <UiButton
                      size="xs"
                      key={id}
                      disabled={busy}
                      onClick={() => {
                        if (
                          draft.code !== (current?.code ?? starter) &&
                          !window.confirm("Replace unsaved code?")
                        )
                          return;
                        load();
                        setDraft({
                          ...blank,
                          name: label,
                          code: template.code,
                        });
                      }}
                    >
                      {label}
                    </UiButton>
                  )
                );
              })}
            </div>
            <details>
              <summary>Parameter schema</summary>
              <pre>
                {draft.code.match(
                  /["']default_params["']\s*:\s*(\{[^}]*\})/,
                )?.[1] ??
                  JSON.stringify(current?.default_params ?? {}, null, 2)}
              </pre>
            </details>
            <Suspense fallback="Opening Python editor…">
              <Editor
                style={{ flex: 1, minHeight: 250, overflow: "auto" }}
                height="100%"
                theme="dark"
                extensions={extensions}
                readOnly={readonly || busy}
                value={draft.code}
                onChange={(value) => update("code", value)}
              />
            </Suspense>
            <footer className="ql-studio-footer">
              <span
                role="status"
                className={feedback?.error ? "ql-fail" : "ql-pass"}
              >
                {feedback?.text}
              </span>
              <div className="ql-studio-actions">
                <span
                  className="ql-studio-promote-wrap"
                  title={promotionBlock}
                  tabIndex={promotionBlock ? 0 : undefined}
                  aria-label={promotionBlock}
                >
                  <UiButton
                    id={promoteTriggerId}
                    className="ql-studio-promote"
                    disabled={busy || !!promotionBlock}
                    onClick={() => setPromoting(true)}
                  >
                    Promote to Compaq
                  </UiButton>
                </span>
                {(!readonly || cloneFrom) && (
                  <UiButton
                    className="ql-primary"
                    disabled={busy}
                    onClick={() => void save(true)}
                  >
                    Save &amp; Select in Quant Lab
                  </UiButton>
                )}
              </div>
            </footer>
          </section>
        </div>
      </DialogContent>
      {open && active && promoting && current && (
        <PromoteStrategyModal
          key={current.id}
          strategy={current}
          connection={live}
          transport={transport}
          triggerId={promoteTriggerId}
          onClose={() => setPromoting(false)}
          onOpenLiveDesk={(id) => {
            setPromoting(false);
            setOpen(false);
            onOpenLiveDesk(id);
          }}
        />
      )}
    </Dialog>
  );
}
