import { useEffect, useState } from "react";
import type { StudyInputDescriptor, TransportAdapter } from "@avalon/ipc-client";
import { UiButton, UiInput, UiSelect } from "@avalon/ui-chrome";
import { scanPine, type PineStatus, type SavedPineScript } from "../lib/pine-sidecar-client";

export function PineScriptPanel({ transport, onRun }: {
  transport: TransportAdapter;
  onRun: (script: SavedPineScript) => Promise<void>;
}) {
  const [status, setStatus] = useState<PineStatus>();
  const [library, setLibrary] = useState<SavedPineScript[]>([]);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
  const [setupOpen, setSetupOpen] = useState(false);
  const [node, setNode] = useState("");
  const [runner, setRunner] = useState("");
  const [inputs, setInputs] = useState<StudyInputDescriptor[]>([]);
  const [busy, setBusy] = useState<string>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    Promise.all([
      transport.invokeJson<null, PineStatus>("pine_sidecar_status", null),
      transport.invokeJson<null, SavedPineScript[]>("list_pine_scripts", null),
    ]).then(([next, scripts]) => {
      if (mounted) {
        setStatus(next);
        setLibrary(scripts);
      }
    }).catch(err => { if (mounted) setError(String(err)); });
    return () => { mounted = false; };
  }, [transport]);

  function choose(next: string) {
    const script = library.find(item => item.name === next);
    setSelected(next);
    setName(script?.name ?? "");
    setSource(script?.source ?? "");
    setInputs([]);
    setNotice("");
    setError("");
  }

  async function act(action: "Save" | "Run on chart") {
    const script = { name: name.trim(), source };
    setBusy(action);
    setError("");
    setNotice("");
    try {
      if (action === "Save") {
        if (script.name !== selected && library.some(item => item.name === script.name)) {
          throw new Error("Choose the saved script before replacing it.");
        }
        await transport.invokeJson<SavedPineScript, void>("save_pine_script", script);
        setLibrary(previous => [...previous.filter(item => item.name !== script.name), script]
          .sort((a, b) => a.name.localeCompare(b.name)));
        setSelected(script.name);
        setNotice("Saved locally.");
        if (status?.available) {
          const descriptors = await scanPine(transport, source);
          setInputs(descriptors);
          setNotice(`Saved locally. Found ${descriptors.length} ${descriptors.length === 1 ? "input" : "inputs"}.`);
        }
      } else {
        await onRun(script);
        setNotice("Added to the chart.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(undefined);
    }
  }

  async function configure() {
    setError("");
    setBusy("setup");
    try {
      const status = await transport.invokeJson<{ node: string; runner: string }, PineStatus>(
        "configure_pine_sidecar", { node: node.trim(), runner: runner.trim() },
      );
      setStatus(status);
      setSetupOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="space-y-3 p-4 text-xs text-[var(--app-text)]">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">Saved Pine scripts
          <UiSelect aria-label="Saved Pine scripts" className="min-w-36 after:content-none!" disabled={Boolean(busy)}
            value={selected} onChange={event => choose(event.target.value)}>
            <option value="">New script</option>
            {library.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
          </UiSelect>
        </label>
        <label className="flex flex-1 flex-col gap-1">Name
          <UiInput value={name} disabled={Boolean(busy)} onChange={event => setName(event.target.value)} />
        </label>
      </div>
      <label className="flex flex-col gap-1">Pine code
        <textarea className="min-h-48 w-full rounded-md border border-[var(--app-border)] bg-[var(--app-input-bg)] p-2 font-mono"
          value={source} spellCheck={false} disabled={Boolean(busy)}
          onChange={event => { setSource(event.target.value); setInputs([]); setNotice(""); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <UiButton disabled={!name.trim() || !source.trim() || Boolean(busy)} onClick={() => void act("Save")}>
          {busy === "Save" ? "Saving…" : "Save"}
        </UiButton>
        <UiButton variant="default" disabled={!status?.available || !name.trim() || !source.trim() || Boolean(busy)}
          onClick={() => void act("Run on chart")}>
          {busy === "Run on chart" ? "Running…" : "Run on chart"}
        </UiButton>
      </div>
      {status && <div className="flex flex-wrap items-center gap-2">
        <p>{status.available ? "Pine Sidecar · Isolated process" : status.message}</p>
        {status.can_configure && <UiButton variant="ghost" aria-expanded={setupOpen}
          onClick={() => setSetupOpen(open => !open)}>{setupOpen ? "Hide setup" : "Runner setup"}</UiButton>}
      </div>}
      {setupOpen && <div className="space-y-2">
        <label className="block">Node executable
          <UiInput placeholder="/path/to/node" value={node} onChange={event => setNode(event.target.value)} />
        </label>
        <label className="block">Pine runner bundle
          <UiInput placeholder="/path/to/dist/main.mjs" value={runner} onChange={event => setRunner(event.target.value)} />
        </label>
        <UiButton disabled={!node.trim() || !runner.trim() || Boolean(busy)}
          onClick={() => void configure()}>{busy === "setup" ? "Saving…" : "Save runner paths"}</UiButton>
      </div>}
      {status && !status.available && (
        <a className="underline" href="https://github.com/QuantPad/pine-runner#build" target="_blank" rel="noreferrer">
          External runner setup
        </a>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {inputs.length > 0 && <p>{inputs.map(input => input.label).join(" · ")}</p>}
    </div>
  );
}
