import { useEffect, useRef, useState } from "react";
import { UiButton } from "@avalon/ui-chrome";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Progress, ProgressIndicator, ProgressTrack, ProgressValue } from "@ui-sdk/react/progress";
import type { DatasetInfo } from "../../types/mcpt";
import { mcptPost, mcptRequest, utcDate } from "./mcpt-client";

type FetchStatus = {
  status: "queued" | "running" | "done" | "failed";
  csv_path?: string;
  error?: string;
  chunks_completed?: number;
  chunks_total?: number | null;
};

export function DatasetManagerPopover({ datasets, selected, onSelect, onFetched, onRemoved }: {
  datasets: DatasetInfo[];
  selected?: string;
  onSelect: (path: string) => void;
  onFetched: (path: string) => Promise<void>;
  onRemoved: (path: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  const [removing, setRemoving] = useState(false);
  const deleteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(deleteTimer.current), []);
  const [symbol, setSymbol] = useState("BTC/USD");
  const [years, setYears] = useState(3);
  const [jobId, setJobId] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState("");
  const [percent, setPercent] = useState<number | null>(null);
  const busy = submitting || !!jobId;

  useEffect(() => {
    if (!jobId) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const job = await mcptRequest<FetchStatus>(`/api/datasets/fetch/${jobId}`);
        if (disposed) return;
        if (job.status === "done" && job.csv_path) {
          setPercent(100);
          setStatus("Download complete");
          await onFetched(job.csv_path);
        } else if (job.status === "queued" || job.status === "running") {
          const completed = job.chunks_completed ?? 0;
          const total = job.chunks_total;
          if (total && total > 0) {
            setPercent(Math.min(99, Math.floor(completed / total * 100)));
          }
          const downloading = total && completed === total ? "Saving CSV…" : "Downloading candles…";
          setStatus(job.status === "queued" ? "Queued…" : downloading);
          timer = setTimeout(poll, 1200);
          return;
        } else {
          setStatus(job.error || "Download failed.");
        }
      } catch (error) {
        if (!disposed) setStatus(String(error));
      }
      if (!disposed) setJobId(undefined);
    }
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, [jobId, onFetched]);

  async function download() {
    setSubmitting(true);
    setPercent(null);
    setStatus("Requesting download…");
    try {
      const job = await mcptPost<{ job_id: string }>("/api/datasets/fetch", { symbol, years });
      setJobId(job.job_id);
    } catch (error) {
      setStatus(String(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function remove(dataset: DatasetInfo) {
    clearTimeout(deleteTimer.current);
    if (confirm !== dataset.path) {
      setConfirm(dataset.path);
      deleteTimer.current = setTimeout(() => setConfirm(undefined), 3000);
      return;
    }
    setConfirm(undefined);
    setRemoving(true);
    try {
      await mcptRequest("/api/datasets?" + new URLSearchParams({ path: dataset.path }), { method: "DELETE" });
      await onRemoved(dataset.path);
      setPercent(null);
      setStatus(`Deleted ${dataset.name}`);
    } catch (error) {
      setStatus(String(error));
    } finally {
      setRemoving(false);
    }
  }

  return <Popover open={open} onOpenChange={next => { setOpen(next); if (!next) setConfirm(undefined); }}>
    <PopoverTrigger className="ql-fetch-trigger ql-datasets-button">
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      </svg>Datasets
    </PopoverTrigger>
    <PopoverContent className="ql-fetch-popover ql-dataset-manager" side="bottom" align="start" sideOffset={8}>
      <div className="ql-dataset-fetch">
        <PopoverTitle>Fetch New CSV</PopoverTitle>
        <div className="ql-dataset-fetch-controls">
          <div role="group" aria-label="Symbol" className="ql-segments">
            {["BTC/USD", "ETH/USD", "SOL/USD"].map(value =>
              <UiButton key={value} aria-pressed={symbol === value} disabled={busy} onClick={() => setSymbol(value)}>{value}</UiButton>
            )}
          </div>
          <div role="group" aria-label="Years of history" className="ql-segments">
            {[1, 2, 3, 4].map(value =>
              <UiButton key={value} aria-pressed={years === value} disabled={busy} onClick={() => setYears(value)}>{value}Y</UiButton>
            )}
          </div>
          <UiButton className="ql-primary" disabled={busy || removing} onClick={() => void download()}>Fetch</UiButton>
        </div>
        {status && <div className="ql-fetch-status">
          <div className="ql-muted" role="status">{status}</div>
          {(busy || percent === 100) && <Progress value={percent} className="ql-fetch-progress" aria-label="Dataset download progress">
            <ProgressTrack className="ql-fetch-progress-track">
              <ProgressIndicator className="ql-fetch-progress-fill" />
            </ProgressTrack>
            {percent !== null && <ProgressValue className="ql-fetch-progress-value" />}
          </Progress>}
        </div>}
      </div>
      <div className="ql-dataset-files" aria-label="Local CSV files">
        {!datasets.length && <p className="ql-muted">No local CSV files</p>}
        {datasets.map(dataset => <div className="ql-dataset-file" key={dataset.path} data-selected={selected === dataset.path}>
          <UiButton className="ql-dataset-file-select" variant="ghost" aria-pressed={selected === dataset.path}
            onClick={() => { onSelect(dataset.path); setOpen(false); }}>
            <span>{dataset.name}</span>
            <small>{dataset.rows.toLocaleString()} bars · {utcDate(dataset.start_ts)}→{utcDate(dataset.end_ts)}</small>
          </UiButton>
          <UiButton size="icon-sm" variant="ghost"
            className="ql-dataset-delete" disabled={busy || removing}
            aria-label={confirm === dataset.path ? `Confirm delete ${dataset.name}` : `Delete ${dataset.name}`}
            onClick={() => void remove(dataset)}>
            {confirm === dataset.path ? <span className="ql-delete-confirm-pill">Delete?</span> : <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" />
            </svg>}
          </UiButton>
        </div>)}
      </div>
    </PopoverContent>
  </Popover>;
}
